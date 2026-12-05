import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isYellowArgb, sheetText, withPreviousQuantities, workbookPages, type SheetCell, type SheetInput } from "../convex/xlsxSheet.ts";
import { readWorkbook } from "../convex/xlsxRead.ts";

const REV = "data/13.1 Anbudsformulär Ekalund Industriområde rev. 2025-05-13.xlsx";
const OLD = "data/13.1 Anbudsformulär Ekalund Industriområde.xlsx";
const BILL = "Handling 10.1 Mändförteckning M";

function sheet(name: string, rows: SheetInput["rows"]): SheetInput {
  return { name, rows };
}

function cell(column: string, text: string, yellow = false): SheetCell {
  return { column, text, yellow };
}

const HEADER = {
  row: 9,
  cells: [cell("A", "KOD"), cell("C", "TEXT"), cell("D", "ENHET"), cell("E", "MÄNGD")],
};

test("yellow argb is FFFF00 and a green price cell is not", () => {
  assert.equal(isYellowArgb("FFFFFF00"), true);
  assert.equal(isYellowArgb("FFFF00"), true);
  assert.equal(isYellowArgb("FF92D050"), false);
  assert.equal(isYellowArgb(undefined), false);
});

test("a yellow quantity row is rN [REV] text | unit | quantity", () => {
  const pages = workbookPages([
    sheet("Handling 10.1 Mändförteckning M", [
      {
        row: 826,
        cells: [
          cell("C", "Bergs överyta, bergschaktdjup < 1,0m", true),
          cell("D", "m3", true),
          cell("E", "8650", true),
        ],
      },
    ]),
  ]);
  assert.equal(pages.length, 2);
  assert.match(pages[0], /^Blad: Handling 10\.1 Mändförteckning M/);
  assert.match(pages[0], /r826 \[REV\] Bergs överyta, bergschaktdjup < 1,0m \| m3 \| 8650/);
  assert.equal(pages[0].includes("Blad: "), pages[0].startsWith("Blad: "));
});

test("sheets stay on separate pages", () => {
  const pages = workbookPages([
    sheet("5. Krav", [{ row: 24, cells: [cell("C", "Anbudsgivaren intygar AFB.61")] }]),
    sheet("Handling 10.1 Mändförteckning M", [
      { row: 826, cells: [cell("C", "Bergschakt", true), cell("D", "m3"), cell("E", "8650")] },
    ]),
  ]);
  for (const page of pages) {
    const names = [...page.matchAll(/^Blad: (.+)$/gm)].map((match) => match[1]);
    assert.equal(names.length, 1);
  }
  const krav = pages.find((page) => page.startsWith("Blad: 5. Krav"));
  assert.ok(krav);
  assert.equal(krav.includes("r826"), false);
  assert.equal(krav.includes("[REV]"), false);
});

test("a yellow row does not pull the following rows", () => {
  const pages = workbookPages([
    sheet(BILL, [
      { row: 240, cells: [cell("C", "Entreprenör skall själv bedöma nödvändig omfattning av inhägnaden", true)] },
      { row: 246, cells: [cell("C", "Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst"), cell("D", "-"), cell("E", "-")] },
    ]),
  ]);
  const excerpt = pages[0];
  assert.match(excerpt, /r240 \[REV\]/);
  assert.equal(excerpt.includes("r246"), false);
  assert.equal(excerpt.includes("[REV] Byggstaket"), false);
});

test("a blanked mängd keeps the previous value and is not marked [REV]", () => {
  const description = "Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst";
  const revised = sheet(BILL, [
    HEADER,
    { row: 239, cells: [cell("A", "BCB.414"), cell("C", "Skyddsinhägnad av arbetsområde")] },
    { row: 246, cells: [cell("C", description), cell("D", "-"), cell("E", "-"), cell("F", "-"), cell("G", "0")] },
  ]);
  const older = sheet(BILL, [
    HEADER,
    { row: 239, cells: [cell("A", "BCB.414"), cell("C", "Skyddsinhägnad av arbetsområde")] },
    { row: 247, cells: [cell("C", description), cell("D", "m"), cell("E", "1250"), cell("F", "0")] },
  ]);
  const line = sheetText(withPreviousQuantities(revised, older)).split("\n").find((item) => item.startsWith("r246"));
  assert.equal(line, `r246 ${description} | - | - | - | 0 | tidigare 1250 m`);
  const excerpt = workbookPages([revised], [older])[0];
  assert.match(excerpt, /r246 Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst \| - \| - \| - \| 0 \| tidigare 1250 m/);
  assert.equal(excerpt.includes("r246 [REV]"), false);
  assert.match(excerpt, /Blad: Handling 10\.1 Mändförteckning M/);
});

