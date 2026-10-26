import { SCORING } from './fieldSpec'
import type { GameDefinition } from './types'
import { PenaltyLedger, type FoulDefinition, type FoulId, type PenaltyState } from './penalties'
import { hubScoresAt } from '../sim/presentation'
import type { MatchOutcome, MatchPhase, TeamId } from '../sim/types'

/**
 * TOWER points for one robot at one level (manual §6.5.3, Table 6-4).
 * Level 1 is worth 15 in AUTO but only 10 in TELEOP; levels 2 and 3 are TELEOP
 * only, at 20 and 30 points.
 */
export function towerPointsForLevel(level: number, phase: 'auto' | 'teleop'): number {
  if (phase === 'auto') return level === 1 ? SCORING.tower.autoLevel1 : 0
  if (level === 1) return SCORING.tower.teleopLevel1
  if (level === 2) return SCORING.tower.teleopLevel2
  if (level === 3) return SCORING.tower.teleopLevel3
  return 0
}

export interface MatchView {
  phase: MatchPhase
  phaseLabel: string
  timeRemaining: number
  scores: Record<TeamId, number>
  fuelCounts: Record<TeamId, number>
  towerPoints: Record<TeamId, number>
  autoFuel: Record<TeamId, number>
  activeHub: Record<TeamId, boolean>
  outcome: MatchOutcome
  started: boolean
  complete: boolean
  /** Penalty points each alliance collected from the opponent's fouls. */
  foulPoints: Record<TeamId, number>
  /** Per-alliance foul bookkeeping (§6.6). */
  penalties: PenaltyState
}

const opposite = (team: TeamId): TeamId => (team === 'red' ? 'blue' : 'red')

/**
 * Season-agnostic match lifecycle driven by a GameDefinition. REBUILT-specific
 * knowledge lives in the game definition (timing, hub points, tower values);
 * this class implements the shared auto/teleop shift/hub-alternation pattern.
 */
export class MatchController {
  readonly game: GameDefinition
  readonly playerTeam: TeamId
  readonly hasOpponent: boolean

  phase: MatchPhase = 'none'
  timeRemaining: number
  readonly scores: Record<TeamId, number> = { red: 0, blue: 0 }
  readonly fuelCounts: Record<TeamId, number> = { red: 0, blue: 0 }
  readonly towerPoints: Record<TeamId, number> = { red: 0, blue: 0 }
  readonly autoFuel: Record<TeamId, number> = { red: 0, blue: 0 }
  readonly activeHub: Record<TeamId, boolean> = { red: true, blue: true }
  /** Penalty points awarded to this alliance from its opponent's fouls. */
  readonly foulPoints: Record<TeamId, number> = { red: 0, blue: 0 }
  readonly ledger = new PenaltyLedger()
  outcome: MatchOutcome = 'in-progress'

  private started = false
  private autoWinner: TeamId = 'red'
  private readonly awards = new Set<string>()
  /** AUTO Level 1 climbs per alliance; the manual allows at most two robots. */
  private readonly autoClimbs: Record<TeamId, number> = { red: 0, blue: 0 }

  constructor(game: GameDefinition, hasOpponent = false, playerTeam: TeamId = 'red') {
    this.game = game
    this.hasOpponent = hasOpponent
    this.playerTeam = playerTeam
    this.timeRemaining = this.totalDuration()
  }

  totalDuration(): number {
    const t = this.game.timing
    return t.autoS + t.transitionS + t.shiftS * t.shifts + t.endgameS
  }

  start(): void {
    this.started = true
    this.phase = 'auto'
    this.timeRemaining = this.game.timing.autoS
    this.outcome = 'in-progress'
    this.autoWinner = 'red'
    this.awards.clear()
    this.scores.red = 0
    this.scores.blue = 0
    this.fuelCounts.red = 0
    this.fuelCounts.blue = 0
    this.towerPoints.red = 0
    this.towerPoints.blue = 0
    this.autoFuel.red = 0
    this.autoFuel.blue = 0
    this.foulPoints.red = 0
    this.foulPoints.blue = 0
    this.ledger.reset()
    this.activeHub.red = this.game.hub.activeInAuto
    this.activeHub.blue = this.game.hub.activeInAuto
    this.autoClimbs.red = 0
    this.autoClimbs.blue = 0
  }

