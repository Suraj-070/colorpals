import { paperHollows, smooth } from './grain'
import { drawShape } from './shapes'
import type { Point, Stroke } from './types'

// Randomness comes from the stroke's seed, so every screen draws the same picture
// and a stroke does not shimmer while it grows.
export function randomFrom(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Where a walk along a stroke has got to, so it can carry on as the stroke grows. */
export interface Walk {
  x: number
  y: number
  left: number
  next: number // the first point not walked yet
}

/** Call fn at even steps along the stroke, with the direction of travel. */
export function walk(points: Point[], step: number, fn: (x: number, y: number, angle: number) => void, from?: Walk, end = points.length): Walk {
  let { x, y, left, next } = from ?? { x: points[0][0], y: points[0][1], left: step, next: 1 }
  if (!from) fn(x, y, 0)
  for (; next < end; next++) {
    const [nx, ny] = points[next]
    let length = Math.hypot(nx - x, ny - y)
    const angle = Math.atan2(ny - y, nx - x)
    while (length >= left) {
      x += Math.cos(angle) * left
      y += Math.sin(angle) * left
      length -= left
      left = step
      fn(x, y, angle)
    }
    left -= length
    x = nx
    y = ny
  }
  return { x, y, left, next }
}

export const along = (points: Point[], step: number, fn: (x: number, y: number, angle: number) => void) => void walk(points, step, fn)

function line(points: Point[]) {
  const path = new Path2D()
  path.moveTo(points[0][0], points[0][1])
  for (const [x, y] of points) path.lineTo(x + 0.01, y)
  return path
}

function stroke(ctx: CanvasRenderingContext2D, path: Path2D, color: string, width: number, alpha: number) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.globalAlpha = alpha
  ctx.stroke(path)
}

/** The colour moved towards black (0) or white (255). */
const mix = (hex: string, to: number, amount: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount) + to * amount).toString(16).padStart(2, '0')).join('')

const dabs = new Map<string, HTMLCanvasElement>()
function dab(color: string) {
  let canvas = dabs.get(color)
  if (canvas) return canvas
  canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  fade.addColorStop(0, `${color}ff`)
  fade.addColorStop(1, `${color}00`)
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 64, 64)
  dabs.set(color, canvas)
  return canvas
}

/** Soft, faint dabs that build up: for shading and highlights. */
function soft(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[], color: string) {
  const sprite = dab(color)
  ctx.globalAlpha = 0.07
  along(points, s.size / 10, (x, y) => ctx.drawImage(sprite, x - s.size / 2, y - s.size / 2, s.size, s.size))
}

const hueOf = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI
}

/** Slanted bands across the page, so the shine shifts along a stroke. */
function bands(ctx: CanvasRenderingContext2D, color: (i: number) => string) {
  const gradient = ctx.createLinearGradient(0, 0, 1500, 1100)
  for (let i = 0; i <= 48; i++) gradient.addColorStop(i / 48, color(i))
  return gradient
}

/** Specks laid along a stroke. `draws` is how many random numbers each step uses. */
interface Layer {
  seed: number
  draws: number
  step: (s: Stroke) => number
  paint: (ctx: CanvasRenderingContext2D, s: Stroke, random: () => number, dots: [number, number][]) => void
}

/** One watercolour blob; uneven sizes make a ragged wet edge. */
const blob = (path: Path2D, s: Stroke, random: () => number, x: number, y: number) => {
  const r = (s.size / 2) * (0.85 + random() * 0.3)
  path.moveTo(x + r, y)
  path.arc(x, y, r, 0, Math.PI * 2)
}

