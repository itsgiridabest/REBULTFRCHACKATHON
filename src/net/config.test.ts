import { describe, expect, it } from 'vitest'
import { onlineConfigFrom, onlineSetupHint } from './config'

const KEY = 'sb_publishable_0123456789abcdef'

describe('online config', () => {
  it('accepts a Supabase project URL with a publishable key', () => {
    expect(
      onlineConfigFrom({
        VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: KEY,
      }),
    ).toEqual({ url: 'https://abcdefghijklmnop.supabase.co', key: KEY })
  })

  it('falls back to the legacy anon key name', () => {
    const config = onlineConfigFrom({
      VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon',
    })
    expect(config?.key).toContain('anon')
  })

  it('prefers the publishable key when both are present', () => {
    const config = onlineConfigFrom({
      VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: KEY,
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon',
    })
    expect(config?.key).toBe(KEY)
  })

  it('stays unconfigured without both values', () => {
    expect(onlineConfigFrom({})).toBeNull()
    expect(onlineConfigFrom({ VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co' })).toBeNull()
    expect(onlineConfigFrom({ VITE_SUPABASE_PUBLISHABLE_KEY: KEY })).toBeNull()
  })

  it('rejects non-project URLs and short keys', () => {
    expect(
      onlineConfigFrom({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_PUBLISHABLE_KEY: KEY }),
    ).toBeNull()
    expect(
      onlineConfigFrom({ VITE_SUPABASE_URL: 'https://example.com', VITE_SUPABASE_PUBLISHABLE_KEY: KEY }),
    ).toBeNull()
    expect(
      onlineConfigFrom({
        VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'short',
      }),
    ).toBeNull()
  })

  it('never accepts a secret key', () => {
    expect(
      onlineConfigFrom({
        VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_0123456789abcdef',
      }),
    ).toBeNull()
  })

  it('names the keys that are missing', () => {
    expect(onlineSetupHint()).toContain('VITE_SUPABASE_URL')
    expect(onlineSetupHint()).toContain('VITE_SUPABASE_PUBLISHABLE_KEY')
  })
})
