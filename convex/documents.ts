import { v } from 'convex/values'
import { internalMutation, mutation, query } from './_generated/server'

export const list = query({ handler: (ctx) => ctx.db.query('documents').collect() })

export const generateUploadUrl = mutation({ handler: (ctx) => ctx.storage.generateUploadUrl() })

export const clear = mutation({
  handler: async (ctx) => {
    for (const doc of await ctx.db.query('documents').collect()) {
      await ctx.storage.delete(doc.text)
      await ctx.db.delete('documents', doc._id)
    }
  },
})

export const insert = internalMutation({
  args: { filename: v.string(), text: v.id('_storage') },
  handler: (ctx, doc) => ctx.db.insert('documents', doc),
})
