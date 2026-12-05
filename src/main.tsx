import { ConvexProvider, ConvexReactClient, useAction, useMutation, useQuery } from 'convex/react'
import { FormEvent, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from '../convex/_generated/api'

const ui = {
  page: { margin: 0, minHeight: '100vh', background: '#f2f2f2', color: '#222', fontFamily: 'system-ui, sans-serif' },
  app: { maxWidth: 800, margin: '0 auto', padding: 24, display: 'grid', gap: 12 },
  chat: { minHeight: 360, padding: 12, border: '1px solid #ddd', background: '#fafafa', overflow: 'auto', display: 'grid', gap: 8 },
  form: { display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 },
  field: { padding: '10px 12px', border: '1px solid #ccc', background: '#fff', font: 'inherit' },
  msg: { maxWidth: '80%', padding: '10px 12px', borderRadius: 8, whiteSpace: 'pre-wrap' as const },
  user: { justifySelf: 'end', background: '#dcdcdc' },
  assistant: { justifySelf: 'start', background: '#ededed' },
}

function isUpload(file: File) {
  const name = file.name.toLowerCase()
  return file.type === 'application/pdf' || name.endsWith('.pdf') || name.endsWith('.xlsx')
    || file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}

function App() {
  const [status, setStatus] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [processing, setProcessing] = useState(false)
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([])
  const docs = useQuery(api.documents.list, {})
  const clear = useMutation(api.documents.clear)
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl)
  const extract = useAction(api.ffu.extract)
  const chat = useAction(api.ffu.chat)
  const pageCount = docs?.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0) ?? 0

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
    const history = [...messages]
    setInput('')
    setThinking(true)
    setMessages([...history, { role: 'user', content: input.trim() }])
    const response = await chat({ message: input.trim(), history })
    setMessages((m) => [...m, { role: 'assistant', content: response }])
    setThinking(false)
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
          {messages.map((message, i) => (
            <div key={i} style={{ ...ui.msg, ...(message.role === 'user' ? ui.user : ui.assistant) }}>{message.content}</div>
          ))}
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
