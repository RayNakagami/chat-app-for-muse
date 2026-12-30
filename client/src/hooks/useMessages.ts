import { useCallback, useEffect, useState } from 'react'
import { fetchMessages, sendMessage, subscribeToMessages } from '../lib/messages'
import type { Message } from '../lib/messages'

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

function toMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export function useMessages() {
  const [messages, setMessages] = useState<Message[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true

    // 先に購読を開始し、その後に履歴を取得する(取得中の新着を取りこぼさない)
    const unsubscribe = subscribeToMessages((m) => {
      if (active) setMessages((prev) => merge(prev, [m]))
    })

    fetchMessages()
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
      unsubscribe()
    }
  }, [])

  const send = useCallback(async (nickname: string, body: string): Promise<boolean> => {
    try {
      const sent = await sendMessage(nickname, body)
      setMessages((prev) => merge(prev, [sent]))
      setError(null)
      return true
    } catch (e) {
      setError(toMessage(e))
      return false
    }
  }, [])

  return { messages, send, error, loading }
}
