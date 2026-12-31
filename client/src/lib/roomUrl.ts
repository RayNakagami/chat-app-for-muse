const ROOM_PARAM = 'room'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** UUID 形式(8-4-4-4-12 の 16 進)かどうかを返す。 */
export function isValidRoomId(value: string): boolean {
  return UUID_PATTERN.test(value)
}

/** URL の `?room=` の値を返す。なければ null。形式の検査は行わない。 */
export function getRoomIdFromUrl(): string | null {
  const value = new URLSearchParams(window.location.search).get(ROOM_PARAM)
  return value === null || value === '' ? null : value
}

/**
 * URL の `room` を書き換える(history.pushState)。null なら `room` を取り除く。
 * 他のクエリとハッシュは保持する。
 */
export function setRoomIdInUrl(roomId: string | null): void {
  const url = new URL(window.location.href)
  if (roomId === null) {
    url.searchParams.delete(ROOM_PARAM)
  } else {
    url.searchParams.set(ROOM_PARAM, roomId)
  }
  window.history.pushState(null, '', url)
}

/** 招待URL(`<origin><pathname>?room=<id>`)を作る。 */
export function buildInviteUrl(roomId: string): string {
  const url = new URL(window.location.origin + window.location.pathname)
  url.searchParams.set(ROOM_PARAM, roomId)
  return url.toString()
}

/** `popstate` を購読する。戻り値は購読解除関数。 */
export function subscribeToUrlChange(onChange: () => void): () => void {
  window.addEventListener('popstate', onChange)
  return () => window.removeEventListener('popstate', onChange)
}
