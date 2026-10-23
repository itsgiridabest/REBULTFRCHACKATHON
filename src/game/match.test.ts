import { describe, expect, it } from 'vitest'
import { MatchController } from './match'
import { REBUILT } from './rebuilt'

const step = (match: MatchController, seconds: number) => {
  const blocks = Math.ceil(seconds / 0.05)
  for (let i = 0; i < blocks; i += 1) match.update(Math.min(0.05, seconds - i * 0.05))
}

describe('MatchController', () => {
  it('runs the full REBUILT match clock in order', () => {
    const match = new MatchController(REBUILT)
    match.start()
    expect(match.phase).toBe('auto')
    expect(match.timeRemaining).toBe(20)

    step(match, 20)
    expect(match.phase).toBe('transition')

    step(match, 10)
    expect(match.phase).toBe('shift1')

    step(match, 25)
    expect(match.phase).toBe('shift2')

    step(match, 25)
    expect(match.phase).toBe('shift3')

    step(match, 25)
    expect(match.phase).toBe('shift4')

    step(match, 25)
    expect(match.phase).toBe('endgame')
    expect(match.activeHub.red).toBe(true)
    expect(match.activeHub.blue).toBe(true)

    step(match, 30)
    expect(match.complete).toBe(true)
    expect(match.timeRemaining).toBe(0)
  })

  it('makes the AUTO winner inactive for shift 1 and alternates', () => {
    const match = new MatchController(REBUILT)
    match.start()
    match.scoreFuel('blue')
    match.scoreFuel('blue')
    match.scoreFuel('red')
    step(match, 20)

    expect(match.phase).toBe('transition')
    expect(match.activeHub.red).toBe(true)
    expect(match.activeHub.blue).toBe(true)

    step(match, 10)
    expect(match.phase).toBe('shift1')
    // Blue won AUTO, so blue is inactive in shift 1.
    expect(match.activeHub.blue).toBe(false)
    expect(match.activeHub.red).toBe(true)

    step(match, 25)
    expect(match.activeHub.blue).toBe(true)
    expect(match.activeHub.red).toBe(false)

    step(match, 25)
    expect(match.activeHub.blue).toBe(false)
    expect(match.activeHub.red).toBe(true)
  })

  it('does not award points for FUEL in an inactive hub', () => {
    const match = new MatchController(REBUILT)
    match.start()
    match.scoreFuel('red')
    match.scoreFuel('blue')
    match.scoreFuel('blue')
    step(match, 30)
    expect(match.phase).toBe('shift1')
    // Red active in shift 1 because blue won auto.
    expect(match.activeHub.red).toBe(true)
    const before = match.scores.red
    expect(match.scoreFuel('red')).toBe(1)
    expect(match.scores.red).toBe(before + 1)
    // Simulate a shift where red is inactive.
    step(match, 25)
    expect(match.activeHub.red).toBe(false)
    const beforeInactive = match.scores.red
    const fuelBefore = match.fuelCounts.red
    expect(match.scoreFuel('red')).toBe(0)
    expect(match.scores.red).toBe(beforeInactive)
    // An inactive HUB does not count the piece either: the HUD FUEL total is
    // only what actually scored.
    expect(match.fuelCounts.red).toBe(fuelBefore)
  })

  it('counts one tower climb per phase and values it from the definition', () => {
    const match = new MatchController(REBUILT)
    match.start()
    expect(match.canClimb('red')).toBe(true)
    expect(match.awardClimb('red')).toBe(REBUILT.tower.autoPoints)
    expect(match.awardClimb('red')).toBe(0)
    expect(match.scores.red).toBe(REBUILT.tower.autoPoints)
  })

  it('reports win, loss and tie against an opponent', () => {
    const win = new MatchController(REBUILT, true)
    win.start()
    win.scoreFuel('red')
    step(win, 160)
    expect(win.outcome).toBe('win')

    const tie = new MatchController(REBUILT, true)
    tie.start()
    step(tie, 160)
    expect(tie.outcome).toBe('tie')

    const loss = new MatchController(REBUILT, true)
    loss.start()
    // Blue can only score in active hubs; auto is active for both.
    loss.scoreFuel('blue')
    step(loss, 160)
    expect(loss.outcome).toBe('loss')
  })

  it('completes without a win/loss when there is no opponent', () => {
    const match = new MatchController(REBUILT, false)
    match.start()
    step(match, 160)
    expect(match.complete).toBe(true)
    expect(match.outcome).toBe('complete')
  })
})
