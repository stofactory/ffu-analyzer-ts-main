# FFU Analyzer

You should already have received:
- the assignment brief by email
- your personal OpenAI API key
- a zipped FFU document set

Requirements: Node 24+.

## What we built

An answer names a page of the current document, and the server checks the quote against text the tools actually returned.

The first version merged each PDF into one string, deleted the file, and sent that string to the model. Nothing in the answer could point at a page, and the two copies of 10.1 mängdbeskrivning were both visible. The work on main is there so a reviewer can see the source, the page, and the version.

**Pages.** `ffu.extract` stores one `pages` row per PDF page and keeps the original PDF. A fresh ingest of the sample is 566 pages across 28 PDFs (measured below, in the after run). Filenames are normalized to NFC. The title block repeated on each page is stripped before the text is stored. A citation chip opens the stored PDF at `#page=N`.

**Versions.** 10.1 mängdbeskrivning and 6.3 MER avsteg each ship as two files. Ingest sets `family`, `revision`, and `isLatest`. Chat and search use the current revision. The older file appears only in a replaces note. The byggstängsel difference between those two bills is in the gold table below.

**Sources.** `search_pages` returns at most 8 hits from current pages, tagged `[file s. N]`. `read_pages` reads at most 5 pages of one document. The last model call returns `{ answer, citations }` with a verbatim quote of at most 25 words. `verify` in [convex/citations.ts](convex/citations.ts) marks each quote verified, repaired, superseded, or rejected. `npm test` runs that matrix.

The live backend `decisive-chickadee-919` is still the old merged-text deployment. The before table is that deployment. The after table is a local backend. Pushing and re-ingesting the live deployment is a separate step, described at the end.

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

In the chat, `[n]` is a chip. It opens the stored PDF at `#page=N`. Repaired and superseded chips show a badge. `npm test` runs the Vitest matrix over short excerpts taken from the sample PDFs.

## Workbooks

Process FFU also accepts `.xlsx`. `extract` branches on the extension. PDFs still go through `unpdf`. Workbooks go through exceljs, which is what exposes `cell.fill.fgColor.argb`. The revised anbudsformulär marks changes with yellow `FFFFFF00`. A zip-and-XML walk would have to rebuild shared strings and style indexes to see that color. Theme fills (the grey input cells) are not treated as revisions.

Each uploaded workbook is one document, same as a PDF, so a package of 28 PDFs and 3 workbooks is 31 documents. Sheets are not concatenated. A page starts with `Blad: <sheet>` and a row is `r826 [REV] beskrivning | m3 | 8650`. `[REV]` means a cell on that row has yellow `FFFF00`. The 10.1 sheet is split into pages under 11,000 characters so a search hit is not clipped at 12,000. A yellow row keeps the code line above it. After the files are stored, the newer workbook is compared with the older workbook in the same family. Rows match on code, or on description under that code, not on the Excel row number. When enhet or mängd changed, the revised row ends with `tidigare` and the previous value. A row is `[REV]` only when a cell is yellow. The same row also stays on the full-sheet page, so search can return it twice.

Measured on the revised `13.1` workbook with exceljs: sheet `Handling 10.1 Mändförteckning M` is 130,223 characters before that comparison and has 31 `[REV]` rows. That count is the joined row lines after merged cells are written once and whitespace is collapsed. Checked against those rows: `r826` is bergschakt `8650 m3`, `r425` is `5000 st` for BFD.13 and `r428` names that code Stubbrytning. `r246 Byggstaket - BYGGSTÄNGSEL BASIC Söder och syd öst` is not yellow. The unrevised workbook has that description at `r247` with `1250 m`, so the revised row reads `tidigare 1250 m`. Sheet `5. Krav` keeps the pass/fail texts (including AFB.61). After merge dedup, 17 lines on that sheet are longer than 100 characters. A separate count of 48 long cells was not reproduced; no nonempty cell was dropped.

Shipping this needs a re-ingest. The schema is unchanged. Rows already stored stay valid and simply have no workbook text until Process FFU runs again.

## Evaluation

`npm run eval` scores the questions in [eval/cases.json](eval/cases.json). It calls `api.ffu.chat`, the same action the Send button uses, through `ConvexHttpClient`, with an empty history. Each question is sent with the suffix `Svara kort. Ange källa med fil och sida.` so a citation can be scored. `--judge` stays off unless that flag is passed. The flag would call `gpt-5.4` once per case, and the script exits before any chat call if `OPENAI_API_KEY` is missing. There is no new runtime dependency. `CONVEX_URL` overrides the deployment. The default is the live backend below.

