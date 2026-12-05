'use node'
import { v } from 'convex/values'
import OpenAI from 'openai'
import { extractText, getDocumentProxy } from 'unpdf'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { action } from './_generated/server'
import { documentsForChat, replacesNote } from './revisions'
import { stripRepeatedTitleBlock } from './titleBlock'
import { xlsxPages } from './xlsxRead'

const READ_PAGE_CAP = 5
const PAGE_TEXT_CAP = 12000

function clip(text: string): string {
  if (text.length <= PAGE_TEXT_CAP) return text
  return `${text.slice(0, PAGE_TEXT_CAP)}\n[truncated]`
}

function citation(filename: string, page: number, text = ''): string {
  const first = text.split('\n', 1)[0] ?? ''
  const sheet = first.startsWith('Blad: ') ? first.slice('Blad: '.length).trim() : ''
  if (!sheet) return `[${filename} s. ${page}]`
  return `[${filename} s. ${page}, blad ${sheet}]`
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
  handler: async (ctx, { message, history }): Promise<string> => {
    const docs = await ctx.runQuery(api.documents.list, {})
    const listed = documentsForChat(docs)
    const catalog = listed.map((doc) => `${doc.filename}${replacesNote(doc, docs)}`).join('\n')
    const system = [
      'You are an FFU document analyst for Swedish construction tender documents. Available documents:',
      catalog,
      'Each listed file is the current revision in its family. A replaces note names the older file, which is not listed and is not current.',
      'Search in Swedish with search_pages. Try word stems: the index stores stems and does not inflect (vite, påbörj, veck, försening). Use a few terms. AMA codes such as AFC.511 and DCB.212 are indexed.',
      'Excel workbooks are in the same list. A page starts with `Blad: <sheet>`. Copy that sheet name as written. A line `r826 [REV] beskrivning | m3 | 8650` is Excel row 826. [REV] means a yellow cell, which is how rev 2025-05-13 marks a changed row. To list changed quantities, search `revidering` and read the whole hit. Quote the full row, including the rN prefix and [REV] when the line has it.',
      'search_pages returns the top 8 hits tagged [file s. N]. read_pages reads at most 5 pages. Pass documentId and the page numbers from a hit.',
      'Cite the source as [file s. N], copying the filename and page from the hit. For a workbook row, also name the sheet and the row id, and quote that row. Answer only from those pages. Do not invent tender facts.',
    ].join('\n')
    const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: message }]
    const tools: OpenAI.ChatCompletionTool[] = [
      {
        type: 'function',
        function: {
          name: 'search_pages',
          description: 'Search the current revision of each FFU. Write the query in Swedish and try word stems. Workbook hits are tagged [file s. N, blad sheet] and lines start with rN. [REV] is a yellow revision cell. At most 8 hits.',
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
    try {
      const client = new OpenAI()
      for (let i = 0; i < 10; i++) {
        const resp = await client.chat.completions.create({ model: 'gpt-5.4', messages, tools, tool_choice: 'auto' })
        console.log(`prompt_tokens round=${i + 1} count=${resp.usage?.prompt_tokens ?? 'missing'}`)
        const msg = resp.choices[0].message
        if (!msg.tool_calls?.length) return msg.content ?? ''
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
            content = hits.length === 0
              ? 'No pages matched. Try fewer Swedish stems, or an AMA code such as AFC.511.'
              : hits.map((hit) => `${citation(hit.filename, hit.page, hit.text)} documentId=${hit.documentId}\n${clip(hit.text)}`).join('\n\n')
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
                content = !read
                  ? 'Document not found.'
                  : read.pages.length === 0
                    ? 'Those pages are not in the document.'
                    : note + read.pages.map((page) => `${citation(read.filename, page.page, page.text)}\n${clip(page.text)}`).join('\n\n')
              } catch {
                content = 'Document not found.'
              }
            }
          }
          messages.push({ role: 'tool', tool_call_id: call.id, content })
        }
      }
      return 'Stopped after 10 tool iterations.'
    } catch (e) {
      return String(e)
    }
  },
})
