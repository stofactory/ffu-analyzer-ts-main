// A revised tender file keeps the same name plus ` rev. YYYY-MM-DD` before the extension.
const REV_TOKEN = / rev\. (\d{4}-\d{2}-\d{2})/g

export type ParsedRevision = {
  filename: string
  family: string
  revision: string | null
}

export function parseRevision(filename: string): ParsedRevision {
  const name = filename.normalize('NFC')
  let revision: string | null = null
  const family = name.replace(REV_TOKEN, (_match, date: string) => {
    revision = date
    return ''
  })
  return { filename: name, family, revision }
}

// An undated file is older than any dated revision. ISO dates compare as strings.
// The creation time breaks a tie so one row in the family is current.
export function isNewerRevision(
  candidate: { revision?: string | null; createdAt: number },
  current: { revision?: string | null; createdAt: number },
): boolean {
  const left = candidate.revision ?? ''
  const right = current.revision ?? ''
  if (left !== right) return left > right
  return candidate.createdAt > current.createdAt
}

export type CatalogDoc = {
  filename: string
  family?: string
  revision?: string | null
  isLatest?: boolean
}

// Rows written before this field existed have no flag. Leave them visible until a re-ingest.
export function documentsForChat<T extends CatalogDoc>(docs: T[]): T[] {
  if (!docs.some((doc) => typeof doc.isLatest === 'boolean')) return docs
  return docs.filter((doc) => doc.isLatest === true)
}

export function replacesNote<T extends CatalogDoc>(doc: T, all: readonly T[]): string {
  if (!doc.family) return ''
  const older = all.filter((other) => other !== doc && other.family === doc.family && other.isLatest === false)
  if (older.length === 0) return ''
  const names = [...older]
    .sort((a, b) => (a.revision ?? '').localeCompare(b.revision ?? '') || a.filename.localeCompare(b.filename, 'sv'))
    .map((other) => other.filename)
  return ` (replaces ${names.join(', ')})`
}
