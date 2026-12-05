import { ConvexProvider, ConvexReactClient, useAction, useMutation, useQuery } from 'convex/react'
import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'
import './app.css'

type Citation = {
  n: number
  documentId: string
  page: number
  quote: string
  status: 'verified' | 'repaired_page' | 'repaired_doc' | 'superseded' | 'rejected'
  note: string
}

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

function markFor(status: Citation['status']): string | null {
  if (status === 'repaired_page' || status === 'repaired_doc') return 'repaired'
  if (status === 'superseded') return 'superseded'
  if (status === 'rejected') return 'rejected'
  return null
}

function documentMeta(doc: LoadedDoc): string {
  const parts: string[] = []
  if (typeof doc.pageCount === 'number') parts.push(count(doc.pageCount, 'page', 'pages'))
  if (doc.isLatest === false) parts.push('older copy, left out of answers')
  return parts.join(' · ')
}

function CitationChip({ citation, pdf, filename }: { citation: Citation; pdf?: Id<'_storage'>; filename?: string }) {
  const url = useQuery(api.documents.getUrl, pdf ? { pdf } : 'skip')
  const mark = markFor(citation.status)
  const href = citation.status !== 'rejected' && url ? `${url}#page=${citation.page}` : undefined
  const title = [citation.note, citation.quote].filter(Boolean).join(' — ')
  const label = [`Source ${citation.n}`, `page ${citation.page}`, filename, mark].filter(Boolean).join(', ')
  const body = (
    <>
      <span>[{citation.n}]</span>
      <span>s. {citation.page}</span>
      {mark ? <span className="chip-mark">{mark}</span> : null}
    </>
  )
  if (!href) {
    return <span className={`chip status-${citation.status}`} title={title} aria-label={label}>{body}</span>
  }
  return (
    <a className={`chip status-${citation.status}`} href={href} target="_blank" rel="noreferrer" title={title} aria-label={label}>
      {body}
    </a>
  )
}

function AnswerText({ answer, citations, pdfFor, nameFor }: {
  answer: string
  citations: Citation[]
  pdfFor: (documentId: string) => Id<'_storage'> | undefined
  nameFor: (documentId: string) => string | undefined
}) {
  const parts = answer.split(/\[(\d+)\]/g)
  const mentioned = new Set<number>()
  const body: ReactNode[] = parts.map((part, index) => {
    if (index % 2 === 0) return <span key={index}>{part}</span>
    const n = Number(part)
    mentioned.add(n)
    const citation = citations.find((item) => item.n === n)
    if (!citation) return <span key={index}>[{part}]</span>
    return <CitationChip key={index} citation={citation} pdf={pdfFor(citation.documentId)} filename={nameFor(citation.documentId)} />
  })
  const extra = citations.filter((citation) => !mentioned.has(citation.n))
  return (
    <>
      {body}
      {extra.map((citation) => (
        <CitationChip key={`extra-${citation.n}`} citation={citation} pdf={pdfFor(citation.documentId)} filename={nameFor(citation.documentId)} />
      ))}
    </>
  )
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
  const pdfFor = (documentId: string) => loaded.find((doc) => doc._id === documentId)?.pdf
  const nameFor = (documentId: string) => loaded.find((doc) => doc._id === documentId)?.filename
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

  return (
    <div className="page">
      <main className="app">
        <header className="mast">
          <h1>FFU Analyzer</h1>
          <p>Ask a processed tender package. A source mark opens the page it came from.</p>
        </header>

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

        <section className="thread" aria-labelledby="thread-heading">
          <h2 id="thread-heading">Questions</h2>
          <div className="chat" ref={chatRef}>
            {messages.length === 0 && !thinking && (
              <div className="empty">
                {docs === undefined ? (
                  <p>Loading the package.</p>
                ) : loaded.length > 0 ? (
                  <p>Ask about the loaded documents. Answers cite a page, and that mark opens it.</p>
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
                <div key={i} className={message.failed ? 'msg assistant failed' : 'msg assistant'}>
                  <AnswerText answer={message.answer} citations={message.citations} pdfFor={pdfFor} nameFor={nameFor} />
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
    </div>
  )
}

const deploymentUrl = import.meta.env.VITE_CONVEX_URL?.replace(/\/+$/, '')

createRoot(document.getElementById('root')!).render(
  <ConvexProvider client={new ConvexReactClient(deploymentUrl)}><App /></ConvexProvider>,
)
