export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds)
  const minutes = Math.floor(clamped / 60)
  const seconds = Math.floor(clamped % 60)
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function formatHeading(yawRadians: number): number {
  const degrees = (yawRadians * 180) / Math.PI
  return Math.round(((degrees % 360) + 360) % 360)
}

export function formatSpeed(speedMs: number): string {
  return speedMs.toFixed(1)
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
