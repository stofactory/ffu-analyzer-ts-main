# How this app works

The FFU Analyzer is a one-screen chat over a Swedish tender package. The browser uploads every PDF in `data/`, a Convex action extracts text with `unpdf`, and a second action lets `gpt-5.4` read those texts through a tool. There is no retrieval, no auth, no test suite, and no second page.

The git history does not explain the design. There is one commit, `f427664`, by lsanz at 2026-12-05 10:05 +0100. It has no parent. The subject says the commit initializes the project. The public repo `stofactory/ffu-analyzer-ts-main` was created the same morning, holds that single commit, and has no pull requests and no issues. The schema comment explains the 1 MiB cap. It does not mention retrieval. `assignment.md` is the text that tells you to replace full-file reads. What follows is from the source, from that brief, and from measurements called out as measurements. Inferences are marked.

## Key concepts

**FFU.** Förfrågningsunderlag, the tender package a Swedish contractor prices. This checkout's package is civil works for Ekalunds industriområde, Ljungby kommun. Mark, VA, and belysning.

**AF.** Administrativa föreskrifter. Here that is `09.1 AF Ekalunds Industriområde.pdf`, 40 pages.

**Mängdbeskrivning.** The unpriced bill of quantities. Two copies are on disk, 127 pages each. One filename contains `rev. 2025-05-13`.

**MER avsteg.** Deviations from MER Anläggning 23, the measurement and payment rules. Two copies, one revised `2025-05-21`.

**KFU.** The filenames say Ändrings PM. Two one-page change memos, 13 May 2025 and 21 May 2025.

**Document row.** A Convex `documents` row holds a filename and a storage id. The extracted text is a blob in file storage, not a field on the row.

**Page.** The app does not store pages. `extract` calls `unpdf` with `mergePages: true`, so the blob is one string.

## How a run works

You need Node 24, from `README.md`. There is no `vite.config`. Vite's defaults apply. `index.html` loads `src/main.tsx`.

1. `npm install`
2. Unzip the FFU into `data/`. That folder is already populated in this checkout.
3. `npx convex dev` in one terminal. The first run asks you to log in or to run without an account. It writes `VITE_CONVEX_URL` into `.env.local`. Both `.env.local` and `.convex` are gitignored.
4. `npx convex env set OPENAI_API_KEY <key>` then `npm run dev`.
5. Open `http://localhost:5173`. The button label is **Process FFU**.

`src/main.tsx` builds a map of PDF URLs with `import.meta.glob('../data/**/*.pdf')`. Excel files, `extraction.json`, `ref_patterns.json`, and `plot.log` are invisible to that glob.

**Process FFU** does four things.

1. It calls `documents.clear`, which deletes every row and its text blob.
2. It walks the glob with 8 workers sharing one array. `Array.shift` runs on the main thread, so the split itself is safe. The uploads and extracts then run 8 at a time.
3. Each worker asks `documents.generateUploadUrl`, POSTs the PDF, and passes the returned `storageId` to the `ffu.extract` action.
4. The status line shows `ok` and the row count from `documents.list`, or the error string if any worker throws.

`ffu.extract` is a Node action (`'use node'` at the top of `convex/ffu.ts`). It loads the PDF from storage, runs `getDocumentProxy` and `extractText` with `mergePages: true`, stores the merged string as `text/plain`, and inserts `{ filename, text }` through the internal mutation `documents.insert`. A `finally` block deletes the uploaded PDF even when extraction throws. After a successful run, storage holds text only. The original PDF is gone.

`documents.list` is a public query. It returns every row, including the storage id of the text. The browser uses the length. It does not download the text.

Chat is local React state. **Send** calls the `ffu.chat` action with the new message and the previous user and assistant strings. Tool results are not part of that history. A refresh drops the thread. Nothing in Convex stores messages.

`ffu.chat` builds a system prompt that lists filenames with the array index from `documents.list`. The only tool is `read_document`. Its argument is that integer index, not the Convex id. The handler loads `docs[index]`, reads the whole text blob, and appends it as the tool result. The loop allows 10 tool rounds, then returns `Stopped after 10 tool iterations.` The model string is hardcoded as `gpt-5.4`. `new OpenAI()` reads `OPENAI_API_KEY` from the action environment. Any thrown error is returned as `String(e)` and rendered in the chat bubble.

