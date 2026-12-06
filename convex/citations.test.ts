import { describe, expect, it } from 'vitest'
import { normalizeCitationText, quoteSpan, verify, type CitationDraft, type CorpusDocument } from './citations'
import { parseRevision } from './revisions'

// Excerpts below were read from the PDF page they name.
// pdftotext -f N -l N and unpdf (mergePages: false) both show the same words on that page.
// The ohm sign is what pdftotext emits on ESA page 41; unpdf already stores the NFKC omega.

const AF = 'doc-af'
const BILL = 'doc-bill'
const ESA = 'doc-esa'

const AF_PAGE_30 = [
  'Andreas Söder 2023–0285',
  'Vid försening är B berättigad att av E erhålla vite med ett belopp av 1 % av',
  'entreprenadsumman för varje påbörjad vecka som entreprenaden i sin helhet eller del',
  'därav som blivit försenad.',
  'påbörjad vecka varmed avhjälpandet av felen blivit fördröjt. Gäller både för-, slut-',
  'och garantibesiktning.',
  'B 20 000 kronor.',
].join('\n')

const AF_PAGE_8 = 'Anbudet ska vara giltigt i 120 dagar från sista anbudsdag.'
const AF_PAGE_4 = 'Nätägare – Fjärrvärme:'

const VITE_QUOTE = 'Vid försening är B berättigad att av E erhålla vite med ett belopp av 1 % av entreprenadsumman för varje påbörjad vecka'
const VITE_LONG = 'Vid försening är B berättigad att av E erhålla vite med ett belopp av 1 % av entreprenadsumman för varje påbörjad vecka som entreprenaden i sin helhet eller del därav som blivit försenad.'
const VITE_TYPO = 'Vid försening är B berättigad att av E erhålla vite med ett belopp av 1 % av entreprenadsummman för varje påbörjad vecka'
const VITE_WRONG_NUMBER = 'Vid försening är B berättigad att av E erhålla vite med ett belopp av 20 % av entreprenadsumman för varje påbörjad vecka'

const MER_OLD = parseRevision('6.3 Avsteg MER Anläggning 23.pdf')
const MER_NEW = parseRevision('6.3 Avsteg MER Anläggning 23 rev. 2025-05-21.pdf')
const MER_QUOTE = 'FBB.1 Kallmur av natursten Enhet ersätts till m.'

function draft(over: Partial<CitationDraft> & Pick<CitationDraft, 'quote'>): CitationDraft {
  return { n: 1, documentId: AF, page: 30, ...over }
}

function afCorpus(): CorpusDocument[] {
  return [
    {
      documentId: AF,
      family: '09.1 AF Ekalunds Industriområde.pdf',
      revision: null,
      createdAt: 1,
      pages: [
        { page: 4, text: AF_PAGE_4 },
        { page: 8, text: AF_PAGE_8 },
        { page: 30, text: AF_PAGE_30 },
      ],
    },
    {
      documentId: BILL,
      family: '10.1 - Ej prissatt mängdbeskrivning Mark och VA.pdf',
      revision: null,
      createdAt: 1,
      pages: [{ page: 15, text: 'Arbetsområdet skall inhägnas och entreprenören skall själv bedöma nödvändig omfattning.' }],
    },
  ]
}

