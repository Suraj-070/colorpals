import getStroke from 'perfect-freehand'
import { familyOf } from './fonts'
import { drawStroke } from '../drawing/brush'
import type { Stroke } from '../drawing/types'

export interface Ink {
  id: number
  userId?: string // who wrote it, in a shared notebook
  paper?: string // the paper it was written on; it only shows there
  order?: number // set by the room server
  tool: 'pen' | 'highlighter' | 'text' | 'doodle'
  kind?: 'crayon' | 'neon' | 'glitter' | 'pattern' | 'sticker' // doodles only
  shape?: string // pattern and sticker doodles
  color: string
  size: number // width in paper units
  pen: boolean // real pressure from a stylus
  smooth?: number // how many smoothing passes; missing on older notes
  thinning?: number // how much pressure changes the width; 0 is a ballpoint
  text?: string // typed text: size is the font size, the one point is the first baseline
  line?: number // distance between typed lines
  font?: string // handwriting font of typed text
  wrap?: number // widest a typed line may be, on a journal page
  points: [x: number, y: number, pressure: number][]
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

let shapes = new WeakMap<Ink, { path: Path2D; box: Box }>()

/**
 * Evens out hand jitter by averaging each point with its neighbours on both sides,
 * so the line does not trail behind the pen. The two ends stay where they were put.
 */
function relax(points: Ink['points'], passes: number) {
  let result = points
  for (let pass = 0; pass < passes; pass++) {
    const from = result
    result = from.map((p, i) => {
      const a = from[i - 1]
      const b = from[i + 1]
      if (!a || !b) return p
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4, (a[2] + 2 * p[2] + b[2]) / 4]
    })
  }
  return result
}

function build(ink: Ink, complete: boolean) {
  const marker = ink.tool === 'highlighter'
  const outline = getStroke(relax(ink.points, ink.smooth ?? 0), {
    size: ink.size,
    thinning: marker ? 0 : (ink.thinning ?? 0.5),
    smoothing: 0.5,
    streamline: ink.pen ? 0.15 : 0.35, // low, so letters keep the shape you wrote
    simulatePressure: !marker && !ink.pen,
    last: complete,
  })
  const path = new Path2D()
  outline.forEach(([x, y], i) => {
    const [nx, ny] = outline[(i + 1) % outline.length]
    if (!i) path.moveTo(x, y)
    path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
  })
  path.closePath()
  return path
}

/** Text sizes change once fonts have loaded. */
export function forgetShapes() {
  shapes = new WeakMap()
}

let ruler: CanvasRenderingContext2D | null = null
/** The lines as shown: long ones break between words to stay on the page. */
export function textRows(text: string, size: number, wrap?: number, font?: string) {
  const typed = text.split('\n')
  if (!wrap) return typed
  return typed.flatMap((row) => {
    const rows: string[] = []
    let now = ''
    for (const word of row.split(/(?<= )/)) {
      if (now && textWidth((now + word).trimEnd(), size, font) > wrap) {
        rows.push(now)
        now = ''
      }
      now += word
      // A word wider than the page is cut.
      while (now.length > 1 && textWidth(now.trimEnd(), size, font) > wrap) {
        let cut = now.length - 1
        while (cut > 1 && textWidth(now.slice(0, cut), size, font) > wrap) cut--
        rows.push(now.slice(0, cut))
        now = now.slice(cut)
      }
    }
    return [...rows, now]
  })
}

export function textWidth(text: string, size: number, font?: string) {
  ruler ??= document.createElement('canvas').getContext('2d')!
  ruler.font = `${size}px ${familyOf(font)}`
  return Math.max(...text.split('\n').map((row) => ruler!.measureText(row).width))
}

export function boundsOf(ink: Ink): Box {
  if (ink.tool === 'text') {
    const [x, y] = ink.points[0]
    const rows = textRows(ink.text!, ink.size, ink.wrap, ink.font)
    return { x0: x, y0: y - ink.size, x1: x + textWidth(rows.join('\n'), ink.size, ink.font), y1: y + (rows.length - 1) * ink.line! + ink.size * 0.3 }
  }
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  const reach = ink.tool === 'doodle' ? ink.size * 1.3 : ink.size // neon glows past its width
  for (const [x, y] of ink.points) {
    box.x0 = Math.min(box.x0, x - reach)
    box.y0 = Math.min(box.y0, y - reach)
    box.x1 = Math.max(box.x1, x + reach)
    box.y1 = Math.max(box.y1, y + reach)
  }
  return box
}

/** Finished strokes are built once, then reused at any zoom. */
export function shapeOf(ink: Ink) {
  let shape = shapes.get(ink)
  if (!shape) shapes.set(ink, (shape = { path: ink.tool === 'text' || ink.tool === 'doodle' ? new Path2D() : build(ink, true), box: boundsOf(ink) }))
  return shape
}

// Doodles are drawn by the painting brushes.
function asStroke(ink: Ink): Stroke {
  return {
    id: String(ink.id),
    userId: '',
    tool: ink.kind!,
    color: ink.color,
    shape: ink.shape,
    size: ink.size,
    opacity: 1,
    smoothing: 0.3,
    points: relax(ink.points, ink.smooth ?? 0).map(([x, y, pressure], i) => [x, y, ink.pen ? pressure : 0.5, i * 16]),
    seed: Math.floor((ink.id % 1) * 2 ** 31), // same sparkles on every screen
    hasPressure: true,
    regionClip: null,
    order: null,
  }
}

export function paintInk(ctx: CanvasRenderingContext2D, ink: Ink, live = false) {
  ctx.fillStyle = ink.color
  if (ink.tool === 'text') {
    const [x, y] = ink.points[0]
    ctx.font = `${ink.size}px ${familyOf(ink.font)}`
    textRows(ink.text!, ink.size, ink.wrap, ink.font).forEach((row, i) => ctx.fillText(row, x, y + i * ink.line!))
    return
  }
  if (ink.tool === 'doodle') return drawStroke(ctx, asStroke(ink), !live)
  ctx.globalAlpha = ink.tool === 'highlighter' ? 0.35 : 1
  ctx.globalCompositeOperation = ink.tool === 'highlighter' ? 'multiply' : 'source-over'
  ctx.fill(live ? build(ink, false) : shapeOf(ink).path)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

/** Does a circle at (x, y) touch the stroke's line? */
export function touches(ink: Ink, x: number, y: number, radius: number) {
  const { box } = shapeOf(ink)
  if (x < box.x0 - radius || x > box.x1 + radius || y < box.y0 - radius || y > box.y1 + radius) return false
  if (ink.tool === 'text') return true // anywhere on the words
  const reach = radius + ink.size / 2
  return ink.points.some(([ax, ay], i) => {
    const [bx, by] = ink.points[i + 1] ?? [ax, ay]
    const dx = bx - ax
    const dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(x - ax - t * dx, y - ay - t * dy) <= reach
  })
}
