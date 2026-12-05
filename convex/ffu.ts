'use node'
import { v } from 'convex/values'
import OpenAI from 'openai'
import type { ResponseFormatJSONSchema } from 'openai/resources/shared'
import { extractText, getDocumentProxy } from 'unpdf'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { action } from './_generated/server'
import { verify, type CitationDraft, type CorpusDocument, type VerifiedCitation } from './citations'
import { documentsForChat } from './revisions'
import { stripRepeatedTitleBlock } from './titleBlock'

const READ_PAGE_CAP = 5
const PAGE_TEXT_CAP = 12000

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
  return `${doc._id} ${doc.filename}${replaces}`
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
    'answer is the Swedish reply in plain text, not markdown, with [n] markers starting at 1.',
    'Each citation quotes one checked page, verbatim, at most 25 words.',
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
      const pdf = await getDocumentProxy(new Uint8Array(await stored.arrayBuffer()))
      const { text } = await extractText(pdf, { mergePages: false })
      const pages = stripRepeatedTitleBlock(text)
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
    const system = [
      'You are an FFU document analyst for Swedish construction tender documents. Available documents:',
      catalog,
      'Each listed file is the current revision in its family. A replaces note names the older file and its document id. That older file is not current.',
      'Search in Swedish with search_pages. Try word stems: the index stores stems and does not inflect (vite, påbörj, veck, försening). Use a few terms. AMA codes such as AFC.511 and DCB.212 are indexed.',
      'search_pages returns the top 8 hits tagged [file s. N] with a documentId. read_pages reads at most 5 pages. Pass documentId and the page numbers from a hit.',
      'Answer only from pages the tools returned. Do not invent tender facts.',
      'When the tools are done, write plain text, not markdown, with [n] markers, n starting at 1. A citation quotes that page verbatim, at most 25 words, and copies documentId from the tool result.',
    ].join('\n')
    const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: message }]
    const tools: OpenAI.ChatCompletionTool[] = [
      {
        type: 'function',
        function: {
          name: 'search_pages',
          description: 'Search the current revision of each FFU. Write the query in Swedish and try word stems. Every returned hit is tagged [file s. N] and includes documentId. At most 8 hits.',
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
