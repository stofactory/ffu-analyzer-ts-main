# What was added

The assignment was to improve the FFU Analyzer, a chat over a Swedish tender package. The starting app glued each PDF into one block of text, deleted the file, and sent that whole block to the model with the question. An answer could not point at a page, both copies of a revised document were treated as current, and the Excel sheets were ignored.

This is what was built on top of that.

## You choose the files

The screen used to load PDFs from a sample folder on disk. That folder is not part of a published build, so the live app had nothing to open.

Process FFU now takes the PDFs and Excel files you pick in the browser and uploads them. A deployment does not need that sample folder.

## Each page is kept, and so is the PDF

Once a PDF was merged into one text, the page breaks were gone and the original file was deleted. Nothing in an answer could name a page, and there was no file left to open.

Each page is now stored as its own text, and the original PDF is kept. On a PDF of ten pages or more, the title block repeated at the top of every page is dropped so it does not drown the real text. The printed page number stays.

## Only the current copy is used

The package includes two copies of the mängdbeskrivning and two copies of MER avsteg. The chat was willing to read the older file. Pricing that copy uses the wrong quantity.

Processing now records which copy is current. Search and chat use that copy. The file list still shows the older one, and says it is left out of answers. A filename with no revision date counts as older than a dated revision of the same document.

## Search a few pages instead of the whole file

The chat used to attach an entire PDF to the question. A mängdbeskrivning is on the order of 45,000 tokens, and the answer still could not name a page.

The chat now searches the current pages and takes up to eight hits, then reads up to five pages of one document. Before search, common Swedish endings are folded, so `vecka` and `veckor` match. An AMA code is also stored as the shorter codes it contains, so `DCB.212` can be found as `DCB.21`.

## The quote is checked, then the page opens

A page number in the answer used to be unchecked. You had to trust it.

The answer now includes a quote of at most twenty-five words. The server checks that quote against pages the tools actually returned. When the words sit on the named page, the mark in the chat is a link that opens the PDF there. When the words are real but the page or the file was wrong, the link says so. A quote the server cannot find stays plain text. A quote that starts or ends in the middle of a longer number is turned down, so a fragment of a figure cannot pass as the figure.

## Answers stay short and name the source

The model used to decide the shape of the answer on its own. An estimator wants the fact and where it came from.

The chat now follows a short set of rules. It answers only from the documents in the list, and it says when those documents do not give the fact. A wide question, such as an overview, stays around 150 words and then offers two or three things to look up next. A narrow question is one or two sentences and starts with the fact. The reply is plain text, in the same language as the question, and Swedish terms stay as they are. A number or a date is named as the document and the section, for example AF, AFC.511. Each file in the list also shows how many pages it has.

## Excel sheets, including what changed

The pricing sheets are Excel workbooks. The old app never read them, so a question about the bid form or about a changed quantity had no text to use.

Process FFU now accepts the workbooks. A yellow cell marks that row as a revision. After the files are stored, the newer workbook is compared with the older copy. Rows match on the code, or on the description under that code, not on the Excel row number. When the unit or the quantity changed, the new row ends with the previous value. A quantity that was cleared still shows the old value.

## A score you can run again

There was no way to tell whether a later change still got the right fact from the right page.

There is a fixed list of thirteen questions. Each one has the facts the answer should include and the page those facts were read from. One command asks the same chat the Send button uses and prints a score: the facts, the cited file and page, and whether the answer used a copy it should have left alone. One case checks that the chat does not invent a tender deadline when the documents only point at Tendsign. A second pass that grades the answer with another model stays off unless you ask for it. If the API key is missing, the command stops before asking anything.