There is no vector index, no chunk table, no streaming, and no eval. `package.json` has one script, `dev`. Dependencies are `convex` 1.49.0, `openai` 7.55.0, `react` 19.3.1, and `unpdf` 1.9.1. TypeScript is 7 and Vite is 8.

## Where things live

| Path | What it owns |
| --- | --- |
| `src/main.tsx` | The only UI. Upload, status line, chat state, inline styles |
| `convex/schema.ts` | One table, `documents`, with `filename` and `text` |
| `convex/documents.ts` | `list`, `generateUploadUrl`, `clear`, internal `insert` |
| `convex/ffu.ts` | `extract` and `chat`. This file is where a retrieval change lands |
| `convex/_generated/` | Convex codegen. Do not hand-edit |
| `index.html` | Mounts the React root. Title is FFU Analyzer |
| `README.md` | Setup only. The assignment wants a new section here when you submit |
| `assignment.md` | The brief. Not used at runtime |
| `data/*.pdf` | 28 tender PDFs. Gitignored |
| `data/*.xlsx` | Bid form and an FSA table. Not uploaded |
| `data/extraction.json` | A reference graph for a larger corpus. Not read by the app |
| `data/ref_patterns.json` | 26 regexes for cross-references. Not read by the app |
| `data/plot.log` | An AutoCAD plot log. Not read by the app |

A backend change that keeps the current UI must preserve three client calls: `api.documents.clear`, `api.documents.generateUploadUrl`, `api.ffu.extract`, and `api.ffu.chat`. `chat` must keep returning a string unless you also change `send` in `src/main.tsx`. `list` must keep returning an array if the status line still reads `docs.length`.

The schema comment in `convex/schema.ts` is the only in-code statement of intent.

```ts
// Extracted text lives in file storage: Convex documents are capped at 1 MiB, and a single FFU PDF can exceed that.
```

A single page of these PDFs fits in a Convex document. The merged 127-page bill does not, which is why the text is a blob today. Per-page rows can live in the table. The full merged string should stay out of a document field.

`ffu.ts` has to remain a Node action if it imports `unpdf` or `openai`. Queries and mutations stay in a file without `'use node'`.

## The sample, measured

Counts below are from one local pass. Page counts are `pdfinfo`. Character counts are `pdftotext` over the whole file, UTF-8 length, one run. They are not `unpdf` output and they are not token counts. Poppler and `unpdf` disagree on reading order and on how much of a title block they emit. The decision these numbers support is which files are text and which files are drawings. They do not say how long `gpt-5.4` takes.

28 PDFs, 566 pages, 833,860 characters in total.

| File | Pages | Characters | What it is |
| --- | --- | --- | --- |
| `10.1` mängdbeskrivning, rev 2025-05-13 | 127 | 160,467 | Later bill of quantities |
| `10.1` mängdbeskrivning, no rev in the name | 127 | 156,908 | Earlier bill. Easy to cite by mistake |
| `13.9` ESA kompletteringar | 57 | 108,580 | Clarifications |
| `09.1` AF | 40 | 96,615 | Administrative rules |
| `13.10` cable guidance | 38 | 76,735 | External guidance |
| `13.23` arbetsmiljöplan part 2 | 39 | 56,899 | Work environment |
| `6.3` MER avsteg and its 2025-05-21 rev | 3 and 4 | 3,839 and 4,111 | Short, and the revision matters |
| `KFU 1` and `KFU 2` | 1 and 1 | 1,236 and 475 | The change memos |
| `13.5` Upplag Myrebobacken | 1 | 80 | 1.2 MB image. Almost no text |
| `13.6` Upplag NV om Ekalund | 1 | 312 | Same class of file |
| `13.18` Tryckstegringsstation 2 | 2 | 3,345 | 2.2 MB, sparse text |

`extraction.json` reports `file_count` 215, a `files` array of 204, `files_with_refs` 19, and `graph.edges` of 405. Summing `page_count` on that array gives 843 pages. 176 indexed filenames are not in this `data/` directory. The three workbooks are on disk and are absent from that index. I did not verify the graph against the PDFs.

## Gotchas

**The tool reads the entire file.** One `read_document` call on a mängdbeskrivning appends on the order of 160,000 characters, and the loop allows 10 such calls. The system prompt only shows filenames, so the model has to guess which index to open. The two `10.1` names differ by a revision token. Guessing wrong is the bug the assignment is pointing at.

**Page numbers are discarded before storage.** `mergePages: true` runs before the blob is written. A later prompt cannot cite a page unless you extract again and keep the page index. I did not run `unpdf`. The flag is the evidence.

