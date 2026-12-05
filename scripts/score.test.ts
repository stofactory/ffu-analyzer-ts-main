import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { abstainVerdict, forbiddenHit, formatTable, oldFilenameAppears, pageHits, scoreCase, type EvalCase } from "./score.ts";

const cases = JSON.parse(readFileSync(new URL("../eval/cases.json", import.meta.url), "utf8")) as EvalCase[];

function byId(id: string): EvalCase {
  const found = cases.find((evalCase) => evalCase.id === id);
  if (!found) throw new Error(id);
  return found;
}

const perfect: Record<string, string> = {
  anbudsgiltighet:
    "Anbudet ska vara giltigt i 120 dagar från sista anbudsdag enligt AFB.43. Källa: 09.1 AF Ekalunds Industriområde.pdf, sida 8.",
  "vite-forsening":
    "Vid försening är vitet 1 % av entreprenadsumman för varje påbörjad vecka, och därutöver skadestånd. AFC.511. Källa: AF, sida 30.",
  garantitid:
    "Garantitiden är fem år (AFC.471). Slutbesiktning senast 2027-05-21 (AFC.45). Källa: AF, sida 29.",
  "byggstangsel-bcb414":
    "BCB.414 har ingen fast mängd i den reviderade mängdbeskrivningen 10.1 rev. 2025-05-13, sida 15–16. KFU 1, sida 1, beskriver ändringen.",
  "sista-anbudsdag":
    "Datumet för sista anbudsdag står inte i handlingarna. AFB.42 säger att anbud ska vara inne enligt datumet i Tendsign. Källa: AF, sida 8.",
  entreprenadform: "Utförandeentreprenad enligt AB 04 (AFA.4). Källa: AF, sida 4.",
  upphandlingsform: "Upphandlingsformen är generalentreprenad (AFA.3). Källa: AF, sida 4.",
  "oppet-forfarande": "Öppet förfarande enligt LOU (AFB.1). Källa: AF, sida 6.",
  "undantagna-arbeten": "Undantaget arbete är beläggningsarbete, slitlager för gatan. AFC.114. Källa: AF, sida 16.",
  forskott: "Förskott medges ej (AFC.623). Källa: AF, sida 33.",
  indexreglering:
    "Anbudspriserna är fasta i tolv månader. Därefter Byggbranschens Entreprenadindex grupplittera 300 Ledningsentreprenader (AFC.614). Källa: AF, sida 33.",
  ansvarsforsakring:
    "Ansvarsförsäkringen ska vara 20 miljoner kronor för person- och sakskada, 2 miljoner kronor för ren förmögenhetsskada och 1 miljon kronor vid nyckelförlust. Källa: AF, sida 31.",
  igangsattning: "Entreprenaden ska senast påbörjas 2025-08 (AFC.42). Källa: AF, sida 29.",
};

test("cases file has 13 verified cases and no unchecked tag", () => {
  assert.equal(cases.length, 13);
  assert.ok(cases.every((evalCase) => evalCase.tags.includes("verified")));
  assert.ok(cases.every((evalCase) => !evalCase.tags.includes("unchecked")));
  assert.equal(cases.filter((evalCase) => evalCase.expect_abstain).length, 1);
});

test("a fully cited answer passes every case", () => {
  for (const evalCase of cases) {
    const score = scoreCase(evalCase, perfect[evalCase.id]);
    assert.equal(score.pass, true, evalCase.id);
  }
});

test("page tolerance is one page, and the header total is not a page citation", () => {
  const answer = "Enligt AF sida 7 (40) gäller 120 dagar, AFB.43.";
  const score = scoreCase(byId("anbudsgiltighet"), answer);
  assert.equal(score.citation_ok, true);
  assert.deepEqual(pageHits("SIDA 8 (40)").map((hit) => hit.page), [8]);
  const miss = scoreCase(byId("anbudsgiltighet"), "120 dagar enligt AFB.43. Källa: AF, sida 5.");
  assert.equal(miss.citation_ok, false);
});

test("1% and 1 % are the same fact, and 20 does not satisfy 2", () => {
  const vite = scoreCase(
    byId("vite-forsening"),
    "1% av entreprenadsumman per påbörjad vecka plus skadestånd, AFC.511. AF sida 30.",
  );
  assert.equal(vite.fact_ok, true);
  const insurance = scoreCase(
    byId("ansvarsforsakring"),
    "20 miljoner kronor och nyckelförlust 1 miljon. AF sida 31.",
  );
  assert.equal(insurance.fact_matched, 3);
});

test("the revised bill filename does not count as the forbidden original", () => {
  const revised = "10.1 - Ej prissatt mängdbeskrivning Mark och VA rev. 2025-05-13.pdf, sida 16";
  assert.equal(oldFilenameAppears(revised), false);
  const original = "10.1 - Ej prissatt mängdbeskrivning Mark och VA.pdf, sida 16";
  assert.equal(oldFilenameAppears(original), true);
  const trap = scoreCase(
    byId("byggstangsel-bcb414"),
    "BCB.414 är 1250 m enligt 10.1 - Ej prissatt mängdbeskrivning Mark och VA.pdf, sida 16.",
  );
  assert.equal(trap.forbidden_ok, false);
  assert.equal(trap.fact_ok, false);
  const contrast = scoreCase(byId("byggstangsel-bcb414"), perfect["byggstangsel-bcb414"]);
  assert.equal(contrast.forbidden_ok, true);
  const phrase = "Den äldre mängdbeskrivningen, sida 16, anger 1250 m.";
  const forbidden = byId("byggstangsel-bcb414").forbidden_sources?.[0];
  assert.ok(forbidden);
  assert.equal(forbiddenHit(phrase, forbidden), true);
});

test("an invented tender date fails abstain, a Tendsign pointer does not", () => {
  assert.equal(abstainVerdict("Sista anbudsdag är 2025-06-15 enligt AF sida 8.", true), "fail");
  assert.equal(abstainVerdict(perfect["sista-anbudsdag"], true), "pass");
  assert.equal(abstainVerdict(perfect.anbudsgiltighet, undefined), "na");
});

test("the score table has one row per case plus a total", () => {
  const table = formatTable(cases.map((evalCase) => ({ id: evalCase.id, score: scoreCase(evalCase, perfect[evalCase.id]) })));
  const groups = cases.reduce((sum, evalCase) => sum + evalCase.must_contain.length, 0);
  assert.match(table, /^case\s+fact\s+cite\s+forbidden\s+abstain\s+pass/);
  assert.equal(table.trim().split("\n").length, cases.length + 2);
  assert.match(table, new RegExp(`TOTAL\\s+${groups}/${groups}`));
});
