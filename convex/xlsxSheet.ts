// One workbook file stays one document. Each sheet is its own text, split into
// pages only so a search hit stays under the chat clip. Yellow is Excel argb FFFF00,
// the mark this revision uses ("Samtliga revideringar är markerade med gult").
// A changed enhet or mängd is written on the revised row as `tidigare <value>`.
// [REV] stays reserved for a yellow cell.

export type SheetCell = { column: string; text: string; yellow: boolean }

export type SheetRow = { row: number; cells: SheetCell[]; previous?: string }

export type SheetInput = { name: string; rows: SheetRow[] }

const PAGE_LIMIT = 11000
const CODE_LINE = /^[A-ZÅÄÖ]{2,4}(?:\.\d+)* \|/
const DASH = /^(?:|-|–|—)$/

export function isYellowArgb(argb: string | undefined): boolean {
  if (!argb) return false
  const hex = argb.trim().toUpperCase()
  const rgb = hex.length === 8 ? hex.slice(2) : hex
  return rgb === 'FFFF00'
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function columnIndex(column: string): number {
  let index = 0
  for (const char of column.toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64)
  return index
}

export function rowLine(row: SheetRow): string | null {
  const cells = [...row.cells]
    .sort((a, b) => columnIndex(a.column) - columnIndex(b.column))
    .map((cell) => clean(cell.text))
    .filter(Boolean)
  if (cells.length === 0) return null
  const yellow = row.cells.some((cell) => cell.yellow && clean(cell.text))
  const previous = row.previous ? ` | tidigare ${row.previous}` : ''
  return `r${row.row}${yellow ? ' [REV]' : ''} ${cells.join(' | ')}${previous}`
}

export function sheetLines(sheet: SheetInput): string[] {
  return [...sheet.rows]
    .sort((a, b) => a.row - b.row)
    .map(rowLine)
    .filter((line): line is string => line !== null)
}

export function sheetText(sheet: SheetInput): string {
  return sheetLines(sheet).join('\n')
}

function bodyOf(line: string): string {
  return line.replace(/^r\d+(?: \[REV\])? /, '')
}

function isRevLine(line: string): boolean {
  return /^r\d+ \[REV\] /.test(line)
}

function isChangeLine(line: string): boolean {
  return isRevLine(line) || line.includes(' | tidigare ')
}

// Yellow rows and rows whose enhet or mängd changed, plus the code line above them.
export function revisionLines(lines: string[]): string[] {
  const picked = new Set<number>()
  for (let i = 0; i < lines.length; i++) {
    if (!isChangeLine(lines[i])) continue
    for (let j = i - 1; j >= 0 && i - j <= 12; j--) {
      if (CODE_LINE.test(bodyOf(lines[j]))) {
        picked.add(j)
        break
      }
    }
    picked.add(i)
  }
  return [...picked].sort((a, b) => a - b).map((index) => lines[index])
}

function chunk(sheetName: string, lines: string[]): string[] {
  const header = `Blad: ${sheetName}`
  const chunks: string[][] = []
  let buf = [header]
  let size = header.length + 1
  for (const line of lines) {
    const next = line.length + 1
    if (buf.length > 1 && size + next > PAGE_LIMIT) {
      chunks.push(buf)
      buf = [header]
      size = header.length + 1
    }
    buf.push(line)
    size += next
  }
  if (buf.length > 1) chunks.push(buf)
  return chunks.map((part) => part.join('\n'))
}

function withRevisionAnchor(parts: string[], lines: string[]): string[] {
  const anchor = lines.find((line) => isRevLine(line) && line.toLowerCase().includes('revidering'))
  if (!anchor) return parts
  return parts.map((part) => {
    if (part.includes(anchor)) return part
    const headerEnd = part.indexOf('\n')
    if (headerEnd < 0) return part
    return `${part.slice(0, headerEnd)}\n${anchor}${part.slice(headerEnd)}`
  })
}

type QuantityHeader = { headerRow: number; code: string; text: string; unit: string; qty: string }

function findHeader(sheet: SheetInput): QuantityHeader | null {
  for (const row of sheet.rows) {
    const by = new Map(row.cells.map((cell) => [clean(cell.text).toUpperCase(), cell.column]))
    const unit = by.get('ENHET')
    const qty = by.get('MÄNGD')
    if (!unit || !qty) continue
    return { headerRow: row.row, code: by.get('KOD') ?? 'A', text: by.get('TEXT') ?? 'C', unit, qty }
  }
  return null
}

function cellText(row: SheetRow, column: string): string {
  return row.cells.find((cell) => cell.column === column)?.text ?? ''
}

function blankish(text: string): string {
  const trimmed = clean(text)
  return DASH.test(trimmed) ? '' : trimmed
}

function normKey(text: string): string {
  return clean(text).normalize('NFC').toLocaleLowerCase('sv-SE')
}

function formatPrevious(qty: string, unit: string): string {
  if (qty && unit) return `${qty} ${unit}`
  return qty || unit || 'tom'
}

function rowKey(row: SheetRow, header: QuantityHeader, parent: string): { key: string; parent: string } {
  const own = normKey(cellText(row, header.code))
  const nextParent = own || parent
  const text = normKey(cellText(row, header.text))
  const key = own ? `code:${own}` : text ? `under:${nextParent}|${text}` : ''
  return { key, parent: nextParent }
}

// Match the older sheet by code, or by description under the current code.
// Row numbers move between revisions, so they are not the key.
export function withPreviousQuantities(revised: SheetInput, previous: SheetInput | undefined): SheetInput {
  if (!previous) return revised
  const nextHeader = findHeader(revised)
  const prevHeader = findHeader(previous)
  if (!nextHeader || !prevHeader) return revised
  const buckets = new Map<string, SheetRow[]>()
  let parent = ''
  for (const row of [...previous.rows].sort((a, b) => a.row - b.row)) {
    if (row.row <= prevHeader.headerRow) continue
    const keyed = rowKey(row, prevHeader, parent)
    parent = keyed.parent
    if (!keyed.key) continue
    const list = buckets.get(keyed.key)
    if (list) list.push(row)
    else buckets.set(keyed.key, [row])
  }
  parent = ''
  const rows: SheetRow[] = []
  for (const row of [...revised.rows].sort((a, b) => a.row - b.row)) {
    if (row.row <= nextHeader.headerRow) {
      rows.push(row)
      continue
    }
    const keyed = rowKey(row, nextHeader, parent)
    parent = keyed.parent
    const old = keyed.key ? buckets.get(keyed.key)?.shift() : undefined
    if (!old) {
      rows.push(row)
      continue
    }
    const nextUnit = blankish(cellText(row, nextHeader.unit))
    const nextQty = blankish(cellText(row, nextHeader.qty))
    const prevUnit = blankish(cellText(old, prevHeader.unit))
    const prevQty = blankish(cellText(old, prevHeader.qty))
    if (nextUnit === prevUnit && nextQty === prevQty) {
      rows.push(row)
      continue
    }
    rows.push({ ...row, previous: formatPrevious(prevQty, prevUnit) })
  }
  return { ...revised, rows }
}

export function workbookPages(sheets: SheetInput[], previous: SheetInput[] = []): string[] {
  const prior = new Map(previous.map((sheet) => [sheet.name.trim(), sheet]))
  const pages: string[] = []
  for (const sheet of sheets) {
    const name = sheet.name.trim()
    if (!name) continue
    const lines = sheetLines(withPreviousQuantities({ ...sheet, name }, prior.get(name)))
    if (lines.length === 0) continue
    const revised = revisionLines(lines)
    if (revised.length > 0) pages.push(...withRevisionAnchor(chunk(name, revised), revised))
    pages.push(...chunk(name, lines))
  }
  return pages
}
