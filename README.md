# FFU Analyzer

You should already have received:
- the assignment brief by email
- your personal OpenAI API key
- a zipped FFU document set

Requirements: Node 24+.

## What we built

An answer names a page of the current document, and the server checks the quote against text the tools actually returned.

The first version merged each PDF into one string, deleted the file, and sent that string to the model. Nothing in the answer could point at a page, and the two copies of 10.1 mängdbeskrivning were both visible. The work on main is there so a reviewer can see the source, the page, and the version.

**Pages.** `ffu.extract` stores one `pages` row per PDF page and keeps the original PDF. A fresh ingest of the 28 PDFs is 566 pages. That count is in the 5 December local run in [how-the-eval-works.md](how-the-eval-works.md). Filenames are normalized to NFC. The title block repeated on each page is stripped before the text is stored. A citation chip opens that file in the app at the cited page and highlights the quote.

**Versions.** 10.1 mängdbeskrivning and 6.3 MER avsteg each ship as two files. Ingest sets `family`, `revision`, and `isLatest`. Chat and search use the current revision. The older file appears only in a replaces note. The byggstängsel difference between those two bills is in the gold-label table in [how-the-eval-works.md](how-the-eval-works.md).

**Sources.** `search_pages` returns at most 8 hits from current pages, tagged `[file s. N]`. `read_pages` reads at most 5 pages of one document. The last model call returns `{ answer, citations }` with a verbatim quote of at most 25 words. `verify` in [convex/citations.ts](convex/citations.ts) marks each quote verified, repaired, superseded, or rejected. `npm test` runs that matrix.

The live backend `decisive-chickadee-919` is still the old merged-text deployment. The first recorded run is that deployment. Later runs are local. Both are in [how-the-eval-works.md](how-the-eval-works.md). Pushing and re-ingesting the live deployment is a separate step, described at the end.

## Getting Started

1. Install dependencies:

```bash
npm install
```

