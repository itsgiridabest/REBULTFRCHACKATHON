/**
 * 2026 REBUILT fouls, from manual §6.6 (Table 6-6) and §7.
 *
 * The real scorekeeper tracks two penalty types and credits every penalty point
 * to the *opposing* alliance's MATCH total:
 *
 *   MINOR FOUL   5 points   (§6.6)
 *   MAJOR FOUL  15 points   (§6.6)
 *
 * Cards are not point penalties: a YELLOW CARD is a warning the Head REFEREE
 * carries forward, a second yellow becomes a RED CARD, and a RED CARD
 * disqualifies the team (0 MATCH points). G206 makes an alliance that colludes
 * to affect ranking points ineligible for that match's bonus RPs.
 *
 * This module is season data plus a ledger. It knows nothing about the physics
 * or the HUD: `MatchController.commitFoul` moves the points onto the scoreboard,
 * `Simulation` decides when a rule was broken, and the UI only reads the state.
 */

export type PenaltyTeam = 'red' | 'blue'

export type FoulSeverity = 'minor' | 'major'

/** Point values from §6.6. */
export const PENALTY_POINTS = { minor: 5, major: 15 } as const

export type FoulId =
  | 'G403'
  | 'G403-CONTACT'
  | 'G405'
  | 'G405-REPEAT'
  | 'G407'
  | 'G415'
  | 'G416'
  | 'G418'
  | 'G418-TIMED'
  | 'G420'

export interface FoulDefinition {
  id: FoulId
  severity: FoulSeverity
  /** Points credited to the opponent. */
  points: number
  /** Manual section, for the rules sheet and the results breakdown. */
  rule: string
  /** Short uppercase title for the audience display. */
  title: string
  /** One-line explanation a driver can act on. */
  detail: string
  /** Set when the Head REFEREE would also show a card (G416, G417). */
  card?: 'yellow'
}

export const FOULS: Record<FoulId, FoulDefinition> = {
  G403: {
    id: 'G403',
    severity: 'major',
    points: PENALTY_POINTS.major,
    rule: '§7 G403',
    title: 'CROSSED THE CENTER LINE IN AUTO',
    detail: 'In AUTO a robot may not completely cross the CENTER LINE with its bumpers.',
  },
  'G403-CONTACT': {
    id: 'G403-CONTACT',
    severity: 'major',
    points: PENALTY_POINTS.major,
    rule: '§7 G403',
    title: 'AUTO CONTACT ACROSS THE CENTER LINE',
    detail: 'Each contact with an opponent robot while completely across the line is its own MAJOR FOUL.',
  },
  G405: {
    id: 'G405',
    severity: 'minor',
    points: PENALTY_POINTS.minor,
    rule: '§7 G405',
    title: 'FUEL DRIVEN OUT OF THE FIELD',
    detail: 'Do not eject FUEL from the playing field; repeated instances escalate to a MAJOR FOUL.',
  },
  'G405-REPEAT': {
    id: 'G405-REPEAT',
    severity: 'major',
    points: PENALTY_POINTS.major,
    rule: '§7 G405',
    title: 'REPEATED FUEL EJECTION',
    detail: 'Repeatedly putting FUEL out of the field escalates from a MINOR to a MAJOR FOUL.',
  },
  G407: {
    id: 'G407',
    severity: 'major',
    points: PENALTY_POINTS.major,
    rule: '§7 G407',
    title: 'SHOT FROM OUTSIDE THE ALLIANCE ZONE',
    detail: 'Launch FUEL into your HUB only while your bumpers touch your own ALLIANCE ZONE.',
  },
  G415: {
    id: 'G415',
    severity: 'minor',
    points: PENALTY_POINTS.minor,
    rule: '§7 G415',
    title: 'CONTACT WITH AN EXTENDED COMPONENT',
    detail: 'Do not initiate contact with a component outside your perimeter against an opponent robot.',
  },
  G416: {
    id: 'G416',
    severity: 'major',
    points: PENALTY_POINTS.major,
    rule: '§7 G416',
    title: 'DELIBERATE RAMMING',
    detail: 'Driving through an opponent at speed is damaging contact: MAJOR FOUL and a YELLOW CARD.',
    card: 'yellow',
  },
  G418: {
    id: 'G418',
    severity: 'minor',
    points: PENALTY_POINTS.minor,
    rule: '§7 G418',
    title: 'PINNING AN OPPONENT',
    detail: 'You may not prevent an opponent from moving for more than 3 seconds.',
  },
  'G418-TIMED': {
    id: 'G418-TIMED',
    severity: 'major',
    points: PENALTY_POINTS.major,
    rule: '§7 G418',
    title: 'PINNING CONTINUED',
    detail: 'Every additional 3 seconds of pinning after the first call is another MAJOR FOUL.',
  },
  G420: {
    id: 'G420',
    severity: 'major',
    points: PENALTY_POINTS.major,
    rule: '§7 G420',
    title: 'TOWER PROTECTION VIOLATION',
    detail: 'In the final 30 s, do not contact an opponent robot that is on its TOWER.',
  },
}

