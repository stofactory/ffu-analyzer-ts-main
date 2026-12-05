'use node'
import { v } from 'convex/values'
import OpenAI from 'openai'
import type { ResponseFormatJSONSchema } from 'openai/resources/shared'
import { extractText, getDocumentProxy } from 'unpdf'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { action } from './_generated/server'
import { verify, type CitationDraft, type CorpusDocument, type VerifiedCitation } from './citations'
import { documentsForChat, isNewerRevision } from './revisions'
import { stripRepeatedTitleBlock } from './titleBlock'
import { xlsxPages } from './xlsxRead'

const READ_PAGE_CAP = 5
const PAGE_TEXT_CAP = 12000

const SYSTEM_PROMPT = [
  'You are an FFU analyst for a Swedish general contractor. The reader is an estimator or project lead who wants facts they can act on.',
  'Answer only from the listed documents. If they do not say, say so and name where you looked. Never guess dates, amounts, or quantities.',
  'Read as little as needed. Use search_pages, then read_pages. For a broad overview, search AFA.13, AFA.21, AFA.3, AFA.4, AFC.42, and AFC.45 and read those pages. Do not open penalty or insurance sections for an overview.',
  'Document map: AF (AFA sections for an overview), mängdbeskrivning, PM Geoteknik, KFU. Listed files are the current revision. A replaces note names the older file. When a KFU changed a figure, say so.',
  'Each listed file is the current revision in its family. A replaces note names the older file and its document id. That older file is not current.',
  'Search in Swedish with search_pages. Try word stems: the index stores stems and does not inflect (vite, påbörj, veck, försening). Use a few terms. AMA codes such as AFC.511 and DCB.212 are indexed.',
  'Excel workbooks are in the same list. A page starts with `Blad: <sheet>`. Name that sheet in the answer. A line `r826 [REV] beskrivning | m3 | 8650` is Excel row 826. [REV] means a yellow cell on that row. When enhet or mängd differs from the replaced workbook, the row ends with `tidigare` and the previous value, such as `tidigare 1250 m`, including a quantity that became blank. That row is [REV] only when a cell is yellow.',
  'A changed quantity is a [REV] row that shows an enhet and a mängd, and also a row that ends with `tidigare`. Include both. A new amount has [REV] and no tidigare. A mängd that became blank has tidigare and is not [REV]. A [REV] line with a unit such as m, m2, m3, or st is a changed quantity even when the text says the amount belongs to another code. Also quote the neighbouring line that writes that code and its description. Search `revidering` and read the whole hit before answering. The quote is a contiguous part of the row, with the rN id and `tidigare` when the line has it.',
  'search_pages returns the top 8 hits tagged [file s. N] with a documentId. read_pages reads at most 5 pages. Pass documentId and the page numbers from a hit.',
  'Answer only from pages the tools returned. Do not invent tender facts.',
  'Match the length to the question. A broad question gets at most 140 words: what and where, client, upphandlingsform, entreprenadform, main scope (mark, VA, dagvatten, and belysning when the pages name them), and key dates, then 2–3 follow-up offers. Do not add vite or other rules to an overview. A narrow question gets the fact plus the source in 1–2 sentences. Lead with the answer. If the question has two parts, answer both. When the section adds an exception or something that applies in addition, include it in the same answer.',
  'In the prose, cite a figure as document + section code, for example "AF, AFC.511", and still use [n] markers. Also name the file and the page from the tool result as s. N.',
  'Write plain text. Lists use "- ". No headings, no bold, no tables, and no #, **, or |.',
  'Reply in the language of the question. An English question gets an English answer. Keep Swedish terms, section codes, and document names as they are.',
  'When the tools are done, write plain text, not markdown, with [n] markers, n starting at 1. A citation quotes that page verbatim, at most 25 words, and copies documentId from the tool result.',
].join('\n')

const citationValidator = v.object({
  n: v.number(),
  documentId: v.string(),
  page: v.number(),
  quote: v.string(),
  status: v.union(
    v.literal('verified'),
    v.literal('repaired_page'),
    v.literal('repaired_doc'),
    v.literal('superseded'),
    v.literal('rejected'),
  ),
  note: v.string(),
})

