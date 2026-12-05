import assert from "node:assert/strict";
import test from "node:test";
import { buildSearchText, hierarchicalCodeTokens, searchQueryText, stemSwedish } from "../convex/searchText.ts";

test("DCB.212 becomes hierarchical code tokens without the dot", () => {
  assert.deepEqual(hierarchicalCodeTokens("Kod DCB.212 ingår"), ["dcb212", "dcb21", "dcb2"]);
});

test("a one-digit code is a single token and a lowercase query matches", () => {
  assert.deepEqual(hierarchicalCodeTokens("AFA.4"), ["afa4"]);
  assert.deepEqual(hierarchicalCodeTokens("afc.511"), ["afc511", "afc51", "afc5"]);
});

test("revision dates are not AMA codes", () => {
  assert.deepEqual(hierarchicalCodeTokens("rev. 2025-05-13"), []);
});

test("inflected Swedish words share a stem", () => {
  assert.equal(stemSwedish("vecka"), stemSwedish("veckor"));
  assert.equal(stemSwedish("vecka"), stemSwedish("veckan"));
  assert.equal(stemSwedish("påbörjad"), stemSwedish("påbörjade"));
  assert.equal(stemSwedish("gäller"), stemSwedish("gällande"));
  assert.equal(stemSwedish("vite"), stemSwedish("vitet"));
  assert.equal(stemSwedish("entreprenaden"), stemSwedish("entreprenad"));
});

test("stopwords are dropped and code tokens are kept", () => {
  const tokens = buildSearchText("vite vid försening av DCB.212").split(" ");
  assert.equal(tokens.includes("vid"), false);
  assert.equal(tokens.includes("av"), false);
  assert.equal(tokens.includes("dcb212"), true);
  assert.equal(tokens.includes("dcb21"), true);
  assert.equal(tokens.includes("dcb2"), true);
  assert.equal(tokens.includes(stemSwedish("vite")), true);
  assert.equal(tokens.includes(stemSwedish("försening")), true);
});

test("search queries stay in the same token space and stay bounded", () => {
  const page = buildSearchText("Vid försening utgår vite för varje påbörjad vecka enligt gällande AFC.511");
  const query = searchQueryText("Vilket vite gäller vid försening?");
  const pageTokens = new Set(page.split(" "));
  for (const token of query.split(" ")) assert.equal(pageTokens.has(token), true, token);
  const long = searchQueryText(Array.from({ length: 100 }, (_, i) => `ord${i}`).join(" "));
  assert.ok(long.split(" ").length <= 32);
});
