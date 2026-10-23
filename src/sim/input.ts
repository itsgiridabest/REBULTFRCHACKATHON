import type { DriveCommand } from './types'

const FORWARD_KEYS = new Set(['KeyW', 'ArrowUp'])
const BACK_KEYS = new Set(['KeyS', 'ArrowDown'])
const LEFT_KEYS = new Set(['KeyA'])
const RIGHT_KEYS = new Set(['KeyD'])
const TURN_LEFT_KEYS = new Set(['KeyQ', 'ArrowLeft'])
const TURN_RIGHT_KEYS = new Set(['KeyE', 'ArrowRight'])

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target.isContentEditable
}

export class InputController {
  private readonly down = new Set<string>()
  private readonly pressed = new Set<string>()

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (isTextEntry(event.target)) return
    if (event.code === 'Space' || event.code.startsWith('Arrow') || event.code === 'Tab') {
      event.preventDefault()
    }
    if (!this.down.has(event.code)) this.pressed.add(event.code)
    this.down.add(event.code)
  }

  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.down.delete(event.code)
  }

  private readonly onBlur = () => {
    this.down.clear()
  }

  attach(): void {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
  }

  detach(): void {
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    this.down.clear()
    this.pressed.clear()
  }

  isDown(code: string): boolean {
    return this.down.has(code)
  }

  /** Consume a one-shot key press (state is cleared each simulation step). */
  consume(code: string): boolean {
    if (!this.pressed.has(code)) return false
    this.pressed.delete(code)
    return true
  }

  clearPressed(): void {
    this.pressed.clear()
  }

  command(): DriveCommand {
    let forward = 0
    let strafe = 0
    let omega = 0
    for (const code of this.down) {
      if (FORWARD_KEYS.has(code)) forward += 1
      if (BACK_KEYS.has(code)) forward -= 1
      if (LEFT_KEYS.has(code)) strafe -= 1
      if (RIGHT_KEYS.has(code)) strafe += 1
      if (TURN_LEFT_KEYS.has(code)) omega += 1
      if (TURN_RIGHT_KEYS.has(code)) omega -= 1
    }
    return {
      forward: Math.max(-1, Math.min(1, forward)),
      strafe: Math.max(-1, Math.min(1, strafe)),
      omega: Math.max(-1, Math.min(1, omega)),
    }
  }
}
