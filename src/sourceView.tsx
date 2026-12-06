import { useEffect, useRef } from 'react'
import { quoteSpan } from '../convex/citations'

export type Citation = {
  n: number
  documentId: string
  page: number
  quote: string
  status: 'verified' | 'repaired_page' | 'repaired_doc' | 'superseded' | 'rejected'
  note: string
}

export type AnswerCite = {
  answerIndex: number
  question: string
  n: number
  quote: string
  documentId: string
  page: number
}

type ChatTurn =
  | { role: 'user'; content: string }
  | { role: 'assistant'; citations: Citation[] }

export function markFor(status: Citation['status']): string | null {
  if (status === 'repaired_page' || status === 'repaired_doc') return 'repaired'
  if (status === 'superseded') return 'superseded'
  if (status === 'rejected') return 'rejected'
  return null
}

function motion(): ScrollBehavior {
  if (typeof window === 'undefined') return 'auto'
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

export function citesForPage(messages: readonly ChatTurn[], documentId: string, page: number): AnswerCite[] {
  const found: AnswerCite[] = []
  let question = ''
  messages.forEach((message, answerIndex) => {
    if (message.role === 'user') {
      question = message.content
      return
    }
    for (const citation of message.citations) {
      if (citation.status === 'rejected') continue
      if (citation.documentId !== documentId || citation.page !== page) continue
      found.push({
        answerIndex,
        question,
        n: citation.n,
        quote: citation.quote,
        documentId: citation.documentId,
        page: citation.page,
      })
    }
  })
  return found
}

export function CitationChip({
  citation,
  filename,
  open,
  onOpen,
}: {
  citation: Citation
  filename?: string
  open: boolean
  onOpen: (citation: Citation) => void
}) {
  const mark = markFor(citation.status)
  const title = [citation.note, citation.quote].filter(Boolean).join(' — ')
  const label = [`Source ${citation.n}`, `page ${citation.page}`, filename, mark].filter(Boolean).join(', ')
  const body = (
    <>
      <span>[{citation.n}]</span>
      <span>s. {citation.page}</span>
      {mark ? <span className="chip-mark">{mark}</span> : null}
    </>
  )
  if (citation.status === 'rejected') {
    return <span className={`chip status-${citation.status}`} title={title} aria-label={label}>{body}</span>
  }
  return (
    <button
      type="button"
      className={open ? `chip status-${citation.status} chip-open` : `chip status-${citation.status}`}
      title={title}
      aria-label={`${label}, opens the page`}
      aria-expanded={open}
      aria-controls="source-view"
      onClick={() => onOpen(citation)}
    >
      {body}
    </button>
  )
}

export function AnswerText({
  answer,
  citations,
  nameFor,
  openN,
  onOpen,
}: {
  answer: string
  citations: Citation[]
  nameFor: (documentId: string) => string | undefined
  openN: number | null
  onOpen: (citation: Citation) => void
}) {
  const parts = answer.split(/\[(\d+)\]/g)
  const mentioned = new Set<number>()
  const body = parts.map((part, index) => {
    if (index % 2 === 0) return <span key={index}>{part}</span>
    const n = Number(part)
    mentioned.add(n)
    const citation = citations.find((item) => item.n === n)
    if (!citation) return <span key={index}>[{part}]</span>
    return (
      <CitationChip
        key={index}
        citation={citation}
        filename={nameFor(citation.documentId)}
        open={openN === citation.n}
        onOpen={onOpen}
      />
    )
  })
  const extra = citations.filter((citation) => !mentioned.has(citation.n))
  return (
    <>
      {body}
      {extra.map((citation) => (
        <CitationChip
          key={`extra-${citation.n}`}
          citation={citation}
          filename={nameFor(citation.documentId)}
          open={openN === citation.n}
          onOpen={onOpen}
        />
      ))}
    </>
  )
}

function HighlightedPage({ text, span }: { text: string; span: { start: number; end: number } | null }) {
  const markRef = useRef<HTMLElement>(null)
  useEffect(() => {
    markRef.current?.scrollIntoView({ block: 'center', behavior: motion() })
  }, [text, span?.start, span?.end])
  if (!span) return <>{text}</>
  return (
    <>
      {text.slice(0, span.start)}
      <mark ref={markRef} className="quote">{text.slice(span.start, span.end)}</mark>
      {text.slice(span.end)}
    </>
  )
}

export function SourcePage({
  filename,
  page,
  pageCount,
  text,
  older,
  quote,
  span,
  note,
  cites,
  active,
  loading,
  missing,
  onPage,
  onBack,
  onClose,
  onSelect,
}: {
  filename: string
  page: number
  pageCount: number | null
  text: string
  older: boolean
  quote: string
  span: { start: number; end: number } | null
  note: string
  cites: AnswerCite[]
  active: { answerIndex: number; n: number }
  loading: boolean
  missing: boolean
  onPage: (page: number) => void
  onBack: () => void
  onClose: () => void
  onSelect: (cite: AnswerCite) => void
}) {
  const pageLabel = pageCount ? `Page ${page} of ${pageCount}` : `Page ${page}`
  const canPrev = page > 1
  const canNext = !loading && !missing && (pageCount === null || page < pageCount)
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!window.matchMedia('(max-width: 40rem)').matches) return
    document.getElementById('source-view')?.scrollIntoView({ block: 'start', behavior: motion() })
  }, [])
  return (
    <aside id="source-view" className="viewer" aria-label="Cited page">
      <div className="viewer-bar">
        <div className="viewer-actions">
          <button type="button" className="primary" onClick={onBack}>Back to answer</button>
          <button type="button" className="secondary" onClick={onClose}>Close</button>
        </div>
        <h2>{filename}</h2>
        <p className="section-note">{pageLabel}{older ? ' · older copy, left out of answers' : ''}</p>
        <div className="pager">
          <button type="button" className="secondary" disabled={!canPrev} onClick={() => onPage(page - 1)}>Previous page</button>
          <button type="button" className="secondary" disabled={!canNext} onClick={() => onPage(page + 1)}>Next page</button>
        </div>
        <h3>Answers that cite this page</h3>
        {cites.length === 0 ? (
          <p className="section-note">No answer in this chat cites this page.</p>
        ) : (
          <ul className="cite-list">
            {cites.map((cite) => {
              const current = cite.answerIndex === active.answerIndex && cite.n === active.n
              return (
                <li key={`${cite.answerIndex}-${cite.n}`}>
                  <button
                    type="button"
                    className={current ? 'cite-jump current' : 'cite-jump'}
                    aria-current={current ? 'true' : undefined}
                    onClick={() => onSelect(cite)}
                  >
                    <span className="cite-back">Back to this answer</span>
                    <span className="cite-q">{cite.question || 'This answer'}</span>
                    <span className="cite-excerpt">{cite.quote}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {note ? <p className="section-note">{note}</p> : null}
      {loading ? (
        <p className="status" role="status">Loading the page.</p>
      ) : missing ? (
        <p className="status" role="status">This page is not in the loaded package.</p>
      ) : (
        <>
          <p className="quote-caption">
            {span ? 'The yellow text is the quote this answer used.' : quote ? 'The quote could not be marked in the stored page text.' : 'No quote is highlighted on this page.'}
          </p>
          <div className="page-text">
            <HighlightedPage text={text} span={span} />
          </div>
        </>
      )}
    </aside>
  )
}