  reset(): void {
    this.started = false
    this.phase = 'none'
    this.outcome = 'in-progress'
    this.timeRemaining = this.totalDuration()
    this.scores.red = 0
    this.scores.blue = 0
    this.fuelCounts.red = 0
    this.fuelCounts.blue = 0
    this.towerPoints.red = 0
    this.towerPoints.blue = 0
    this.autoFuel.red = 0
    this.autoFuel.blue = 0
    this.foulPoints.red = 0
    this.foulPoints.blue = 0
    this.ledger.reset()
    this.activeHub.red = true
    this.activeHub.blue = true
    this.autoClimbs.red = 0
    this.autoClimbs.blue = 0
    this.awards.clear()
  }

  update(dt: number): void {
    if (!this.started || dt <= 0) return
    let remaining = dt
    let guard = 0
    while (remaining > 0 && this.timeRemaining > 0 && guard < 12) {
      guard += 1
      const step = Math.min(remaining, this.timeRemaining)
      this.timeRemaining -= step
      remaining -= step
      if (this.timeRemaining <= 1e-9) {
        this.timeRemaining = 0
        this.advancePhase()
      }
    }
  }

  private advancePhase(): void {
    switch (this.phase) {
      case 'auto':
        this.determineAutoWinner()
        this.enterTransition()
        break
      case 'transition':
        this.enterShift(0)
        break
      case 'shift1':
        this.enterShift(1)
        break
      case 'shift2':
        this.enterShift(2)
        break
      case 'shift3':
        this.enterShift(3)
        break
      case 'shift4':
        this.enterEndgame()
        break
      case 'endgame':
        this.enterReview()
        break
      case 'review':
        this.finish()
        break
      default:
        break
    }
  }

  private determineAutoWinner(): void {
    if (this.autoFuel.red > this.autoFuel.blue) this.autoWinner = 'red'
    else if (this.autoFuel.blue > this.autoFuel.red) this.autoWinner = 'blue'
    // Real FMS randomly selects on a tie; the simulator chooses red deterministically.
    else this.autoWinner = 'red'
  }

  private enterTransition(): void {
    this.phase = 'transition'
    this.timeRemaining = this.game.timing.transitionS
    this.activeHub.red = this.game.hub.activeInTransition
    this.activeHub.blue = this.game.hub.activeInTransition
  }

  private enterShift(index: number): void {
    this.phase = (['shift1', 'shift2', 'shift3', 'shift4'] as const)[index] ?? 'shift1'
    this.timeRemaining = this.game.timing.shiftS
    if (!this.game.hub.alternateDuringShifts) return
    const winner = this.autoWinner
    // The alliance that scored more FUEL in AUTO is inactive for SHIFT 1.
    const winnerActive = index % 2 === 1
    this.activeHub[winner] = winnerActive
    this.activeHub[opposite(winner)] = !winnerActive
  }

  private enterEndgame(): void {
    this.phase = 'endgame'
    this.timeRemaining = this.game.timing.endgameS
    this.activeHub.red = this.game.hub.activeInEndgame
    this.activeHub.blue = this.game.hub.activeInEndgame
  }

  /**
   * Post-buzzer assessment window (§6.5): FUEL in flight is still assessed for
   * 3 s after TELEOP reaches zero, and TELEOP TOWER points are assessed after
   * the same window (or when every robot has come to rest). The audience display
   * shows this as "MATCH UNDER REVIEW" rather than a running clock.
   */
  private enterReview(): void {
    this.phase = 'review'
    this.timeRemaining = SCORING.deactivationGraceS
  }

  private finish(): void {
    this.phase = 'complete'
    this.timeRemaining = 0
    if (!this.hasOpponent) {
      this.outcome = 'complete'
      return
    }
    const mine = this.scores[this.playerTeam]
    const theirs = this.scores[opposite(this.playerTeam)]
    this.outcome = mine > theirs ? 'win' : mine < theirs ? 'loss' : 'tie'
  }

