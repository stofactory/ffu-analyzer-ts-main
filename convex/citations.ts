import { isNewerRevision } from './revisions'

export const MAX_QUOTE_WORDS = 25

export type CitationStatus = 'verified' | 'repaired_page' | 'repaired_doc' | 'superseded' | 'rejected'

export type CitationDraft = {
  n: number
  documentId: string
  page: number
  quote: string
}

export type CorpusPage = {
  page: number
  text: string
}

// documentId is the only identity. Filename is not an input.
export type CorpusDocument = {
  documentId: string
  family?: string | null
  revision?: string | null
  createdAt?: number
  pages: readonly CorpusPage[]
}

export type VerifiedCitation = {
  n: number
  documentId: string
  page: number
  quote: string
  status: CitationStatus
  note: string
}

const DASHES = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D]/g
const DASH_CHAR = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D]/

// NFKC, then dashes, then a hyphen that only exists to break a word at a line end, then whitespace.
export function normalizeCitationText(text: string): string {
  const compatible = text.normalize('NFKC').replace(/\u00AD/g, '')
  const dashed = compatible.replace(DASHES, '-')
  const joined = dashed.replace(/(\p{L})-[\t \u00A0]*\r?\n[\t \u00A0]*(\p{L})/gu, '$1$2')
  return joined.replace(/\s+/g, ' ').trim()
}

type MappedText = { text: string; from: number[]; to: number[] }

function sliceMapped(mapped: MappedText, start: number, end: number): MappedText {
  return {
    text: mapped.text.slice(start, end),
    from: mapped.from.slice(start, end),
    to: mapped.to.slice(start, end),
  }
}

function concatMapped(parts: MappedText[]): MappedText {
  return {
    text: parts.map((part) => part.text).join(''),
    from: parts.flatMap((part) => part.from),
    to: parts.flatMap((part) => part.to),
  }
}

// Same steps as normalizeCitationText, with each normalized code unit pointing back at the stored page.
function normalizeMapped(text: string): MappedText {
  const from: number[] = []
  const to: number[] = []
  let out = ''
  let i = 0
  while (i < text.length) {
    const cp = text.codePointAt(i)!
    let j = i + (cp > 0xffff ? 2 : 1)
    let norm = text.slice(i, j).normalize('NFKC')
    while (j < text.length) {
      const nextCp = text.codePointAt(j)!
      const nextLen = nextCp > 0xffff ? 2 : 1
      const extendedNorm = text.slice(i, j + nextLen).normalize('NFKC')
      const restNorm = text.slice(j, j + nextLen).normalize('NFKC')
      if (extendedNorm === norm + restNorm) break
      j += nextLen
      norm = extendedNorm
    }
    const cleaned = norm.replace(/\u00AD/g, '')
    for (let k = 0; k < cleaned.length; k++) {
      from.push(i)
      to.push(j)
    }
    out += cleaned
    i = j
  }
  return trimMapped(collapseSpace(joinLineHyphens(foldDashes({ text: out, from, to }))))
}

function foldDashes(mapped: MappedText): MappedText {
  let text = ''
  for (let i = 0; i < mapped.text.length; i++) text += DASH_CHAR.test(mapped.text[i]) ? '-' : mapped.text[i]
  return { text, from: mapped.from, to: mapped.to }
}

function joinLineHyphens(mapped: MappedText): MappedText {
  const re = /(\p{L})-[\t \u00A0]*\r?\n[\t \u00A0]*(\p{L})/gu
  const parts: MappedText[] = []
  let last = 0
  for (const match of mapped.text.matchAll(re)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    const firstLen = match[1].length
    const secondLen = match[2].length
    parts.push(sliceMapped(mapped, last, start + firstLen))
    parts.push(sliceMapped(mapped, end - secondLen, end))
    last = end
  }
  parts.push(sliceMapped(mapped, last, mapped.text.length))
  return concatMapped(parts)
}

function collapseSpace(mapped: MappedText): MappedText {
  const parts: MappedText[] = []
  let last = 0
  for (const match of mapped.text.matchAll(/\s+/g)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    if (start > last) parts.push(sliceMapped(mapped, last, start))
    parts.push({ text: ' ', from: [mapped.from[start]], to: [mapped.to[end - 1]] })
    last = end
  }
  if (last < mapped.text.length) parts.push(sliceMapped(mapped, last, mapped.text.length))
  return concatMapped(parts)
}

function trimMapped(mapped: MappedText): MappedText {
  let start = 0
  let end = mapped.text.length
  while (start < end && /\s/.test(mapped.text[start])) start += 1
  while (end > start && /\s/.test(mapped.text[end - 1])) end -= 1
  return sliceMapped(mapped, start, end)
}

