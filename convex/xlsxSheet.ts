// One workbook file stays one document. Each sheet is its own text, split into
// pages only so a search hit stays under the chat clip. Yellow is Excel argb FFFF00,
// the mark this revision uses ("Samtliga revideringar är markerade med gult").

export type SheetCell = { text: string; yellow: boolean }

export type SheetRow = { row: number; cells: SheetCell[] }

export type SheetInput = { name: string; rows: SheetRow[] }

const PAGE_LIMIT = 11000
const CODE_LINE = /^[A-ZÅÄÖ]{2,4}(?:\.\d+)* \|/
const UNIT = /\|\s(?:m3|m2|m|st|kg|tim)\s\|/i

export function isYellowArgb(argb: string | undefined): boolean {
  if (!argb) return false
  const hex = argb.trim().toUpperCase()
  const rgb = hex.length === 8 ? hex.slice(2) : hex
  return rgb === 'FFFF00'
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function rowLine(row: SheetRow): string | null {
  const cells = row.cells.map((cell) => clean(cell.text)).filter(Boolean)
  if (cells.length === 0) return null
  const yellow = row.cells.some((cell) => cell.yellow && clean(cell.text))
  return `r${row.row}${yellow ? ' [REV]' : ''} ${cells.join(' | ')}`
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

function hasUnit(line: string): boolean {
  return UNIT.test(bodyOf(line))
}

// Yellow rows plus the code line above them and, when the yellow row has no
// quantity, the following lines (so byggstaket sits with the inhägnad note).
export function revisionLines(lines: string[]): string[] {
  const picked = new Set<number>()
  for (let i = 0; i < lines.length; i++) {
    if (!isRevLine(lines[i])) continue
    for (let j = i - 1; j >= 0 && i - j <= 12; j--) {
      if (CODE_LINE.test(bodyOf(lines[j]))) {
        picked.add(j)
        break
      }
    }
    picked.add(i)
    if (hasUnit(lines[i])) continue
    let added = 0
    for (let j = i + 1; j < lines.length && added < 8; j++) {
      if (isRevLine(lines[j]) || CODE_LINE.test(bodyOf(lines[j]))) break
      picked.add(j)
      added++
    }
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

export function workbookPages(sheets: SheetInput[]): string[] {
  const pages: string[] = []
  for (const sheet of sheets) {
    const name = sheet.name.trim()
    if (!name) continue
    const lines = sheetLines({ ...sheet, name })
    if (lines.length === 0) continue
    const revised = revisionLines(lines)
    if (revised.length > 0) pages.push(...withRevisionAnchor(chunk(name, revised), revised))
    pages.push(...chunk(name, lines))
  }
  return pages
}
