# FFU Analyzer

You should already have received:
- the assignment brief by email
- your personal OpenAI API key
- a zipped FFU document set

Requirements: Node 24+.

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

4. Open `http://localhost:5173`, choose the FFU PDFs, click `Process FFU`, then start chatting.

The browser uploads the PDFs. A deployment does not need a `data/` folder at build time.

The backend is in [convex](convex), the frontend is [src/main.tsx](src/main.tsx).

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

Later retrieval work can re-run the same command. A model baseline needs `OPENAI_API_KEY` on the Convex deployment first. This ticket did not set it.
