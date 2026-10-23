/**
 * Online rooms talk to Supabase Realtime over a public channel.
 *
 * The project URL and publishable (anon) key are designed to ship in a browser
 * bundle: they identify the project, not a player. They are still build-time
 * values, so they must be set in Vercel before the deploy is built.
 */
export const ONLINE_ENV_KEYS = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'] as const

export interface OnlineConfig {
  url: string
  /** Publishable (or legacy anon) key. Never a service-role key. */
  key: string
}

/** Only accept a Supabase project URL; a typo must fail loudly, not half-connect. */
const PROJECT_URL = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i

/** Minimum length of a Supabase publishable/anon JWT-ish key. */
const MIN_KEY_LENGTH = 20

export function onlineConfigFrom(
  env: Record<string, string | undefined>,
): OnlineConfig | null {
  const url = (env.VITE_SUPABASE_URL ?? '').trim()
  const key = (
    env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    env.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim()
  if (!PROJECT_URL.test(url)) return null
  if (key.length < MIN_KEY_LENGTH) return null
  if (key.startsWith('sb_secret') || key.startsWith('service_role')) return null
  return { url, key }
}

/**
 * Reads the build-time configuration. Empty when the deployment has not been
 * given keys yet, so the rest of the app can explain what is missing instead of
 * throwing during module load.
 */
export function readOnlineConfig(): OnlineConfig | null {
  return onlineConfigFrom(import.meta.env as unknown as Record<string, string | undefined>)
}

export function onlineSetupHint(): string {
  return `Add ${ONLINE_ENV_KEYS.join(' and ')} to the environment, then rebuild.`
}
