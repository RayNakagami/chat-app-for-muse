/**
 * チャンネル共有の契約(タスク 3.5 の useRoomPresence も従う):
 * - このフック自身は subscribeToRoom を呼ばない。`room:<id>` の購読は 1 本だけで、
 *   useRoomPresence が所有する(Broadcast と Presence を同じチャンネルで扱うため)。
 * - 呼び出し側は、useRoomPresence の onMessage に、このフックが返す `receive` を渡す。
 *   `receive` は参照が安定しており、roomId が変わると古い部屋の分は無視される。
 * - `enabled` が true になったとき(入室が確定し購読が済んだ後)に履歴を取得する。
 *   取得前に届いた新着は `receive` で保持され、取得結果と id で統合される。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchMessages, sendMessage } from '../lib/messages'
import type { Message } from '../lib/messages'
import { roomErrorMessage } from '../lib/rooms'

/** id で重複を除き、created_at 昇順に並べる */
function merge(current: Message[], incoming: Message[]): Message[] {
  const map = new Map<string, Message>()
  for (const m of current) map.set(m.id, m)
  for (const m of incoming) map.set(m.id, m)
  return [...map.values()].sort((a, b) => {
    const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    return diff !== 0 ? diff : a.id.localeCompare(b.id)
  })
}

const SEND_ERRORS: Record<string, string> = {
  invalid_nickname: 'ニックネームは 1〜30 文字で入力してください。',
  invalid_body: 'メッセージは 1〜1000 文字で入力してください。',
}

/** RPC のエラーコードを日本語の文言に変換する(未知のエラーは汎用文言) */
function toMessage(e: unknown): string {
  const text = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? '')
  for (const [code, message] of Object.entries(SEND_ERRORS)) {
    if (text.includes(code)) return message
  }
  return roomErrorMessage({ message: text })
}

export function useMessages(roomId: string, enabled: boolean = true) {
  const [messages, setMessages] = useState<Message[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const roomRef = useRef(roomId)

  // 部屋が変わったら状態を初期化する(描画中の state 調整)
  const [prevRoomId, setPrevRoomId] = useState(roomId)
  if (prevRoomId !== roomId) {
    setPrevRoomId(roomId)
    setMessages([])
    setError(null)
    setLoading(true)
  }

  useEffect(() => {
    roomRef.current = roomId
  }, [roomId])

  useEffect(() => {
    if (!enabled) return
    let active = true

    fetchMessages(roomId, 100)
      .then((list) => {
        if (!active) return
        setMessages((prev) => merge(prev, list))
        setError(null)
      })
      .catch((e: unknown) => {
        if (active) setError(toMessage(e))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [roomId, enabled])

  /** useRoomPresence の onMessage に渡す(受信した Broadcast を統合する) */
  const receive = useCallback((m: Message) => {
    setMessages((prev) => merge(prev, [m]))
  }, [])

  const send = useCallback(
    async (nickname: string, body: string): Promise<boolean> => {
      const target = roomId
      try {
        const sent = await sendMessage(target, nickname, body)
        if (roomRef.current === target) {
          setMessages((prev) => merge(prev, [sent]))
          setError(null)
        }
        return true
      } catch (e) {
        setError(toMessage(e))
        return false
      }
    },
    [roomId],
  )

  return { messages, send, receive, error, loading }
}
