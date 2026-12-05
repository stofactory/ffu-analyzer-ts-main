import ExcelJS from 'exceljs'
import { isYellowArgb, workbookPages, type SheetInput, type SheetRow } from './xlsxSheet.ts'

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return ''
  return String(Math.round(value * 1000) / 1000)
}

function cellArgb(cell: ExcelJS.Cell): string | undefined {
  const fill = cell.fill
  if (!fill || fill.type !== 'pattern') return undefined
  return fill.fgColor?.argb
}

function cellString(cell: ExcelJS.Cell): string {
  const value = cell.value
  if (typeof value === 'number') return formatNumber(value)
  if (value && typeof value === 'object' && 'result' in value && typeof value.result === 'number') return formatNumber(value.result)
  try {
    return cell.text ?? ''
  } catch {
    return ''
  }
}

function sheetRows(sheet: ExcelJS.Worksheet): SheetRow[] {
  const rows: SheetRow[] = []
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const cells: SheetRow['cells'] = []
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.isMerged && cell.master.address !== cell.address) return
      const text = cellString(cell).replace(/\s+/g, ' ').trim()
      if (!text) return
      cells.push({ column: cell.address.replace(/\d+$/, ''), text, yellow: isYellowArgb(cellArgb(cell)) })
    })
    if (cells.length > 0) rows.push({ row: row.number, cells })
  })
  return rows
}

export async function readWorkbook(bytes: Uint8Array): Promise<SheetInput[]> {
  const workbook = new ExcelJS.Workbook()
  const packed = Buffer.from(bytes)
  await workbook.xlsx.load(packed as unknown as Parameters<typeof workbook.xlsx.load>[0])
  const sheets: SheetInput[] = []
  for (const sheet of workbook.worksheets) {
    const rows = sheetRows(sheet)
    if (rows.length === 0) continue
    sheets.push({ name: sheet.name.trim(), rows })
  }
  return sheets
}

export async function xlsxPages(bytes: Uint8Array, previous?: Uint8Array): Promise<string[]> {
  const sheets = await readWorkbook(bytes)
  const prior = previous ? await readWorkbook(previous) : []
  return workbookPages(sheets, prior)
}