type LocatedPage = {
  documentId: string
  page: number
  text: string
}

function wordCount(text: string): number {
  return text ? text.split(' ').length : 0
}

function numberTokens(text: string): string[] {
  return [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map((match) => match[0].replace(',', '.'))
}

function letters(token: string): string {
  return token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').toLocaleLowerCase('sv-SE')
}

function levenshteinAtMostOne(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  const prev = new Array<number>(b.length + 1)
  const curr = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    let rowMin = curr[0]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
      if (curr[j] < rowMin) rowMin = curr[j]
    }
    if (rowMin > 1) return false
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j]
  }
  return prev[b.length] <= 1
}

function hasDigit(token: string): boolean {
  return /\d/.test(token)
}

// A number token has to be the same token. Other words may slip by one character.
function sameToken(quoteToken: string, pageToken: string): boolean {
  if (hasDigit(quoteToken) || hasDigit(pageToken)) return quoteToken === pageToken
  const left = letters(quoteToken)
  const right = letters(pageToken)
  if (!left || !right) return quoteToken === pageToken
  if (left === right) return true
  return left.length >= 6 && right.length >= 6 && levenshteinAtMostOne(left, right)
}

// Every number in the quote has to occur as its own number on the page.
// "20" does not satisfy a quote that says "2", and a later "20" does not stand in for a "1" in place.
function numbersAlign(quote: string, page: string): boolean {
  const pending = numberTokens(page)
  for (const number of numberTokens(quote)) {
    const index = pending.indexOf(number)
    if (index < 0) return false
    pending.splice(index, 1)
  }
  return true
}

function nearMatch(quote: string, page: string): boolean {
  if (!numbersAlign(quote, page)) return false
  const quoteTokens = quote.split(' ').filter(Boolean)
  const pageTokens = page.split(' ').filter(Boolean)
  if (quoteTokens.length === 0) return false
  const maxSpan = quoteTokens.length + 2
  for (let start = 0; start < pageTokens.length; start++) {
    if (align(quoteTokens, pageTokens.slice(start, start + maxSpan))) return true
  }
  return false
}

function align(quoteTokens: string[], window: string[]): boolean {
  let index = 0
  let misses = 0
  for (const token of quoteTokens) {
    let found = -1
    const limit = Math.min(window.length, index + 3)
    for (let cursor = index; cursor < limit; cursor++) {
      if (sameToken(token, window[cursor])) {
        found = cursor
        break
      }
    }
    if (found < 0) {
      if (hasDigit(token)) return false
      misses += 1
      if (misses > 1) return false
      continue
    }
    index = found + 1
  }
  return true
}

function alignSpan(
  quoteTokens: string[],
  window: readonly { token: string; start: number; end: number }[],
): { start: number; end: number } | null {
  let index = 0
  let misses = 0
  let first = -1
  let last = -1
  for (const token of quoteTokens) {
    let found = -1
    const limit = Math.min(window.length, index + 3)
    for (let cursor = index; cursor < limit; cursor++) {
      if (sameToken(token, window[cursor].token)) {
        found = cursor
        break
      }
    }
    if (found < 0) {
      if (hasDigit(token)) return null
      misses += 1
      if (misses > 1) return null
      continue
    }
    if (first < 0) first = window[found].start
    last = window[found].end
    index = found + 1
  }
  if (first < 0 || last <= first) return null
  return { start: first, end: last }
}

function isLetterOrDigit(char: string): boolean {
  return /[\p{L}\p{N}]/u.test(char)
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && /\p{Nd}/u.test(char)
}

// An exact hit needs a non-letter, non-digit boundary. A comma or dot glued to a digit is part of the number, so "1" does not match "11" or "1,5".
function boundedExactAt(page: string, quote: string): number {
  if (!quote) return -1
  let from = 0
  while (from <= page.length - quote.length) {
    const at = page.indexOf(quote, from)
    if (at < 0) return -1
    const end = at + quote.length
    const before = at > 0 ? page[at - 1] : ''
    const after = end < page.length ? page[end] : ''
    const beforeOk = before === '' || (!isLetterOrDigit(before) && !((before === ',' || before === '.') && isDigit(page[at])))
    const afterOk = after === '' || (!isLetterOrDigit(after) && !((after === ',' || after === '.') && isDigit(page[end + 1])))
    if (beforeOk && afterOk) return at
    from = at + 1
  }
  return -1
}

function boundedExact(page: string, quote: string): boolean {
  return boundedExactAt(page, quote) >= 0
}

function tokenOffsets(page: string): { token: string; start: number; end: number }[] {
  const offsets: { token: string; start: number; end: number }[] = []
  for (const match of page.matchAll(/\S+/g)) {
    const start = match.index ?? 0
    offsets.push({ token: match[0], start, end: start + match[0].length })
  }
  return offsets
}

