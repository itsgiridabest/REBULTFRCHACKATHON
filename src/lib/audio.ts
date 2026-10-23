export type MatchCue =
  | 'countdown'
  | 'autoStart'
  | 'buzzer'
  | 'bells'
  | 'autoEnd'
  | 'shift'
  | 'whistle'
  | 'score'
  | 'climb'
  | 'estop'
  | 'collect'

/**
 * Tiny synthesized cue kit for match presentation. The real field plays FMS
 * audio (Cavalry Charge, bells, a steam whistle and buzzers); those recordings
 * are not shipped with this project, so the simulator plays original
 * synthesized stand-ins with the same rhythm and character. No assets, no
 * network, and the audio context is only created after a user gesture.
 */
export class MatchAudio {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  muted = false

  unlock(): void {
    if (typeof window === 'undefined') return
    if (!this.context) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      try {
        this.context = new Ctor()
        this.master = this.context.createGain()
        this.master.gain.value = 0.16
        this.master.connect(this.context.destination)
      } catch {
        this.context = null
        this.master = null
        return
      }
    }
    if (this.context.state === 'suspended') void this.context.resume()
  }

  setMuted(muted: boolean): void {
    this.muted = muted
  }

  toggleMuted(): boolean {
    this.muted = !this.muted
    return this.muted
  }

  play(cue: MatchCue): void {
    const context = this.context
    const master = this.master
    if (!context || !master || this.muted || context.state !== 'running') return

    switch (cue) {
      case 'countdown':
        this.tone(context, master, 620, 0.09, 'square', 0.35)
        break
      case 'autoStart':
        this.sweep(context, master, 180, 760, 0.55, 'sawtooth', 0.32)
        this.tone(context, master, 392, 0.55, 'triangle', 0.18, 0.05)
        this.tone(context, master, 587, 0.55, 'triangle', 0.14, 0.05)
        break
      case 'buzzer':
        this.tone(context, master, 132, 0.7, 'square', 0.4)
        this.tone(context, master, 196, 0.7, 'sawtooth', 0.16)
        break
      case 'bells':
        for (let i = 0; i < 3; i += 1) {
          this.tone(context, master, 880 + i * 140, 0.34, 'triangle', 0.3, i * 0.19)
        }
        break
      case 'autoEnd':
        // Buzzer at the AUTO buzzer, then the three bells that start TELEOP.
        this.tone(context, master, 132, 0.45, 'square', 0.36)
        for (let i = 0; i < 3; i += 1) {
          this.tone(context, master, 880 + i * 140, 0.32, 'triangle', 0.28, 0.5 + i * 0.19)
        }
        break
      case 'shift':
        this.noise(context, master, 0.18, 700, 2200, 0.24)
        this.tone(context, master, 440, 0.16, 'sine', 0.28)
        break
      case 'whistle':
        this.noise(context, master, 0.85, 2600, 1500, 0.28)
        this.tone(context, master, 1760, 0.5, 'sine', 0.12)
        break
      case 'score':
        this.tone(context, master, 980, 0.09, 'sine', 0.3)
        this.tone(context, master, 1320, 0.12, 'sine', 0.2, 0.06)
        break
      case 'climb':
        for (let i = 0; i < 4; i += 1) {
          this.tone(context, master, 523 * Math.pow(2, i / 4), 0.16, 'triangle', 0.24, i * 0.09)
        }
        break
      case 'estop':
        for (let i = 0; i < 3; i += 1) {
          this.tone(context, master, 880, 0.12, 'square', 0.3, i * 0.24)
          this.tone(context, master, 620, 0.12, 'square', 0.3, i * 0.24 + 0.12)
        }
        break
      case 'collect':
        this.tone(context, master, 1480, 0.045, 'sine', 0.14)
        break
    }
  }

  private tone(
    context: AudioContext,
    master: GainNode,
    frequency: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const start = context.currentTime + delay
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, start)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    oscillator.connect(gain)
    gain.connect(master)
    oscillator.start(start)
    oscillator.stop(start + duration + 0.02)
  }

  private sweep(
    context: AudioContext,
    master: GainNode,
    from: number,
    to: number,
    duration: number,
    type: OscillatorType,
    volume: number,
  ): void {
    const start = context.currentTime
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from, start)
    oscillator.frequency.exponentialRampToValueAtTime(to, start + duration)
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    oscillator.connect(gain)
    gain.connect(master)
    oscillator.start(start)
    oscillator.stop(start + duration + 0.02)
  }

  private noise(
    context: AudioContext,
    master: GainNode,
    duration: number,
    fromHz: number,
    toHz: number,
    volume: number,
  ): void {
    const sampleRate = context.sampleRate
    const buffer = context.createBuffer(1, Math.ceil(sampleRate * duration), sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length)
    }
    const source = context.createBufferSource()
    source.buffer = buffer
    const filter = context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 1.6
    const start = context.currentTime
    filter.frequency.setValueAtTime(fromHz, start)
    filter.frequency.exponentialRampToValueAtTime(toHz, start + duration)
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.04)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    source.connect(filter)
    filter.connect(gain)
    gain.connect(master)
    source.start(start)
  }

  dispose(): void {
    if (this.context) {
      void this.context.close()
      this.context = null
      this.master = null
    }
  }
}
