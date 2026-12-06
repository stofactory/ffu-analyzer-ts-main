import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AnswerText, SourcePage, citesForPage, type Citation } from './sourceView'

const quote = 'vite med ett belopp av 1 % av entreprenadsumman'

const verified: Citation = {
  n: 1,
  documentId: 'doc-af',
  page: 30,
  quote,
  status: 'verified',
  note: 'Quote matches the cited page.',
}

const rejected: Citation = {
  n: 2,
  documentId: 'doc-af',
  page: 30,
  quote: '20 % av entreprenadsumman',
  status: 'rejected',
  note: 'Quote does not match a checked page.',
}

describe('source view', () => {
  it('renders a verified citation as a button and leaves a rejected citation as plain text', () => {
    const html = renderToStaticMarkup(
      <AnswerText
        answer="Vite gäller [1]. En påhittad siffra [2]."
        citations={[verified, rejected]}
        nameFor={() => '09.1 AF Ekalunds Industriområde.pdf'}
        openN={null}
        onOpen={() => {}}
      />,
    )
    expect(html.match(/<button/g)?.length).toBe(1)
    expect(html).toContain('opens the page')
    expect(html).toContain('status-rejected')
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('href=')
  })

  it('highlights the citation quote, opens the file at that page, and links back to the answer', () => {
    const html = renderToStaticMarkup(
      <SourcePage
        filename="09.1 AF Ekalunds Industriområde.pdf"
        page={30}
        pageCount={40}
        fileUrl="/file.pdf#page=30"
        older={false}
        quote={quote}
        note=""
        cites={[{ answerIndex: 1, question: 'Vilket vite gäller?', n: 1, quote, documentId: 'doc-af', page: 30 }]}
        active={{ answerIndex: 1, n: 1 }}
        loading={false}
        onPage={() => {}}
        onBack={() => {}}
        onClose={() => {}}
        onSelect={() => {}}
      />,
    )
    const mark = html.match(/<mark[^>]*>([\s\S]*?)<\/mark>/)
    expect(mark?.[1]).toBe(quote)
    expect(html).toContain('src="/file.pdf#page=30"')
    expect(html).toContain('Back to answer')
    expect(html).toContain('Back to this answer')
    expect(html).toContain('Vilket vite gäller?')
    expect(html).toContain('Page 30 of 40')
    expect(html).toContain('The yellow text is the quote this answer used.')
    expect(html).not.toContain('This file cannot be drawn here.')
  })

  it('keeps the highlighted quote and the way back when the file cannot be drawn', () => {
    const html = renderToStaticMarkup(
      <div>
        <p>The chat stays here.</p>
        <SourcePage
          filename="09.1 AF Ekalunds Industriområde.pdf"
          page={30}
          pageCount={40}
          fileUrl={null}
          older={false}
          quote={quote}
          note=""
          cites={[{ answerIndex: 1, question: 'Vilket vite gäller?', n: 1, quote, documentId: 'doc-af', page: 30 }]}
          active={{ answerIndex: 1, n: 1 }}
          loading={false}
          onPage={() => {}}
          onBack={() => {}}
          onClose={() => {}}
          onSelect={() => {}}
        />
      </div>,
    )
    expect(html).toContain('The chat stays here.')
    expect(html).toContain(`<mark class="quote">${quote}</mark>`)
    expect(html).toContain('This file cannot be drawn here.')
    expect(html).toContain('Back to answer')
    expect(html).not.toContain('<iframe')
  })

  it('lists every answer that cites the page and skips a rejected quote', () => {
    const other: Citation = { ...verified, n: 3, page: 8, quote: 'Anbudet ska vara giltigt' }
    const cites = citesForPage(
      [
        { role: 'user', content: 'Vilket vite gäller?' },
        { role: 'assistant', citations: [verified, rejected] },
        { role: 'user', content: 'Hur länge gäller anbudet?' },
        { role: 'assistant', citations: [other] },
      ],
      'doc-af',
      30,
    )
    expect(cites).toEqual([
      { answerIndex: 1, question: 'Vilket vite gäller?', n: 1, quote, documentId: 'doc-af', page: 30 },
    ])
  })
})
