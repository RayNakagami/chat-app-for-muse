import type { RealtimeChannel, RealtimePresenceState } from '@supabase/supabase-js'
import { supabase } from './supabase'

export interface Message {
  id: string
  nickname: string
  body: string
  created_at: string
}

/** Presence のペイロード(保存しない) */
export interface PresencePayload {
  nickname: string
  online_at: string
}

const MAX_NICKNAME = 30
const MAX_BODY = 1000

/** Broadcast で受け取った値が Message の形式かを検査する(不正なら false) */
export function isValidMessage(v: unknown): v is Message {
  if (typeof v !== 'object' || v === null) return false
  const m = v as Record<string, unknown>
  return (
    typeof m.id === 'string' &&
    m.id.length > 0 &&
    typeof m.nickname === 'string' &&
    m.nickname.length >= 1 &&
    m.nickname.length <= MAX_NICKNAME &&
    typeof m.body === 'string' &&
    m.body.length >= 1 &&
    m.body.length <= MAX_BODY &&
    typeof m.created_at === 'string' &&
    !Number.isNaN(new Date(m.created_at).getTime())
  )
}

function pickMessage(row: unknown): Message {
  if (!isValidMessage(row)) throw new Error('invalid_response')
  return { id: row.id, nickname: row.nickname, body: row.body, created_at: row.created_at }
}

/** 指定した部屋の最新 limit 件を、古い順(created_at 昇順)で返す(RPC: get_messages) */
export async function fetchMessages(roomId: string, limit = 100): Promise<Message[]> {
  const { data, error } = await supabase.rpc('get_messages', {
    p_room_id: roomId,
    p_limit: limit,
  })
  if (error) throw error
  const rows = Array.isArray(data) ? (data as unknown[]) : []
  return rows.map(pickMessage).reverse()
}

/** メッセージを1件送信する(RPC: send_message。保存と配信はDB側で行う) */
export async function sendMessage(
  roomId: string,
  nickname: string,
  body: string,
): Promise<Message> {
  const { data, error } = await supabase.rpc('send_message', {
    p_room_id: roomId,
    p_nickname: nickname,
    p_body: body,
  })
  if (error) throw error
  const row: unknown = Array.isArray(data) ? data[0] : data
  return pickMessage(row)
}

export interface RoomHandlers {
  /** 検査を通った Broadcast `message` を受け取る(送信者自身の分も届く) */
  onMessage: (message: Message) => void
  /** Presence の sync ごとに、現在の状態(キーは接続ごと)を受け取る */
  onPresenceSync?: (state: RealtimePresenceState<PresencePayload>) => void
  /** subscribe の状態(SUBSCRIBED など) */
  onStatus?: (status: string) => void
}

export interface RoomSubscription {
  channel: RealtimeChannel
  /** Presence に参加する(入室確認後に呼ぶ) */
  track: (payload: PresencePayload) => Promise<unknown>
  /** Presence から退出する(チャンネルは維持) */
  untrack: () => Promise<unknown>
  /** チャンネルを破棄する */
  unsubscribe: () => void
}

/**
 * チャンネル `room:<roomId>`(public)を購読する。Broadcast `message` と Presence を扱う。
 * presenceKey は接続ごとに一意にする(既定は crypto.randomUUID())。
 */
export function subscribeToRoom(
  roomId: string,
  handlers: RoomHandlers,
  presenceKey: string = crypto.randomUUID(),
): RoomSubscription {
  const channel = supabase.channel(`room:${roomId}`, {
    config: { private: false, presence: { key: presenceKey } },
  })

  channel
    .on('broadcast', { event: 'message' }, (msg) => {
      // 形式が不正なものは破棄する
      if (isValidMessage(msg.payload)) handlers.onMessage(msg.payload)
    })
    .on('presence', { event: 'sync' }, () => {
      handlers.onPresenceSync?.(channel.presenceState<PresencePayload>())
    })
    .subscribe((status) => handlers.onStatus?.(status))

  return {
    channel,
    track: (payload) => channel.track(payload),
    untrack: () => channel.untrack(),
    unsubscribe: () => {
      void supabase.removeChannel(channel)
    },
  }
}
