// Pro mode: other versions of the pencil and the brush.
// The first of each list is the normal tool and is not saved on the stroke.
import getStroke from 'perfect-freehand'
import { along, randomFrom } from './effects'
import { drawGrain, smooth } from './grain'
import type { Point, Stroke } from './types'

export const VERSIONS = {
  pencil: [
    { id: 'hb', name: 'HB' },
    { id: '2b', name: '2B' },
    { id: 'mech', name: 'Mechanical' },
    { id: 'charcoal', name: 'Charcoal' },
  ],
  brush: [
    { id: 'round', name: 'Round' },
    { id: 'flat', name: 'Flat' },
    { id: 'calligraphy', name: 'Calligraphy' },
    { id: 'dry', name: 'Dry' },
  ],
}
export type Versioned = keyof typeof VERSIONS
export const hasVersions = (tool: string): tool is Versioned => tool in VERSIONS

/** A nib held at a fixed angle: wide across it, thin along it. */
function nib(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[], angle: number, edge: number, soft: number) {
  const path = new Path2D()
  const half = (p: Point) => (s.size / 2) * (1 - soft + soft * (s.hasPressure ? p[2] : 0.75))
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const [ax, ay] = [Math.cos(angle) * half(a), Math.sin(angle) * half(a)]
    const [bx, by] = [Math.cos(angle) * half(b), Math.sin(angle) * half(b)]
    const corners = [[a[0] - ax, a[1] - ay], [a[0] + ax, a[1] + ay], [b[0] + bx, b[1] + by], [b[0] - bx, b[1] - by]]
    // Every piece turns the same way, or overlaps would cut holes.
    if ((b[0] - a[0]) * ay - (b[1] - a[1]) * ax > 0) corners.reverse()
    corners.forEach(([x, y], j) => (j ? path.lineTo(x, y) : path.moveTo(x, y)))
    path.closePath()
  }
  ctx.fillStyle = ctx.strokeStyle = s.color
  ctx.fill(path)
  // Keeps the line from vanishing when it runs along the nib.
  const spine = new Path2D()
  points.forEach(([x, y], i) => (i ? spine.lineTo(x, y) : spine.moveTo(x + 0.01, y)))
  ctx.lineWidth = s.size * edge
  ctx.stroke(spine)
}

/** Separate bristles that skip over the paper. */
function dry(ctx: CanvasRenderingContext2D, s: Stroke, points: Point[]) {
  const samples: [number, number, number][] = []
  along(points, Math.max(2, s.size / 8), (x, y, angle) => samples.push([x, y, angle]))
  if (samples.length > 1) samples[0][2] = samples[1][2]
  ctx.strokeStyle = s.color
  const count = 14
  for (let b = 0; b < count; b++) {
    const random = randomFrom(s.seed + b * 7919)
    const offset = ((b + random()) / count - 0.5) * s.size
    ctx.lineWidth = (s.size / count) * (0.5 + random() * 0.8)
    const path = new Path2D()
    let down = true
    let px = 0
    let py = 0
    samples.forEach(([x, y, angle], i) => {
      const nx = x - Math.sin(angle) * offset
      const ny = y + Math.cos(angle) * offset
      if (i % 4 === 0) down = random() > 0.22
      if (down) {
        path.moveTo(i ? px : nx, i ? py : ny)
        path.lineTo(nx + 0.01, ny)
      }
      px = nx
      py = ny
    })
    ctx.stroke(path)
  }
}

/** Returns false for the normal tools. */
export function drawVersion(ctx: CanvasRenderingContext2D, s: Stroke, complete: boolean) {
  if (!s.variant || !hasVersions(s.tool)) return false
  const points = smooth(s.points, s.smoothing ?? 0)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (s.variant === 'flat') nib(ctx, s, points, -Math.PI / 12, 0.2, 0.15)
  else if (s.variant === 'calligraphy') nib(ctx, s, points, -Math.PI / 4, 0.07, 0.5)
  else if (s.variant === 'dry') dry(ctx, s, points)
  else if (s.variant === 'mech') {
    // Thin, even and clean, whatever the pressure.
    const outline = getStroke(points.map(([x, y]) => [x, y]), { size: Math.max(1.5, s.size * 0.35), thinning: 0, streamline: 0.2, last: complete })
    const path = new Path2D()
    outline.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
    ctx.fillStyle = s.color
    ctx.globalAlpha = 0.85
    ctx.fill(path)
  } else if (s.variant === '2b') {
    // Soft lead: thicker and darker.
    const soft = { ...s, size: s.size * 1.3, points: s.points.map((p): Point => [p[0], p[1], Math.min(1, p[2] + 0.35), p[3], p[4]]), hasPressure: true }
    drawGrain(ctx, soft, 'pencil')
    drawGrain(ctx, { ...soft, size: soft.size * 0.6 }, 'pencil')
  } else if (s.variant === 'charcoal') {
    drawGrain(ctx, { ...s, size: s.size * 2.6 }, 'crayon')
    drawGrain(ctx, { ...s, size: s.size * 1.2 }, 'pencil')
  }
  ctx.restore()
  return true
}
