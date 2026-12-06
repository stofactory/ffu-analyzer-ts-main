import { ConvexProvider, ConvexReactClient, useAction, useMutation, useQuery } from 'convex/react'
import { Component, FormEvent, ReactNode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import { PackageFold } from './packageFold'
import { AnswerText, SourcePage, citesForPage, type AnswerCite, type Citation } from './sourceView'
import './app.css'

type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; answer: string; citations: Citation[]; failed?: boolean }

type Phase = 'idle' | 'reading' | 'revisions' | 'ready' | 'error'

type LoadedDoc = {
  _id: string
  filename: string
  pageCount?: number
  isLatest?: boolean
  pdf?: Id<'_storage'>
}

type BoundaryProps = { children: ReactNode; fallback: ReactNode }
type BoundaryState = { failed: boolean }

class ViewerBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }
  static getDerivedStateFromError(): BoundaryState {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

type OpenedSource = {
  documentId: string
  page: number
  quote: string
  answerIndex: number
  n: number
  note: string
}

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

function fileKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`
}

function isUpload(file: File) {
  const name = file.name.toLowerCase()
  return file.type === 'application/pdf' || name.endsWith('.pdf') || name.endsWith('.xlsx')
    || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}

function documentMeta(doc: LoadedDoc): string {
  const parts: string[] = []
  if (typeof doc.pageCount === 'number') parts.push(count(doc.pageCount, 'page', 'pages'))
  if (doc.isLatest === false) parts.push('older copy, left out of answers')
  return parts.join(' · ')
}

function CitedFile({
  pdf,
  page,
  filename,
  pageCount,
  older,
  quote,
  note,
  cites,
  active,
  onPage,
  onBack,
  onClose,
  onSelect,
}: {
  pdf?: Id<'_storage'>
  page: number
  filename: string
  pageCount: number | null
  older: boolean
  quote: string
  note: string
  cites: AnswerCite[]
  active: { answerIndex: number; n: number }
  onPage: (page: number) => void
  onBack: () => void
  onClose: () => void
  onSelect: (cite: AnswerCite) => void
}) {
  const url = useQuery(api.documents.getUrl, pdf ? { pdf } : 'skip')
  const loading = Boolean(pdf) && url === undefined
  const fileUrl = typeof url === 'string' ? `${url}#page=${page}` : null
  return (
    <SourcePage
      filename={filename}
      page={page}
      pageCount={pageCount}
      fileUrl={fileUrl}
      older={older}
      quote={quote}
      note={note}
      cites={cites}
      active={active}
      loading={loading}
      onPage={onPage}
      onBack={onBack}
      onClose={onClose}
      onSelect={onSelect}
    />
  )
}

function focusAnswer(index: number) {
  const el = document.getElementById(`answer-${index}`)
  if (!el) return
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  if (el instanceof HTMLElement) el.focus()
}

