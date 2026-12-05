import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { isYellowArgb, sheetText, workbookPages, type SheetInput } from "../convex/xlsxSheet.ts";
import { readWorkbook } from "../convex/xlsxRead.ts";

const REV = "data/13.1 Anbudsformulär Ekalund Industriområde rev. 2025-05-13.xlsx";
const OLD = "data/13.1 Anbudsformulär Ekalund Industriområde.xlsx";
const BILL = "Handling 10.1 Mändförteckning M";

function sheet(name: string, rows: SheetInput["rows"]): SheetInput {
  return { name, rows };
}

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
          { text: "Bergs överyta, bergschaktdjup < 1,0m", yellow: true },
          { text: "m3", yellow: true },
          { text: "8650", yellow: true },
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
    sheet("5. Krav", [{ row: 24, cells: [{ text: "Anbudsgivaren intygar AFB.61", yellow: false }] }]),
    sheet("Handling 10.1 Mändförteckning M", [
      { row: 826, cells: [{ text: "Bergschakt", yellow: true }, { text: "m3", yellow: false }, { text: "8650", yellow: false }] },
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

test("a yellow note keeps the following byggstaket row on the same page", () => {
  const pages = workbookPages([
    sheet(BILL, [
      { row: 10, cells: [{ text: "Samtliga revideringar är markerade med gult", yellow: true }] },
      { row: 239, cells: [{ text: "BCB.414 | Skyddsinhägnad av arbetsområde", yellow: false }] },
      { row: 240, cells: [{ text: "Entreprenör skall själv bedöma nödvändig omfattning av inhägnaden", yellow: true }] },
      {
        row: 246,
        cells: [
          { text: "Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst", yellow: false },
          { text: "-", yellow: false },
        ],
      },
    ]),
  ]);
  const excerpt = pages.find((page) => page.includes("r240 [REV]"));
  assert.ok(excerpt);
  assert.match(excerpt, /r246 Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst/);
  assert.match(excerpt, /Blad: Handling 10\.1 Mändförteckning M/);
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

test("the unrevised workbook has no yellow rows on 10.1", { skip: !existsSync(OLD) }, async () => {
  const { sheets } = await load(OLD);
  const bill = sheets.find((item) => item.name === BILL);
  assert.ok(bill);
  const body = sheetText(bill);
  assert.equal(body.includes("[REV]"), false);
  assert.equal(body.includes("Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst | m | 1250 | 0"), true);
});