const answerFormat: ResponseFormatJSONSchema = {
  type: 'json_schema',
  json_schema: {
    name: 'ffu_answer',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        answer: { type: 'string' },
        citations: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              n: { type: 'integer' },
              documentId: { type: 'string' },
              page: { type: 'integer' },
              quote: { type: 'string' },
            },
            required: ['n', 'documentId', 'page', 'quote'],
          },
        },
      },
      required: ['answer', 'citations'],
    },
  },
}

function clip(text: string): string {
  if (text.length <= PAGE_TEXT_CAP) return text
  return `${text.slice(0, PAGE_TEXT_CAP)}\n[truncated]`
}

function citation(filename: string, page: number): string {
  return `[${filename} s. ${page}]`
}

function toolArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch {
    // The model sent arguments that are not a JSON object.
  }
  return {}
}

function pageNumbers(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const pages: number[] = []
  for (const item of value) {
    const page = typeof item === 'number' ? item : typeof item === 'string' && /^\d+$/.test(item) ? Number(item) : NaN
    if (Number.isInteger(page) && page >= 1 && !pages.includes(page)) pages.push(page)
  }
  return pages
}

function documentName(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename
  return base.normalize('NFC')
}

async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(bytes)
  const { text } = await extractText(pdf, { mergePages: false })
  return text
}

type CheckedPage = { documentId: string; page: number; text: string }

function remember(checked: CheckedPage[], documentId: string, page: number, text: string) {
  if (checked.some((item) => item.documentId === documentId && item.page === page)) return
  checked.push({ documentId, page, text })
}

function catalogLine(doc: Doc<'documents'>, all: readonly Doc<'documents'>[]): string {
  const older = !doc.family
    ? []
    : all
        .filter((other) => other._id !== doc._id && other.family === doc.family && other.isLatest === false)
        .sort((a, b) => (a.revision ?? '').localeCompare(b.revision ?? '') || a.filename.localeCompare(b.filename, 'sv'))
  const replaces = older.length === 0 ? '' : ` (replaces ${older.map((other) => `${other._id} ${other.filename}`).join(', ')})`
  const pages = typeof doc.pageCount === 'number' ? ` (${doc.pageCount} pages)` : ''
  return `${doc._id} ${doc.filename}${pages}${replaces}`
}

function corpusOf(docs: readonly Doc<'documents'>[], checked: readonly CheckedPage[]): CorpusDocument[] {
  return docs.map((doc) => ({
    documentId: doc._id,
    family: doc.family ?? null,
    revision: doc.revision ?? null,
    createdAt: doc._creationTime,
    pages: checked.filter((page) => page.documentId === doc._id).map((page) => ({ page: page.page, text: page.text })),
  }))
}

function parseDraft(content: string | null | undefined): { answer: string; citations: CitationDraft[] } | null {
  if (!content) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const record = parsed as { answer?: unknown; citations?: unknown }
  if (typeof record.answer !== 'string' || !Array.isArray(record.citations)) return null
  const citations: CitationDraft[] = []
  for (const item of record.citations) {
    if (!item || typeof item !== 'object') return null
    const row = item as { n?: unknown; documentId?: unknown; page?: unknown; quote?: unknown }
    if (typeof row.n !== 'number' || !Number.isInteger(row.n)) return null
    if (typeof row.documentId !== 'string' || typeof row.quote !== 'string') return null
    if (typeof row.page !== 'number' || !Number.isInteger(row.page)) return null
    citations.push({ n: row.n, documentId: row.documentId, page: row.page, quote: row.quote })
  }
  return { answer: record.answer, citations }
}

function finalPrompt(checked: readonly CheckedPage[], docs: readonly Doc<'documents'>[]): string {
  const names = new Map(docs.map((doc) => [doc._id as string, doc.filename]))
  const lines = [...checked]
    .sort((a, b) => a.documentId.localeCompare(b.documentId) || a.page - b.page)
    .map((page) => `${page.documentId} page ${page.page} ${names.get(page.documentId) ?? ''}`)
  return [
    'Return the final answer as JSON matching the schema.',
    'answer is plain text in the language of the question, not markdown, with [n] markers starting at 1. Lists use "- ". No headings, no bold, no tables, and no #, **, or |.',
    'Lead with the answer. Write it in the language of the question: an English question gets an English answer, and Swedish terms stay Swedish. A narrow question is 1–2 sentences and includes every part of the question. A broad question is at most 140 words (what and where, client, upphandlingsform, entreprenadform, main scope, key dates) and then 2–3 follow-up offers. Do not add vite or other rules to an overview.',
    'In the answer, cite a figure as document + section code, for example AF, AFC.511, and name the file and page as s. N. If the documents do not state the fact, say it anges inte and name the section you checked. Do not guess a date, amount, or quantity.',
    'Each citation quotes one checked page, verbatim, at most 25 words.',
    'For a workbook row, include the rN id and the tidigare value when that row has one. Cite every [REV] line that has a unit and a number, every tidigare row, and the neighbouring line that writes the same code and its description.',
    'Copy documentId and page from the list below. Do not use a filename as documentId.',
    lines.length ? `Pages checked:\n${lines.join('\n')}` : 'No pages were checked. citations must be an empty array.',
  ].join('\n')
}

