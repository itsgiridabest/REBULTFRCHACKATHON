import { describe, expect, it } from 'vitest'
import {
  ROOM_CODE_LENGTH,
  createRoomCode,
  normalizeRoomCode,
  roomCodeFromSearch,
  roomTopic,
} from './roomCode'

describe('room codes', () => {
  it('generates five characters from the unambiguous alphabet', () => {
    const code = createRoomCode(() => 0.42)
    expect(code).toHaveLength(ROOM_CODE_LENGTH)
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/)
  })

  it('stays inside the alphabet at both random extremes', () => {
    expect(createRoomCode(() => 0)).toBe('AAAAA')
    expect(createRoomCode(() => 0.999999)).toMatch(/^[A-HJ-NP-Z2-9]{5}$/)
  })

  it('accepts typed codes with spaces, dashes and lower case', () => {
    expect(normalizeRoomCode('ab-cd2')).toBe('ABCD2')
    expect(normalizeRoomCode('  K7 PJ4 ')).toBe('K7PJ4')
  })

  it('rejects codes that are the wrong length or use excluded glyphs', () => {
    expect(normalizeRoomCode('ABCD')).toBeNull()
    expect(normalizeRoomCode('ABCDEF')).toBeNull()
    expect(normalizeRoomCode('ABCD0')).toBeNull()
    expect(normalizeRoomCode('')).toBeNull()
  })

  it('namespaces the realtime topic per room', () => {
    expect(roomTopic('ABCD2')).toBe('rebuilt:room:ABCD2')
  })

  it('reads a shareable ?room= link', () => {
    expect(roomCodeFromSearch('?room=ab-cd2')).toBe('ABCD2')
    expect(roomCodeFromSearch('?room=ABCD2&utm=chat')).toBe('ABCD2')
    expect(roomCodeFromSearch('')).toBeNull()
    expect(roomCodeFromSearch('?room=nope')).toBeNull()
  })
})
