import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import RoomEntry from './RoomEntry'
import RoomView from './RoomView'
import { getRoom } from './lib/rooms'
import {
  getRoomIdFromUrl,
  isValidRoomId,
  setRoomIdInUrl,
  subscribeToUrlChange,
} from './lib/roomUrl'
import './App.css'

const NICKNAME_KEY = 'chat.nickname'
const MAX_NICKNAME = 30

function loadNickname(): string {
  try {
    return (localStorage.getItem(NICKNAME_KEY) ?? '').trim().slice(0, MAX_NICKNAME)
  } catch {
    return ''
  }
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

interface RoomLookup {
  id: string
  name: string | null
  error: string | null
}

function App() {
  const [nickname, setNickname] = useState<string>(loadNickname)
  const [editing, setEditing] = useState(false)
  const [urlRoomId, setUrlRoomId] = useState<string | null>(getRoomIdFromUrl)
  const [lookup, setLookup] = useState<RoomLookup | null>(null)

  useEffect(() => subscribeToUrlChange(() => setUrlRoomId(getRoomIdFromUrl())), [])

  const urlRoomValid = urlRoomId !== null && isValidRoomId(urlRoomId)

  useEffect(() => {
    if (urlRoomId === null || !isValidRoomId(urlRoomId)) return
    let active = true
    getRoom(urlRoomId)
      .then((room) => {
        if (active)
          setLookup({
            id: urlRoomId,
            name: room?.name ?? null,
            error: room ? null : '部屋が見つかりません。',
          })
      })
      .catch((e: unknown) => {
        if (active)
          setLookup({
            id: urlRoomId,
            name: null,
            error: e instanceof Error ? e.message : '部屋を取得できませんでした。',
          })
      })
    return () => {
      active = false
    }
  }, [urlRoomId])

  const enterRoom = (id: string) => {
    setRoomIdInUrl(id)
    setUrlRoomId(id)
  }

  const leaveRoom = () => {
    setRoomIdInUrl(null)
    setUrlRoomId(null)
  }

  const saveNickname = (name: string) => {
    try {
      localStorage.setItem(NICKNAME_KEY, name)
    } catch {
      // 保存できなくても動作は継続する
    }
    setNickname(name)
    setEditing(false)
  }

  const lookupDone = lookup !== null && lookup.id === urlRoomId
  let body
  if (urlRoomId === null) {
    body = <RoomEntry key="entry" onEnter={enterRoom} />
  } else if (!urlRoomValid) {
    body = (
      <RoomEntry
        key={`invalid:${urlRoomId}`}
        onEnter={enterRoom}
        initialError="部屋IDの形式が正しくありません。"
      />
    )
  } else if (!lookupDone) {
    body = <p className="status">部屋を確認しています…</p>
  } else if (lookup.name === null) {
    body = (
      <RoomEntry
        key={`error:${urlRoomId}`}
        onEnter={enterRoom}
        initialError={lookup.error ?? '部屋が見つかりません。'}
      />
    )
  } else {
    body = (
      <RoomView
        key={urlRoomId}
        roomId={urlRoomId}
        roomName={lookup.name}
        nickname={nickname}
        onLeave={leaveRoom}
      />
    )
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

      {body}
    </div>
  )
}

export default App