export const extract = action({
  args: { filename: v.string(), file: v.id('_storage') },
  handler: async (ctx, { filename, file }) => {
    const name = documentName(filename)
    let textId: Id<'_storage'> | undefined
    try {
      const stored = await ctx.storage.get(file)
      if (!stored) throw new Error(`Missing upload for ${name}`)
      const bytes = new Uint8Array(await stored.arrayBuffer())
      const lower = name.toLowerCase()
      const pages = lower.endsWith('.xlsx')
        ? await xlsxPages(bytes)
        : lower.endsWith('.pdf')
          ? stripRepeatedTitleBlock(await pdfPages(bytes))
          : null
      if (!pages) throw new Error(`Unsupported file ${name}`)
      textId = await ctx.storage.store(new Blob([pages.join('\n\n')], { type: 'text/plain' }))
      await ctx.runMutation(internal.documents.insert, {
        filename: name,
        text: textId,
        pdf: file,
        pageCount: pages.length,
        pages: pages.map((pageText, index) => ({ page: index + 1, text: pageText })),
      })
      console.log(`Processed ${name} (${pages.length} pages)`)
    } catch (error) {
      if (textId) await ctx.storage.delete(textId)
      await ctx.storage.delete(file)
      throw error
    }
  },
})

export const chat = action({
  args: {
    message: v.string(),
    history: v.array(v.object({ role: v.union(v.literal('user'), v.literal('assistant')), content: v.string() })),
  },
  returns: v.object({ answer: v.string(), citations: v.array(citationValidator) }),
  handler: async (ctx, { message, history }): Promise<{ answer: string; citations: VerifiedCitation[] }> => {
    const docs = await ctx.runQuery(api.documents.list, {})
    const listed = documentsForChat(docs)
    const catalog = listed.map((doc) => catalogLine(doc, docs)).join('\n')
    const system = `${SYSTEM_PROMPT}\nAvailable documents:\n${catalog}`
    const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: message }]
    const tools: OpenAI.ChatCompletionTool[] = [
      {
        type: 'function',
        function: {
          name: 'search_pages',
          description: 'Search the current revision of each FFU. Write the query in Swedish and try word stems. Workbook lines start with rN. [REV] is a yellow cell. `tidigare` is the previous enhet or mängd. Every returned hit is tagged [file s. N] and includes documentId. At most 8 hits.',
          parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        },
      },
      {
        type: 'function',
        function: {
          name: 'read_pages',
          description: 'Read up to 5 pages of one document. documentId and the page numbers come from a search_pages hit.',
          parameters: {
            type: 'object',
            properties: { documentId: { type: 'string' }, pages: { type: 'array', items: { type: 'integer' } } },
            required: ['documentId', 'pages'],
          },
        },
      },
    ]
    const checked: CheckedPage[] = []
    try {
      const client = new OpenAI()
      for (let i = 0; i < 10; i++) {
        const resp = await client.chat.completions.create({ model: 'gpt-5.4', messages, tools, tool_choice: 'auto' })
        console.log(`prompt_tokens round=${i + 1} count=${resp.usage?.prompt_tokens ?? 'missing'}`)
        const msg = resp.choices[0].message
        if (!msg.tool_calls?.length) {
          if (msg.content) messages.push({ role: 'assistant', content: msg.content })
          break
        }
        messages.push(msg)
        for (const call of msg.tool_calls) {
          if (call.type !== 'function') {
            messages.push({ role: 'tool', tool_call_id: call.id, content: 'Tool not found.' })
            continue
          }
          const args = toolArgs(call.function.arguments)
          let content = 'Tool not found.'
          if (call.function.name === 'search_pages') {
            const query = typeof args.query === 'string' ? args.query : ''
            const hits: { documentId: Id<'documents'>; filename: string; page: number; text: string }[] = await ctx.runQuery(internal.documents.searchPages, { query })
            for (const hit of hits) remember(checked, hit.documentId, hit.page, hit.text)
            content = hits.length === 0
              ? 'No pages matched. Try fewer Swedish stems, or an AMA code such as AFC.511.'
              : hits.map((hit) => `${citation(hit.filename, hit.page)} documentId=${hit.documentId}\n${clip(hit.text)}`).join('\n\n')
          } else if (call.function.name === 'read_pages') {
            const requested = pageNumbers(args.pages)
            const pages = requested.slice(0, READ_PAGE_CAP)
            const note = requested.length > READ_PAGE_CAP ? `Capped at ${READ_PAGE_CAP} pages.\n` : ''
            if (typeof args.documentId !== 'string' || pages.length === 0) {
              content = 'Pass documentId from a search hit and at least one page number. At most 5 pages.'
            } else {
              try {
                const read: { filename: string; pages: { page: number; text: string }[] } | null = await ctx.runQuery(internal.documents.readPages, {
                  documentId: args.documentId as Id<'documents'>,
                  pages,
                })
                if (read) for (const page of read.pages) remember(checked, args.documentId, page.page, page.text)
                content = !read
                  ? 'Document not found.'
                  : read.pages.length === 0
                    ? 'Those pages are not in the document.'
                    : note + read.pages.map((page) => `${citation(read.filename, page.page)} documentId=${args.documentId}\n${clip(page.text)}`).join('\n\n')
              } catch {
                content = 'Document not found.'
              }
            }
          }
          messages.push({ role: 'tool', tool_call_id: call.id, content })
        }
      }
      messages.push({ role: 'user', content: finalPrompt(checked, docs) })
      const finalResp = await client.chat.completions.create({ model: 'gpt-5.4', messages, response_format: answerFormat })
      console.log(`prompt_tokens round=final count=${finalResp.usage?.prompt_tokens ?? 'missing'}`)
      const draft = parseDraft(finalResp.choices[0].message.content)
      if (!draft) return { answer: finalResp.choices[0].message.content ?? '', citations: [] }
      const corpus = corpusOf(docs, checked)
      return { answer: draft.answer, citations: draft.citations.map((item) => verify(item, corpus)) }
    } catch (e) {
      return { answer: String(e), citations: [] }
    }
  },
})

