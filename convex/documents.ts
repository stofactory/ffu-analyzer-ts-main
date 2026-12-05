import { v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { internalMutation, mutation, query } from './_generated/server'
import { isNewerRevision, parseRevision } from './revisions'

async function markFamilyLatest(ctx: MutationCtx, family: string) {
  const rows: Doc<'documents'>[] = []
  for await (const row of ctx.db.query('documents').withIndex('by_family', (q) => q.eq('family', family))) {
    rows.push(row)
  }
  if (rows.length === 0) return
  let winner = rows[0]
  for (const row of rows) {
    if (isNewerRevision({ revision: row.revision, createdAt: row._creationTime }, { revision: winner.revision, createdAt: winner._creationTime })) {
      winner = row
    }
  }
  for (const row of rows) {
    const isLatest = row._id === winner._id
    if (row.isLatest !== isLatest) await ctx.db.patch(row._id, { isLatest })
  }
}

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
  handler: async (ctx, { pages, filename, ...doc }) => {
    const parsed = parseRevision(filename)
    const documentId = await ctx.db.insert('documents', {
      ...doc,
      filename: parsed.filename,
      family: parsed.family,
      revision: parsed.revision,
      isLatest: false,
    })
    for (const page of pages) {
      await ctx.db.insert('pages', { documentId, page: page.page, text: page.text })
    }
    await markFamilyLatest(ctx, parsed.family)
  },
})
