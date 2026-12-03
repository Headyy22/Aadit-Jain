import type { Config } from "../src/config.ts";
import type { Deps } from "../src/generate.ts";
import { Store } from "../src/db.ts";
import type { Llm } from "../src/llm.ts";

export const NOW = new Date("2026-12-03T06:30:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600e3).toUTCString();

export const cfg: Config = {
  schedule: "06:30", max_age_hours: 48,
  markets: { quotes: [{ name: "FTSE 100", symbol: "^FTSE" }, { name: "Brent", symbol: "BZ=F" }] },
  sections: [
    { id: "markets", title: "Markets", kicker: "k", brief: "b", stories: 3, more: 3, feeds: [{ name: "WireA", url: "https://a.test/rss" }] },
    { id: "tech", title: "Tech", kicker: "k", brief: "b", stories: 3, more: 3, feeds: [{ name: "WireB", url: "https://b.test/rss" }] },
  ],
  culture: {
    max_london: 10, max_world: 5,
    london_sources: [{ name: "Venue", url: "https://venue.test/whats-on", kind: "html" }],
    world_feeds: [{ name: "Arts", url: "https://arts.test/rss" }],
  },
};

export function rss(items: { title: string; desc: string; ageH: number; slug: string }[], host: string) {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>${items.map((i) =>
    `<item><title>${i.title}</title><link>https://${host}/${i.slug}</link><description>${i.desc}</description><pubDate>${hoursAgo(i.ageH)}</pubDate></item>`).join("")}</channel></rss>`;
}

export const newsItems = (host: string, prefix: string) => [
  { title: `${prefix} alpha merger agreed`, desc: "Deal valued at 120 million pounds.", ageH: 2, slug: "1" },
  { title: `${prefix} bravo results beat forecasts`, desc: "Profit rose 8.5% to 340 million.", ageH: 5, slug: "2" },
  { title: `${prefix} charlie opens plant`, desc: "The plant employs 900 people.", ageH: 9, slug: "3" },
  { title: `${prefix} delta fined by regulator`, desc: "Penalty of 15 million.", ageH: 20, slug: "4" },
  { title: `${prefix} stale story from last week`, desc: "Old.", ageH: 120, slug: "old" },
];

const yahoo = (price: number, prev: number) => JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: price }, indicators: { quote: [{ close: [prev - 5, prev, price] }] } }] } });

/** Fake network. Pass `fail` to make hosts return 500. */
export function fakeFetch(fail: string[] = []) {
  return async (url: string): Promise<Response> => {
    const u = new URL(url);
    if (fail.includes(u.hostname)) return new Response("boom", { status: 500 });
    if (u.hostname === "a.test") return new Response(rss(newsItems("a.test", "Markets"), "a.test"));
    if (u.hostname === "b.test") return new Response(rss(newsItems("b.test", "Tech"), "b.test"));
    if (u.hostname === "arts.test") return new Response(rss([{ title: "Festival of lanterns opens", desc: "Entry is free. Runs to 2027-01-20.", ageH: 6, slug: "lanterns" }, { title: "Print fair", desc: "Tickets £12.", ageH: 7, slug: "prints" }], "arts.test"));
    if (u.hostname === "venue.test") return new Response(`<html><body><h1>What's on</h1><p>Light and Shadow, Room 4. Free. Until 20 December 2026.</p><p>Gold Rooms. Tickets £20. Until 15 March 2027.</p><p>Old Show. Free. Ended.</p><a href="/light">Light and Shadow</a><a href="/gold">Gold Rooms</a></body></html>`);
    if (u.hostname === "query1.finance.yahoo.com") return new Response(u.pathname.includes("FTSE") ? yahoo(8512.34, 8490.1) : yahoo(71.2, 72.5));
    return new Response("<article>Full article text with 120 million pounds.</article>");
  };
}

/** Fake LLM that follows the prompt formats in generate.ts. `mutate` can corrupt a reply to test the guards. */
export function fakeLlm(opts: { leadFigure?: string; storyFigure?: string; calls?: string[] } = {}): Llm {
  return async ({ user }) => {
    opts.calls?.push(user.slice(0, 40));
    if (user.startsWith("SECTION:")) {
      const n = (user.match(/^\[\d+\]/gm) ?? []).length;
      return JSON.stringify({
        lead: { h: "Lead headline", dek: "Standfirst", body: [`Deal valued at 120 million pounds. ${opts.leadFigure ?? ""}`, "Second."], ids: [1] },
        stories: [2, 3].filter((i) => i <= n).map((id) => ({ h: `Story ${id}`, s: `Plain brief. ${id === 3 ? opts.storyFigure ?? "" : ""}`, id })),
        more: [4].filter((i) => i <= n).map((id) => ({ h: `More ${id}`, s: "A niche item.", id })),
      });
    }
    if (user.includes("Extract London exhibitions")) {
      return JSON.stringify({ items: [
        { t: "Light and Shadow", v: "Venue", price: "Free", end: "2026-12-20", note: "A free show in Room 4.", url: "https://venue.test/light" },
        { t: "Gold Rooms", v: "Venue", price: "£20", end: "2027-03-15", note: "Ticketed show.", url: "https://venue.test/gold" },
        { t: "Old Show", v: "Venue", price: "Free", end: "2026-11-01", note: "Already over.", url: "https://venue.test/light" },
        { t: "Invented", v: "Venue", price: "£99", end: "2027-01-01", note: "Bad url.", url: "https://elsewhere.test/x" },
      ] });
    }
    if (user.includes("notable exhibitions")) {
      return JSON.stringify({ items: [{ t: "Festival of lanterns", v: "Hanoi", price: "Free", end: "2027-01-20", note: "Opens this week.", id: 1 }] });
    }
    if (user.startsWith("BRIEF TO EXPAND")) return JSON.stringify({ paragraphs: ["Expanded paragraph with 120 million pounds."], unknown: ["Who is buying?"] });
    throw new Error("unexpected prompt: " + user.slice(0, 60));
  };
}

export function deps(over: Partial<Deps> = {}): Deps & { logs: string[] } {
  const logs: string[] = [];
  return { cfg, db: new Store(":memory:"), now: () => NOW, fetch: fakeFetch(), llm: fakeLlm(), log: (m) => logs.push(m), ...over, logs } as Deps & { logs: string[] };
}
