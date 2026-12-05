'use node'
import { v } from 'convex/values'
import OpenAI from 'openai'
import { extractText, getDocumentProxy } from 'unpdf'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { action } from './_generated/server'
import { documentsForChat, replacesNote } from './revisions'
import { stripRepeatedTitleBlock } from './titleBlock'

function documentName(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename
  return base.normalize('NFC')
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
  handler: async (ctx, { message, history }): Promise<string> => {
    const docs = await ctx.runQuery(api.documents.list, {})
    const listed = documentsForChat(docs)
    const catalog = listed.map((doc, id) => `${id}: ${doc.filename}${replacesNote(doc, docs)}`).join('\n')
    const system = 'You are an FFU document analyst for Swedish construction tender documents. Available documents:\n' + catalog + '\nEach listed file is the current revision in its family. A replaces note names the older file, which is not listed and is not current. Use read_document when you need the full content of a listed document.'
    const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: message }]
    const tools: OpenAI.ChatCompletionTool[] = [{
      type: 'function',
      function: {
        name: 'read_document',
        description: 'Read one listed FFU document by its id.',
        parameters: { type: 'object', properties: { document_id: { type: 'integer' } }, required: ['document_id'] },
      },
    }]
    try {
      const client = new OpenAI()
      for (let i = 0; i < 10; i++) {
        const resp = await client.chat.completions.create({ model: 'gpt-5.4', messages, tools, tool_choice: 'auto' })
        const msg = resp.choices[0].message
        if (!msg.tool_calls?.length) return msg.content ?? ''
        messages.push(msg)
        for (const call of msg.tool_calls) {
          const doc = call.type === 'function' ? listed[JSON.parse(call.function.arguments).document_id] : undefined
          const blob = doc && (await ctx.storage.get(doc.text))
          messages.push({ role: 'tool', tool_call_id: call.id, content: blob ? await blob.text() : 'Document not found.' })
        }
      }
      return 'Stopped after 10 tool iterations.'
    } catch (e) {
      return String(e)
    }
  },
})