Scoring is in [scripts/score.ts](scripts/score.ts). Text is lowercased, diacritics are stripped, and punctuation becomes spaces. A `must_contain` group hits when one synonym matches on letter and number boundaries, so `1%` and `1 %` match and `20` does not satisfy `2`. A citation hits when the answer names the file and a page within ±1 of a gold page. With one gold file, a page anywhere in the answer counts. With two, the page has to sit near that file name. The unrevised mängdbeskrivning is a forbidden source on the byggstängsel case. Its filename is a prefix of the revised filename, and that prefix alone does not count. The abstain case passes only when the answer does not give a calendar date for sista anbudsdag and either says the date is missing or points at Tendsign.

### Baseline

Measured on 2026-12-05 in one run, judge off, against `https://decisive-chickadee-919.eu-west-1.convex.cloud`. `documents.list` returned 28 documents. The run made 13 `ffu.chat` actions and 0 judge calls. Every action returned the OpenAI SDK error `Missing credentials...` (107–1529 ms). In the installed `openai` package that error is thrown in the `OpenAI` constructor, before `chat.completions.create`, when no API key is set. OpenAI completion calls in this run: 0. No deploy, no ingest, and no `documents.clear`. The deployment has no key visible to `ffu.chat`. This table is that live behavior, not a model score.

```
case                 fact  cite  forbidden  abstain  pass
anbudsgiltighet      0/3   0/1   ok         na       fail
vite-forsening       0/5   0/1   ok         na       fail
garantitid           0/5   0/1   ok         na       fail
byggstangsel-bcb414  0/2   0/2   ok         na       fail
sista-anbudsdag      0/2   0/1   ok         fail     fail
entreprenadform      0/2   0/1   ok         na       fail
upphandlingsform     0/1   0/1   ok         na       fail
oppet-forfarande     0/2   0/1   ok         na       fail
undantagna-arbeten   0/2   0/1   ok         na       fail
forskott             0/2   0/1   ok         na       fail
indexreglering       0/4   0/1   ok         na       fail
ansvarsforsakring    0/4   0/1   ok         na       fail
igangsattning        0/2   0/1   ok         na       fail
TOTAL                0/36  0/14  ok         0/1      0/13
```

### After

Measured on 2026-12-05 in one run, judge off, against a local anonymous Convex backend at `http://127.0.0.1:3210`. `npx convex dev` was started with `CONVEX_AGENT_MODE=anonymous`. The 28 PDFs in `data/` were uploaded with `documents.generateUploadUrl` and `ffu.extract`, the same functions the Process FFU button calls. `documents.list` then returned 28 documents, 566 pages, and 26 current revisions. `npm run eval` made 13 `ffu.chat` actions and 0 judge calls. The dev log showed 40 `prompt_tokens` lines during that run, one per `chat.completions.create`: 12 cases logged round 1, round 2, and a final JSON call; anbudsgiltighet also logged round 3. OpenAI completion calls: 40. This run did not call `decisive-chickadee-919`.

A row passes only when every fact group, every gold citation, the forbidden-source check, and the abstain check succeed (`scripts/score.ts`). This run matched 25 of 36 fact groups and 2 of 14 citations, so the combined pass is 0/13.

```
case                 fact   cite  forbidden  abstain  pass
anbudsgiltighet      2/3    0/1   ok         na       fail
vite-forsening       3/5    1/1   ok         na       fail
garantitid           3/5    0/1   ok         na       fail
byggstangsel-bcb414  2/2    0/2   ok         na       fail
sista-anbudsdag      1/2    1/1   ok         pass     fail
entreprenadform      2/2    0/1   ok         na       fail
upphandlingsform     1/1    0/1   ok         na       fail
oppet-forfarande     1/2    0/1   ok         na       fail
undantagna-arbeten   2/2    0/1   ok         na       fail
forskott             1/2    0/1   ok         na       fail
indexreglering       2/4    0/1   ok         na       fail
ansvarsforsakring    4/4    0/1   ok         na       fail
igangsattning        1/2    0/1   ok         na       fail
TOTAL                25/36  2/14  ok         1/1      0/13
```

### 6 December

Measured on 2026-12-06 in one run, judge off, against a local anonymous Convex backend at `http://127.0.0.1:3210`. Process FFU had loaded the package in the browser. `documents.list` returned 31 documents. `npm run eval` made 13 `ffu.chat` actions and 0 judge calls. This run did not call `decisive-chickadee-919`. The replies are in `eval/results/2026-12-06T11-42-04-356Z.json`, which is gitignored.

This run matched 34 of 36 fact groups and 12 of 14 citations, so 10 of 13 cases passed. Three rows still fail. `vite-forsening` names page 30 and leaves out skadestånd. `byggstangsel-bcb414` has both facts and the revised bill, and leaves out `KFU 1` page 1. `entreprenadform` says utförandeentreprenad on page 16 and leaves out AB 04. The gold page for that case is 4.

