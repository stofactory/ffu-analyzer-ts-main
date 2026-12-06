# What was built

The first app pasted each PDF into the question as one block, deleted the file, and treated every copy as current. An answer could not open a page, and the Excel sheets were ignored.

This version does three things.

1. It keeps each page, and it keeps the original file.
2. It uses the newest copy of a revised document.
3. It checks the quote before the mark becomes a link.

How to run it is in [README.md](README.md).

## What you do

```mermaid
flowchart LR
  Pick[Choose PDFs and Excel files] --> Process[Process FFU]
  Process --> Ask[Ask a question]
  Ask --> Answer[Get an answer that names a page]
```

- You pick the PDFs and Excel files in the browser.
- The old screen loaded a sample folder. A published build does not contain that folder, so the live app had nothing to open.
- The loaded package stays until you process a new one.
- Refreshing the page clears the chat.

## Loading the package

```mermaid
flowchart TD
  Files[The files you picked] --> Replace[Replace the package already loaded]
  Replace --> Read[Read each file]
  Read --> Keep[Keep every page, and keep the original file]
  Keep --> Current[Use only the newest copy of a revised file]
  Current --> Excel[Note what changed in the Excel files]
```

A PDF is stored like this.

- One piece of text per page.
- The original file stays, so an answer can name a page and open it.
- On a long PDF, the repeated title block is dropped so it does not drown the real text.

Revised files are handled like this.

- The package has two copies of the bill of quantities and two copies of the MER deviations.
- Pricing the older bill uses the wrong quantity, so answers use the newer copy.
- The older copy stays in the file list.
- A filename with no revision date counts as older than a dated revision of the same document.

Excel is read the same way.

- A yellow cell marks a changed row.
- The newer workbook is compared with the older one on the code, or on the description under that code.
- A changed quantity keeps the previous value.

## Asking a question

```mermaid
flowchart TD
  Q[Your question] --> Search[Search the current pages]
  Search --> Read[Read a few of those pages]
  Read --> Write[Write a short answer and a short quote]
  Write --> Check{Is the quote on that page?}
  Check -->|Yes| Open[The mark opens the PDF there]
  Check -->|Wrong page or file| Fix[The mark says so and still opens a page]
  Check -->|Not found| Plain[The mark stays plain text]
```

The old chat attached the whole file. A bill of quantities is far too long for that, and the answer still could not name a page. Search now follows three limits.

1. Use the current copy only.
2. Keep up to eight matching pages.
3. Read up to five of them.

Words are matched like this.

- Common Swedish endings are folded, so `vecka` and `veckor` match.
- An AMA code such as `DCB.212` can also be found as `DCB.21`.

The answer follows these rules.

- The quote is at most 25 words, and it has to be words that were actually read.
- A quote that starts or ends in the middle of a longer number is turned down.
- A wide question stays short and then offers a few things to look up next.
- A narrow question is one or two sentences and starts with the fact.
- The next question sees the answer text only. It does not see those pages again.

## A score you can run again

```mermaid
flowchart LR
  Q[Thirteen fixed questions] --> Chat[The same chat as Send]
  Chat --> Score[Facts, page, and current copy]
```

There was no way to tell whether a later change still got the right fact from the right page. The command now does this.

- It asks thirteen fixed questions through the same chat as **Send**.
- It prints a score for the facts, the cited page, and the current copy.
- A row passes only when all three check out.
- One question must not invent a tender deadline when the documents only point at Tendsign.

The path from one question to a pass or a fail is in [how-the-eval-works.md](how-the-eval-works.md). That file also has the recorded runs. The latest local run, on 6 December 2026, passed 10 of 13 cases. The raw replies are gitignored. The tables in that file are the record a reviewer can read.

## What I would build if I had more time
1. Make UI improvements
  a. Add a chat side view for PDF citations. When the user clicks on this, instead of opening a new window with the PDF, it shows it right there.
  b. Create threads of conversations about an specific topic
2. Add semantic search instead of lexical
3. Show a tender sheet before the first question. Pull the facts an estimator needs on one screen: the entreprenadform, the dates, the vite, the insurance amounts, the work left out, and which revision is current. The eval already defines those facts. Chat stays for the follow-up.
4. Have the server write the quote and the source line. Take the quote from the page that was read, and append the file and the page to the answer. The three cases that still fail already reach the right document and then drop a clause or a second file.

## STO-74

A source mark opens the page in the app.

- The chip on the answer is the click target. A rejected quote stays plain text.
- The panel shows the file at that page. The quote from the citation is highlighted.
- If the file cannot be drawn, the quote stays on screen and the chat stays up.
- Previous and next page stay in the same file.
- The panel lists the answers in this chat that cite the page on screen. Back to answer returns to that answer.

## STO-75

The chat, the page viewer, and the upload screen now follow Brickanta’s look.

- The bar at the top is cream, with a red stacked-brick mark and the title in Platypi. Buttons and source marks use Tektur.
- Process FFU, Send, and Back to answer stay the one red control on each of those screens.
- Answers, quotes, and file names stay on a cream surface so a cited page is still easy to read.
- The colors and the two font families were read from the public homepage stylesheet. The mark is drawn in the app. No font files were added.

The same actions are still there. You still load a package, ask a question, and open the page a source mark points to.
