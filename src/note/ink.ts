import getStroke from 'perfect-freehand'
import { familyOf } from './fonts'
import { drawStroke } from '../drawing/brush'
import { grain } from './pencil'
import type { Stroke } from '../drawing/types'

export interface Ink {
  id: number
  userId?: string // who wrote it, in a shared notebook
  paper?: string // the paper it was written on; it only shows there
  order?: number // set by the room server
  tool: 'pen' | 'pencil' | 'highlighter' | 'text' | 'doodle'
  dark?: number // how soft the pencil lead is, 0 to 1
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
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  align?: 'center' | 'right'
  list?: 'bullet' | 'number' | 'check'
  checked?: number[] // ticked lines of a checklist
  mark?: string // highlighter colour behind typed text
  typing?: boolean // still in the typing box (never saved)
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
  const lead = ink.tool === 'pencil'
  const outline = getStroke(relax(ink.points, ink.smooth ?? 0), {
    size: ink.size,
    thinning: marker ? 0 : lead ? 0.6 : (ink.thinning ?? 0.5),
    smoothing: 0.5,
    streamline: lead ? 0.2 : ink.pen ? 0.15 : 0.35, // low, so letters keep the shape you wrote
    simulatePressure: !marker && !lead && !ink.pen,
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

export type TextStyle = Pick<Ink, 'font' | 'bold' | 'italic'>

export const fontOf = (size: number, style: TextStyle = {}) => `${style.italic ? 'italic ' : ''}${style.bold ? 700 : 400} ${size}px ${familyOf(style.font)}`

let ruler: CanvasRenderingContext2D | null = null
export function textWidth(text: string, size: number, style?: TextStyle) {
  ruler ??= document.createElement('canvas').getContext('2d')!
  ruler.font = fontOf(size, style)
  return Math.max(...text.split('\n').map((row) => ruler!.measureText(row).width))
}

/** The lines as shown: long ones break between words to stay on the page. */
export function textRows(text: string, size: number, wrap?: number, style?: TextStyle) {
  const typed = text.split('\n')
  if (!wrap) return typed
  const width = (part: string) => textWidth(part, size, style)
  return typed.flatMap((row) => {
    const rows: string[] = []
    let now = ''
    for (const word of row.split(/(?<= )/)) {
      if (now && width((now + word).trimEnd()) > wrap) {
        rows.push(now)
        now = ''
      }
      now += word
      // A word wider than the page is cut.
      while (now.length > 1 && width(now.trimEnd()) > wrap) {
        let cut = now.length - 1
        while (cut > 1 && width(now.slice(0, cut)) > wrap) cut--
        rows.push(now.slice(0, cut))
        now = now.slice(cut)
      }
    }
    return [...rows, now]
  })
}

/** Room taken on the left by bullets, numbers or boxes. */
export const indentOf = (ink: Pick<Ink, 'list' | 'size'>) => (ink.list ? ink.size * 1.4 : 0)

/** Where every line of typed text goes, with its marker. */
export function layoutText(ink: Ink) {
  const [x, y] = ink.points[0]
  const indent = indentOf(ink)
  const wrap = ink.wrap ? ink.wrap - indent : undefined
  let row = 0
  let number = 0
  const lines = ink.text!.split('\n').flatMap((paragraph, index) => {
    const parts = textRows(paragraph, ink.size, wrap, ink)
    if (paragraph.trim() || ink.typing) number++
    return parts.map((text, i) => ({ text, width: textWidth(text.trimEnd(), ink.size, ink), y: y + row++ * ink.line!, paragraph: index, marker: ink.list && !i && (paragraph.trim() || ink.typing) ? number || 1 : 0 }))
  })
  const width = wrap ?? Math.max(...lines.map((l) => l.width))
  const shift = ink.align === 'center' ? 0.5 : ink.align === 'right' ? 1 : 0
  return { indent, width, lines: lines.map((l) => ({ ...l, x: x + indent + (width - l.width) * shift })) }
}

/** Which line's check box is here, if any. */
export function boxAt(ink: Ink, px: number, py: number) {
  if (ink.list !== 'check') return null
  const [x] = ink.points[0]
  if (px < x - 6 || px > x + indentOf(ink)) return null
  return layoutText(ink).lines.find((l) => l.marker && py > l.y - ink.size && py < l.y + ink.size * 0.35)?.paragraph ?? null
}

/** `typing`: the words are in the typing box, so only the markers and highlight are drawn. */
function paintText(ctx: CanvasRenderingContext2D, ink: Ink, typing = false) {
  const { indent, lines } = layoutText(ink)
  const size = ink.size
  const [left] = ink.points[0]
  ctx.font = fontOf(size, ink)
  for (const line of lines) {
    const ticked = ink.list === 'check' && ink.checked?.includes(line.paragraph)
    if (ink.mark && line.text.trim()) {
      ctx.fillStyle = ink.mark
      ctx.globalAlpha = 0.4
      ctx.fillRect(line.x - size * 0.15, line.y - size * 0.85, line.width + size * 0.3, size * 1.15)
      ctx.globalAlpha = 1
    }
    ctx.fillStyle = ink.color
    ctx.strokeStyle = ink.color
    ctx.globalAlpha = ticked ? 0.5 : 1
    if (line.marker) {
      const mid = line.y - size * 0.3
      ctx.beginPath()
      if (ink.list === 'bullet') {
        ctx.arc(left + indent * 0.4, mid, size * 0.13, 0, Math.PI * 2)
        ctx.fill()
      } else if (ink.list === 'number') {
        ctx.textAlign = 'right'
        ctx.fillText(`${line.marker}.`, left + indent * 0.75, line.y)
        ctx.textAlign = 'left'
      } else {
        ctx.lineWidth = Math.max(1, size * 0.08)
        ctx.roundRect(left + 1, mid - size * 0.38, size * 0.76, size * 0.76, size * 0.16)
        ctx.stroke()
        if (ticked) {
          ctx.beginPath()
          ctx.moveTo(left + size * 0.18, mid)
          ctx.lineTo(left + size * 0.36, mid + size * 0.2)
          ctx.lineTo(left + size * 0.66, mid - size * 0.2)
          ctx.stroke()
        }
      }
    }
    if (typing) {
      ctx.globalAlpha = 1
      continue
    }
    ctx.fillText(line.text, line.x, line.y)
    const rule = Math.max(1, size * 0.07)
    if (ink.underline) ctx.fillRect(line.x, line.y + size * 0.14, line.width, rule)
    if (ink.strike || ticked) ctx.fillRect(line.x, line.y - size * 0.3, line.width, rule)
    ctx.globalAlpha = 1
  }
}

export function boundsOf(ink: Ink): Box {
  if (ink.tool === 'text') {
    const [x, y] = ink.points[0]
    const { indent, lines } = layoutText(ink)
    // Only the words themselves, so the empty rest of the line stays free for new text.
    const x0 = ink.list ? x : Math.min(...lines.map((l) => l.x))
    const x1 = Math.max(x + indent + ink.size, ...lines.map((l) => l.x + l.width))
    return { x0, y0: y - ink.size, x1, y1: lines[lines.length - 1].y + ink.size * 0.3 }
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
  if (ink.tool === 'text') return paintText(ctx, ink, ink.typing)
  ctx.fillStyle = ink.color
  if (ink.tool === 'doodle') return drawStroke(ctx, asStroke(ink), !live)
  if (ink.tool === 'pencil') {
    const press = ink.points.reduce((sum, p) => sum + p[2], 0) / ink.points.length
    ctx.fillStyle = grain(ctx, ink.color)
    ctx.globalAlpha = (ink.dark ?? 0.8) * (0.55 + 0.45 * press)
    ctx.globalCompositeOperation = 'multiply' // going over a line darkens it
    ctx.fill(live ? build(ink, false) : shapeOf(ink).path)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    return
  }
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
