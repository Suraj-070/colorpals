// The finger pencil: its settings, its graphite grain and the sound it makes.
export const GRADES = { HB: 0.6, '2B': 0.8, '6B': 1 } as const
export const GAPS = { Near: 32, Mid: 56, Far: 88 } as const // tip above the fingertip, in screen pixels

export interface Pencil {
  grade: keyof typeof GRADES
  gap: keyof typeof GAPS
  left: boolean
  sound: boolean
}

const DEFAULTS: Pencil = { grade: '2B', gap: 'Mid', left: false, sound: true }

export function loadPencil(): Pencil {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('colorpals.pencil') ?? '{}') }
    return saved.grade in GRADES && saved.gap in GAPS ? saved : DEFAULTS
  } catch {
    return DEFAULTS
  }
}
export function savePencil(pencil: Pencil) {
  try {
    localStorage.setItem('colorpals.pencil', JSON.stringify(pencil))
  } catch {
    // private mode: keep it for this visit only
  }
}

/** A slow line presses harder than a quick flick. `speed` is in screen pixels per millisecond. */
export function pressureFor(speed: number, before: number) {
  const target = Math.max(0.2, Math.min(1, 1 - speed / 1.8))
  return before + (target - before) * 0.3 // eased, so the width never jumps
}

const grains = new Map<string, CanvasPattern>()
/** Speckled colour, so paper shows through like it does between graphite flakes. */
export function grain(ctx: CanvasRenderingContext2D, color: string) {
  let pattern = grains.get(color)
  if (pattern) return pattern
  const tile = document.createElement('canvas')
  tile.width = tile.height = 96
  const t = tile.getContext('2d')!
  t.fillStyle = color
  let seed = 7 // the same speckle on every screen
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const r = random()
      t.globalAlpha = r < 0.12 ? 0.08 : 0.55 + r * 0.45
      t.fillRect(x, y, 1, 1)
    }
  pattern = ctx.createPattern(tile, 'repeat')!
  pattern.setTransform(new DOMMatrix().scale(0.5)) // fine grain, fixed to the paper
  grains.set(color, pattern)
  return pattern
}

/** A soft scratch that follows how fast the tip moves. */
export function createScratch() {
  let audio: AudioContext | null = null
  let gain: GainNode | null = null
  const start = () => {
    if (audio) return void audio.resume()
    try {
      audio = new AudioContext()
    } catch {
      return
    }
    const noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (Math.random() < 0.04 ? 1 : 0.35)
    const source = audio.createBufferSource()
    source.buffer = noise
    source.loop = true
    const filter = audio.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 3200
    filter.Q.value = 0.7
    gain = audio.createGain()
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(audio.destination)
    source.start()
  }
  return {
    start,
    move: (speed: number) => {
      if (!audio || !gain) return
      const now = audio.currentTime
      gain.gain.cancelScheduledValues(now)
      gain.gain.setTargetAtTime(Math.min(0.14, speed * 0.12), now, 0.015)
      gain.gain.setTargetAtTime(0, now + 0.06, 0.04) // quiet again when the finger rests
    },
    stop: () => {
      if (audio && gain) gain.gain.setTargetAtTime(0, audio.currentTime, 0.02)
    },
    close: () => {
      audio?.close()
      audio = null
    },
  }
}
