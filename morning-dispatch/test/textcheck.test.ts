import { test } from "node:test";
import assert from "node:assert/strict";
import { overlongQuotes, unsupportedFigures, checkText } from "../src/textcheck.ts";

test("quotes over 14 words are flagged", () => {
  const long = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen";
  assert.equal(overlongQuotes(`He said “${long}” today.`).length, 1);
  assert.equal(overlongQuotes(`He said “a short quote here” today.`).length, 0);
  assert.equal(overlongQuotes(`He said "${long.split(" ").slice(0, 14).join(" ")}" today.`).length, 0);
});

test("figures must appear in the sources", () => {
  const src = "Profit rose 8.5% to £1,200 million. Shares closed at 8,512.34.";
  assert.deepEqual(unsupportedFigures("Profit rose 8.5% to £1,200 million", src), []);
  assert.deepEqual(unsupportedFigures("Profit rose 9.1%", src), ["9.1"]);
  assert.deepEqual(unsupportedFigures("In 2026 only 3 firms", src), []); // years and single digits ignored
  assert.deepEqual(unsupportedFigures("Index at 8512.340", src), []);
});

test("checkText combines both rules", () => {
  assert.equal(checkText("Up 42%", "Up 42%").length, 0);
  assert.equal(checkText("Up 43%", "Up 42%").length, 1);
});
