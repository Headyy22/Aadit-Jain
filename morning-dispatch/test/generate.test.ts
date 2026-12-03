import { test } from "node:test";
import assert from "node:assert/strict";
import { generateEdition, dedupe, checkComposed, normalisePrice } from "../src/generate.ts";
import { parseFeed } from "../src/fetchers.ts";
import { validateEdition } from "../src/schema.ts";
import { readFileSync } from "node:fs";
import { deps, fakeFetch, fakeLlm, NOW, rss, newsItems } from "./helpers.ts";

/** Yesterday's stored edition, built from the sample (ids: markets, tech). */
function seedYesterday(db: any) {
  const e = JSON.parse(readFileSync(new URL("../data/sample-edition.json", import.meta.url), "utf8"));
  e.date = "2026-12-02"; db.saveEdition(e, 1); return e;
}

test("happy path builds a valid, stored edition from fetched sources", async () => {
  const d = deps();
  const e = await generateEdition(d);
  assert.deepEqual(validateEdition(e), []);
  assert.equal(e.date, "2026-12-03");
  assert.equal(e.issue, "No. 1");
  assert.equal(e.sections.length, 2);
  assert.equal(e.indices[0].name, "FTSE 100");
  assert.equal(e.indices[0].px, "8,512.34");
  assert.equal(e.indices[0].chg, "+0.26%");
  assert.equal(e.indices[1].dir, "down");
  assert.ok(d.db.getEdition("2026-12-03"));
  // every story carries a fetched source URL + timestamp
  for (const s of e.sections) for (const st of [...s.stories, ...s.more]) { assert.match(st.src.u, /^https:\/\//); assert.ok(st.src.at); }
});

test("items older than 48h never reach the edition", async () => {
  const d = deps();
  const e = await generateEdition(d);
  const urls = JSON.stringify(e);
  assert.ok(!urls.includes("/old"));
  assert.ok(d.logs.some((l) => /rejected 1 item/.test(l)));
});

test("culture: free flagged, ended and foreign-url entries dropped, until formatted", async () => {
  const e = await generateEdition(deps());
  const names = e.culture.london.map((x) => x.t);
  assert.deepEqual(names, ["Light and Shadow", "Gold Rooms"]);
  assert.equal(e.culture.london[0].p, "Free");
  assert.equal(e.culture.london[0].until, "to 20 Dec 2026"); // 17 days away
  assert.equal(e.culture.london[1].p, "£20");
  assert.equal(e.culture.world[0].p, "Free");
});

test("failed fetch keeps yesterday's section", async () => {
  const d = deps();
  const prev = seedYesterday(d.db);
  const e = await generateEdition({ ...d, fetch: fakeFetch(["b.test", "venue.test", "query1.finance.yahoo.com"]) });
  const tech = e.sections.find((s) => s.id === "tech")!;
  assert.equal(tech.stale, "2026-12-02");
  assert.equal(e.sections.find((s) => s.id === "markets")!.stale, undefined);
  assert.equal(e.indices.length, prev.indices.length); // carried
  assert.match(e.asof, /unavailable/);
  assert.ok(e.culture.london.length > 0);
  assert.ok(d.logs.some((l) => /tech: FAILED/.test(l)));
  assert.deepEqual(validateEdition(e), []);
});

test("invented figure in a story is dropped; in the lead it triggers a retry then fallback", async () => {
  const e = await generateEdition(deps({ llm: fakeLlm({ storyFigure: "Shares fell 77.7%." }) }));
  assert.equal(e.sections[0].stories.length, 1); // story 3 dropped, story 2 kept

  const d = deps({ llm: fakeLlm({ leadFigure: "Revenue hit 999 billion." }) });
  seedYesterday(d.db);
  const e2 = await generateEdition(d);
  assert.equal(e2.sections[0].stale, "2026-12-02");
  assert.ok(d.logs.some((l) => /retrying/.test(l)));
});

test("same-day regeneration keeps the issue number; next day increments", async () => {
  const d = deps();
  await generateEdition(d); await generateEdition(d);
  assert.equal(d.db.listEditions().length, 1);
  const e = await generateEdition({ ...d, now: () => new Date(NOW.getTime() + 86400e3), fetch: async (u) => fakeFetch()(u) }).catch((x) => x);
  assert.equal(e.issue, "No. 2");
});

test("dedupe merges duplicate URLs and near-identical headlines", () => {
  const mk = (title: string, url: string, p = NOW.toISOString()) => ({ title, url, summary: "", source: "s", fetchedAt: "", published: p });
  const out = dedupe([mk("Bank raises rates by quarter point", "https://x/1"), mk("Bank raises rates by a quarter point", "https://y/2"), mk("Bank raises rates by quarter point", "https://x/1?utm=1"), mk("Chipmaker opens plant", "https://x/3")]);
  assert.equal(out.length, 2);
});

test("checkComposed flags unknown ids and long quotes", () => {
  const items = [{ title: "T", summary: "Up 5%", url: "u", source: "s", fetchedAt: "" }];
  const long = Array(16).fill("word").join(" ");
  const bad = checkComposed({ lead: { h: "H", dek: "D", body: [`“${long}”`], ids: [1] }, stories: [{ h: "a", s: "b", id: 9 }], more: [] }, items);
  assert.ok(bad.has("lead")); assert.ok(bad.has("stories.0"));
});

test("price normalisation never invents a price", () => {
  assert.equal(normalisePrice("£20", "Tickets £20"), "£20");
  assert.equal(normalisePrice("£25", "Tickets £20"), "See venue");
  assert.equal(normalisePrice(null, "x"), "See venue");
  assert.equal(normalisePrice("Free", "Entry is free"), "Free");
  assert.equal(normalisePrice("Free", "Tickets from £5"), "See venue");
  assert.equal(normalisePrice("£12 - £18", "£12 to £18 tickets 12 18"), "£12–£18");
});

test("RSS and Atom parsing", () => {
  const items = parseFeed(rss(newsItems("h", "X"), "h"), { name: "S" }, NOW.toISOString());
  assert.equal(items.length, 5); assert.ok(items[0].published);
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>A &amp; B</title><link rel="alternate" href="https://h/a"/><updated>2026-12-03T01:00:00Z</updated><summary>s</summary></entry></feed>`;
  const a = parseFeed(atom, { name: "S" }, "t");
  assert.equal(a[0].title, "A & B"); assert.equal(a[0].url, "https://h/a");
});
