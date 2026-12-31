/**
 * 部屋の入室判定と参加者一覧(要件 4)。
 * `room:<roomId>` の購読(subscribeToRoom)はこのフックだけが行う。
 * Broadcast の受信は onMessage(useMessages().receive)に渡す。
 * 呼び出し側は status === 'admitted' を useMessages の enabled に渡す。
 */
import { useEffect, useRef, useState } from 'react'
import type { RealtimePresenceState } from '@supabase/supabase-js'
import { subscribeToRoom } from '../lib/messages'
import type { Message, PresencePayload, RoomSubscription } from '../lib/messages'

/** 1 部屋の同時接続の上限(接続単位) */
export const MAX_PARTICIPANTS = 10

export type PresenceStatus = 'checking' | 'admitted' | 'full' | 'error'

const CONNECT_ERROR = '部屋に接続できませんでした。時間をおいてもう一度お試しください。'

interface Entry {
  key: string
  nickname: string
  onlineAt: string
}

/** online_at の昇順(同時刻はキーの辞書順)に並べる。先頭ほど先に入室した接続 */
function toEntries(state: RealtimePresenceState<PresencePayload>): Entry[] {
  const entries: Entry[] = []
  for (const [key, metas] of Object.entries(state)) {
    const meta = metas[0]
    if (!meta) continue
    entries.push({
      key,
      nickname: typeof meta.nickname === 'string' ? meta.nickname : '',
      onlineAt: typeof meta.online_at === 'string' ? meta.online_at : '',
    })
  }
  return entries.sort((a, b) =>
    a.onlineAt !== b.onlineAt ? (a.onlineAt < b.onlineAt ? -1 : 1) : a.key < b.key ? -1 : 1,
  )
}

export function useRoomPresence(
  roomId: string,
  nickname: string,
  onMessage: (message: Message) => void,
) {
  const [status, setStatus] = useState<PresenceStatus>('checking')
  const [participants, setParticipants] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  const onMessageRef = useRef(onMessage)
  const nicknameRef = useRef(nickname)
  const subRef = useRef<RoomSubscription | null>(null)
  const onlineAtRef = useRef('')
  const joinedRef = useRef(false)

  // 部屋が変わったら状態を初期化する(描画中の state 調整)
  const [prevRoomId, setPrevRoomId] = useState(roomId)
  if (prevRoomId !== roomId) {
    setPrevRoomId(roomId)
    setStatus('checking')
    setParticipants([])
    setError(null)
  }

  useEffect(() => {
    onMessageRef.current = onMessage
  }, [onMessage])

  // ニックネーム変更を Presence に反映する(入室済みの場合のみ。online_at は維持)
  useEffect(() => {
    nicknameRef.current = nickname
    const sub = subRef.current
    if (sub && joinedRef.current) {
      void sub.track({ nickname, online_at: onlineAtRef.current }).catch(() => {})
    }
  }, [nickname])

  useEffect(() => {
    let active = true
    let leftByUs = false
    const presenceKey = crypto.randomUUID()
    joinedRef.current = false
    onlineAtRef.current = ''

    const leave = (next: PresenceStatus, message: string | null) => {
      if (leftByUs) return
      leftByUs = true
      joinedRef.current = false
      const sub = subRef.current
      subRef.current = null
      if (sub) {
        void Promise.resolve(sub.untrack()).catch(() => {})
        sub.unsubscribe()
      }
      setStatus(next)
      setError(message)
    }

    const join = (sub: RoomSubscription) => {
      joinedRef.current = true
      onlineAtRef.current = new Date().toISOString()
      Promise.resolve(sub.track({ nickname: nicknameRef.current, online_at: onlineAtRef.current }))
        .then((res) => {
          if (active && res === 'error') leave('error', CONNECT_ERROR)
        })
        .catch(() => {
          if (active) leave('error', CONNECT_ERROR)
        })
    }

    const sub = subscribeToRoom(
      roomId,
      {
        onMessage: (m) => {
          if (active) onMessageRef.current(m)
        },
        onPresenceSync: (state) => {
          const current = subRef.current
          if (!active || leftByUs || !current) return
          const entries = toEntries(state)

          if (!joinedRef.current) {
            // 入室前の確認: 自分はまだ登録されていないので、人数をそのまま比べる(check → track)
            if (entries.length >= MAX_PARTICIPANTS) {
              leave('full', null)
              return
            }
            join(current)
            return
          }

          // 入室後の再判定: 上限を超えていたら、後から入った接続が退出する
          const rank = entries.findIndex((e) => e.key === presenceKey)
          if (rank < 0) return // 自分の登録がまだ反映されていない
          if (rank >= MAX_PARTICIPANTS) {
            leave('full', null)
            return
          }
          setParticipants(entries.slice(0, MAX_PARTICIPANTS).map((e) => e.nickname))
          setStatus('admitted')
          setError(null)
        },
        onStatus: (s) => {
          if (!active || leftByUs) return
          // 入室が確定する前の失敗のみエラーにする(確定後は自動再接続に任せる)
          if (!joinedRef.current && (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT')) {
            leave('error', CONNECT_ERROR)
          }
        },
      },
      presenceKey,
    )
    subRef.current = sub

    return () => {
      active = false
      if (!leftByUs) {
        leftByUs = true
        joinedRef.current = false
        subRef.current = null
        void Promise.resolve(sub.untrack()).catch(() => {})
        sub.unsubscribe()
      }
    }
  }, [roomId])

  return { status, participants, count: participants.length, error }
}
