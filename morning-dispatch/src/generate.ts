import type { Config, SectionCfg, PageCfg } from "./config.ts";
import type { Store } from "./db.ts";
import {
  fetchArticleText, fetchFeed, fetchNewsApi, fetchPage, fetchQuotes, fetchText, parseFeed, quoteToIndex,
  type FetchFn, type Item, type Quote,
} from "./fetchers.ts";
import { askJson, type Llm } from "./llm.ts";
import { assertEdition, type Edition, type Exhibit, type Section, type Src, type Story } from "./schema.ts";
import { dateline, filterFresh, formatUntil, londonDate, londonStamp } from "./dates.ts";
import { checkText, unsupportedFigures } from "./textcheck.ts";

export interface Deps { cfg: Config; db: Store; now: () => Date; fetch: FetchFn; llm: Llm; log: (m: string) => void }

const RULES = `You are the sub-editor of a plain, factual daily broadsheet.
- Use ONLY the numbered source items supplied. Never add facts, figures, names or dates that are not in them.
- Every number you write must appear in the item(s) you cite (or in the MARKET DATA block, when supplied).
- Plain, factual tone. No hype, no opinion, no speculation.
- Quote sparingly: at most 14 words per quotation, verbatim from the cited item. Prefer paraphrase.
- Merge duplicate coverage of one event into a single story that cites one id.
- Reply with JSON only, no commentary.`;

// ---------- helpers ----------

const tokens = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3));
function similar(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let n = 0; for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
}

