import { v } from 'convex/values'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { internalMutation, internalQuery, mutation, query } from './_generated/server'
import { isNewerRevision, parseRevision } from './revisions'
import { searchQueryText, buildSearchText } from './searchText'

const SEARCH_HITS = 8
const READ_PAGE_CAP = 5

async function setPagesLatest(ctx: MutationCtx, documentId: Id<'documents'>, isLatest: boolean) {
  const pages = await ctx.db
    .query('pages')
    .withIndex('by_documentId_and_page', (q) => q.eq('documentId', documentId))
    .collect()
  for (const page of pages) {
    if (page.isLatest !== isLatest) await ctx.db.patch(page._id, { isLatest })
  }
}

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
    if (row.isLatest !== isLatest) {
      await ctx.db.patch(row._id, { isLatest })
      await setPagesLatest(ctx, row._id, isLatest)
    }
  }
}

export const list = query({
  args: {},
  handler: (ctx) => ctx.db.query('documents').collect(),
})

export const getUrl = query({
  args: { pdf: v.id('_storage') },
  handler: (ctx, { pdf }) => ctx.storage.getUrl(pdf),
})

export const getPage = query({
  args: { documentId: v.id('documents'), page: v.number() },
  returns: v.union(
    v.null(),
    v.object({
      filename: v.string(),
      page: v.number(),
      pageCount: v.union(v.number(), v.null()),
      isLatest: v.union(v.boolean(), v.null()),
      text: v.string(),
    }),
  ),
  handler: async (ctx, { documentId, page }) => {
    if (!Number.isInteger(page) || page < 1) return null
    const doc = await ctx.db.get(documentId)
    if (!doc) return null
    const row = await ctx.db
      .query('pages')
      .withIndex('by_documentId_and_page', (q) => q.eq('documentId', documentId).eq('page', page))
      .unique()
    if (!row) return null
    return {
      filename: doc.filename,
      page: row.page,
      pageCount: doc.pageCount ?? null,
      isLatest: doc.isLatest ?? null,
      text: row.text,
    }
  },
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
    await markFamilyLatest(ctx, parsed.family)
    const stored = await ctx.db.get(documentId)
    const isLatest = stored?.isLatest === true
    for (const page of pages) {
      const searchText = buildSearchText(page.text)
      await ctx.db.insert('pages', {
        documentId,
        page: page.page,
        text: page.text,
        isLatest,
        ...(searchText ? { searchText } : {}),
      })
    }
  },
})

export const replacePages = internalMutation({
  args: {
    documentId: v.id('documents'),
    text: v.id('_storage'),
    pageCount: v.number(),
    pages: v.array(v.object({ page: v.number(), text: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, { documentId, text, pageCount, pages }) => {
    const doc = await ctx.db.get(documentId)
    if (!doc) throw new Error('Missing document')
    const previousText = doc.text
    await ctx.db.patch(documentId, { text, pageCount })
    const existing = await ctx.db
      .query('pages')
      .withIndex('by_documentId_and_page', (q) => q.eq('documentId', documentId))
      .collect()
    for (const page of existing) await ctx.db.delete(page._id)
    const isLatest = doc.isLatest === true
    for (const page of pages) {
      const searchText = buildSearchText(page.text)
      await ctx.db.insert('pages', {
        documentId,
        page: page.page,
        text: page.text,
        isLatest,
        ...(searchText ? { searchText } : {}),
      })
    }
    await ctx.storage.delete(previousText)
    return null
  },
})

export const searchPages = internalQuery({
  args: { query: v.string() },
  handler: async (ctx, { query }) => {
    const prepared = searchQueryText(query)
    if (!prepared) return []
    const hits = await ctx.db
      .query('pages')
      .withSearchIndex('search_text', (q) => q.search('searchText', prepared).eq('isLatest', true))
      .take(SEARCH_HITS)
    const results: { documentId: Id<'documents'>; filename: string; page: number; text: string }[] = []
    for (const hit of hits) {
      const doc = await ctx.db.get(hit.documentId)
      if (!doc || doc.isLatest === false) continue
      results.push({ documentId: hit.documentId, filename: doc.filename, page: hit.page, text: hit.text })
    }
    return results
  },
})

export const readPages = internalQuery({
  args: { documentId: v.id('documents'), pages: v.array(v.number()) },
  handler: async (ctx, { documentId, pages }) => {
    const doc = await ctx.db.get(documentId)
    if (!doc || doc.isLatest === false) return null
    const wanted = [...new Set(pages.filter((page) => Number.isInteger(page) && page >= 1))].slice(0, READ_PAGE_CAP)
    const found: { page: number; text: string }[] = []
    for (const page of wanted) {
      const row = await ctx.db
        .query('pages')
        .withIndex('by_documentId_and_page', (q) => q.eq('documentId', documentId).eq('page', page))
        .unique()
      if (row) found.push({ page: row.page, text: row.text })
    }
    return { filename: doc.filename, pages: found }
  },
})
