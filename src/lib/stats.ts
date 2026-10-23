import type { GameMode, MatchOutcome, MatchStatsView } from '../sim/types'

const STORAGE_KEY = 'rebuilt-field.stats.v1'

const EMPTY: MatchStatsView = {
  matchesPlayed: 0,
  wins: 0,
  losses: 0,
  ties: 0,
  bestScore: 0,
  bestChallengeScore: 0,
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** Local-only statistics. Corrupt or unavailable storage falls back to zeros. */
export function loadStats(): MatchStatsView {
  const store = storage()
  if (!store) return { ...EMPTY }
  try {
    const raw = store.getItem(STORAGE_KEY)
    if (!raw) return { ...EMPTY }
    const parsed = JSON.parse(raw) as Partial<MatchStatsView>
    return {
      matchesPlayed: Number(parsed.matchesPlayed) || 0,
      wins: Number(parsed.wins) || 0,
      losses: Number(parsed.losses) || 0,
      ties: Number(parsed.ties) || 0,
      bestScore: Number(parsed.bestScore) || 0,
      bestChallengeScore: Number(parsed.bestChallengeScore) || 0,
    }
  } catch {
    return { ...EMPTY }
  }
}

export function recordMatch(input: {
  mode: GameMode
  score: number
  opponentScore: number
  outcome: MatchOutcome
}): MatchStatsView {
  const stats = loadStats()
  stats.matchesPlayed += 1
  if (input.mode === 'match') {
    if (input.outcome === 'win') stats.wins += 1
    else if (input.outcome === 'loss') stats.losses += 1
    else if (input.outcome === 'tie') stats.ties += 1
  }
  stats.bestScore = Math.max(stats.bestScore, input.score)
  if (input.mode === 'challenge') {
    stats.bestChallengeScore = Math.max(stats.bestChallengeScore, input.score)
  }

  const store = storage()
  if (store) {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(stats))
    } catch {
      /* quota or private mode: keep the in-memory result */
    }
  }
  return stats
}
