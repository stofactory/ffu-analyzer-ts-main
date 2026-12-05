import { ConvexProvider, ConvexReactClient, useAction, useMutation, useQuery } from 'convex/react'
import { FormEvent, ReactNode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from '../convex/_generated/api'
import type { Id } from '../convex/_generated/dataModel'

const ui = {
  page: { margin: 0, minHeight: '100vh', background: '#f2f2f2', color: '#222', fontFamily: 'system-ui, sans-serif' },
  app: { maxWidth: 800, margin: '0 auto', padding: 24, display: 'grid', gap: 12 },
  chat: { minHeight: 360, padding: 12, border: '1px solid #ddd', background: '#fafafa', overflow: 'auto', display: 'grid', gap: 8 },
  form: { display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 },
  field: { padding: '10px 12px', border: '1px solid #ccc', background: '#fff', font: 'inherit' },
  msg: { maxWidth: '80%', padding: '10px 12px', borderRadius: 8, whiteSpace: 'pre-wrap' as const },
  user: { justifySelf: 'end', background: '#dcdcdc' },
  assistant: { justifySelf: 'start', background: '#ededed' },
  chip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    margin: '0 2px',
    padding: '0 6px',
    borderRadius: 999,
    background: '#e4e4e4',
    color: '#222',
    textDecoration: 'none',
    fontSize: 13,
    verticalAlign: 'baseline',
    whiteSpace: 'nowrap' as const,
  },
  badge: { fontSize: 10, letterSpacing: 0.3, textTransform: 'uppercase' as const, background: '#d0d0d0', borderRadius: 999, padding: '1px 5px' },
}

type Citation = {
  n: number
  documentId: string
  page: number
  quote: string
  status: 'verified' | 'repaired_page' | 'repaired_doc' | 'superseded' | 'rejected'
  note: string
}

type ChatMessage = { role: 'user'; content: string } | { role: 'assistant'; answer: string; citations: Citation[] }

function isUpload(file: File) {
  const name = file.name.toLowerCase()
  return file.type === 'application/pdf' || name.endsWith('.pdf') || name.endsWith('.xlsx')
    || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}

function badgeFor(status: Citation['status']): string | null {
  if (status === 'repaired_page' || status === 'repaired_doc') return 'repaired'
  if (status === 'superseded') return 'superseded'
  return null
}

function CitationChip({ citation, pdf }: { citation: Citation; pdf?: Id<'_storage'> }) {
  const url = useQuery(api.documents.getUrl, pdf ? { pdf } : 'skip')
  const badge = badgeFor(citation.status)
  const href = citation.status !== 'rejected' && url ? `${url}#page=${citation.page}` : undefined
  const title = [citation.note, citation.quote].filter(Boolean).join(' — ')
  const body = (
    <>
      [{citation.n}]
      {badge ? <span style={ui.badge}>{badge}</span> : null}
    </>
  )
  if (!href) return <span style={{ ...ui.chip, color: citation.status === 'rejected' ? '#888' : ui.chip.color }} title={title}>{body}</span>
  return (
    <a href={href} target="_blank" rel="noreferrer" style={ui.chip} title={title}>
      {body}
    </a>
  )
}

function AnswerText({ answer, citations, pdfFor }: { answer: string; citations: Citation[]; pdfFor: (documentId: string) => Id<'_storage'> | undefined }) {
  const parts = answer.split(/\[(\d+)\]/g)
  const mentioned = new Set<number>()
  const body: ReactNode[] = parts.map((part, index) => {
    if (index % 2 === 0) return <span key={index}>{part}</span>
    const n = Number(part)
    mentioned.add(n)
    const citation = citations.find((item) => item.n === n)
    if (!citation) return <span key={index}>[{part}]</span>
    return <CitationChip key={index} citation={citation} pdf={pdfFor(citation.documentId)} />
  })
  const extra = citations.filter((citation) => !mentioned.has(citation.n))
  return (
    <>
      {body}
      {extra.map((citation) => (
        <CitationChip key={`extra-${citation.n}`} citation={citation} pdf={pdfFor(citation.documentId)} />
      ))}
    </>
  )
}

function App() {
  const [status, setStatus] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [processing, setProcessing] = useState(false)
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const docs = useQuery(api.documents.list, {})
  const clear = useMutation(api.documents.clear)
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl)
  const extract = useAction(api.ffu.extract)
  const applyWorkbookDiff = useAction(api.ffu.applyWorkbookDiff)
  const chat = useAction(api.ffu.chat)
  const pageCount = docs?.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0) ?? 0
  const pdfFor = (documentId: string) => docs?.find((doc) => doc._id === documentId)?.pdf

  const processFfu = async () => {
    if (files.length === 0 || processing) return
    setProcessing(true)
    setStatus('Processing...')
    try {
      await clear()
      const queue = [...files]
      const worker = async () => {
        for (let file; (file = queue.shift()); ) {
          const upload = await fetch(await generateUploadUrl(), { method: 'POST', body: file })
          if (!upload.ok) throw new Error(`Upload failed for ${file.name}`)
          await extract({ filename: file.name, file: (await upload.json()).storageId })
        }
      }
      await Promise.all(Array.from({ length: Math.min(8, files.length) }, worker))
      await applyWorkbookDiff({})
      setStatus('ok')
    } catch (e) {
      setStatus(String(e))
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
      setMessages((current) => [...current, { role: 'assistant', answer: String(error), citations: [] }])
    } finally {
      setThinking(false)
    }
  }

  return (
    <div style={ui.page}>
      <div style={ui.app}>
        <input
          type="file"
          accept="application/pdf,.pdf,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          multiple
          onChange={(e) => setFiles(Array.from(e.target.files ?? []).filter(isUpload))}
          style={ui.field}
        />
        <button onClick={processFfu} disabled={processing || files.length === 0} style={ui.field}>Process FFU</button>
        <div>{files.length} file(s) selected. {status && `${status}: `}{docs?.length ?? 0} document(s) processed, {pageCount} page(s)</div>
        <div style={ui.chat}>
          {messages.map((message, i) =>
            message.role === 'user' ? (
              <div key={i} style={{ ...ui.msg, ...ui.user }}>{message.content}</div>
            ) : (
              <div key={i} style={{ ...ui.msg, ...ui.assistant }}>
                <AnswerText answer={message.answer} citations={message.citations} pdfFor={pdfFor} />
              </div>
            ),
          )}
          {thinking && <div style={{ ...ui.msg, ...ui.assistant, color: '#666' }}>Thinking...</div>}
        </div>
        <form onSubmit={send} style={ui.form}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about the FFU documents" style={ui.field} />
          <button style={ui.field}>Send</button>
        </form>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <ConvexProvider client={new ConvexReactClient(import.meta.env.VITE_CONVEX_URL)}><App /></ConvexProvider>,
)
