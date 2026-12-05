import { v } from 'convex/values'
import { internalMutation, mutation, query } from './_generated/server'

export const list = query({
  args: {},
  handler: (ctx) => ctx.db.query('documents').collect(),
})

export const generateUploadUrl = mutation({
  args: {},
  handler: (ctx) => ctx.storage.generateUploadUrl(),
})

export const clear = mutation({
  args: {},
  handler: async (ctx) => {
    for (const doc of await ctx.db.query('documents').collect()) {
      const pages = await ctx.db
        .query('pages')
        .withIndex('by_documentId_and_page', (q) => q.eq('documentId', doc._id))
        .collect()
      for (const page of pages) await ctx.db.delete('pages', page._id)
      await ctx.storage.delete(doc.text)
      if (doc.pdf) await ctx.storage.delete(doc.pdf)
      await ctx.db.delete('documents', doc._id)
    }
  },
})

export const insert = internalMutation({
  args: {
    filename: v.string(),
    text: v.id('_storage'),
    pdf: v.optional(v.id('_storage')),
    pageCount: v.optional(v.number()),
    pages: v.array(v.object({ page: v.number(), text: v.string() })),
  },
  handler: async (ctx, { pages, ...doc }) => {
    const documentId = await ctx.db.insert('documents', doc)
    for (const page of pages) {
      await ctx.db.insert('pages', { documentId, page: page.page, text: page.text })
    }
  },
})
