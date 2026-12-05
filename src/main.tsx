import { ConvexProvider, ConvexReactClient, useAction, useMutation, useQuery } from 'convex/react'
import { FormEvent, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from '../convex/_generated/api'

// The browser is what hands the PDFs in ../data to Convex: Vite serves them, we upload them to file storage.
const pdfs = import.meta.glob<string>('../data/**/*.pdf', { query: '?url', import: 'default', eager: true })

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

function App() {
  const [status, setStatus] = useState('')
  const [input, setInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([])
  const docs = useQuery(api.documents.list)
  const clear = useMutation(api.documents.clear)
  const generateUploadUrl = useMutation(api.documents.generateUploadUrl)
  const extract = useAction(api.ffu.extract)
  const chat = useAction(api.ffu.chat)

  const processFfu = async () => {
    setStatus('Processing...')
    await clear()
    const queue = Object.entries(pdfs)
    const worker = async () => {
      for (let next; (next = queue.shift()); ) {
        const [path, url] = next
        const upload = await fetch(await generateUploadUrl(), { method: 'POST', body: await (await fetch(url)).blob() })
        await extract({ filename: path.split('/').pop()!, file: (await upload.json()).storageId })
      }
    }
    await Promise.all(Array.from({ length: 8 }, worker)).then(() => setStatus('ok'), (e) => setStatus(String(e)))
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
        <button onClick={processFfu} style={ui.field}>Process FFU</button>
        <div>{status && `${status}: `}{docs?.length ?? 0} document(s) processed</div>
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
