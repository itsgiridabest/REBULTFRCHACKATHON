/**
 * Room identity for online matches.
 *
 * A room code names a public realtime topic. Codes use a 32-character alphabet
 * with the ambiguous glyphs removed (I, L, O, 0, 1), so a code read off one
 * screen can be typed into another without guessing.
 */
export const ROOM_CODE_LENGTH = 5

/** Crockford-style alphabet: no I, L, O, 0 or 1. */
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Deterministic when given a seeded random source (used by the tests). */
export function createRoomCode(random: () => number = Math.random): string {
  let code = ''
  for (let index = 0; index < ROOM_CODE_LENGTH; index += 1) {
    const roll = Math.floor(random() * ROOM_ALPHABET.length)
    code += ROOM_ALPHABET[Math.min(ROOM_ALPHABET.length - 1, Math.max(0, roll))]
  }
  return code
}

/**
 * Accept a typed or pasted code. Spaces, dashes and lower case are ignored, but
 * the code must be exactly five characters from the room alphabet: silently
 * "fixing" an invalid code would drop a player into a different room.
 */
export function normalizeRoomCode(value: string): string | null {
  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (compact.length !== ROOM_CODE_LENGTH) return null
  for (const character of compact) {
    if (!ROOM_ALPHABET.includes(character)) return null
  }
  return compact
}

/** Realtime topic for a room. Namespaced so the project can host other traffic. */
export function roomTopic(code: string): string {
  return `rebuilt:room:${code}`
}

/** Read `?room=CODE` from a share link, the way a Vercel deployment is shared. */
export function roomCodeFromSearch(search: string): string | null {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`)
  const raw = params.get('room')
  return raw ? normalizeRoomCode(raw) : null
}
