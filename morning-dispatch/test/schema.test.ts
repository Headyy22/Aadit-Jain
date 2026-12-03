import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateEdition, isPrice } from "../src/schema.ts";

const sample = () => JSON.parse(readFileSync(new URL("../data/sample-edition.json", import.meta.url), "utf8"));

test("sample edition is valid", () => assert.deepEqual(validateEdition(sample()), []));

test("rejects non-objects and missing top-level fields", () => {
  assert.ok(validateEdition(null).length);
  const e = sample(); delete e.dateline; delete e.sections;
  const p = validateEdition(e).join("|");
  assert.match(p, /dateline/); assert.match(p, /sections/);
});

test("index direction must be up|down|flat", () => {
  const e = sample(); e.indices[0].dir = "sideways";
  assert.match(validateEdition(e).join(), /indices\[0\]/);
});

test("every story needs a source URL", () => {
  const e = sample(); e.sections[0].stories[0].src.u = "javascript:alert(1)";
  assert.match(validateEdition(e).join(), /stories\[0\]\.src\.u/);
  const f = sample(); delete f.sections[0].more[0].src;
  assert.match(validateEdition(f).join(), /more\[0\]\.src/);
});

test("lead needs at least one source", () => {
  const e = sample(); e.sections[1].lead.src = [];
  assert.match(validateEdition(e).join(), /lead\.src/);
});

test("exhibition price must be Free or £ amount", () => {
  for (const ok of ["Free", "£20", "£12.50", "£12–£18", "See venue"]) assert.ok(isPrice(ok), ok);
  for (const bad of ["", "free", "20", "$20", "Paid", "£"]) assert.ok(!isPrice(bad), bad);
  const e = sample(); e.culture.london[0].p = "cheap";
  assert.match(validateEdition(e).join(), /culture\.london\[0\]\.p/);
});

test("culture items need an http(s) url", () => {
  const e = sample(); e.culture.world[0].u = "not a url";
  assert.match(validateEdition(e).join(), /culture\.world\[0\]\.u/);
});