/** Drop repeat URLs and near-identical headlines, newest first. */
export function dedupe(items: Item[]): Item[] {
  const sorted = [...items].sort((a, b) => Date.parse(b.published ?? "") - Date.parse(a.published ?? ""));
  const out: Item[] = [], seenUrl = new Set<string>(), toks: Set<string>[] = [];
  for (const it of sorted) {
    const key = it.url.replace(/[?#].*$/, "").replace(/\/$/, "");
    const t = tokens(it.title);
    if (seenUrl.has(key) || toks.some((o) => similar(o, t) >= 0.6)) continue;
    seenUrl.add(key); toks.push(t); out.push(it);
  }
  return out;
}

const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");
const srcOf = (i: Item): Src => ({ n: i.source, u: i.url, at: i.fetchedAt, ...(i.published ? { pub: i.published } : {}) });
const itemLine = (i: Item, n: number) => `[${n}] (${i.source}, ${i.published ?? "undated"}) ${i.title} — ${i.summary.slice(0, 350)}`;
const itemText = (i: Item) => `${i.title} ${i.summary} ${i.text ?? ""}`;

export function marketBlock(qs: Quote[]): string {
  return qs.map((q) => {
    const d = q.price - q.prev, pct = (d / q.prev) * 100, f = (n: number) => n.toFixed(q.decimals);
    return `${q.name} (${q.symbol}): last ${f(q.price)}, previous close ${f(q.prev)}, change ${d >= 0 ? "+" : "-"}${f(Math.abs(d))} (${pct >= 0 ? "+" : "-"}${Math.abs(pct).toFixed(2)}%)`;
  }).join("\n");
}

async function gather(d: Deps, name: string, jobs: Promise<Item[]>[], maxAge: number, section?: string): Promise<Item[]> {
  const res = await Promise.allSettled(jobs);
  const all: Item[] = [];
  res.forEach((r) => (r.status === "fulfilled" ? all.push(...r.value) : d.log(`${name}: fetch failed: ${r.reason.message}`)));
  const { kept, rejected } = filterFresh(all, d.now(), maxAge);
  if (rejected.length) d.log(`${name}: rejected ${rejected.length} item(s) older than ${maxAge}h or undated`);
  const items = dedupe(kept).slice(0, 40).map((i) => ({ ...i, section }));
  d.db.upsertItems(items);
  return items;
}

// ---------- news sections ----------

interface Composed {
  lead: { h: string; dek: string; body: string[]; ids: number[] };
  stories: { h: string; s: string; id: number }[];
  more: { h: string; s: string; id: number }[];
}

/** Returns problems keyed by location. Exported for tests. */
export function checkComposed(c: Composed, items: Item[], extra = ""): Map<string, string[]> {
  const bad = new Map<string, string[]>();
  const add = (k: string, m: string[]) => m.length && bad.set(k, [...(bad.get(k) ?? []), ...m]);
  const at = (id: number) => items[id - 1];
  const lead = c?.lead;
  if (!lead?.h || !lead.dek || !Array.isArray(lead.body) || !lead.body.length || !Array.isArray(lead.ids) || !lead.ids.length) {
    add("lead", ["lead needs h, dek, body[], ids[]"]);
  } else {
    const srcs = lead.ids.map(at);
    if (srcs.some((s) => !s)) add("lead", ["lead cites an unknown id"]);
    else add("lead", checkText([lead.h, lead.dek, ...lead.body].join("\n"), srcs.map(itemText).join("\n") + extra));
  }
  for (const k of ["stories", "more"] as const) {
    (c?.[k] ?? []).forEach((s, i) => {
      const src = at(s?.id);
      if (!s?.h || !s?.s || !src) return add(`${k}.${i}`, ["needs h, s and a valid id"]);
      add(`${k}.${i}`, checkText(`${s.h}\n${s.s}`, itemText(src) + extra));
    });
  }
  return bad;
}

async function composeSection(d: Deps, sc: SectionCfg, items: Item[], extra: string): Promise<Section> {
  const prompt = (feedback = "") => `SECTION: ${sc.title} — ${sc.brief}
${extra ? `\nMARKET DATA (exact, computed from the market-data API):\n${extra}\n` : ""}
SOURCE ITEMS:
${items.map((i, n) => itemLine(i, n + 1)).join("\n")}

Write the section as JSON:
{"lead":{"h":"headline","dek":"one-sentence standfirst","body":["paragraph","paragraph"],"ids":[1]},
 "stories":[{"h":"headline","s":"1-2 sentence brief","id":2}],
 "more":[{"h":"headline","s":"one sentence","id":3}]}
Give exactly 1 lead (2-3 short paragraphs, citing 1-3 ids), up to ${sc.stories} stories (the biggest developments) and up to ${sc.more} "more" items
(lesser-covered, niche or specialist stories — prefer items the mainstream outlets have not led with). Each story/more cites exactly one id; no id twice.${feedback}`;

  let c = await askJson<Composed>(d.llm, RULES, prompt(), 5000);
  let bad = checkComposed(c, items, extra);
  if (bad.size) {
    const fb = "\n\nYour previous draft broke the rules:\n" + [...bad].map(([k, m]) => `- ${k}: ${m.join("; ")}`).join("\n") + "\nFix these (remove unsupported figures, shorten quotes) and return the full JSON again.";
    d.log(`${sc.id}: first draft had ${bad.size} problem(s); retrying`);
    c = await askJson<Composed>(d.llm, RULES, prompt(fb), 5000);
    bad = checkComposed(c, items, extra);
  }
  if (bad.has("lead")) throw new Error(`lead failed checks: ${bad.get("lead")!.join("; ")}`);
  const keep = <T extends { id: number }>(k: "stories" | "more", n: number): Story[] => {
    const used = new Set<number>(c.lead.ids);
    return (c[k] ?? []).flatMap((s, i) => {
      if (bad.has(`${k}.${i}`)) { d.log(`${sc.id}: dropped ${k}[${i}]: ${bad.get(`${k}.${i}`)!.join("; ")}`); return []; }
      if (used.has(s.id)) return [];
      used.add(s.id);
      return [{ h: s.h.trim(), s: s.s.trim(), src: srcOf(items[s.id - 1]) }];
    }).slice(0, n);
  };
  return {
    id: sc.id, title: sc.title, kicker: sc.kicker,
    lead: { h: c.lead.h.trim(), dek: c.lead.dek.trim(), body: c.lead.body.map((p) => p.trim()), src: c.lead.ids.map((i) => srcOf(items[i - 1])) },
    stories: keep("stories", sc.stories), more: keep("more", sc.more),
  };
}

// ---------- culture ----------

interface RawEvent { t: string; v?: string; price?: string | null; end?: string | null; note?: string; url?: string; id?: number }

export function normalisePrice(raw: string | null | undefined, source: string): string {
  if (!raw) return "See venue";
  if (/^free/i.test(raw.trim())) return /\bfree\b/i.test(source) ? "Free" : "See venue";
  const m = raw.match(/£\s?\d[\d,]*(?:\.\d{2})?(?:\s?[–-]\s?£?\d[\d,]*(?:\.\d{2})?)?/);
  if (!m) return "See venue";
  const p = m[0].replace(/\s/g, "").replace("-", "–");
  return unsupportedFigures(p, source).length ? "See venue" : p;
}

function toExhibit(e: RawEvent, source: string, url: string, today: string, at: string): Exhibit | null {
  if (!e.t || !e.v || !e.note) return null;
  const until = e.end ? formatUntil(e.end, today) : "";
  if (until === null) return null; // already ended
  if (checkText(e.note, source).length) return null;
  return { t: e.t.trim(), v: e.v.trim(), p: normalisePrice(e.price, source), u: url, until, note: e.note.trim(), at, ...(e.end ? { end: e.end } : {}) };
}

const CULTURE_RULES = `${RULES}
- You are extracting exhibitions and events from page text. Only include entries the text clearly describes.
- "price" must be copied exactly as it appears in the text ("Free", "£20", "£12–£18") or null if not stated. Never estimate a price.
- "end" is the closing date as YYYY-MM-DD if the text states it, else null. Today's date is given; skip anything that has already ended.
- "note" is one plain factual sentence, no more than 25 words.`;

async function londonExhibitions(d: Deps): Promise<Exhibit[]> {
  const today = londonDate(d.now()), at = d.now().toISOString();
  const out: Exhibit[] = [];
  const snaps = await Promise.allSettled(d.cfg.culture.london_sources.map(async (src: PageCfg) => {
    if (src.kind === "rss") {
      const items = parseFeed(await fetchText(d.fetch, src.url), src, at).slice(0, 40);
      return { src, text: items.map((i) => `${i.title} — ${i.summary} (${i.url})`).join("\n"), urls: new Set(items.map((i) => i.url)) };
    }
    const p = await fetchPage(d.fetch, src);
    return { src, text: p.text + "\nLINKS:\n" + p.links.map((l) => `${l.text} -> ${l.url}`).join("\n"), urls: new Set([src.url, ...p.links.map((l) => l.url)]) };
  }));
  for (const [i, r] of snaps.entries()) {
    const name = d.cfg.culture.london_sources[i].name;
    if (r.status === "rejected") { d.log(`culture/london: ${name} fetch failed: ${r.reason.message}`); continue; }
    try {
      const j = await askJson<{ items: RawEvent[] }>(d.llm, CULTURE_RULES,
        `Today is ${today}. Source: ${name}.\nExtract London exhibitions as {"items":[{"t":"title","v":"venue","price":"…"|null,"end":"YYYY-MM-DD"|null,"note":"…","url":"must be one of the URLs in the text"}]}.\n\nTEXT:\n${r.value.text}`, 5000);
      for (const e of j.items ?? []) {
        if (!e.url || !r.value.urls.has(e.url)) continue; // url must come from the fetched page
        const ex = toExhibit(e, r.value.text, e.url, today, at);
        if (ex) out.push(ex);
      }
    } catch (err) { d.log(`culture/london: ${name} extraction failed: ${(err as Error).message}`); }
  }
  const seen = new Set<string>();
  return out.filter((e) => { const k = (e.t + e.v).toLowerCase().replace(/\W/g, ""); return !seen.has(k) && !!seen.add(k); })
    .sort((a, b) => (a.end ?? "9999").localeCompare(b.end ?? "9999")).slice(0, d.cfg.culture.max_london);
}

async function worldEvents(d: Deps): Promise<Exhibit[]> {
  const today = londonDate(d.now()), at = d.now().toISOString();
  const items = await gather(d, "culture/world", d.cfg.culture.world_feeds.map((f) => fetchFeed(d.fetch, f, d.now())), d.cfg.max_age_hours, "culture");
  if (!items.length) throw new Error("no fresh world culture items");
  const j = await askJson<{ items: RawEvent[] }>(d.llm, CULTURE_RULES,
    `Today is ${today}. From these items pick the most notable exhibitions, openings, festivals, auctions or events worldwide (not London-only), favouring lesser-covered ones.
Return {"items":[{"t":"title","v":"city and venue","price":"…"|null,"end":"YYYY-MM-DD"|null,"note":"…","id":1}]}, at most ${d.cfg.culture.max_world}.\n\n${items.map((i, n) => itemLine(i, n + 1)).join("\n")}`, 4000);
  const out: Exhibit[] = [];
  for (const e of j.items ?? []) {
    const it = items[(e.id ?? 0) - 1];
    if (!it) continue;
    const ex = toExhibit(e, itemText(it), it.url, today, at);
    if (ex) out.push(ex);
  }
  if (!out.length) throw new Error("no usable world events");
  return out.slice(0, d.cfg.culture.max_world);
}

// ---------- orchestration ----------

const issueNo = (s?: string) => Number(s?.match(/\d+/)?.[0]) || undefined;

export async function generateEdition(d: Deps): Promise<Edition> {
  const now = d.now(), date = londonDate(now), started = now.toISOString();
  const prev = d.db.latestBefore(date) ?? d.db.getEdition(date);
  const logs: string[] = [];
  const log = (m: string) => { logs.push(m); d.log(m); };
  const dd: Deps = { ...d, log };
  let status = "ok";
  try {
    // Markets: exact numbers from the API
    const quotes = await fetchQuotes(d.fetch, d.cfg, log);
    let indices = quotes.map(quoteToIndex), marketsStale = false;
    if (!indices.length) { indices = prev?.indices ?? []; marketsStale = true; log("market data unavailable; carrying previous indices"); status = "partial"; }

    const sections: Section[] = [];
    for (const sc of d.cfg.sections) {
      try {
        const jobs = sc.feeds.map((f) => fetchFeed(d.fetch, f, now));
        if (sc.newsapi) jobs.push(fetchNewsApi(d.fetch, sc.newsapi.q, sc.newsapi.domains, now));
        const items = await gather(dd, sc.id, jobs, d.cfg.max_age_hours, sc.id);
        if (items.length < 3) throw new Error(`only ${items.length} fresh item(s)`);
        sections.push(await composeSection(dd, sc, items, sc.id === "markets" ? marketBlock(quotes) : ""));
      } catch (e) {
        status = "partial";
        const old = prev?.sections.find((s) => s.id === sc.id);
        log(`${sc.id}: FAILED (${(e as Error).message}); ${old ? `keeping section from ${prev!.date}` : "no previous section to keep"}`);
        if (old) sections.push({ ...old, stale: old.stale ?? prev!.date });
      }
    }

    const culture = { london: [] as Exhibit[], world: [] as Exhibit[], stale: undefined as string | undefined };
    const carry = (k: "london" | "world") => {
      culture.stale = prev?.culture.stale ?? prev?.date;
      return (prev?.culture[k] ?? []).filter((e) => !e.end || formatUntil(e.end, date) !== null);
    };
    try { culture.london = await londonExhibitions(dd); if (!culture.london.length) throw new Error("no exhibitions extracted"); }
    catch (e) { status = "partial"; log(`culture/london: FAILED (${(e as Error).message}); keeping previous list`); culture.london = carry("london"); }
    try { culture.world = await worldEvents(dd); }
    catch (e) { status = "partial"; log(`culture/world: FAILED (${(e as Error).message}); keeping previous list`); culture.world = carry("world"); }
    if (!culture.stale) delete culture.stale;

    const srcs = new Map<string, Src>();
    const addSrc = (s: Src) => { if (!srcs.has(s.n)) srcs.set(s.n, { n: s.n, u: new URL(s.u).origin }); };
    sections.forEach((s) => { s.lead.src.forEach(addSrc); [...s.stories, ...s.more].forEach((x) => addSrc(x.src)); });
    [...culture.london, ...culture.world].forEach((e) => addSrc({ n: host(e.u), u: e.u }));

    const existing = d.db.getEdition(date);
    const n = issueNo(existing?.issue) ?? d.db.nextIssue();
    const edition = assertEdition({
      date, dateline: dateline(now), issue: `No. ${n}`,
      asof: marketsStale
        ? `Market data unavailable at ${londonStamp(now)}; figures carried from ${prev?.date ?? "n/a"}`
        : `Prices at the latest close, fetched ${londonStamp(now)}; headlines no older than ${d.cfg.max_age_hours} hours`,
      indices, sections, culture, sources: [...srcs.values()],
    });
    d.db.saveEdition(edition, n);
    d.db.pruneItems(new Date(now.getTime() - 14 * 86400e3).toISOString());
    log(`edition ${date} stored (${status})`);
    d.db.logRun(date, status, logs, started);
    await enrichCited(dd, edition);
    return edition;
  } catch (e) {
    log(`FAILED: ${(e as Error).message}`);
    d.db.logRun(date, "failed", logs, started);
    throw e;
  }
}

/** Fetch full text for cited stories so "go deeper" works from stored sources. Best effort. */
async function enrichCited(d: Deps, e: Edition) {
  const urls = new Set<string>();
  e.sections.forEach((s) => { s.lead.src.forEach((x) => urls.add(x.u)); s.stories.forEach((x) => urls.add(x.src.u)); });
  const queue = [...urls];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let u = queue.pop(); u; u = queue.pop()) {
      const it = d.db.getItem(u);
      if (!it || it.text) continue;
      try { d.db.upsertItems([{ ...it, text: await fetchArticleText(d.fetch, u) }]); }
      catch (err) { d.log(`article text for ${u} unavailable: ${(err as Error).message}`); }
    }
  }));
}
