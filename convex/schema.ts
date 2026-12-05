import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

// Extracted text lives in file storage: Convex documents are capped at 1 MiB, and a single FFU PDF can exceed that.
export default defineSchema({
  documents: defineTable({ filename: v.string(), text: v.id('_storage') }),
})