export interface FoulTally {
  id: FoulId
  count: number
  /** Penalty points handed to the opponent by these instances. */
  points: number
}

export interface TeamPenalties {
  /** Every foul this alliance committed, in the order they were called. */
  committed: FoulTally[]
  minor: number
  major: number
  /** Penalty points this alliance handed to its opponent. */
  pointsAgainst: number
  /** Penalty points this alliance collected from its opponent's fouls. */
  pointsFor: number
  yellowCards: number
  redCards: number
}

export interface PenaltyState {
  red: TeamPenalties
  blue: TeamPenalties
}

export type PenaltySummary = PenaltyState

const emptyTeam = (): TeamPenalties => ({
  committed: [],
  minor: 0,
  major: 0,
  pointsAgainst: 0,
  pointsFor: 0,
  yellowCards: 0,
  redCards: 0,
})

const cloneTeam = (team: TeamPenalties): TeamPenalties => ({
  ...team,
  committed: team.committed.map((tally) => ({ ...tally })),
})

/**
 * Per-alliance foul bookkeeping.
 *
 * Foul points are separate from the FUEL and TOWER components of a score, which
 * is exactly how FRC-Events reports a match: "Fouls Committed" and "Foul Points"
 * sit beside the scoring breakdown, not inside it.
 */
export class PenaltyLedger {
  private teams: Record<PenaltyTeam, TeamPenalties> = {
    red: emptyTeam(),
    blue: emptyTeam(),
  }

  reset(): void {
    this.teams = { red: emptyTeam(), blue: emptyTeam() }
  }

  /**
   * Call a foul on `team`. Credits the points to the opponent and returns the
   * definition so the caller can announce it.
   */
  commit(team: PenaltyTeam, id: FoulId): FoulDefinition {
    const definition = FOULS[id]
    const offending = this.teams[team]
    const opponent = this.teams[team === 'red' ? 'blue' : 'red']

    let tally = offending.committed.find((entry) => entry.id === id)
    if (!tally) {
      tally = { id, count: 0, points: 0 }
      offending.committed.push(tally)
    }
    tally.count += 1
    tally.points += definition.points

    if (definition.severity === 'major') offending.major += 1
    else offending.minor += 1
    offending.pointsAgainst += definition.points
    opponent.pointsFor += definition.points

    if (definition.card === 'yellow') {
      offending.yellowCards += 1
      // A second yellow in the same match is a RED CARD (§7, card accumulation).
      if (offending.yellowCards >= 2) offending.redCards += 1
    }

    return definition
  }

  team(team: PenaltyTeam): TeamPenalties {
    return this.teams[team]
  }

  state(): PenaltyState {
    return { red: cloneTeam(this.teams.red), blue: cloneTeam(this.teams.blue) }
  }
}
