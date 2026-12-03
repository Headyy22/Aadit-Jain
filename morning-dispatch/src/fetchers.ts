import { XMLParser } from "fast-xml-parser";
import type { Config, FeedCfg, PageCfg } from "./config.ts";

export interface Item {
  url: string; title: string; summary: string; source: string;
  published?: string; fetchedAt: string; section?: string; text?: string;
}
export interface Quote { name: string; symbol: string; price: number; prev: number; decimals: number }

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
const UA = "MorningDispatch/1.0 (personal news reader)";

export async function fetchText(f: FetchFn, url: string, opts: { timeoutMs?: number; retries?: number; headers?: Record<string, string> } = {}): Promise<string> {
  const { timeoutMs = 15000, retries = 2, headers = {} } = opts;
  let last: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await f(url, { headers: { "user-agent": UA, accept: "*/*", ...headers }, signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      last = e;
      if (i < retries) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw new Error(`${url}: ${(last as Error).message}`);
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text", processEntities: true });
const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const txt = (x: any): string => (x == null ? "" : typeof x === "object" ? String(x["#text"] ?? "") : String(x));

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;/g, "’").replace(/&pound;/g, "£")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

export function extractLinks(html: string, base: string, max = 150): { text: string; url: string }[] {
  const out: { text: string; url: string }[] = [], seen = new Set<string>();
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const text = htmlToText(m[2]).slice(0, 120);
    if (text.length < 4) continue;
    let url: string;
    try { url = new URL(m[1], base).href; } catch { continue; }
    if (!/^https?:/.test(url) || seen.has(url)) continue;
    seen.add(url); out.push({ text, url });
    if (out.length >= max) break;
  }
  return out;
}

function toIso(s: string): string | undefined {
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}

/** Parse RSS 2.0 or Atom into items. */
export function parseFeed(body: string, feed: { name: string }, fetchedAt: string): Item[] {
  const doc = xml.parse(body);
  const items: Item[] = [];
  for (const it of arr<any>(doc?.rss?.channel?.item ?? doc?.["rdf:RDF"]?.item)) {
    const url = txt(it.link) || txt(it.guid);
    if (!url.startsWith("http")) continue;
    items.push({
      url, title: htmlToText(txt(it.title)), source: feed.name, fetchedAt,
      summary: htmlToText(txt(it.description) || txt(it["content:encoded"])).slice(0, 1200),
      published: toIso(txt(it.pubDate) || txt(it["dc:date"])),
    });
  }
  for (const en of arr<any>(doc?.feed?.entry)) {
    const links = arr<any>(en.link);
    const url = (links.find((l) => l["@_rel"] === "alternate") ?? links[0])?.["@_href"] ?? "";
    if (!String(url).startsWith("http")) continue;
    items.push({
      url, title: htmlToText(txt(en.title)), source: feed.name, fetchedAt,
      summary: htmlToText(txt(en.summary) || txt(en.content)).slice(0, 1200),
      published: toIso(txt(en.published) || txt(en.updated)),
    });
  }
  return items.filter((i) => i.title);
}

export async function fetchFeed(f: FetchFn, feed: FeedCfg, now: Date): Promise<Item[]> {
  return parseFeed(await fetchText(f, feed.url), feed, now.toISOString());
}

/** NewsAPI.org "everything" search (optional; needs NEWSAPI_KEY). */
export async function fetchNewsApi(f: FetchFn, q: string, domains: string | undefined, now: Date): Promise<Item[]> {
  const key = process.env.NEWSAPI_KEY;
  if (!key) return [];
  const from = new Date(now.getTime() - 48 * 3600e3).toISOString();
  const u = new URL("https://newsapi.org/v2/everything");
  u.search = new URLSearchParams({ q, from, sortBy: "publishedAt", language: "en", pageSize: "40", ...(domains ? { domains } : {}) }).toString();
  const j = JSON.parse(await fetchText(f, u.href, { headers: { "x-api-key": key } }));
  return arr<any>(j.articles).filter((a) => a.url && a.title).map((a) => ({
    url: a.url, title: a.title, summary: String(a.description ?? "").slice(0, 1200),
    source: a.source?.name ?? "NewsAPI", published: toIso(a.publishedAt ?? ""), fetchedAt: now.toISOString(),
  }));
}

/** Full article text for expansion. Best effort. */
export async function fetchArticleText(f: FetchFn, url: string): Promise<string> {
  const html = await fetchText(f, url, { retries: 1 });
  const art = html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html;
  return htmlToText(art).slice(0, 8000);
}

export interface PageSnapshot { src: PageCfg; text: string; links: { text: string; url: string }[] }
export async function fetchPage(f: FetchFn, src: PageCfg): Promise<PageSnapshot> {
  const html = await fetchText(f, src.url);
  return { src, text: htmlToText(html).slice(0, 14000), links: extractLinks(html, src.url) };
}

/** Yahoo Finance chart endpoint: unofficial and keyless. Swap this function for a paid provider if needed. */
export async function fetchQuote(f: FetchFn, q: { name: string; symbol: string; decimals?: number }): Promise<Quote> {
  const u = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(q.symbol)}?range=5d&interval=1d`;
  const j = JSON.parse(await fetchText(f, u));
  const r = j?.chart?.result?.[0];
  const closes: number[] = (r?.indicators?.quote?.[0]?.close ?? []).filter((x: unknown) => typeof x === "number");
  const price = r?.meta?.regularMarketPrice ?? closes.at(-1);
  // previous session close = the close before the latest bar
  const prev = closes.length >= 2 ? closes.at(-2)! : r?.meta?.chartPreviousClose;
  if (typeof price !== "number" || typeof prev !== "number" || !prev) throw new Error(`no quote data for ${q.symbol}`);
  return { name: q.name, symbol: q.symbol, price, prev, decimals: q.decimals ?? 2 };
}

export async function fetchQuotes(f: FetchFn, cfg: Config, log: (m: string) => void): Promise<Quote[]> {
  const res = await Promise.allSettled(cfg.markets.quotes.map((q) => fetchQuote(f, q)));
  const out: Quote[] = [];
  res.forEach((r, i) => r.status === "fulfilled" ? out.push(r.value) : log(`quote ${cfg.markets.quotes[i].symbol} failed: ${r.reason.message}`));
  return out;
}

export function quoteToIndex(q: Quote) {
  const pct = ((q.price - q.prev) / q.prev) * 100;
  const dir = Math.abs(pct) < 0.005 ? "flat" : pct > 0 ? "up" : "down";
  return {
    name: q.name,
    px: q.price.toLocaleString("en-GB", { minimumFractionDigits: q.decimals, maximumFractionDigits: q.decimals }),
    chg: `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%`,
    dir: dir as "up" | "down" | "flat",
  };
}