**The bill of quantities repeats its title block on every page.** On the non-revised `10.1` file, `pdftotext` returns the same first eight non-empty lines on all 127 pages. The lines are the document label, the status, the project, and the document number. I did not run that check on the revised copy. If you embed the raw page text, those identical lines are part of every vector for that file. Strip the repeated header before you embed, and keep the filename and page number on the row.

**The tool argument is an array index.** It is the position in whatever `documents.list` returned during that action, not `_id`. Eight workers insert a row when each extract finishes, so the same filename can sit at a different index the next time you press **Process FFU**. A second click also calls `clear` while an older chat may still be in flight. I did not reproduce that race. The code path is `clear` with no lock, then 8 inserts, and `chat` indexing into a fresh `list`.

**One failed PDF leaves a partial corpus.** Workers do not catch. `Promise.all` rejects on the first failure, and the status string becomes that error. Workers that already inserted rows stay inserted. The failed extract still deletes its upload in `finally`.

**The original PDF is deleted.** A later vision pass cannot fetch it from Convex storage. You would re-read the static file from `data/` or stop deleting it.

**Low-text PDFs look processed.** The status line counts rows, not characters. `13.5` becomes a document with a few dozen characters. The model has nothing to quote and no signal to abstain.

**Some schedules extract as one cell per line.** `pdftotext` on `13.17 Tryckstegringsstation 1.pdf` splits the equipment table so the position, the quantity, and the name land on separate lines. `unpdf` was not run. Treat this as a warning about that file, not as a measurement of the app's extractor.

**Excel never arrives.** The anbudsformulär is the pricing sheet. Questions about the bid form have no text in this pipeline. Keep one of those questions as an abstention case. Parsing xlsx is a follow-up.

**Filenames use decomposed Unicode.** Several names contain `å` as `a` plus a combining ring, the macOS form. `filename` is `path.split('/').pop()` of the glob key. A search you type in composed Unicode can miss the row. Compare or normalize before you group revisions.

**`data/` is gitignored.** `npx convex dev` on your machine can see the files because Vite reads the local folder. `package.json` has no `build` script, only `dev`. A Vercel build from GitHub has no `data/` folder, so the glob is empty. **Process FFU** still calls `clear()` first, then uploads nothing, and the deployed app chats over zero documents. If `data/` is present when Vite builds, the glob emits the PDFs as static assets, and those files are public on the site. Add an upload that does not depend on the glob, or build where `data/` exists and accept that the PDFs are public. Prefer a private repo for this writeup. This is a real municipality's tender, and `plot.log` contains local workstation paths.

**The OpenAI key belongs in the Convex env only.** `chat` constructs the client on the server. A `VITE_` variable would ship the key to the browser. The assignment key should not be committed. `.gitignore` already ignores `.env` and `.env.local`.

**`gpt-5.4` is hardcoded.** If the provided key cannot call that model, the bubble shows the exception text. There is no fallback model and no retry.

**Chat history forgets tool output.** The next turn sends the prose answer only. The model reads the same large file again. Follow-up questions about "that page" have no page to refer to.

**`list` is public and `clear` is public.** Anyone with the deployment URL can wipe the corpus and spend the key. Acceptable for the weekend. Not worth an auth project.

**The leftover JSON is another person's run.** `extraction.json` describes a larger set than the zip you were given. A demo built on it cites files the reviewer cannot open, and it skips the pipeline the assignment is there to test. `plot.log` lists DWG paths for the same project. Those drawings are absent from `data/`.

**Convex document size.** The 1 MiB cap is why text is in file storage. If you add a `text` string field and write the merged bill into it, insert will fail on the two 127-page files. Page-sized fields fit.

**Node and package age.** The README requires Node 24. The lockfile pins TypeScript 7 and Vite 8. An older Node is the first setup failure, before Convex or OpenAI enter the picture.

## What I did not verify

I did not run `npm install`, `npx convex dev`, or the chat. I did not call `gpt-5.4`. Failure text, action time, and `unpdf` reading order are unread. The character counts and the repeated-header check are Poppler. The header check covered all 127 pages of the non-revised `10.1` file only. The double-click race is from reading `src/main.tsx` and `convex/documents.ts`, not from a live click. The GitHub note is from `gh repo view` and `gh pr list` on `stofactory/ffu-analyzer-ts-main` on 5 Dec 2026.
