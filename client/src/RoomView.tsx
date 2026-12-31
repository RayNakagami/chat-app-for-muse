import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useMessages } from './hooks/useMessages'
import { MAX_PARTICIPANTS, useRoomPresence } from './hooks/useRoomPresence'
import type { Message } from './lib/messages'
import { buildInviteUrl } from './lib/roomUrl'

const MAX_BODY = 1000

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

export interface RoomViewProps {
  roomId: string
  roomName: string
  nickname: string
  /** 部屋を出て、作成・ID入力画面に戻る */
  onLeave: () => void
}

export default function RoomView({ roomId, roomName, nickname, onLeave }: RoomViewProps) {
  // useMessages().receive を useRoomPresence に渡すための橋渡し(フックの呼び出し順を固定するため)
  const receiveRef = useRef<(m: Message) => void>(() => {})
  const onMessage = useCallback((m: Message) => receiveRef.current(m), [])

  const presence = useRoomPresence(roomId, nickname, onMessage)
  const admitted = presence.status === 'admitted'
  const { messages, send, receive, error, loading } = useMessages(roomId, admitted)

  useEffect(() => {
    receiveRef.current = receive
  }, [receive])

  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [copyNotice, setCopyNotice] = useState<string | null>(null)
  const listEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, loading])

  const inviteUrl = buildInviteUrl(roomId)

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopyNotice('招待URLをコピーしました。')
    } catch {
      setCopyNotice(`コピーできませんでした。次のURLを手動でコピーしてください: ${inviteUrl}`)
    }
  }

  const submit = async () => {
    const body = text
    if (sending || !admitted || !body.trim() || body.length > MAX_BODY) return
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

  const header = (
    <div className="room-header">
      <div className="room-title">
        <h2 className="room-name">{roomName}</h2>
        <button type="button" className="link room-leave" onClick={onLeave}>
          退出
        </button>
      </div>
      <div className="room-actions">
        <button type="button" className="secondary room-copy" onClick={() => void copyInvite()}>
          招待URLをコピー
        </button>
        {copyNotice && (
          <span className="room-copy-notice" role="status">
            {copyNotice}
          </span>
        )}
      </div>
      {admitted && (
        <div className="room-participants">
          <span className="room-participant-count">
            {presence.count}/{MAX_PARTICIPANTS}
          </span>
          <ul className="room-participant-list">
            {presence.participants.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )

  if (presence.status === 'checking') {
    return (
      <>
        {header}
        <p className="status">入室しています…</p>
      </>
    )
  }

  if (presence.status === 'full') {
    return (
      <>
        {header}
        <div className="room-notice room-full" role="alert">
          <p>この部屋は満員です(最大 {MAX_PARTICIPANTS} 人)。</p>
          <button type="button" onClick={onLeave}>
            部屋の選択に戻る
          </button>
        </div>
      </>
    )
  }

  if (presence.status === 'error') {
    return (
      <>
        {header}
        <div className="room-notice room-connection-error" role="alert">
          <p>{presence.error ?? '部屋に接続できませんでした。'}</p>
          <button type="button" onClick={onLeave}>
            部屋の選択に戻る
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      {header}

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
    </>
  )
}
