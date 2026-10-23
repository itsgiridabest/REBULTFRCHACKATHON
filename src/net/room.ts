import { createClient, type RealtimeChannel } from '@supabase/supabase-js'
import { onlineSetupHint, readOnlineConfig } from './config'
import { roomTopic } from './roomCode'
import type { PlayerRole, RoomPeer } from './pairing'

/**
 * A room is one public Supabase Realtime channel. Presence carries each
 * player's identity, chosen robot and ready flag; broadcast carries gameplay
 * messages once a match starts.
 *
 * A static Vercel deployment connects straight to Supabase, so there is no
 * server of our own and no match state to persist. Public channels are not an
 * access-control mechanism: room codes keep rooms apart, they do not secure
 * them. Everything arriving from a peer is treated as untrusted input.
 */
export type RoomStatus = 'connecting' | 'waiting' | 'paired' | 'error' | 'closed'

export interface RoomIdentity {
  /** Stable per browser session; also the presence key. */
  id: string
  name: string
  role: PlayerRole
  robotId: string
}

export interface RoomCallbacks {
  onRoster: (peers: RoomPeer[]) => void
  onStatus: (status: RoomStatus, detail?: string) => void
}

export interface RoomConnection {
  readonly code: string
  readonly selfId: string
  setReady: (ready: boolean) => Promise<void>
  /** Broadcast a gameplay message. Payloads are opaque to this module. */
  send: (event: string, payload: unknown) => Promise<void>
  close: () => Promise<void>
}

interface PresenceMeta {
  clientId?: unknown
  name?: unknown
  role?: unknown
  robotId?: unknown
  ready?: unknown
}

const NAME_LIMIT = 16
const ROBOT_ID_LIMIT = 32

function cleanText(value: unknown, limit: number): string | null {
  if (typeof value !== 'string') return null
  let printable = ''
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    if (code >= 0x20 && code !== 0x7f) printable += character
  }
  const cleaned = printable.trim().slice(0, limit)
  return cleaned.length > 0 ? cleaned : null
}

/** Presence payloads are client-controlled, so every field is re-validated. */
function peerFromPresence(id: string, meta: PresenceMeta): RoomPeer | null {
  const name = cleanText(meta.name, NAME_LIMIT)
  const robotId = cleanText(meta.robotId, ROBOT_ID_LIMIT)
  if (!name || !robotId) return null
  if (meta.role !== 'host' && meta.role !== 'guest') return null
  return { id, name, role: meta.role, robotId, ready: meta.ready === true }
}

/**
 * Connect to a room and start tracking presence.
 *
 * Throws with an actionable message when the deployment has no Supabase keys,
 * so the caller can show setup instructions instead of a blank lobby.
 */
export async function connectRoom(
  code: string,
  identity: RoomIdentity,
  callbacks: RoomCallbacks,
): Promise<RoomConnection> {
  const config = readOnlineConfig()
  if (!config) throw new Error(`Online play is not configured. ${onlineSetupHint()}`)

  const client = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  let ready = false
  let closed = false

  const presence = (): PresenceMeta => ({
    clientId: identity.id,
    name: identity.name,
    role: identity.role,
    robotId: identity.robotId,
    ready,
  })

  const channel: RealtimeChannel = client.channel(roomTopic(code), {
    config: {
      private: false,
      // Our own gameplay messages should not echo back to us.
      broadcast: { self: false },
      // Keying presence by our own id makes presenceState entries stable.
      presence: { key: identity.id },
    },
  })

  const publishRoster = () => {
    const state = channel.presenceState<PresenceMeta>()
    const peers: RoomPeer[] = []
    for (const [key, entries] of Object.entries(state)) {
      if (key === identity.id) continue
      for (const entry of entries) {
        const peer = peerFromPresence(key, entry)
        if (peer && !peers.some((existing) => existing.id === peer.id)) peers.push(peer)
      }
    }
    peers.sort((a, b) => {
      if (a.role !== b.role) return a.role === 'host' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    callbacks.onRoster(peers)
    callbacks.onStatus(peers.length > 0 ? 'paired' : 'waiting')
  }

  // Presence `sync` fires with the full state on every join or leave, which is
  // exactly the roster we render. Binding only sync avoids double renders.
  channel.on('presence', { event: 'sync' }, publishRoster)

  const track = async () => {
    if (closed) return
    const result = await channel.track(presence())
    if (result !== 'ok') throw new Error(`Room presence failed (${result})`)
  }

  await new Promise<void>((resolve, reject) => {
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') {
        track().then(resolve, reject)
        return
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        const detail =
          error?.message ??
          (status === 'TIMED_OUT' ? 'Realtime channel timed out' : 'Realtime channel error')
        callbacks.onStatus('error', detail)
        reject(new Error(detail))
        return
      }
      if (status === 'CLOSED' && !closed) callbacks.onStatus('closed')
    })
  }).catch((cause: unknown) => {
    void client.removeChannel(channel)
    throw cause
  })

  callbacks.onStatus('waiting')
  publishRoster()

  return {
    code,
    selfId: identity.id,
    async setReady(next: boolean) {
      ready = next
      await track()
      publishRoster()
    },
    async send(event: string, payload: unknown) {
      if (closed) return
      const result = await channel.send({ type: 'broadcast', event, payload })
      if (result !== 'ok') throw new Error(`Room message failed (${result})`)
    },
    async close() {
      if (closed) return
      closed = true
      await channel.untrack().catch(() => undefined)
      await client.removeChannel(channel)
      client.realtime.disconnect()
      callbacks.onStatus('closed')
    },
  }
}