test("the same description under two codes keeps each previous mängd", () => {
  const revised = sheet(BILL, [
    HEADER,
    { row: 10, cells: [cell("A", "CEB.11"), cell("C", "Schakt")] },
    { row: 11, cells: [cell("C", "Fall A"), cell("D", "m3"), cell("E", "18924")] },
    { row: 20, cells: [cell("A", "CEC.31"), cell("C", "Fyll")] },
    { row: 21, cells: [cell("C", "Fall A"), cell("D", "m3"), cell("E", "24900")] },
  ]);
  const older = sheet(BILL, [
    HEADER,
    { row: 10, cells: [cell("A", "CEB.11"), cell("C", "Schakt")] },
    { row: 12, cells: [cell("C", "Fall A"), cell("D", "m3"), cell("E", "8224")] },
    { row: 30, cells: [cell("A", "CEC.31"), cell("C", "Fyll")] },
    { row: 31, cells: [cell("C", "Fall A"), cell("D", "m3"), cell("E", "21000")] },
  ]);
  const body = sheetText(withPreviousQuantities(revised, older));
  assert.match(body, /r11 Fall A \| m3 \| 18924 \| tidigare 8224 m3/);
  assert.match(body, /r21 Fall A \| m3 \| 24900 \| tidigare 21000 m3/);
  assert.equal(body.includes("[REV]"), false);
});

async function load(path: string) {
  const bytes = new Uint8Array(await readFile(path));
  const sheets = await readWorkbook(bytes);
  return { sheets, pages: workbookPages(sheets) };
}

test("the rev workbook marks 31 yellow rows and the changed quantities", { skip: !existsSync(REV) }, async () => {
  const { sheets, pages } = await load(REV);
  const bill = sheets.find((item) => item.name === BILL);
  assert.ok(bill);
  const body = sheetText(bill);
  const revLines = body.split("\n").filter((line) => /^r\d+ \[REV\] /.test(line));
  assert.equal(revLines.length, 31);

  const berg = "r826 [REV] Bergs överyta, bergschaktdjup < 1,0m | m3 | 8650 | 0";
  const stub = "r425 [REV] I konto ingår mängd och ersättning för BFD.13 | st | 5000 | 0";
  const stubName = "r428 [REV] BFD.13 | Stubbrytning inom område för sammansatt markyta och vegetationsyta";
  const staket = "r246 Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst | - | - | - | 0";
  const note = "r240 [REV] Entreprenör skall själv bedöma nödvändig omfattning av inhägnaden";
  for (const line of [berg, stub, stubName, staket]) assert.ok(body.includes(line), line);

  const bergPage = pages.find((page) => page.includes(berg) && page.includes("Bergschakt") && page.toLowerCase().includes("revidering"));
  const stubPage = pages.find((page) => page.includes(stub) && page.includes(stubName));
  const staketPage = pages.find((page) => page.includes(staket) && page.includes(note));
  assert.ok(bergPage, "bergschakt citation page");
  assert.ok(stubPage, "stubbrytning citation page");
  assert.ok(staketPage, "byggstaket citation page");
  for (const page of [bergPage, stubPage, staketPage]) {
    assert.ok(page.startsWith(`Blad: ${BILL}`));
    assert.ok(page.length <= 12000, String(page.length));
  }

  console.log(`measured 10.1 sheet chars ${body.length}`);
  assert.ok(body.length > 100000 && body.length < 160000);

  const kravSheet = sheets.find((item) => item.name === "5. Krav");
  assert.ok(kravSheet);
  const krav = sheetText(kravSheet);
  assert.ok(krav.includes("AFB.61"));
  assert.equal(krav.includes("r826"), false);
  const instruction = "Instruktioner: Nedan kan du som leverantör";
  assert.equal(krav.split(instruction).length - 1, 1);
  const longLines = krav.split("\n").filter((line) => line.length > 100);
  console.log(`measured 5. Krav lines over 100 chars ${longLines.length}`);
  assert.ok(longLines.length >= 10);
});

test("the revised bill quotes the previous byggstaket mängd on r246", { skip: !existsSync(REV) || !existsSync(OLD) }, async () => {
  const revised = await readWorkbook(new Uint8Array(await readFile(REV)));
  const older = await readWorkbook(new Uint8Array(await readFile(OLD)));
  const pages = workbookPages(revised, older);
  const line = "r246 Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst | - | - | - | 0 | tidigare 1250 m";
  const page = pages.find((item) => item.includes(line));
  assert.ok(page, "byggstaket previous mängd");
  assert.equal(page.includes("r246 [REV]"), false);
  assert.ok(page.startsWith(`Blad: ${BILL}`));
  assert.ok(page.toLowerCase().includes("revidering"));
  assert.ok(page.length <= 12000, String(page.length));
  const berg = pages.find((item) => item.includes("r826 [REV] Bergs överyta, bergschaktdjup < 1,0m | m3 | 8650 | 0"));
  const stub = pages.find((item) => item.includes("r425 [REV] I konto ingår mängd och ersättning för BFD.13 | st | 5000 | 0"));
  assert.ok(berg);
  assert.ok(stub);
  assert.ok(berg.startsWith(`Blad: ${BILL}`));
  assert.ok(stub.startsWith(`Blad: ${BILL}`));
});

test("the unrevised workbook has no yellow rows on 10.1", { skip: !existsSync(OLD) }, async () => {
  const { sheets } = await load(OLD);
  const bill = sheets.find((item) => item.name === BILL);
  assert.ok(bill);
  const body = sheetText(bill);
  assert.equal(body.includes("[REV]"), false);
  assert.equal(body.includes("Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst | m | 1250 | 0"), true);
});