function newerDocument(rows: Doc<'documents'>[]): Doc<'documents'> {
  let winner = rows[0]
  for (const row of rows) {
    if (isNewerRevision({ revision: row.revision, createdAt: row._creationTime }, { revision: winner.revision, createdAt: winner._creationTime })) {
      winner = row
    }
  }
  return winner
}

// After the package is stored, write the previous enhet and mängd onto the newer workbook.
// Extract runs one file at a time, so the older file may not exist until the batch finishes.
export const applyWorkbookDiff = action({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const docs: Doc<'documents'>[] = await ctx.runQuery(api.documents.list, {})
    const groups = new Map<string, Doc<'documents'>[]>()
    for (const doc of docs) {
      if (!doc.family || !doc.filename.toLowerCase().endsWith('.xlsx')) continue
      const list = groups.get(doc.family) ?? []
      list.push(doc)
      groups.set(doc.family, list)
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const latest = newerDocument(group)
      const previous = newerDocument(group.filter((doc) => doc._id !== latest._id))
      if (!latest.pdf || !previous.pdf) continue
      const latestFile = await ctx.storage.get(latest.pdf)
      const previousFile = await ctx.storage.get(previous.pdf)
      if (!latestFile || !previousFile) continue
      const pages = await xlsxPages(new Uint8Array(await latestFile.arrayBuffer()), new Uint8Array(await previousFile.arrayBuffer()))
      let textId: Id<'_storage'> | undefined
      try {
        textId = await ctx.storage.store(new Blob([pages.join('\n\n')], { type: 'text/plain' }))
        await ctx.runMutation(internal.documents.replacePages, {
          documentId: latest._id,
          text: textId,
          pageCount: pages.length,
          pages: pages.map((pageText, index) => ({ page: index + 1, text: pageText })),
        })
      } catch (error) {
        if (textId) await ctx.storage.delete(textId)
        throw error
      }
    }
    return null
  },
})
