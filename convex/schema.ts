import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

// Joined text stays in file storage: one FFU PDF can exceed the 1 MiB document cap.
// `pdf` and `pageCount` are optional so rows written before this schema still validate until a re-ingest.
export default defineSchema({
  documents: defineTable({
    filename: v.string(),
    text: v.id('_storage'),
    pdf: v.optional(v.id('_storage')),
    pageCount: v.optional(v.number()),
  }),
  pages: defineTable({
    documentId: v.id('documents'),
    page: v.number(),
    text: v.string(),
  }).index('by_documentId_and_page', ['documentId', 'page']),
})
