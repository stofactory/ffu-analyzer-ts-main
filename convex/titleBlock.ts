const HEADER_WINDOW = 15
const REPEAT_RATIO = 0.9
const MIN_HEADER_LINE = 8
// Below this length the same 90% rule deletes requirement lines and table headers, not a running title.
const MIN_PAGES = 10
// Printed page token, e.g. "30 (40)" or "2025-04-08 30 (40)". It changes every page, so it is not part of the repeated title block.
const PAGE_MARKER = /\d+\s*\(\s*\d+\s*\)/

function isCodeColumnHeader(line: string): boolean {
  return line.includes('KOD') && line.includes('BENÄMNING')
}

function leadingLines(page: string): string[] {
  const lines: string[] = []
  for (const line of page.split('\n')) {
    const key = line.trim()
    if (!key) continue
    lines.push(key)
    if (lines.length === HEADER_WINDOW) break
  }
  return lines
}

// Drop the title block that a PDF repeats at the top of nearly every page.
// Cover sheets often omit it, so a line qualifies when it appears in the leading window of at least 90% of pages.
// PDFs under MIN_PAGES are left intact: on a 2–3 page file the repeated lines are the body.
export function stripRepeatedTitleBlock(pages: string[]): string[] {
  if (pages.length < MIN_PAGES) return pages
  const counts = new Map<string, number>()
  for (const page of pages) {
    const seen = new Set<string>()
    for (const line of leadingLines(page)) {
      if (line.length < MIN_HEADER_LINE || PAGE_MARKER.test(line) || isCodeColumnHeader(line) || seen.has(line)) continue
      seen.add(line)
      counts.set(line, (counts.get(line) ?? 0) + 1)
    }
  }
  const need = Math.ceil(pages.length * REPEAT_RATIO)
  const header = new Set([...counts].filter(([, n]) => n >= need).map(([line]) => line))
  if (header.size === 0) return pages
  return pages.map((page) => {
    let seen = 0
    const kept: string[] = []
    for (const line of page.split('\n')) {
      const key = line.trim()
      if (key && seen < HEADER_WINDOW) {
        seen++
        if (header.has(key) && !PAGE_MARKER.test(key) && !isCodeColumnHeader(key)) continue
      }
      kept.push(line)
    }
    return kept.join('\n').trim()
  })
}
