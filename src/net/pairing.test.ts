import { describe, expect, it } from 'vitest'
import { derivePairing, type RoomPeer } from './pairing'

const peer = (overrides: Partial<RoomPeer> = {}): RoomPeer => ({
  id: 'p1',
  name: 'DRIVER ONE',
  role: 'host',
  robotId: 'turret-swerve',
  ready: false,
  ...overrides,
})

describe('pairing', () => {
  it('puts the host in the red slot while alone in the room', () => {
    const host = peer()
    const pairing = derivePairing(host, [])
    expect(pairing.slot).toBe('red')
    expect(pairing.isHost).toBe(true)
    expect(pairing.opponent).toBeNull()
    expect(pairing.bothReady).toBe(false)
    expect(pairing.canStart).toBe(false)
  })

  it('gives the guest the blue slot and the host as opponent', () => {
    const host = peer()
    const guest = peer({ id: 'p2', name: 'DRIVER TWO', role: 'guest', robotId: 'dumper-swerve' })
    const pairing = derivePairing(guest, [host])
    expect(pairing.slot).toBe('blue')
    expect(pairing.opponent?.id).toBe('p1')
    expect(pairing.isHost).toBe(false)
  })

  it('only lets the host start, and only when both are ready', () => {
    const host = peer({ ready: true })
    const guest = peer({ id: 'p2', role: 'guest', ready: true })
    expect(derivePairing(host, [guest]).bothReady).toBe(true)
    expect(derivePairing(host, [guest]).canStart).toBe(true)
    // A ready guest cannot start the match on the host's behalf.
    expect(derivePairing(guest, [host]).canStart).toBe(false)

    const notReady = peer({ id: 'p3', role: 'guest', ready: false })
    expect(derivePairing(host, [notReady]).canStart).toBe(false)
  })

  it('reports a second host instead of silently splitting the room', () => {
    const host = peer()
    const otherHost = peer({ id: 'p2', name: 'ALSO HOST', role: 'host' })
    const pairing = derivePairing(host, [otherHost])
    expect(pairing.conflict).toMatch(/ANOTHER HOST/)
    expect(pairing.canStart).toBe(false)
  })

  it('reports two guests when the host has left', () => {
    const guest = peer({ id: 'p1', role: 'guest' })
    const otherGuest = peer({ id: 'p2', name: 'GUEST TWO', role: 'guest' })
    const pairing = derivePairing(guest, [otherGuest])
    expect(pairing.conflict).toMatch(/TWO GUESTS/)
    expect(pairing.host).toBeNull()
    expect(pairing.canStart).toBe(false)
  })

  it('keeps the room startable after the peer list refreshes', () => {
    const host = peer({ ready: true })
    const guest = peer({ id: 'p2', role: 'guest', ready: true })
    expect(derivePairing(host, [guest]).canStart).toBe(true)
    expect(derivePairing(host, [guest]).canStart).toBe(true)
  })
})
