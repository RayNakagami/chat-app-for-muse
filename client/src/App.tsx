import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { useMessages } from './hooks/useMessages'
import './App.css'

const NICKNAME_KEY = 'chat.nickname'
const MAX_NICKNAME = 30
const MAX_BODY = 1000

function loadNickname(): string {
  try {
    return (localStorage.getItem(NICKNAME_KEY) ?? '').trim().slice(0, MAX_NICKNAME)
  } catch {
    return ''
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('ja-JP', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function NicknameForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial: string
  onSubmit: (name: string) => void
  onCancel?: () => void
}) {
  const [value, setValue] = useState(initial)
  const trimmed = value.trim()

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (trimmed) onSubmit(trimmed)
  }

  return (
    <form className="nickname-form" onSubmit={handleSubmit}>
      <label htmlFor="nickname">ニックネーム</label>
      <input
        id="nickname"
        type="text"
        value={value}
        maxLength={MAX_NICKNAME}
        onChange={(e) => setValue(e.target.value)}
        placeholder="ニックネームを入力(最大30文字)"
        autoFocus
        required
      />
      <div className="nickname-actions">
        <button type="submit" disabled={!trimmed}>
          決定
        </button>
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>
            キャンセル
          </button>
        )}
      </div>
    </form>
  )
}

function App() {
  const { messages, send, error, loading } = useMessages()
  const [nickname, setNickname] = useState<string>(loadNickname)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const listEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, loading])

  const saveNickname = (name: string) => {
    try {
      localStorage.setItem(NICKNAME_KEY, name)
    } catch {
      // 保存できなくても動作は継続する
    }
    setNickname(name)
    setEditing(false)
  }

  const submit = async () => {
    const body = text
    if (sending || !body.trim() || body.length > MAX_BODY) return
    setSending(true)
    setText('')
    const ok = await send(nickname, body)
    if (!ok) setText(body)
    setSending(false)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    e.preventDefault()
    void submit()
  }

  if (!nickname) {
    return (
      <div className="app">
        <main className="nickname-screen">
          <h1>チャット</h1>
          <NicknameForm initial="" onSubmit={saveNickname} />
        </main>
      </div>
    )
  }

  return (
    <div className="app">
      <header className="header">
        <h1>チャット</h1>
        <div className="header-user">
          <span className="header-name">{nickname}</span>
          <button type="button" className="link" onClick={() => setEditing(true)}>
            変更
          </button>
        </div>
      </header>

      {editing && (
        <div className="nickname-panel">
          <NicknameForm
            initial={nickname}
            onSubmit={saveNickname}
            onCancel={() => setEditing(false)}
          />
        </div>
      )}

      {error && (
        <div className="error-banner" role="alert">
          エラー: {error}
        </div>
      )}

      <main className="messages" aria-live="polite">
        {loading && <p className="status">読み込み中…</p>}
        {!loading && messages.length === 0 && (
          <p className="status">まだメッセージがありません。最初のメッセージを送ってみましょう。</p>
        )}
        {messages.map((m) => {
          const own = m.nickname === nickname
          return (
            <div key={m.id} className={`message ${own ? 'own' : 'other'}`}>
              <div className="message-meta">
                <span className="message-name">{m.nickname}</span>
                <time dateTime={m.created_at}>{formatTime(m.created_at)}</time>
              </div>
              <div className="message-body">{m.body}</div>
            </div>
          )
        })}
        <div ref={listEndRef} />
      </main>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="composer-field">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            maxLength={MAX_BODY}
            rows={2}
            placeholder="メッセージを入力(Enterで送信、Shift+Enterで改行)"
            aria-label="メッセージ"
          />
          <span className="counter">
            {text.length} / {MAX_BODY}
          </span>
        </div>
        <button type="submit" disabled={sending || !text.trim()}>
          送信
        </button>
      </form>
    </div>
  )
}

export default App