  /**
   * True when a FUEL entering this alliance's HUB right now counts. This is the
   * light state plus the manual's 3 s post-deactivation scoring window, so it
   * answers the question the scorer needs, not the one the LEDs show.
   */
  isHubActive(team: TeamId): boolean {
    return hubScoresAt(this.game, this.phase, this.timeRemaining, team, this.autoWinner)
  }

  /** Returns the points awarded, or 0 when the hub is inactive. */
  scoreFuel(team: TeamId): number {
    if (!this.started || this.phase === 'complete') return 0
    const active = this.isHubActive(team)
    const points = active ? this.game.hub.points : this.game.hub.inactivePoints
    if (points > 0) {
      this.scores[team] += points
      this.fuelCounts[team] += 1
      if (this.phase === 'auto') this.autoFuel[team] += 1
    }
    return points
  }

  /**
   * Call a foul on `team` and credit the penalty points to its opponent, the way
   * the FMS does (§6.6). Returns the definition so the caller can announce it.
   */
  commitFoul(team: TeamId, id: FoulId): FoulDefinition {
    const definition = this.ledger.commit(team, id)
    const opponent = opposite(team)
    if (this.started && this.phase !== 'complete') {
      this.scores[opponent] += definition.points
      this.foulPoints[opponent] += definition.points
    }
    return definition
  }

  /** Fouls this alliance committed, for the HUD and the results screen. */
  penalties(): PenaltyState {
    return this.ledger.state()
  }

  /** True during the 3 s post-buzzer assessment window (§6.5). */
  get assessing(): boolean {
    return this.phase === 'review'
  }

  /**
   * TOWER eligibility: Level 1 in AUTO (at most two robots per alliance, so at
   * most two awards) and one climb per alliance in END GAME.
   */
  canClimb(team: TeamId): boolean {
    if (!this.started) return false
    if (this.phase === 'auto') {
      return this.autoClimbs[team] < SCORING.tower.autoMaxLevel1Robots
    }
    if (this.phase === 'endgame') return !this.awards.has(`${team}:teleop`)
    return false
  }

  /** TOWER points already banked by this alliance. */
  towerLevelPoints(level: number): number {
    return towerPointsForLevel(level, this.phase === 'auto' ? 'auto' : 'teleop')
  }

  /** Simplified tower award: Level 1 in AUTO, the configured rung in END GAME. */
  awardClimb(team: TeamId): number {
    if (!this.canClimb(team)) return 0
    const auto = this.phase === 'auto'
    if (auto) this.autoClimbs[team] += 1
    else this.awards.add(`${team}:teleop`)
    const level = auto ? 1 : this.game.tower.climbLevel
    const points = towerPointsForLevel(level, auto ? 'auto' : 'teleop')
    this.scores[team] += points
    this.towerPoints[team] += points
    return points
  }

  /** Alliance whose HUB is inactive for Shift 1 (random on a real tie). */
  get autoWinnerTeam(): TeamId {
    return this.autoWinner
  }

  get complete(): boolean {
    return this.phase === 'complete'
  }

  get isStarted(): boolean {
    return this.started
  }

  phaseLabel(): string {
    switch (this.phase) {
      case 'auto':
        return 'AUTO'
      case 'transition':
        return 'TRANSITION'
      case 'shift1':
        return 'SHIFT 1'
      case 'shift2':
        return 'SHIFT 2'
      case 'shift3':
        return 'SHIFT 3'
      case 'shift4':
        return 'SHIFT 4'
      case 'endgame':
        return 'END GAME'
      case 'review':
        return 'UNDER REVIEW'
      case 'complete':
        return 'COMPLETE'
      default:
        return 'PRE-MATCH'
    }
  }

  view(): MatchView {
    return {
      phase: this.phase,
      phaseLabel: this.phaseLabel(),
      timeRemaining: this.timeRemaining,
      scores: { ...this.scores },
      fuelCounts: { ...this.fuelCounts },
      towerPoints: { ...this.towerPoints },
      autoFuel: { ...this.autoFuel },
      activeHub: { ...this.activeHub },
      outcome: this.outcome,
      started: this.started,
      complete: this.complete,
      foulPoints: { ...this.foulPoints },
      penalties: this.ledger.state(),
    }
  }
}
