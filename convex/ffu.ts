'use node'
import { v } from 'convex/values'
import OpenAI from 'openai'
import { extractText, getDocumentProxy } from 'unpdf'
import { api, internal } from './_generated/api'
import { action } from './_generated/server'

export const extract = action({
  args: { filename: v.string(), file: v.id('_storage') },
  handler: async (ctx, { filename, file }) => {
    try {
      const pdf = await getDocumentProxy(new Uint8Array(await (await ctx.storage.get(file))!.arrayBuffer()))
      const { text } = await extractText(pdf, { mergePages: true })
      await ctx.runMutation(internal.documents.insert, { filename, text: await ctx.storage.store(new Blob([text], { type: 'text/plain' })) })
      console.log(`Processed ${filename}`)
    } finally {
      await ctx.storage.delete(file)
    }
  },
})

export const chat = action({
  args: {
    message: v.string(),
    history: v.array(v.object({ role: v.union(v.literal('user'), v.literal('assistant')), content: v.string() })),
  },
  handler: async (ctx, { message, history }): Promise<string> => {
    const docs = await ctx.runQuery(api.documents.list)
    const system = 'You are an FFU document analyst for Swedish construction tender documents. Available documents:\n' + docs.map((doc, id) => `${id}: ${doc.filename}`).join('\n') + '\nUse read_document when you need the full content of a document.'
    const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: message }]
    const tools: OpenAI.ChatCompletionTool[] = [{
      type: 'function',
      function: {
        name: 'read_document',
        description: 'Read one FFU document by id.',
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
          const doc = call.type === 'function' ? docs[JSON.parse(call.function.arguments).document_id] : undefined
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