2. Start the backend ([Convex](https://docs.convex.dev)) and leave it running. The first run asks whether to log in or to run locally without an account; either works.

```bash
npx convex dev
```

3. In a second terminal, give the backend your API key and start the frontend:

```bash
npx convex env set OPENAI_API_KEY your-key-here
npm run dev
```

4. Open `http://localhost:5173`, choose the FFU PDFs and the xlsx workbooks, click `Process FFU`, then start chatting.

The browser uploads those files. A deployment does not need a `data/` folder at build time.

The backend is in [convex](convex), the frontend is [src/main.tsx](src/main.tsx).

## Page search

Chat no longer sends a whole PDF to the model. `search_pages` queries a Convex search index on `pages.searchText`, limited to the current revision (`isLatest`), and returns the top 8 hits tagged `[file s. N]`. `read_pages` then reads at most 5 pages of one document. Each chat round logs `usage.prompt_tokens`.

Convex splits on punctuation and does not stem, so ingest builds `searchText` first. Swedish stopwords are removed, a light stemmer folds inflections (`vecka`/`veckor`, `påbörjad`/`påbörjade`), and AMA codes are stored as hierarchical tokens (`DCB.212` becomes `dcb212 dcb21 dcb2`).

A full AF is about 28k prompt tokens and a mängdbeskrivning about 45k, because the old tool appended the whole file. Page search keeps the prompt to the hits that answer the question, and the citation names a page.

Measured on 2026-12-05 against a local Convex backend after ingesting the 28 PDFs in `data/` (566 pages, 26 current revisions). One `ffu.chat` call asked "Vilket vite gäller vid försening av entreprenaden i sin helhet?" The action log showed `prompt_tokens round=1 count=835` and `prompt_tokens round=2 count=6859` (two OpenAI completion calls). The answer was "1 % av entreprenadsumman för varje påbörjad vecka" and cited `[09.1 AF Ekalunds Industriområde.pdf s. 30]`. `pdftotext -f 30 -l 30` on that file shows AFC.511 with that rule, and the printed header is SIDA 30 (40).

`pages.searchText` and `pages.isLatest` are optional, so rows already in a deployment still validate. Search returns nothing for those rows until the pages are ingested again.

### Next

Embeddings over the same pages, so a question can match a passage without sharing a stem. Keep the code tokens, so an AMA code still hits exactly.

## Verified citations

The last model call returns JSON `{ answer, citations }`. `answer` contains `[n]` markers. Each citation is a verbatim quote of at most 25 words, plus the `documentId` and page the model claims. `verify` in [convex/citations.ts](convex/citations.ts) checks that quote against pages the tools actually returned.

Normalization is NFKC, dash folding, line-end hyphenation, and collapsed whitespace. An exact quote on the cited page is `verified` when the hit starts and ends on a non-letter, non-digit boundary. A comma or dot followed by a digit is part of the number, so a quote that starts or ends inside a longer number is rejected. The same document on another page is `repaired_page`. Another document is `repaired_doc`. A newer revision in the family is `superseded`. Anything else, including a quote that changes one number, is `rejected`. A near-match is allowed only when every number in the quote appears on the page. Matching uses the document id.

In the chat, `[n]` is a chip. It opens that file in the app at the cited page and highlights the quote. Repaired and superseded chips show a badge. A rejected chip is not a link. `npm test` runs the Vitest matrix over short excerpts taken from the sample PDFs.

## Workbooks

Process FFU also accepts `.xlsx`. `extract` branches on the extension. PDFs still go through `unpdf`. Workbooks go through exceljs, which is what exposes `cell.fill.fgColor.argb`. The revised anbudsformulär marks changes with yellow `FFFFFF00`. A zip-and-XML walk would have to rebuild shared strings and style indexes to see that color. Theme fills (the grey input cells) are not treated as revisions.

Each uploaded workbook is one document, same as a PDF, so a package of 28 PDFs and 3 workbooks is 31 documents. Sheets are not concatenated. A page starts with `Blad: <sheet>` and a row is `r826 [REV] beskrivning | m3 | 8650`. `[REV]` means a cell on that row has yellow `FFFF00`. The 10.1 sheet is split into pages under 11,000 characters so a search hit is not clipped at 12,000. A yellow row keeps the code line above it. After the files are stored, the newer workbook is compared with the older workbook in the same family. Rows match on code, or on description under that code, not on the Excel row number. When enhet or mängd changed, the revised row ends with `tidigare` and the previous value. A row is `[REV]` only when a cell is yellow. The same row also stays on the full-sheet page, so search can return it twice.

Measured on the revised `13.1` workbook with exceljs: sheet `Handling 10.1 Mändförteckning M` is 130,223 characters before that comparison and has 31 `[REV]` rows. That count is the joined row lines after merged cells are written once and whitespace is collapsed. Checked against those rows: `r826` is bergschakt `8650 m3`, `r425` is `5000 st` for BFD.13 and `r428` names that code Stubbrytning. `r246 Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst` is not yellow. The unrevised workbook has that description at `r247` with `1250 m`, so the revised row reads `tidigare 1250 m`. Sheet `5. Krav` keeps the pass/fail texts (including AFB.61). After merge dedup, 17 lines on that sheet are longer than 100 characters. A separate count of 48 long cells was not reproduced; no nonempty cell was dropped.

Shipping this needs a re-ingest. The schema is unchanged. Rows already stored stay valid and simply have no workbook text until Process FFU runs again.

## Evaluation

`npm run eval` scores thirteen questions with the same chat as **Send**. How a row passes, and the recorded runs, are in [how-the-eval-works.md](how-the-eval-works.md).

The latest local run, on 6 December 2026, passed 10 of 13 cases.

The repository is public, so there is no collaborator invite.

## Live deployment

The frontend on Vercel follows `main`. The Convex deployment `decisive-chickadee-919` has not been updated with this code, so that URL still behaves like the first recorded run in [how-the-eval-works.md](how-the-eval-works.md). Updating it takes a production deploy key: from an up-to-date `main` checkout, run `npx convex dev --once`, then re-ingest so `documents.list` returns 28 PDFs. If chat still reports a missing API key, set `OPENAI_API_KEY` in the Convex dashboard for that deployment.
