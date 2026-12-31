import { supabase } from './supabase'

export interface Room {
  id: string
  name: string
}

/** RPC が raise exception で返す固定コードと、画面に出す日本語の文言の対応 */
const ERROR_MESSAGES: Record<string, string> = {
  invalid_name: '部屋名は 1〜30 文字で入力してください(空白のみは不可)。',
  room_not_found: '部屋が見つかりません。',
}

const FALLBACK_MESSAGE = '処理に失敗しました。時間をおいてもう一度お試しください。'

/** PostgREST のエラーから固定コードを探し、日本語の文言に変換する。未知のエラーは汎用の文言にする */
export function roomErrorMessage(error: { message?: string } | null | undefined): string {
  const text = error?.message ?? ''
  for (const [code, message] of Object.entries(ERROR_MESSAGES)) {
    if (text.includes(code)) return message
  }
  return FALLBACK_MESSAGE
}

/** 部屋を作り、部屋ID(UUID)を返す。失敗時は日本語のメッセージを持つ Error を投げる */
export async function createRoom(name: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_room', { p_name: name })
  if (error) throw new Error(roomErrorMessage(error))
  return data as string
}

/** 部屋を取得する。存在しなければ null。その他の失敗時は日本語のメッセージを持つ Error を投げる */
export async function getRoom(id: string): Promise<Room | null> {
  const { data, error } = await supabase.rpc('get_room', { p_room_id: id })
  if (error) throw new Error(roomErrorMessage(error))
  const rows = (data ?? []) as { name: string }[]
  if (rows.length === 0) return null
  return { id, name: rows[0].name }
}
