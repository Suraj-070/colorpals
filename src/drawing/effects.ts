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

const DRAW = {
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
    const random = randomFrom(s.seed)
    stroke(ctx, line(points), s.color, s.size, 0.55)
    ctx.globalAlpha = 1
    along(points, s.size / 9, (x, y) => {
      for (let i = 0; i < 3; i++) {
        const away = random() * s.size * 0.5
        const turn = random() * Math.PI * 2
        const r = s.size * (0.025 + random() * 0.05)
        const tone = random()
        const color = tone < 0.45 ? '#ffffff' : tone < 0.75 ? '#fff3b0' : s.color
        drawShape(ctx, random() < 0.15 ? 'star' : 'dot', x + Math.cos(turn) * away, y + Math.sin(turn) * away, r * 1.6, turn, color)
      }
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