```
case                 fact   cite  forbidden  abstain  pass
anbudsgiltighet      3/3    1/1   ok         na       pass
vite-forsening       4/5    1/1   ok         na       fail
garantitid           5/5    1/1   ok         na       pass
byggstangsel-bcb414  2/2    1/2   ok         na       fail
sista-anbudsdag      2/2    1/1   ok         pass     pass
entreprenadform      1/2    0/1   ok         na       fail
upphandlingsform     1/1    1/1   ok         na       pass
oppet-forfarande     2/2    1/1   ok         na       pass
undantagna-arbeten   2/2    1/1   ok         na       pass
forskott             2/2    1/1   ok         na       pass
indexreglering       4/4    1/1   ok         na       pass
ansvarsforsakring    4/4    1/1   ok         na       pass
igangsattning        2/2    1/1   ok         na       pass
TOTAL                34/36  12/14 ok         1/1      10/13
```

The raw answers are written to `eval/results/<timestamp>.json`, which is gitignored.

### Where the gold labels were checked

Pages are 1-based PDF indexes. Each one was read with `pdftotext -f N -l N`, and the printed `SIDA` header matched that index. Nothing below is unchecked.

| Case | Checked against |
| --- | --- |
| anbudsgiltighet | `09.1 AF`, page 8, AFB.43: 120 dagar från sista anbudsdag |
| vite-forsening | `09.1 AF`, page 30, AFC.511: 1 % av entreprenadsumman per påbörjad vecka, plus skadestånd |
| garantitid | `09.1 AF`, page 29, AFC.471: fem års garantitid; AFC.45: slutbesiktning senast 2027-05-21 |
| byggstangsel-bcb414 | Revised `10.1` (rev. 2025-05-13, beteckning A), pages 15–16: BCB.414 mängd is a dash. The unrevised `10.1`, page 16: 1250 m. `KFU 1`, page 1: 10.1 changed 2025-05-13 and struck codes are out |
| sista-anbudsdag | `09.1 AF`, page 8, AFB.42: the date is the one in Tendsign. No tender deadline date in any of the 28 PDFs |
| entreprenadform | `09.1 AF`, page 4, AFA.4: utförandeentreprenad enligt AB 04 |
| upphandlingsform | `09.1 AF`, page 4, AFA.3: generalentreprenad |
| oppet-forfarande | `09.1 AF`, page 6, AFB.1: öppet förfarande |
| undantagna-arbeten | `09.1 AF`, page 16, AFC.114: beläggningsarbete, slitlager |
| forskott | `09.1 AF`, page 33, AFC.623: förskott medges ej |
| indexreglering | `09.1 AF`, page 33, AFC.614: fasta priser i tolv månader, then Entreprenadindex grupplittera 300 Ledningsentreprenader |
| ansvarsforsakring | `09.1 AF`, page 31, AFC.54: 20 miljoner, 2 miljoner, 1 miljon vid nyckelförlust |
| igangsattning | `09.1 AF`, page 29, AFC.42: senast 2025-08 |

The same command produced the local tables above. It needs `OPENAI_API_KEY` on the Convex deployment it calls. The live deployment still has no key visible to `ffu.chat`.

## What I would do next

- A bid/no-bid risk report. Two conflicts were checked with `pdftotext -layout -f N -l N` on 2026-12-05. The printed `SIDA` header matched the PDF page index. On `10.1` rev. 2025-05-13, page 22 continues BFB.1 with "I konto ingår mängd och ersättning för BFD.12", and page 23 is BFD.12 stubbrytning: the text says "Mängd och ersättning ingår i konto BFB.1" while the mängd column on that row is 5000 st. The bill is ej prissatt, so the à-pris cell is empty. In `09.1 AF`, page 7 lists "10.1 Ej prissatt mängdförteckning Mark och VA, daterad 2025-02-13". That revised bill's title block still prints DATUM 2025-02-13 and ÄNDRINGSDATUM 2025-05-13. The 10.1 copy with no revision in the filename prints DATUM 2025-02-13 and no ändringsdatum on page 1.
- Typed extraction of AF facts, so dates, viten, and amounts are records instead of only chat prose.
- Streaming answers, and traces for each tool round.
- Embeddings over the same pages, for compounds and paraphrases the stemmer misses. Keep the AMA code tokens. See Page search.
- Struck-text detection on the revised mängdbeskrivning. The revision filter does not read strike-through.

The repository is public, so there is no collaborator invite.

## Live deployment

The frontend on Vercel follows `main`. The Convex deployment `decisive-chickadee-919` has not been updated with this code, so the before table is still what that URL does. Updating it takes a production deploy key: from an up-to-date `main` checkout, run `npx convex dev --once`, then re-ingest so `documents.list` returns 28 PDFs. If chat still reports a missing API key, set `OPENAI_API_KEY` in the Convex dashboard for that deployment.
