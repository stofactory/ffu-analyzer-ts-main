# How the eval works

`npm run eval` asks the chat thirteen fixed questions and checks the words in each reply. The questions are in `eval/cases.json`. The same command the Send button uses answers them. The terminal prints a table, and the full replies are saved in `eval/results/`.

The command calls the backend named by `CONVEX_URL`. With that variable unset, it calls the old live deployment. `--judge` stays off unless you pass that flag. The flag calls `gpt-5.4` once more per case, and it stops before any chat call when `OPENAI_API_KEY` is missing.

## One question goes out

Each question is sent alone, with an empty chat history. The script adds one line asking for a short answer that names the file and the page.

```mermaid
flowchart LR
  Q[One question] --> Chat[The chat]
  Chat --> A[The answer text]
```

The check reads that answer text. The source buttons in the app are not part of the score.

## The answer is checked three ways

```mermaid
flowchart LR
  A[The answer text] --> F[Every required fact]
  A --> C[The file and the page]
  A --> X[Leave the old file alone]
```

A required fact is a short list of phrases that mean the same thing. `120` counts for the bid validity. `1 %` and `1%` count as the same fact. `20` does not count as `2`. The reply needs every fact on that question's list.

A source counts when the reply names the file and a page within 1 of the expected page. `sida 30` and `s. 30` both count. For a question with one source, any page number in the reply counts once the file is named. The fence question has two sources, so each page has to sit next to its own file name.

One question must not cite the older bill of quantities. One question must not invent a calendar date for the tender deadline. That reply should say the date is the one in Tendsign.

## A row passes only when every check succeeds

```mermaid
flowchart TD
  F[Every required fact] --> P{All true?}
  C[Every file and page] --> P
  X[Old file left alone] --> P
  B[No invented deadline] --> P
  P -->|yes| Pass[The row passes]
  P -->|any miss| Fail[The row fails]
```

Four facts out of five still fail the row. The totals at the bottom add different things. The fact column adds facts across all thirteen replies. The source column adds file-and-page mentions. The pass column counts finished rows.

## Recorded runs

Three runs are written down here. The raw replies are in `eval/results/`, which is gitignored, so these tables are the record in the repo. Judge was off for every run. Each run made 13 `ffu.chat` calls and no judge calls.

### 6 December 2026, local

This is the latest run. It passed 10 of 13 cases.

- Backend: local anonymous Convex at `http://127.0.0.1:3210`.
- Package: loaded with **Process FFU** in the browser. `documents.list` returned 31 documents.
- It did not call `decisive-chickadee-919`.
- Replies, if you have them locally: `eval/results/2026-12-06T11-42-04-356Z.json`.

34 of 36 fact groups matched, and 12 of 14 citations. Three rows still fail.

- `vite-forsening` names page 30 and leaves out skadestånd.
- `byggstangsel-bcb414` has both facts and the revised bill, and leaves out `KFU 1` page 1.
- `entreprenadform` says utförandeentreprenad on page 16 and leaves out AB 04. The gold page is 4.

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

### 5 December 2026, local

- Backend: local anonymous Convex at `http://127.0.0.1:3210`. `npx convex dev` was started with `CONVEX_AGENT_MODE=anonymous`.
- Package: the 28 PDFs in `data/`, uploaded with `documents.generateUploadUrl` and `ffu.extract`. `documents.list` then returned 28 documents, 566 pages, and 26 current revisions.
- The dev log showed 40 `prompt_tokens` lines, one per `chat.completions.create`. Twelve cases logged round 1, round 2, and a final JSON call. `anbudsgiltighet` also logged round 3. OpenAI completion calls: 40.
- It did not call `decisive-chickadee-919`.

25 of 36 fact groups matched, and 2 of 14 citations, so no case passed.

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

### 5 December 2026, live deployment

This table is the live deployment with no API key. It is not a model score.

- Backend: `https://decisive-chickadee-919.eu-west-1.convex.cloud`.
- `documents.list` returned 28 documents.
- Every action returned the OpenAI SDK error `Missing credentials...`, in 107 to 1529 ms. That error is thrown in the `OpenAI` constructor, before `chat.completions.create`, when no API key is set.
- OpenAI completion calls: 0. No deploy, no ingest, and no `documents.clear`.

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

The same command produced the local tables. It needs `OPENAI_API_KEY` on the Convex deployment it calls. The live deployment still has no key visible to `ffu.chat`.

## Where the gold labels were checked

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
