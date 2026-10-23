/**
 * Pairing rules for a two-player room.
 *
 * The room creator is the host and drives the red alliance; the joiner is the
 * guest and drives blue. Host and guest both have to mark ready before the host
 * may start, which keeps a player from being dragged into a match mid-load.
 *
 * This module is pure: the realtime layer hands it a self record and the other
 * peers' presence, and the lobby renders the result.
 */
export type PlayerRole = 'host' | 'guest'

export type TeamSlot = 'red' | 'blue'

export const SLOT_FOR_ROLE: Record<PlayerRole, TeamSlot> = {
  host: 'red',
  guest: 'blue',
}

export interface RoomPeer {
  id: string
  name: string
  role: PlayerRole
  robotId: string
  ready: boolean
}

export interface Pairing {
  self: RoomPeer | null
  host: RoomPeer | null
  guest: RoomPeer | null
  /** The other player, when the room is not empty. */
  opponent: RoomPeer | null
  bothReady: boolean
  /** Only the host can start, and only once both peers are ready. */
  canStart: boolean
  isHost: boolean
  slot: TeamSlot
  /** Set when two clients claimed the same role, which must be resolved by hand. */
  conflict: string | null
}

export function derivePairing(self: RoomPeer | null, peers: RoomPeer[]): Pairing {
  const all = self ? [self, ...peers] : [...peers]
  const hosts = all.filter((peer) => peer.role === 'host')
  const guests = all.filter((peer) => peer.role === 'guest')
  const host = hosts[0] ?? null
  const guest = guests[0] ?? null
  const bothReady = Boolean(host?.ready && guest?.ready)
  const isHost = self?.role === 'host'

  let conflict: string | null = null
  if (hosts.length > 1) {
    conflict = isHost
      ? 'ANOTHER HOST IS IN THIS ROOM — JOIN IT AS GUEST INSTEAD'
      : 'TWO HOSTS SHARE THIS CODE — ASK ONE TO LEAVE AND REJOIN AS GUEST'
  } else if (guests.length > 1) {
    conflict = 'TWO GUESTS SHARE THIS CODE — ONE OF YOU HAS TO LEAVE'
  }

  return {
    self,
    host,
    guest,
    opponent: isHost ? guest : host,
    bothReady,
    canStart: Boolean(!conflict && bothReady && isHost && host && guest),
    isHost,
    slot: SLOT_FOR_ROLE[self?.role ?? 'host'],
    conflict,
  }
}
