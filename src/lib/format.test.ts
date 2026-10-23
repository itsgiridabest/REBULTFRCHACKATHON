import { describe, expect, it } from 'vitest'
import { formatClock, formatHeading, formatSpeed } from './format'

describe('formatClock', () => {
  it('formats match time as m:ss', () => {
    expect(formatClock(160)).toBe('2:40')
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(9.9)).toBe('0:09')
    expect(formatClock(65)).toBe('1:05')
  })

  it('clamps negative time to zero', () => {
    expect(formatClock(-12)).toBe('0:00')
  })
})

describe('formatHeading', () => {
  it('converts radians to a 0-359 compass heading', () => {
    expect(formatHeading(0)).toBe(0)
    expect(formatHeading(Math.PI / 2)).toBe(90)
    expect(formatHeading(-Math.PI / 2)).toBe(270)
    expect(formatHeading(Math.PI * 2)).toBe(0)
    expect(formatHeading(Math.PI * 2 + Math.PI / 6)).toBe(30)
  })
})

describe('formatSpeed', () => {
  it('keeps one decimal place', () => {
    expect(formatSpeed(4.567)).toBe('4.6')
    expect(formatSpeed(0)).toBe('0.0')
  })
})
