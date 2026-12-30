import { supabase } from './supabase'

export interface Message {
  id: string
  nickname: string
  body: string
  created_at: string
}

/** 最新 limit 件を、古い順(created_at 昇順)で返す */
export async function fetchMessages(limit = 100): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, nickname, body, created_at')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return ((data ?? []) as Message[]).reverse()
}

/** メッセージを1件送信する */
export async function sendMessage(nickname: string, body: string): Promise<Message> {
  const { data, error } = await supabase
    .from('messages')
    .insert({ nickname, body })
    .select('id, nickname, body, created_at')
    .single()
  if (error) throw error
  return data as Message
}

let channelSeq = 0

/** messages テーブルの INSERT を購読する。戻り値は購読解除関数 */
export function subscribeToMessages(onInsert: (message: Message) => void): () => void {
  channelSeq += 1
  const channel = supabase
    .channel(`messages-insert-${Date.now()}-${channelSeq}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      (payload) => onInsert(payload.new as Message),
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}
