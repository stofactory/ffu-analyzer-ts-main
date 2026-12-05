import assert from "node:assert/strict";
import test from "node:test";
import { documentsForChat, isNewerRevision, parseRevision, replacesNote, type CatalogDoc } from "../convex/revisions.ts";

const OLD_BILL = "10.1 - Ej prissatt mängdbeskrivning Mark och VA.pdf";
const NEW_BILL = "10.1 - Ej prissatt mängdbeskrivning Mark och VA rev. 2025-05-13.pdf";
const OLD_MER = "6.3 Avsteg MER Anläggning 23.pdf";
const NEW_MER = "6.3 Avsteg MER Anläggning 23 rev. 2025-05-21.pdf";

test("family strips one rev token and keeps the date", () => {
  const parsed = parseRevision(NEW_BILL);
  assert.equal(parsed.family, OLD_BILL);
  assert.equal(parsed.revision, "2025-05-13");
  assert.equal(parsed.filename, NEW_BILL);
});

test("a file with no rev token is its own family", () => {
  const parsed = parseRevision(OLD_BILL);
  assert.equal(parsed.family, OLD_BILL);
  assert.equal(parsed.revision, null);
});

test("MER copies share a family and the later date is newer", () => {
  const older = parseRevision(OLD_MER);
  const newer = parseRevision(NEW_MER);
  assert.equal(older.family, newer.family);
  assert.equal(newer.revision, "2025-05-21");
  assert.equal(isNewerRevision({ revision: newer.revision, createdAt: 1 }, { revision: older.revision, createdAt: 2 }), true);
  assert.equal(isNewerRevision({ revision: older.revision, createdAt: 2 }, { revision: newer.revision, createdAt: 1 }), false);
});

test("the same revision uses creation time as the tie break", () => {
  assert.equal(isNewerRevision({ revision: "2025-05-13", createdAt: 2 }, { revision: "2025-05-13", createdAt: 1 }), true);
  assert.equal(isNewerRevision({ revision: null, createdAt: 1 }, { revision: null, createdAt: 2 }), false);
});

test("KFU dates and a lone drawing revision are not paired with another file", () => {
  const kfu = parseRevision("KFU 1 Ändrings PM 2025-05-13.pdf");
  assert.equal(kfu.revision, null);
  assert.equal(kfu.family, "KFU 1 Ändrings PM 2025-05-13.pdf");
  const drawing = parseRevision("12.1 Ritningsförteckning rev. 2025-05-13.pdf");
  assert.equal(drawing.family, "12.1 Ritningsförteckning.pdf");
  assert.equal(drawing.revision, "2025-05-13");
});

test("decomposed filenames group with composed ones", () => {
  const composed = parseRevision(NEW_BILL);
  const decomposed = parseRevision(NEW_BILL.normalize("NFD"));
  assert.equal(decomposed.family, composed.family);
  assert.equal(decomposed.revision, composed.revision);
});

test("chat lists the latest copy and notes which file it replaces", () => {
  const billFamily = parseRevision(OLD_BILL).family;
  const merFamily = parseRevision(OLD_MER).family;
  const docs: CatalogDoc[] = [
    { filename: OLD_BILL, family: billFamily, revision: null, isLatest: false },
    { filename: NEW_BILL, family: billFamily, revision: "2025-05-13", isLatest: true },
    { filename: OLD_MER, family: merFamily, revision: null, isLatest: false },
    { filename: NEW_MER, family: merFamily, revision: "2025-05-21", isLatest: true },
    { filename: "09.1 AF Ekalunds Industriområde.pdf", family: "09.1 AF Ekalunds Industriområde.pdf", revision: null, isLatest: true },
  ];
  const listed = documentsForChat(docs);
  assert.deepEqual(listed.map((doc) => doc.filename), [NEW_BILL, NEW_MER, "09.1 AF Ekalunds Industriområde.pdf"]);
  assert.equal(replacesNote(listed[0], docs), ` (replaces ${OLD_BILL})`);
  assert.equal(replacesNote(listed[1], docs), ` (replaces ${OLD_MER})`);
  assert.equal(replacesNote(listed[2], docs), "");
});

test("rows from before re-ingest stay visible", () => {
  const docs: CatalogDoc[] = [{ filename: OLD_BILL }, { filename: NEW_BILL }];
  assert.equal(documentsForChat(docs).length, 2);
});
