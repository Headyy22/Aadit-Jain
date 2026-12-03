import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import { buildApp } from "../src/server.ts";
import { expand, rankRelated, resolveRef } from "../src/expand.ts";
import { Store } from "../src/db.ts";
import { deps, fakeLlm, NOW } from "./helpers.ts";
import type { Edition } from "../src/schema.ts";

const sample = (): Edition => JSON.parse(readFileSync(new URL("../data/sample-edition.json", import.meta.url), "utf8"));
const env = { BASIC_AUTH_USER: "me", BASIC_AUTH_PASS: "secret" } as NodeJS.ProcessEnv;

async function withServer(fn: (base: string, db: Store) => Promise<void>) {
  const d = deps(); d.db.saveEdition(sample(), 1);
  const app = buildApp(d.db, () => d, env);
  const srv = createServer(app.handler);
  await new Promise<void>((r) => srv.listen(0, r));
  try { await fn(`http://127.0.0.1:${(srv.address() as AddressInfo).port}`, d.db); } finally { srv.close(); }
}
const auth = { authorization: "Basic " + Buffer.from("me:secret").toString("base64") };

test("basic auth protects everything except /healthz", async () => {
  await withServer(async (b) => {
    assert.equal((await fetch(b + "/healthz")).status, 200);
    for (const p of ["/", "/api/editions", "/api/editions/latest"]) assert.equal((await fetch(b + p)).status, 401, p);
    assert.equal((await fetch(b + "/api/editions", { headers: { authorization: "Basic " + Buffer.from("me:wrong").toString("base64") } })).status, 401);
    assert.equal((await fetch(b + "/api/editions", { headers: auth })).status, 200);
  });
});

test("server refuses all requests when no credentials are configured", async () => {
  const d = deps(); const srv = createServer(buildApp(d.db, () => d, {} as NodeJS.ProcessEnv).handler);
  await new Promise<void>((r) => srv.listen(0, r));
  try { assert.equal((await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/`, { headers: auth })).status, 401); } finally { srv.close(); }
});

test("archive endpoints and static page", async () => {
  await withServer(async (b) => {
    const list = await (await fetch(b + "/api/editions", { headers: auth })).json();
    assert.equal(list[0].date, "2026-12-03");
    assert.equal((await fetch(b + "/api/editions/2020-01-01", { headers: auth })).status, 404);
    const page = await fetch(b + "/", { headers: auth });
    assert.match(await page.text(), /Morning Dispatch/);
    assert.equal((await fetch(b + "/..%2f..%2fpackage.json", { headers: auth })).status === 200, false);
  });
});

test("expand is served from the backend, cached, and stays inside the stored sources", async () => {
  const d = deps(); const e = sample();
  d.db.upsertItems([{ url: e.sections[0].lead.src[0].u, title: "Deal", summary: "Deal valued at 120 million pounds.", source: "Example Wire", fetchedAt: "t", published: NOW.toISOString() }]);
  let calls = 0; const llm = async (o: any) => { calls++; return fakeLlm()(o); };
  const a = await expand(d.db, llm, e, "markets:lead");
  assert.equal(a.generated, "llm"); assert.equal(calls, 1);
  await expand(d.db, llm, e, "markets:lead"); assert.equal(calls, 1); // cached
  // a model that invents figures gets rejected twice, then we fall back to stored text
  const bad = await expand(d.db, async () => JSON.stringify({ paragraphs: ["Revenue hit 999 billion."] }), e, "markets:s:0");
  assert.equal(bad.generated, "sources");
  await assert.rejects(() => expand(d.db, llm, e, "nope:1"), /unknown story/);
});

test("refs resolve for stories, more and culture", () => {
  const e = sample();
  assert.equal(resolveRef(e, "tech:m:1")!.h, e.sections[1].more[1].h);
  assert.equal(resolveRef(e, "london:2")!.h, e.culture.london[2].t);
  assert.equal(resolveRef(e, "world:9"), undefined);
});

test("related ranking excludes the story itself, old items and weak matches", () => {
  const mk = (title: string, url: string, h: number) => ({ title, url, summary: "", source: "s", fetchedAt: "", published: new Date(NOW.getTime() - h * 3600e3).toISOString() });
  const out = rankRelated("Chipmaker unveils new accelerator for data centres", new Set(["https://own"]), [
    mk("Chipmaker accelerator ships to data centres", "https://a", 3), mk("Chipmaker unveils new accelerator", "https://own", 1),
    mk("Chipmaker accelerator old news", "https://old", 100), mk("Cheese prices rise", "https://c", 1),
  ], NOW);
  assert.deepEqual(out.map((i) => i.url), ["https://a"]);
});
