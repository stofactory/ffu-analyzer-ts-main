import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

// Joined text stays in file storage: one FFU PDF can exceed the 1 MiB document cap.
// `pdf`, `pageCount`, `family`, `revision`, and `isLatest` are optional so rows written
// before this schema still validate. Chat hides older copies only after a re-ingest sets `isLatest`.
// `pages.searchText` and `pages.isLatest` are optional for the same reason. Search returns
// nothing for those rows until a re-ingest writes the stemmed text and the latest flag.
export default defineSchema({
  documents: defineTable({
    filename: v.string(),
    text: v.id('_storage'),
    pdf: v.optional(v.id('_storage')),
    pageCount: v.optional(v.number()),
    family: v.optional(v.string()),
    revision: v.optional(v.union(v.string(), v.null())),
    isLatest: v.optional(v.boolean()),
  }).index('by_family', ['family']),
  pages: defineTable({
    documentId: v.id('documents'),
    page: v.number(),
    text: v.string(),
    searchText: v.optional(v.string()),
    isLatest: v.optional(v.boolean()),
  })
    .index('by_documentId_and_page', ['documentId', 'page'])
    .searchIndex('search_text', {
      searchField: 'searchText',
      filterFields: ['isLatest', 'documentId'],
    }),
})