function App() {
  const [files, setFiles] = useState<File[]>([])
  const [processing, setProcessing] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [readCount, setReadCount] = useState(0)
  const [fileTotal, setFileTotal] = useState(0)
  const [failure, setFailure] = useState('')
  const [processedKey, setProcessedKey] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [opened, setOpened] = useState<OpenedSource | null>(null)
  const [viewPage, setViewPage] = useState(1)
  const chatRef = useRef<HTMLDivElement>(null)
  const docs = useQuery(api.documents.list, {})
  const clear = useMutation(api.documents.clear)
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl)
  const extract = useAction(api.ffu.extract)
  const applyWorkbookDiff = useAction(api.ffu.applyWorkbookDiff)
  const chat = useAction(api.ffu.chat)
  const loaded = (docs ?? []) as LoadedDoc[]
  const pageCount = loaded.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0)
  const olderCount = loaded.filter((doc) => doc.isLatest === false).length
  const nameFor = (documentId: string) => loaded.find((doc) => doc._id === documentId)?.filename
  const openCitation = (citation: Citation, answerIndex: number) => {
    if (citation.status === 'rejected') return
    setOpened({
      documentId: citation.documentId,
      page: citation.page,
      quote: citation.quote,
      answerIndex,
      n: citation.n,
      note: citation.status === 'verified' ? '' : citation.note,
    })
    setViewPage(citation.page)
  }
  const selectionKey = files.map(fileKey).join('|')
  const selectionPending = files.length > 0 && selectionKey !== processedKey
  const sortedDocs = loaded.slice().sort((a, b) => a.filename.localeCompare(b.filename, 'sv', { numeric: true }))

  useEffect(() => {
    const el = chatRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [messages, thinking])

  const processFfu = async () => {
    if (files.length === 0 || processing) return
    const keyAtStart = selectionKey
    const total = files.length
    setProcessing(true)
    setPhase('reading')
    setReadCount(0)
    setFileTotal(total)
    setFailure('')
    setOpened(null)
    try {
      await clear()
      const queue = [...files]
      let done = 0
      const worker = async () => {
        for (let file; (file = queue.shift()); ) {
          const upload = await fetch(await generateUploadUrl(), { method: 'POST', body: file })
          if (!upload.ok) throw new Error(`Upload failed for ${file.name}`)
          await extract({ filename: file.name, file: (await upload.json()).storageId })
          done += 1
          setReadCount(done)
        }
      }
      await Promise.all(Array.from({ length: Math.min(8, files.length) }, worker))
      setPhase('revisions')
      await applyWorkbookDiff({})
      setProcessedKey(keyAtStart)
      setPhase('ready')
    } catch (e) {
      setFailure(String(e))
      setPhase('error')
    } finally {
      setProcessing(false)
    }
  }

  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!input.trim() || thinking) return
    const history = messages.map((message) =>
      message.role === 'user' ? { role: 'user' as const, content: message.content } : { role: 'assistant' as const, content: message.answer },
    )
    const content = input.trim()
    setInput('')
    setThinking(true)
    setMessages([...messages, { role: 'user', content }])
    try {
      const response = await chat({ message: content, history })
      setMessages((current) => [...current, { role: 'assistant', answer: response.answer, citations: response.citations }])
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', answer: String(error), citations: [], failed: true }])
    } finally {
      setThinking(false)
    }
  }

  let status = 'Choose PDF and Excel files.'
  if (phase === 'reading') status = `Reading ${readCount} of ${fileTotal}.`
  else if (phase === 'revisions') status = 'Comparing revisions.'
  else if (phase === 'error') status = `${failure} Processing stopped. Documents that finished stay listed. Process again to replace the package.`
  else if (selectionPending && loaded.length > 0) status = 'Process FFU to replace the loaded package with this selection.'
  else if (selectionPending) status = `${count(files.length, 'file', 'files')} selected. Process FFU to load them.`
  else if (phase === 'ready') status = 'Ready to ask.'
  else if (docs === undefined) status = 'Loading the package.'
  else if (loaded.length > 0) status = 'A package is already loaded.'

  const corpusNote = loaded.length === 0
    ? ''
    : olderCount > 0
      ? `${count(loaded.length, 'document', 'documents')}, ${count(pageCount, 'page', 'pages')}. Older copies stay in the list and are left out of answers.`
      : `${count(loaded.length, 'document', 'documents')}, ${count(pageCount, 'page', 'pages')}.`

  const openedDoc = opened ? loaded.find((doc) => doc._id === opened.documentId) : undefined
  const sourceProps = opened ? {
    filename: openedDoc?.filename ?? nameFor(opened.documentId) ?? 'Document',
    page: viewPage,
    pageCount: openedDoc?.pageCount ?? null,
    older: openedDoc?.isLatest === false,
    quote: viewPage === opened.page ? opened.quote : '',
    note: viewPage === opened.page ? opened.note : '',
    cites: citesForPage(messages, opened.documentId, viewPage),
    active: { answerIndex: opened.answerIndex, n: opened.n },
    onPage: setViewPage,
    onBack: () => focusAnswer(opened.answerIndex),
    onClose: () => setOpened(null),
    onSelect: (cite: AnswerCite) => {
      const message = messages[cite.answerIndex]
      if (!message || message.role !== 'assistant') return
      const citation = message.citations.find((item) => item.n === cite.n)
      if (!citation) return
      openCitation(citation, cite.answerIndex)
      focusAnswer(cite.answerIndex)
    },
  } : null

  return (
    <div className={opened ? 'page has-source' : 'page'}>
      <header className="mast">
        <div className="mast-inner">
          <div className="brand">
            <svg className="mark" viewBox="0 0 48 26" width="48" height="26" aria-hidden="true">
              <rect x="1" y="2" width="14" height="6" fill="#FF1E00" />
              <rect x="17" y="2" width="14" height="6" fill="#FF1E00" />
              <rect x="33" y="2" width="14" height="6" fill="#FF1E00" />
              <rect x="1" y="10" width="6" height="6" fill="#FF1E00" />
              <rect x="9" y="10" width="14" height="6" fill="#FF1E00" />
              <rect x="25" y="10" width="14" height="6" fill="#FF1E00" />
              <rect x="41" y="10" width="6" height="6" fill="#FF1E00" />
              <rect x="1" y="18" width="14" height="6" fill="#FF1E00" />
              <rect x="17" y="18" width="14" height="6" fill="#FF1E00" />
              <rect x="33" y="18" width="14" height="6" fill="#FF1E00" />
            </svg>
            <h1>FFU Analyzer</h1>
          </div>
          <p>Ask a processed tender package. A source mark opens that page here and highlights the quoted text.</p>
        </div>
      </header>
      <main className="app">
        <PackageFold hasDocuments={loaded.length > 0}>
          <section className="block" aria-labelledby="package-heading">
            <h2 id="package-heading">Package</h2>
            <label className="picker">
              <input
                type="file"
                accept="application/pdf,.pdf,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                multiple
                disabled={processing}
                onChange={(e) => setFiles(Array.from(e.target.files ?? []).filter(isUpload))}
              />
              <span>{files.length > 0 ? 'Change files' : 'Choose PDF and Excel files'}</span>
            </label>
            {files.length > 0 && (
              <ul className="names" aria-label="Selected files">
                {files.map((file) => <li key={fileKey(file)}>{file.name}</li>)}
              </ul>
            )}
            <div className="actions">
              <button type="button" className="primary" onClick={processFfu} disabled={processing || files.length === 0} aria-busy={processing}>
                Process FFU
              </button>
            </div>
            <p className="status" role="status">{status}</p>
          </section>

          {sortedDocs.length > 0 && (
            <section className="block corpus-block" aria-labelledby="corpus-heading">
              <h2 id="corpus-heading">Loaded documents</h2>
              <p className="section-note">{corpusNote}</p>
              <ul className="corpus">
                {sortedDocs.map((doc) => (
                  <li key={doc._id} className={doc.isLatest === false ? 'older' : undefined}>
                    <span>{doc.filename}</span>
                    {documentMeta(doc) ? <span className="doc-meta">{documentMeta(doc)}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </PackageFold>

        <section className="thread" aria-labelledby="thread-heading">
          <h2 id="thread-heading">Questions</h2>
          <div className="chat" ref={chatRef}>
            {messages.length === 0 && !thinking && (
              <div className="empty">
                {docs === undefined ? (
                  <p>Loading the package.</p>
                ) : loaded.length > 0 ? (
                  <p>Ask about the loaded documents. A source mark opens that page here.</p>
                ) : (
                  <>
                    <p>No questions yet.</p>
                    <p>Process a tender package, then ask here.</p>
                  </>
                )}
              </div>
            )}
            {messages.map((message, i) =>
              message.role === 'user' ? (
                <div key={i} className="msg user">{message.content}</div>
              ) : (
                <div
                  key={i}
                  id={`answer-${i}`}
                  tabIndex={-1}
                  className={message.failed ? 'msg assistant failed' : 'msg assistant'}
                >
                  <AnswerText
                    answer={message.answer}
                    citations={message.citations}
                    nameFor={nameFor}
                    openN={opened?.answerIndex === i ? opened.n : null}
                    onOpen={(citation) => openCitation(citation, i)}
                  />
                </div>
              ),
            )}
            {thinking && <div className="msg assistant pending" role="status">Working on an answer.</div>}
          </div>
          <form onSubmit={send} className="composer">
            <label className="sr" htmlFor="question">Question</label>
            <input
              id="question"
              className="question"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about the loaded documents"
            />
            <button className="primary" disabled={!input.trim() || thinking}>Send</button>
          </form>
        </section>
      </main>
      {opened && sourceProps && (
        <ViewerBoundary
          key={`${opened.documentId}:${viewPage}`}
          fallback={<SourcePage {...sourceProps} fileUrl={null} loading={false} />}
        >
          <CitedFile {...sourceProps} pdf={openedDoc?.pdf} />
        </ViewerBoundary>
      )}
    </div>
  )
}

const deploymentUrl = import.meta.env.VITE_CONVEX_URL?.replace(/\/+$/, '')

createRoot(document.getElementById('root')!).render(
  <ConvexProvider client={new ConvexReactClient(deploymentUrl)}><App /></ConvexProvider>,
)
