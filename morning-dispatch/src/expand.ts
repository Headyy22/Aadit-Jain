import type { Config } from "./config.ts";
import type { Store } from "./db.ts";
import { fetchFeed, fetchNewsApi, type FetchFn, type Item } from "./fetchers.ts";
import { askJson, type Llm } from "./llm.ts";
import type { Edition, Src } from "./schema.ts";
import { isFresh } from "./dates.ts";
import { checkText } from "./textcheck.ts";

export interface Target { ref: string; h: string; text: string; src: Src[]; sectionId?: string }

/** Refs: "markets:lead", "markets:s:2", "markets:m:0", "london:3", "world:1". */
export function resolveRef(e: Edition, ref: string): Target | undefined {
  const p = ref.split(":");
  if (p[0] === "london" || p[0] === "world") {
    const x = e.culture[p[0]][Number(p[1])];
    return x && { ref, h: x.t, text: `${x.t}, ${x.v}. ${x.note} Price: ${x.p}. ${x.until}`, sectionId: "culture", src: [{ n: new URL(x.u).hostname, u: x.u, at: x.at }] };
  }
  const s = e.sections.find((s) => s.id === p[0]);
  if (!s) return;
  if (p[1] === "lead") return { ref, h: s.lead.h, text: `${s.lead.dek}\n${s.lead.body.join("\n")}`, src: s.lead.src, sectionId: s.id };
  const it = (p[1] === "s" ? s.stories : p[1] === "m" ? s.more : [])[Number(p[2])];
  return it && { ref, h: it.h, text: it.s, src: [it.src], sectionId: s.id };
}

export interface Expansion { paragraphs: string[]; unknown: string[]; src: Src[]; generated: "llm" | "sources" }

const SYSTEM = `You expand a news brief for a plain, factual broadsheet, using ONLY the source material supplied.
- Write 3 to 5 short paragraphs. Do not add any fact, figure, name or date that is not in the sources.
- Quotes: at most 14 words each, verbatim.
- Add "unknown": a list of up to 3 questions the sources do not answer.
- Reply with JSON only: {"paragraphs":["…"],"unknown":["…"]}`;

export async function expand(db: Store, llm: Llm, e: Edition, ref: string): Promise<Expansion> {
  const cached = db.getExpansion(e.date, ref);
  if (cached) return cached;
  const t = resolveRef(e, ref);
  if (!t) throw new Error("unknown story");
  const items = t.src.map((s) => db.getItem(s.u)).filter((x): x is Item => !!x);
  const material = items.map((i) => `SOURCE: ${i.source} (${i.url})\nHEADLINE: ${i.title}\n${i.summary}\n${i.text ?? ""}`).join("\n\n");
  const corpus = `${t.h}\n${t.text}\n${material}`;
  const user = `BRIEF TO EXPAND\n${t.h}\n${t.text}\n\nSTORED SOURCES\n${material || "(only the brief above is stored)"}`;
  let out: { paragraphs: string[]; unknown?: string[] } | undefined;
  for (let attempt = 0; attempt < 2 && !out; attempt++) {
    const r = await askJson<{ paragraphs: string[]; unknown?: string[] }>(llm, SYSTEM, user, 2000);
    if (Array.isArray(r.paragraphs) && r.paragraphs.length && !checkText(r.paragraphs.join("\n"), corpus).length) out = r;
  }
  // If the model keeps breaking the rules, fall back to the stored summaries verbatim rather than invent anything.
  const result: Expansion = out
    ? { paragraphs: out.paragraphs, unknown: (out.unknown ?? []).slice(0, 3), src: t.src, generated: "llm" }
    : { paragraphs: [t.text, ...items.map((i) => i.summary).filter(Boolean)], unknown: [], src: t.src, generated: "sources" };
  db.saveExpansion(e.date, ref, result);
  return result;
}

// ---- find more like this ----
const STOP = new Set("with from that this have been will their they were after over into more says said about than what when where which would could".split(" "));
const kw = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w)));

export function rankRelated(target: string, own: Set<string>, items: Item[], now: Date, maxAge = 48): Item[] {
  const q = kw(target), seen = new Set(own);
  return items
    .filter((i) => isFresh(i.published, now, maxAge) && !seen.has(i.url))
    .map((i) => { const k = kw(`${i.title} ${i.summary}`); let n = 0; for (const w of q) if (k.has(w)) n++; return { i, score: n }; })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score || Date.parse(b.i.published!) - Date.parse(a.i.published!))
    .filter((x) => !seen.has(x.i.url) && !!seen.add(x.i.url)).slice(0, 8).map((x) => x.i);
}

const feedCache = new Map<string, { at: number; items: Item[] }>();

export async function related(cfg: Config, db: Store, f: FetchFn, e: Edition, ref: string, now = new Date()) {
  const t = resolveRef(e, ref);
  if (!t) throw new Error("unknown story");
  const scs = cfg.sections.filter((s) => !t.sectionId || t.sectionId === "culture" || s.id === t.sectionId);
  const feeds = t.sectionId === "culture" ? cfg.culture.world_feeds : scs.flatMap((s) => s.feeds);
  const pool: Item[] = [];
  await Promise.allSettled(feeds.map(async (fd) => {
    const c = feedCache.get(fd.url);
    if (c && Date.now() - c.at < 10 * 60e3) return void pool.push(...c.items);
    const items = await fetchFeed(f, fd, now);
    feedCache.set(fd.url, { at: Date.now(), items });
    pool.push(...items);
  }));
  const na = scs.find((s) => s.newsapi)?.newsapi;
  if (na && process.env.NEWSAPI_KEY) {
    try { pool.push(...await fetchNewsApi(f, [...kw(t.h)].slice(0, 6).join(" OR "), na.domains, now)); } catch { /* optional */ }
  }
  pool.push(...db.recentItems(new Date(now.getTime() - cfg.max_age_hours * 3600e3).toISOString(), t.sectionId));
  return rankRelated(`${t.h} ${t.text}`, new Set(t.src.map((s) => s.u)), pool, now, cfg.max_age_hours)
    .map((i) => ({ h: i.title, s: i.summary.slice(0, 200), src: { n: i.source, u: i.url, at: i.fetchedAt, pub: i.published } }));
}
