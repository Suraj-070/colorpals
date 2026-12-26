import type { Point, Stroke } from './types'

const SIZE = 256
const LEVELS = [0.3, 0.6, 0.9] // light, medium, hard

// Paper height map. Fixed seed, so every screen and layer hits the same bumps.
let paper: Float32Array | null = null
function paperHeight() {
  if (paper) return paper
  let s = 1234567
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647
  const coarse = Array.from({ length: 64 * 64 }, random)
  paper = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const cx = x / 4, cy = y / 4
      const x0 = cx | 0, y0 = cy | 0, fx = cx - x0, fy = cy - y0
      const at = (i: number, j: number) => coarse[(j % 64) * 64 + (i % 64)]
      const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx
      const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx
      paper[y * SIZE + x] = (top * (1 - fy) + bottom * fy) * 0.55 + random() * 0.45
    }
  return paper
}

const patterns = new Map<string, CanvasPattern>()
function pattern(tool: 'crayon' | 'pencil', color: string, level: number) {
  const key = `${tool}${color}${level}`
  let result = patterns.get(key)
  if (result) return result
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = color
  ctx.fillRect(0, 0, SIZE, SIZE)
  const image = ctx.getImageData(0, 0, SIZE, SIZE)
  const height = paperHeight()
  const threshold = 0.72 - LEVELS[level] * 0.45
  const strength = tool === 'crayon' ? 0.6 + LEVELS[level] * 0.4 : 0.25 + LEVELS[level] * 0.55
  for (let i = 0; i < height.length; i++)
    image.data[i * 4 + 3] = 255 * strength * Math.min(1, Math.max(0, (height[i] - threshold) * 5))
  ctx.putImageData(image, 0, 0)
  result = ctx.createPattern(canvas, 'repeat')!
  result.setTransform(new DOMMatrix().scale(tool === 'crayon' ? 2 : 1.25))
  patterns.set(key, result)
  return result
}

let inkGrain: CanvasPattern | null = null
/** White in the paper's hollows, where ink sits thinner. */
export function paperHollows() {
  if (inkGrain) return inkGrain
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(SIZE, SIZE)
  const height = paperHeight()
  for (let i = 0; i < height.length; i++) {
    image.data.fill(255, i * 4, i * 4 + 3)
    image.data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, (0.62 - height[i]) * 2.5))
  }
  ctx.putImageData(image, 0, 0)
  inkGrain = ctx.createPattern(canvas, 'repeat')!
  inkGrain.setTransform(new DOMMatrix().scale(2))
  return inkGrain
}

/** Pen: real pressure. Finger and mouse: faster means lighter. */
function pressures(points: Point[], hasPressure: boolean) {
  if (hasPressure) return points.map((p) => p[2])
  let value = 0.65
  return points.map((p, i) => {
    if (i) {
      const q = points[i - 1]
      const speed = Math.hypot(p[0] - q[0], p[1] - q[1]) / Math.max(1, p[3] - q[3])
      value += (Math.min(0.95, Math.max(0.2, 1 - speed / 3)) - value) * 0.2
    }
    return value
  })
}

// Each point trails the finger a little; the true end point is added back.
export function smooth(points: Point[], amount: number): Point[] {
  if (!amount || points.length < 3) return points
  const k = 1 - amount * 0.8
  let [x, y] = points[0]
  const result = points.map(([px, py, ...rest]): Point => {
    x += (px - x) * k
    y += (py - y) * k
    return [x, y, ...rest]
  })
  result.push(points[points.length - 1])
  return result
}

export function drawGrain(ctx: CanvasRenderingContext2D, stroke: Stroke, tool: 'crayon' | 'pencil') {
  const points = smooth(stroke.points, stroke.smoothing ?? 0)
  const pressure = pressures(points, stroke.hasPressure)
  // One path per (darkness, width), so a stroke does not build up on itself.
  const groups = new Map<string, { level: number; width: number; path: Path2D }>()
  for (let i = points.length > 1 ? 1 : 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)]
    const b = points[i]
    const level = pressure[i] < 0.4 ? 0 : pressure[i] < 0.7 ? 1 : 2
    const tilt = tool === 'pencil' ? Math.round((b[4] ?? 0) * 4) / 4 : 0
    const width = stroke.size * (1 + tilt * 2.5)
    const key = `${level}:${width}`
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { level, width, path: new Path2D() }))
    group.path.moveTo(a[0], a[1])
    group.path.lineTo(b[0] + 0.1, b[1])
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const { level, width, path } of groups.values()) {
    ctx.strokeStyle = pattern(tool, stroke.color, level)
    ctx.lineWidth = width
    ctx.stroke(path)
  }
}