function nearMatchRange(quote: string, page: string): { start: number; end: number } | null {
  if (!numbersAlign(quote, page)) return null
  const quoteTokens = quote.split(' ').filter(Boolean)
  const offsets = tokenOffsets(page)
  if (quoteTokens.length === 0 || offsets.length === 0) return null
  const maxSpan = quoteTokens.length + 2
  for (let start = 0; start < offsets.length; start++) {
    const span = alignSpan(quoteTokens, offsets.slice(start, start + maxSpan))
    if (span) return span
  }
  return null
}

// Where the verified quote sits in the stored page. Offsets are into that stored text.
export function quoteSpan(pageText: string, quote: string): { start: number; end: number } | null {
  const mapped = normalizeMapped(pageText)
  const normalizedQuote = normalizeCitationText(quote)
  if (!normalizedQuote || mapped.text.length === 0) return null
  if (mapped.from.length !== mapped.text.length || mapped.to.length !== mapped.text.length) return null
  const exactAt = boundedExactAt(mapped.text, normalizedQuote)
  const range = exactAt >= 0
    ? { start: exactAt, end: exactAt + normalizedQuote.length }
    : nearMatchRange(normalizedQuote, mapped.text)
  if (!range || range.end <= range.start) return null
  const start = mapped.from[range.start]
  const end = mapped.to[range.end - 1]
  if (start === undefined || end === undefined || end <= start) return null
  return { start, end }
}

function pageMatches(quote: string, page: string): boolean {
  return boundedExact(page, quote) || nearMatch(quote, page)
}

function locate(pages: readonly LocatedPage[], quote: string): LocatedPage | undefined {
  const ordered = [...pages].sort((a, b) => a.documentId.localeCompare(b.documentId) || a.page - b.page)
  return ordered.find((page) => boundedExact(page.text, quote)) ?? ordered.find((page) => nearMatch(quote, page.text))
}

function flatten(docs: readonly CorpusDocument[]): LocatedPage[] {
  const pages: LocatedPage[] = []
  for (const doc of docs) {
    for (const page of doc.pages) pages.push({ documentId: doc.documentId, page: page.page, text: normalizeCitationText(page.text) })
  }
  return pages
}

function isNewerDocument(candidate: CorpusDocument, cited: CorpusDocument): boolean {
  if (!cited.family || candidate.family !== cited.family || candidate.documentId === cited.documentId) return false
  return isNewerRevision(
    { revision: candidate.revision ?? null, createdAt: candidate.createdAt ?? 0 },
    { revision: cited.revision ?? null, createdAt: cited.createdAt ?? 0 },
  )
}

function rejected(draft: CitationDraft, note: string): VerifiedCitation {
  return { n: draft.n, documentId: draft.documentId, page: draft.page, quote: draft.quote, status: 'rejected', note }
}

function found(
  draft: CitationDraft,
  hit: LocatedPage,
  status: Exclude<CitationStatus, 'rejected'>,
  note: string,
): VerifiedCitation {
  return { n: draft.n, documentId: hit.documentId, page: hit.page, quote: draft.quote, status, note }
}

export function verify(draft: CitationDraft, corpus: readonly CorpusDocument[]): VerifiedCitation {
  const quote = normalizeCitationText(draft.quote)
  if (!quote) return rejected(draft, 'Quote is empty.')
  if (wordCount(quote) > MAX_QUOTE_WORDS) return rejected(draft, 'Quote is longer than 25 words.')

  const cited = corpus.find((doc) => doc.documentId === draft.documentId)
  const citedPages = cited ? flatten([cited]) : []
  const citedPage = citedPages.find((page) => page.page === draft.page)
  if (citedPage && pageMatches(quote, citedPage.text)) {
    return found(draft, citedPage, 'verified', 'Quote matches the cited page.')
  }

  const sameDocument = locate(citedPages.filter((page) => page.page !== draft.page), quote)
  if (sameDocument) return found(draft, sameDocument, 'repaired_page', `Quote matches page ${sameDocument.page} of the same document.`)

  const newer = cited ? corpus.filter((doc) => isNewerDocument(doc, cited)) : []
  const newerIds = new Set(newer.map((doc) => doc.documentId))
  const elsewhere = corpus.filter((doc) => doc.documentId !== draft.documentId && !newerIds.has(doc.documentId))
  const otherDocument = locate(flatten(elsewhere), quote)
  if (otherDocument) return found(draft, otherDocument, 'repaired_doc', 'Quote matches another document.')

  const newerPage = locate(flatten(newer), quote)
  if (newerPage) return found(draft, newerPage, 'superseded', 'Quote matches a newer revision.')

  return rejected(draft, 'Quote does not match a checked page.')
}