// The two brushes that lay thousands of specks, split so a growing stroke only adds new ones.
export const GRAINY: Record<'glitter' | 'watercolor', {
  before?: (ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) => void
  after?: (ctx: CanvasRenderingContext2D, s: Stroke, points: Point[], area?: Path2D) => void
  layers: (Layer & { add: typeof blob })[] | Layer[]
}> & { watercolor: { layers: (Layer & { add: typeof blob })[] } } = {
  watercolor: {
    layers: [
      {
        seed: 0,
        draws: 1,
        step: (s) => s.size / 6,
        add: blob,
        paint(ctx, s, random, dots) {
          const path = new Path2D()
          for (const [x, y] of dots) blob(path, s, random, x, y)
          ctx.fillStyle = s.color
          ctx.fill(path)
        },
      },
    ],
    // Pigment gathers at the edge: thin out the middle, then add paper mottling.
    after(ctx, s, points, area) {
      ctx.globalCompositeOperation = 'destination-out'
      stroke(ctx, line(points), '#000', s.size * 0.6, 0.3)
      ctx.fillStyle = paperHollows()
      ctx.globalAlpha = 0.3
      if (area) ctx.fill(area)
      else {
        // Only for a layer holding nothing but this stroke.
        const xs = points.map((p) => p[0])
        const ys = points.map((p) => p[1])
        const [x, y] = [Math.min(...xs) - s.size, Math.min(...ys) - s.size]
        ctx.fillRect(x, y, Math.max(...xs) + s.size - x, Math.max(...ys) + s.size - y)
      }
    },
  },
  glitter: {
    // A glowing band: many faint passes, each narrower, so the edge fades smoothly.
    before(ctx, s, points) {
      const path = line(points)
      for (let i = 0; i < 8; i++) stroke(ctx, path, s.color, s.size * (1.16 - i * 0.075), 0.17)
      stroke(ctx, path, mix(s.color, 255, 0.5), s.size * 0.25, 0.2)
    },
    layers: [
      // Fine flakes in shades of the colour, thickest along the middle.
      {
        seed: 0,
        draws: 36,
        step: (s) => s.size / 12,
        paint(ctx, { size, color }, random, dots) {
          const tones = [mix(color, 0, 0.25), mix(color, 255, 0.35), mix(color, 255, 0.7), '#ffffff']
          const flakes = tones.map(() => new Path2D())
          for (const [x, y] of dots)
            for (let i = 0; i < 6; i++) {
              const turn = random() * Math.PI * 2
              const away = (random() + random()) * size * 0.27
              const r = size * (0.018 + random() ** 3 * 0.055)
              const flake = flakes[Math.floor(random() * tones.length)]
              const cx = x + Math.cos(turn) * away
              const cy = y + Math.sin(turn) * away
              const tilt = random() * Math.PI
              const dx = Math.cos(tilt) * r
              const dy = Math.sin(tilt) * r
              flake.moveTo(cx + dx, cy + dy)
              flake.lineTo(cx - dy * 0.6, cy + dx * 0.6)
              flake.lineTo(cx - dx, cy - dy)
              flake.lineTo(cx + dy * 0.6, cy - dx * 0.6)
              flake.closePath()
            }
          ctx.globalAlpha = 0.95
          flakes.forEach((flake, i) => {
            ctx.fillStyle = tones[i]
            ctx.fill(flake)
          })
        },
      },
      // A few bright twinkles: a halo with a four-pointed star.
      {
        seed: 1,
        draws: 3,
        step: (s) => s.size * 0.7,
        paint(ctx, { size }, chance, dots) {
          const halo = dab('#ffffff')
          ctx.fillStyle = '#ffffff'
          for (const [x, y] of dots) {
            const cx = x + (chance() - 0.5) * size * 0.7
            const cy = y + (chance() - 0.5) * size * 0.7
            const r = size * (0.09 + chance() ** 2 * 0.2)
            ctx.globalAlpha = 0.55
            ctx.drawImage(halo, cx - r, cy - r, r * 2, r * 2)
            ctx.globalAlpha = 1
            ctx.beginPath()
            ctx.moveTo(cx, cy - r)
            ctx.quadraticCurveTo(cx, cy, cx + r, cy)
            ctx.quadraticCurveTo(cx, cy, cx, cy + r)
            ctx.quadraticCurveTo(cx, cy, cx - r, cy)
            ctx.quadraticCurveTo(cx, cy, cx, cy - r)
            ctx.fill()
          }
        },
      },
    ],
  },
}

const DRAW = {
  shade(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    soft(ctx, s, points, '#000000')
  },
  light(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    soft(ctx, s, points, '#ffffff')
  },
  metallic(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    const path = line(points)
    const tones = [mix(s.color, 0, 0.45), s.color, mix(s.color, 255, 0.75), s.color]
    ctx.strokeStyle = bands(ctx, (i) => tones[i % 4])
    ctx.lineWidth = s.size
    ctx.stroke(path)
    stroke(ctx, path, '#ffffff', s.size * 0.12, 0.45)
  },
  holo(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    const path = line(points)
    const start = hueOf(s.color)
    ctx.strokeStyle = bands(ctx, (i) => `hsl(${start + i * 55} 95% 70%)`)
    ctx.lineWidth = s.size
    ctx.stroke(path)
    stroke(ctx, path, '#ffffff', s.size * 0.3, 0.35)
    const random = randomFrom(s.seed)
    ctx.globalAlpha = 0.9
    along(points, s.size / 3, (x, y) => drawShape(ctx, 'dot', x + (random() - 0.5) * s.size * 0.8, y + (random() - 0.5) * s.size * 0.8, s.size * 0.04, 0, '#ffffff'))
  },
  neon(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    const path = line(points)
    stroke(ctx, path, s.color, s.size * 2.4, 0.12)
    stroke(ctx, path, s.color, s.size * 1.7, 0.25)
    stroke(ctx, path, s.color, s.size, 1)
    stroke(ctx, path, '#ffffff', s.size * 0.35, 0.85)
  },
  airbrush(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    const sprite = dab(s.color)
    ctx.globalAlpha = 0.09
    along(points, s.size / 9, (x, y) => ctx.drawImage(sprite, x - s.size / 2, y - s.size / 2, s.size, s.size))
  },
  watercolor(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    const [wash] = GRAINY.watercolor.layers
    const random = randomFrom(s.seed)
    const path = new Path2D()
    along(points, wash.step(s), (x, y) => wash.add(path, s, random, x, y))
    ctx.fillStyle = s.color
    ctx.fill(path)
    GRAINY.watercolor.after!(ctx, s, points, path)
  },
  glitter(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    GRAINY.glitter.before!(ctx, s, points)
    for (const layer of GRAINY.glitter.layers) {
      const random = randomFrom(s.seed + layer.seed)
      const dots: [number, number][] = []
      along(points, layer.step(s), (x, y) => dots.push([x, y]))
      layer.paint(ctx, s, random, dots)
    }
  },
  pattern(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    ctx.globalAlpha = 1
    along(points, s.size * 1.15, (x, y, angle) => drawShape(ctx, s.shape, x, y, s.size / 2, angle, s.color))
  },
  sticker(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    const [x, y] = points[0]
    const angle = ((s.angle ?? 0) * Math.PI) / 180
    ctx.globalAlpha = 1
    drawShape(ctx, s.shape, x, y, s.size / 2, angle, '#ffffff') // white border
    drawShape(ctx, s.shape, x, y, s.size * 0.42, angle, s.color)
  },
}

/** Returns false for tools drawn elsewhere. */
export function drawEffect(ctx: CanvasRenderingContext2D, s: Stroke) {
  if (!(s.tool in DRAW)) return false
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const points = s.tool === 'sticker' ? s.points : smooth(s.points, s.smoothing ?? 0)
  DRAW[s.tool as keyof typeof DRAW](ctx, s, points)
  ctx.restore()
  return true
}
