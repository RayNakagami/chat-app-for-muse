import { useState } from 'react'
import type { FormEvent } from 'react'
import { createRoom } from './lib/rooms'
import { isValidRoomId } from './lib/roomUrl'

const ROOM_NAME_MAX = 30

export interface RoomEntryProps {
  /** 部屋に入る(作成後・ID入力後)。遷移は呼び出し側が行う */
  onEnter: (roomId: string) => void
  /** URL 由来などの初期エラー(部屋が見つかりません、など) */
  initialError?: string | null
}

export default function RoomEntry({ onEnter, initialError = null }: RoomEntryProps) {
  const [roomName, setRoomName] = useState('')
  const [roomId, setRoomId] = useState('')
  const [createError, setCreateError] = useState<string | null>(null)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    if (creating) return
    const name = roomName.trim()
    if (name.length < 1 || name.length > ROOM_NAME_MAX) {
      setCreateError(`部屋名は 1〜${ROOM_NAME_MAX} 文字で入力してください(空白のみは不可)。`)
      return
    }
    setCreateError(null)
    setCreating(true)
    try {
      const id = await createRoom(name)
      onEnter(id)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : '部屋を作成できませんでした。')
    } finally {
      setCreating(false)
    }
  }

  const handleJoin = (e: FormEvent) => {
    e.preventDefault()
    const id = roomId.trim()
    if (!isValidRoomId(id)) {
      setJoinError('部屋IDの形式が正しくありません。')
      return
    }
    setJoinError(null)
    onEnter(id)
  }

  return (
    <div className="nickname-screen room-entry">
      <h1>部屋を選ぶ</h1>
      {initialError && <div className="error-banner">{initialError}</div>}

      <form className="nickname-form" onSubmit={handleCreate}>
        <h2>部屋を作る</h2>
        <input
          type="text"
          value={roomName}
          onChange={(e) => setRoomName(e.target.value)}
          maxLength={ROOM_NAME_MAX}
          placeholder="部屋名(1〜30 文字)"
          aria-label="部屋名"
        />
        {createError && <div className="error-banner">{createError}</div>}
        <button type="submit" disabled={creating}>
          {creating ? '作成中…' : '部屋を作る'}
        </button>
      </form>

      <form className="nickname-form" onSubmit={handleJoin}>
        <h2>IDで入る</h2>
        <input
          type="text"
          value={roomId}
          onChange={(e) => setRoomId(e.target.value)}
          placeholder="部屋ID"
          aria-label="部屋ID"
        />
        {joinError && <div className="error-banner">{joinError}</div>}
        <button type="submit">入る</button>
      </form>
    </div>
  )
}