describe('verify', () => {
  it('verifies an exact quote on the cited page', () => {
    const result = verify(draft({ quote: VITE_QUOTE }), afCorpus())
    expect(result).toMatchObject({ documentId: AF, page: 30, status: 'verified', quote: VITE_QUOTE })
  })

  it('joins a line-end hyphen before matching', () => {
    const result = verify(draft({ quote: 'Gäller både för-, slutoch garantibesiktning.' }), afCorpus())
    expect(result.status).toBe('verified')
  })

  it('treats an en dash and a hyphen as the same character', () => {
    const result = verify(draft({ page: 4, quote: 'Nätägare - Fjärrvärme' }), afCorpus())
    expect(result).toMatchObject({ page: 4, status: 'verified' })
  })

  it('folds NFKC before matching a superscript and an ohm sign', () => {
    const corpus: CorpusDocument[] = [
      {
        documentId: BILL,
        pages: [{ page: 72, text: 'brukas ner per 100 m² växtbädd' }],
      },
      {
        documentId: ESA,
        pages: [{ page: 41, text: 'övergångsresistans, < 100 Ω. Arbets-\ngivaren hos Leverantören' }],
      },
    ]
    expect(verify(draft({ documentId: BILL, page: 72, quote: 'per 100 m2' }), corpus).status).toBe('verified')
    expect(verify(draft({ documentId: ESA, page: 41, quote: '100 Ω. Arbetsgivaren' }), corpus)).toMatchObject({
      documentId: ESA,
      page: 41,
      status: 'verified',
    })
  })

  it('accepts a one-letter slip when every number in the quote is on the page', () => {
    const result = verify(draft({ quote: VITE_TYPO }), afCorpus())
    expect(result).toMatchObject({ documentId: AF, page: 30, status: 'verified' })
  })

  it('repairs the page when the quote is on another page of the same document', () => {
    const result = verify(draft({ page: 8, quote: VITE_QUOTE }), afCorpus())
    expect(result).toMatchObject({
      documentId: AF,
      page: 30,
      status: 'repaired_page',
      note: 'Quote matches page 30 of the same document.',
    })
  })

  it('repairs the document id when the quote is in another document', () => {
    const result = verify(draft({ documentId: BILL, page: 15, quote: VITE_QUOTE }), afCorpus())
    expect(result).toMatchObject({ documentId: AF, page: 30, status: 'repaired_doc' })
  })

  it('marks a quote found only in a newer revision as superseded', () => {
    const corpus: CorpusDocument[] = [
      ...afCorpus(),
      {
        documentId: 'doc-mer-old',
        family: MER_OLD.family,
        revision: MER_OLD.revision,
        createdAt: 1,
        pages: [{ page: 1, text: 'Denna handling innehåller ändringar, tillägg och kompletteringar till MER Anläggning 23.' }],
      },
      {
        documentId: 'doc-mer-new',
        family: MER_NEW.family,
        revision: MER_NEW.revision,
        createdAt: 2,
        pages: [{ page: 3, text: MER_QUOTE }],
      },
    ]
    const result = verify(draft({ documentId: 'doc-mer-old', page: 1, quote: MER_QUOTE }), corpus)
    expect(result).toMatchObject({ documentId: 'doc-mer-new', page: 3, status: 'superseded' })
  })

  it('rejects a quote that starts or ends inside a longer number', () => {
    // Boundary probes, not tender excerpts. The longer numbers are the only place the quote text occurs.
    const longer = 'Vite utgår med 11 % av entreprenadsumman. Skadestånd 120 000 kronor. Dröjsmål vite 1,5 procent.'
    const corpus: CorpusDocument[] = [
      {
        documentId: AF,
        pages: [
          { page: 30, text: 'Ingen siffra på den citerade sidan.' },
          { page: 31, text: longer },
        ],
      },
    ]
    const quotes = ['1 % av entreprenadsumman', '20 000 kronor', 'Dröjsmål vite 1', 'Skadestånd 12']
    for (const quote of quotes) {
      expect(verify(draft({ page: 31, quote }), corpus).status).toBe('rejected')
      expect(verify(draft({ page: 30, quote }), corpus).status).toBe('rejected')
    }
  })

  it('still verifies a quote that starts on a number when the boundary is clean', () => {
    expect(verify(draft({ quote: '1 % av entreprenadsumman' }), afCorpus()).status).toBe('verified')
    expect(verify(draft({ quote: '20 000 kronor' }), afCorpus()).status).toBe('verified')
  })

  it('rejects a quote when one number changes, even if that number is elsewhere on the page', () => {
    const result = verify(draft({ quote: VITE_WRONG_NUMBER }), afCorpus())
    expect(result).toMatchObject({
      documentId: AF,
      page: 30,
      status: 'rejected',
      note: 'Quote does not match a checked page.',
    })
  })

  it('rejects an empty quote and a quote longer than 25 words', () => {
    expect(verify(draft({ quote: '   ' }), afCorpus()).note).toBe('Quote is empty.')
    expect(verify(draft({ quote: VITE_LONG }), afCorpus())).toMatchObject({
      status: 'rejected',
      page: 30,
      note: 'Quote is longer than 25 words.',
    })
  })

  it('marks the stored words a verified quote came from', () => {
    const samples = [
      AF_PAGE_30,
      'Nätägare – Fjärrvärme:',
      'övergångsresistans, < 100 Ω. Arbets-\ngivaren hos Leverantören',
      'brukas ner per 100 m² växtbädd',
      'u\u0308',
      'foo\u00ADbar',
    ]
    for (const sample of samples) {
      const quote = normalizeCitationText(sample)
      const span = quoteSpan(sample, quote)
      expect(span, sample).not.toBeNull()
      expect(normalizeCitationText(sample.slice(span!.start, span!.end))).toBe(quote)
    }

    const vite = quoteSpan(AF_PAGE_30, VITE_QUOTE)
    expect(vite).not.toBeNull()
    expect(normalizeCitationText(AF_PAGE_30.slice(vite!.start, vite!.end))).toBe(normalizeCitationText(VITE_QUOTE))
    expect(AF_PAGE_30.slice(vite!.start, vite!.end)).not.toContain('sin helhet')

    const joined = quoteSpan(AF_PAGE_30, 'Gäller både för-, slutoch garantibesiktning.')
    expect(joined).not.toBeNull()
    expect(AF_PAGE_30.slice(joined!.start, joined!.end)).toContain('slut-\noch')

    const dashed = quoteSpan('Nätägare – Fjärrvärme:', 'Nätägare - Fjärrvärme')
    expect(dashed).not.toBeNull()
    expect('Nätägare – Fjärrvärme:'.slice(dashed!.start, dashed!.end)).toBe('Nätägare – Fjärrvärme')

    const squared = quoteSpan('brukas ner per 100 m² växtbädd', 'per 100 m2')
    expect(squared).not.toBeNull()
    expect('brukas ner per 100 m² växtbädd'.slice(squared!.start, squared!.end)).toBe('per 100 m²')

    const hyphen = quoteSpan('övergångsresistans, < 100 Ω. Arbets-\ngivaren hos Leverantören', '100 Ω. Arbetsgivaren')
    expect(hyphen).not.toBeNull()
    expect(normalizeCitationText('övergångsresistans, < 100 Ω. Arbets-\ngivaren hos Leverantören'.slice(hyphen!.start, hyphen!.end))).toBe(
      normalizeCitationText('100 Ω. Arbetsgivaren'),
    )

    const typo = quoteSpan(AF_PAGE_30, VITE_TYPO)
    expect(typo).not.toBeNull()
    const typoSlice = AF_PAGE_30.slice(typo!.start, typo!.end)
    expect(typoSlice).toContain('entreprenadsumman')
    expect(typoSlice).not.toContain('entreprenadsummman')

    expect(quoteSpan('Vite utgår med 11 %.', '1')).toBeNull()
    const clean = quoteSpan('Vite utgår med 1 %.', '1')
    expect(clean).not.toBeNull()
    expect('Vite utgår med 1 %.'.slice(clean!.start, clean!.end)).toBe('1')
  })

  it('does not treat a filename-shaped id as the document that holds the quote', () => {
    const corpus: CorpusDocument[] = [
      { documentId: '09.1 AF Ekalunds Industriområde.pdf', pages: [{ page: 30, text: AF_PAGE_8 }] },
      { documentId: AF, pages: [{ page: 30, text: AF_PAGE_30 }] },
    ]
    const result = verify(draft({ documentId: AF, quote: VITE_QUOTE }), corpus)
    expect(result).toMatchObject({ documentId: AF, page: 30, status: 'verified' })
  })
})
