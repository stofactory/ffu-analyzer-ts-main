This file is the log of finished work. The app is the FFU chat at https://ffu-analyzer-ts-main.vercel.app. Each entry is one ticket that is already done, in the order its change landed. The next finished ticket appends one entry at the end.

## STO-69

What changed. There is now a fixed list of thirteen questions, each with the facts and the page the answer should use. Those pages were read from the PDFs. A command asks the same chat the Send button uses and prints a score. A second pass that grades the answer stays off unless you ask for it. If the API key is missing, it stops before asking anything.

Why. A reviewer on the live app needs the right fact from the right page. This is how we can tell whether a later change actually did that.

## STO-65

What changed. The app used to glue each PDF into one text and then delete the file. A published build also had nothing to open, because the sample folder is not part of the app and the screen loaded files from that folder. Process FFU now takes the PDFs you choose, keeps each page as its own text, and keeps the original file. When a PDF has at least ten pages, the repeated title block at the top is dropped. The printed page number stays, and so does a heading line that names both KOD and BENÄMNING.

Why. The live chat can only point at a page if that page was stored, and a reviewer can only try the tender if they can upload it.

## STO-66

What changed. The package includes two copies of the mängdbeskrivning and two copies of MER avsteg. Chat was willing to read the older file. Processing now records which copy is current. Chat lists only that copy, and the line names the older file it replaces. A file whose name has no revision date counts as older than a dated revision of the same document.

Why. On the live app the answer has to follow the revision that is in force. Pricing the copy it replaced would use the wrong mängd.

## STO-67

What changed. Chat used to send a whole PDF with the question. It now searches the current pages and returns up to eight hits, then reads up to five pages of one document. Before search, common Swedish endings are folded, and an AMA code is also stored as the shorter codes it contains.

Why. That is how an answer on the live app can name a page, without sending the whole tender along with the question.

## STO-68

What changed. A page number in the answer used to be unchecked. The answer now carries a quote of at most twenty-five words, and the server checks that quote against pages it actually retrieved. When the words sit on the named page, the chat shows a link that opens the PDF there. When the words are real but the page or the file was wrong, the link says so. A quote the server cannot find stays plain text. A quote that starts or ends in the middle of a longer number is turned down.

Why. A reviewer can open the page and see the same words, instead of trusting a page number nobody checked.

## STO-70

What changed. The README now says what the chat checks: the page, the current copy of the document, and the quote. It keeps the earlier score from the live app, adds the score from one local run after this work, and lists what to build next. Publishing the backend was left as a later step.

Why. Someone opening the repo can see what the live app is meant to do, and which publish step is still left before the live chat behaves that way.

## STO-71

What changed. Process FFU now accepts the Excel workbooks as well as the PDFs. After the files are stored, the newer workbook is compared with the older copy. Rows match on the code, or on the description under that code. When the unit or the mängd changed, the new row ends with the previous value. A cleared mängd still shows the old value. A yellow cell is what marks the row as a revision.

Why. A reviewer can ask what changed in the revision and see the old mängd next to the new one, checked the same way as a quote from a PDF page.

## STO-73

What changed. The chat used to decide the shape of the answer on its own. It now follows a short set of rules. It answers only from the documents in the list, and it says when those documents do not give the fact. A wide question, such as an overview, stays around 150 words and then offers two or three things to look up next. A narrow question is one or two sentences and starts with the fact. The reply is plain text, in the same language as the question, and Swedish terms stay as they are. A number or a date is named as the document and the section, for example AF, AFC.511, and the numbered marker is still checked against the page. Each file in the list also shows how many pages it has, when that number was stored. The rules for Swedish search words, the current revision, Excel rows, and reading only a few pages are unchanged.

Why. An estimator on the live app wants the fact and where it came from, not a long write-up they have to skim.

## STO-72

What changed. The repo root now keeps this log. One entry per finished ticket, in the order the change landed. Each entry says what changed and why. A ticket that finishes later adds its entry at the end. Chat, upload, and the page checks were left as they were.

Why. Someone opening the live app can see what is already in place and why it was built that way, without reading back through every change.
