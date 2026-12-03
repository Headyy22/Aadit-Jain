import { test } from "node:test";
import assert from "node:assert/strict";
import { isFresh, filterFresh, formatUntil, londonDate, londonHM, dateline } from "../src/dates.ts";

const now = new Date("2026-12-03T06:30:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3600e3).toISOString();

test("48-hour filter: boundary and rejects", () => {
  assert.ok(isFresh(ago(1), now));
  assert.ok(isFresh(ago(47.9), now));
  assert.ok(isFresh(ago(48), now));
  assert.ok(!isFresh(ago(48.1), now));
  assert.ok(!isFresh(ago(24 * 7), now));
});

test("undated, unparseable and far-future items are rejected", () => {
  assert.ok(!isFresh(undefined, now));
  assert.ok(!isFresh("yesterday-ish", now));
  assert.ok(!isFresh(ago(-24), now));
  assert.ok(isFresh(ago(-1), now)); // small clock skew is tolerated
});

test("filterFresh splits kept and rejected", () => {
  const { kept, rejected } = filterFresh([{ published: ago(2) }, { published: ago(60) }, {}], now);
  assert.equal(kept.length, 1); assert.equal(rejected.length, 2);
});

test("London date follows BST/GMT", () => {
  assert.equal(londonDate(new Date("2026-07-01T23:30:00Z")), "2026-07-02"); // BST = UTC+1
  assert.equal(londonDate(new Date("2026-12-01T23:30:00Z")), "2026-12-01"); // GMT
  assert.deepEqual(londonHM(new Date("2026-07-01T05:30:00Z")), { h: 6, m: 30 });
  assert.deepEqual(londonHM(new Date("2026-12-01T06:30:00Z")), { h: 6, m: 30 });
  assert.equal(dateline(now), "London, Thursday 3 December 2026");
});

test("formatUntil: closes within 14 days, else 'to', null when ended", () => {
  assert.equal(formatUntil("2026-12-14", "2026-12-03"), "closes 14 Dec");
  assert.equal(formatUntil("2026-12-17", "2026-12-03"), "closes 17 Dec");
  assert.equal(formatUntil("2026-12-18", "2026-12-03"), "to 18 Dec 2026");
  assert.equal(formatUntil("2027-03-14", "2026-12-03"), "to 14 Mar 2027");
  assert.equal(formatUntil("2026-12-03", "2026-12-03"), "closes 3 Dec");
  assert.equal(formatUntil("2026-12-02", "2026-12-03"), null);
  assert.equal(formatUntil("garbage", "2026-12-03"), null);
});
