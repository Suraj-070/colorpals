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

/** Call fn at even steps along the stroke, with the direction of travel. */
export function along(points: Point[], step: number, fn: (x: number, y: number, angle: number) => void) {
  let [x, y] = points[0]
  fn(x, y, 0)
  let left = step
  for (let i = 1; i < points.length; i++) {
    const [nx, ny] = points[i]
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
}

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
    const random = randomFrom(s.seed)
    // Uneven blobs make a ragged wet edge.
    const wash = new Path2D()
    along(points, s.size / 6, (x, y) => {
      const r = (s.size / 2) * (0.85 + random() * 0.3)
      wash.moveTo(x + r, y)
      wash.arc(x, y, r, 0, Math.PI * 2)
    })
    ctx.fillStyle = s.color
    ctx.fill(wash)
    // Pigment gathers at the edge: thin out the middle, then add paper mottling.
    ctx.globalCompositeOperation = 'destination-out'
    stroke(ctx, line(points), '#000', s.size * 0.6, 0.3)
    ctx.fillStyle = paperHollows()
    ctx.globalAlpha = 0.3
    ctx.fill(wash)
  },
  glitter(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
    const { size, color } = s
    // A glowing band: many faint passes, each narrower, so the edge fades smoothly.
    const path = line(points)
    for (let i = 0; i < 8; i++) stroke(ctx, path, color, size * (1.16 - i * 0.075), 0.17)
    stroke(ctx, path, mix(color, 255, 0.5), size * 0.25, 0.2)

    // Fine flakes in shades of the colour, thickest along the middle.
    const random = randomFrom(s.seed)
    const tones = [mix(color, 0, 0.25), mix(color, 255, 0.35), mix(color, 255, 0.7), '#ffffff']
    const flakes = tones.map(() => new Path2D())
    along(points, size / 12, (x, y) => {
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
    })
    ctx.globalAlpha = 0.95
    flakes.forEach((flake, i) => {
      ctx.fillStyle = tones[i]
      ctx.fill(flake)
    })

    // A few bright twinkles: a halo with a four-pointed star.
    const chance = randomFrom(s.seed + 1)
    const halo = dab('#ffffff')
    ctx.fillStyle = '#ffffff'
    along(points, size * 0.7, (x, y) => {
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
    })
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
