// The time-lapse, drawn from the strokes themselves: each line grows as it was
// painted, then a slow zoom out with a soft shine. Laid out 9:16 for sharing.
import type { Sheet } from '../pages/pages'
import { createChunks } from './chunks'
import { lockMask } from './lock'
import { smudge } from './smudge'
import type { Texture } from './texture'
import type { Point, Stroke } from './types'

export interface Film {
  page: Sheet
  strokes: Stroke[]
  start?: { front?: Blob | null; back?: Blob | null } // older paint with no stroke history
  names?: Record<string, string> // userId to name, when painted together
  paper?: Texture
}

export interface Credit {
  title: string
  by: string
  with: string[]
}

/** What the painting engine lends, so the video looks exactly like the page. */
export interface Studio {
  width: number // page units
  height: number
  res: number // layer pixels per page unit
  paint: (target: CanvasRenderingContext2D, stroke: Stroke) => void
  clip: (ctx: CanvasRenderingContext2D, label: number) => void
  mask: (label: number) => { canvas: HTMLCanvasElement; x: number; y: number }
  lines: (ctx: CanvasRenderingContext2D) => void
  texture: (ctx: CanvasRenderingContext2D, paper: Texture) => void
  photo: () => ImageBitmap | null
}

export const FRAME_W = 1080
export const FRAME_H = 1920
const ZOOM_IN = 700
const ZOOM_OUT = 3000
const HOLD = 1500
const CLOSE = 1.3 // how near the reveal starts
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const DOTS = ['#ff5d73', '#ffb23f', '#3ecf8e', '#3da9fc', '#8b6cff']

const layer = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d')!
}
const wipe = (ctx: CanvasRenderingContext2D) => {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
}
const ease = (t: number) => t * t * (3 - 2 * t)
const spreads = (s: Stroke) => s.tool === 'fill' || s.tool === 'gradient'

/** Distance travelled at each point. */
const travel = (points: Point[]) => {
  const far = [0]
  for (let i = 1; i < points.length; i++) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  return far
}

/** The stroke as far as `share` of its length, ending exactly there so it grows evenly. */
function partWay(stroke: Stroke, far: number[], share: number): Point[] {
  const { points } = stroke
  const goal = far[far.length - 1] * share
  let i = 1
  while (i < points.length && far[i] <= goal) i++
  if (i >= points.length) return points
  const [a, b] = [points[i - 1], points[i]]
  const k = (goal - far[i - 1]) / (far[i] - far[i - 1] || 1)
  return [...points.slice(0, i), [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3], a[4]]]
}

export async function createMovie(studio: Studio, film: Film, credit: Credit, canvas: HTMLCanvasElement, labels = true) {
  const { width: W, height: H, res } = studio
  const strokes = film.strokes.filter((s) => s.tool !== 'clear')
  const front = layer(W * res, H * res)
  const back = layer(W * res, H * res)
  const bloom = layer(W * res, H * res) // a fill, while it spreads
  const growing = layer(W, H) // the stroke being painted
  const start = await Promise.all([film.start?.front, film.start?.back].map((blob) => (blob ? createImageBitmap(blob) : null)))

  // Longer strokes get more time.
  const far = strokes.map((s) => travel(s.points))
  const weights = strokes.map((s, i) => (spreads(s) ? 500 : s.tool === 'sticker' ? 300 : 220 + far[i][far[i].length - 1] * 0.8))
  const sum = weights.reduce((a, b) => a + b, 0)
  const playing = strokes.length ? Math.min(30000, Math.max(8000, sum * 0.7)) : 600
  const ends: number[] = []
  weights.reduce((before, w, i) => (ends[i] = before + (w / sum) * playing), 0)
  const duration = playing + ZOOM_IN + ZOOM_OUT + HOLD

  // Where the page sits in the frame.
  const fit = Math.min(1000 / W, 1420 / H)
  const card = { x: Math.round((FRAME_W - W * fit) / 2), y: Math.round(labels ? 220 + (1420 - H * fit) / 2 : (FRAME_H - H * fit) / 2), w: Math.round(W * fit), h: Math.round(H * fit) }

  // Everyone who painted, when it was more than one person.
  const painters = [...new Set([credit.by, ...credit.with])]
  const together = painters.length > 1
  const who = (stroke?: Stroke) => (stroke && film.names?.[stroke.userId]) || ''

  const backdrop = layer(FRAME_W, FRAME_H)
  const shade = backdrop.createLinearGradient(0, 0, FRAME_W, FRAME_H)
  shade.addColorStop(0, '#f4f2ff')
  shade.addColorStop(1, '#fff1f3')
  backdrop.fillStyle = shade
  backdrop.fillRect(0, 0, FRAME_W, FRAME_H)
  backdrop.shadowColor = 'rgba(24, 23, 44, 0.18)'
  backdrop.shadowBlur = 50
  backdrop.shadowOffsetY = 18
  backdrop.fillStyle = '#fff'
  backdrop.fillRect(card.x, card.y, card.w, card.h)
  backdrop.shadowColor = 'transparent'
  if (labels) {
    backdrop.textAlign = 'center'
    backdrop.textBaseline = 'middle'
    backdrop.fillStyle = '#18172c'
    backdrop.font = `800 60px ${FONT}`
    backdrop.fillText(credit.title, FRAME_W / 2, 125, 980)
    if (!together && credit.by !== 'You') {
      backdrop.font = `500 42px ${FONT}`
      backdrop.fillText(`by ${credit.by}`, FRAME_W / 2, 1720, 980)
    }
    // The brand: a little palette beside the name.
    const mark = { x: FRAME_W / 2 - 135, y: 1840 }
    backdrop.beginPath()
    backdrop.roundRect(mark.x - 32, mark.y - 32, 64, 64, 20)
    backdrop.fill()
    DOTS.forEach((paint, i) => {
      backdrop.fillStyle = paint
      backdrop.beginPath()
      backdrop.arc(mark.x + 17 * Math.cos((i * 2 * Math.PI) / 5 - Math.PI / 2), mark.y + 17 * Math.sin((i * 2 * Math.PI) / 5 - Math.PI / 2), 7.4, 0, Math.PI * 2)
      backdrop.fill()
    })
    backdrop.fillStyle = '#18172c'
    backdrop.textAlign = 'left'
    backdrop.font = `800 46px ${FONT}`
    backdrop.fillText('ColorPals', mark.x + 48, mark.y + 2)
  }

  // Finished paint is kept at the size it is shown, so each frame only copies it.
  const size = [Math.round(card.w), Math.round(card.h)] as const
  const under = layer(...size) // white, photo and the layer behind
  const over = layer(...size) // the front layer
  const ink = layer(...size) // the drawing's lines
  ink.scale(fit, fit)
  studio.lines(ink)
  const whole = layer(Math.round(card.w * CLOSE), Math.round(card.h * CLOSE)) // the finished page, for the reveal
  let stale = true
  let finished = false
  const refresh = () => {
    stale = false
    for (const ctx of [under, over]) {
      wipe(ctx)
      ctx.imageSmoothingQuality = 'high'
    }
    under.fillStyle = '#fff'
    under.fillRect(0, 0, ...size)
    const photo = studio.photo()
    if (photo) under.drawImage(photo, 0, 0, ...size)
    under.drawImage(back.canvas, 0, 0, ...size)
    over.drawImage(front.canvas, 0, 0, ...size)
  }
  const complete = () => {
    finished = true
    const [w, h] = [whole.canvas.width, whole.canvas.height]
    whole.imageSmoothingQuality = 'high'
    whole.setTransform(1, 0, 0, 1, 0, 0)
    whole.fillStyle = '#fff'
    whole.fillRect(0, 0, w, h)
    whole.scale(w / W, h / H)
    const photo = studio.photo()
    if (photo) whole.drawImage(photo, 0, 0, W, H)
    whole.drawImage(back.canvas, 0, 0, W, H)
    whole.drawImage(front.canvas, 0, 0, W, H)
    studio.texture(whole, film.paper ?? 'white')
    studio.lines(whole)
  }

  const out = canvas.getContext('2d')!
  canvas.width = FRAME_W
  canvas.height = FRAME_H

  let at = 0 // the stroke being painted
  let chunks = createChunks()
  let lock: HTMLCanvasElement | null = null
  let smudged = 0 // points of a smudge already applied
  let bloomed = false
  const layerOf = (s: Stroke) => (s.back ? back : front)

  const rewind = () => {
    at = 0
    stale = true
    finished = false
    out.drawImage(backdrop.canvas, 0, 0)
    wipe(front)
    wipe(back)
    if (start[0]) front.drawImage(start[0], 0, 0)
    if (start[1]) back.drawImage(start[1], 0, 0)
    next()
  }
  const next = () => {
    wipe(growing)
    chunks = createChunks()
    lock = null
    smudged = 0
    bloomed = false
  }
  const smearTo = (stroke: Stroke, upTo: number) => {
    if (upTo <= smudged) return
    smudge(layerOf(stroke), stroke, stroke.points.slice(Math.max(0, smudged - 1), upTo), res, stroke.regionClip ? studio.mask(stroke.regionClip) : undefined)
    smudged = upTo
    stale = true
  }

  /** Draws the growing stroke the way the live preview does. */
  const grow = (stroke: Stroke, share: number) => {
    if (stroke.tool === 'smudge') return smearTo(stroke, Math.ceil(stroke.points.length * share))
    if (spreads(stroke)) {
      if (!bloomed) {
        wipe(bloom)
        studio.paint(bloom, { ...stroke, opacity: 1, lock: undefined })
        bloomed = true
      }
      return
    }
    if (stroke.lock && !lock) {
      const small = layer(W, H)
      small.drawImage(layerOf(stroke).canvas, 0, 0, W, H)
      lock = lockMask(small, stroke.lock, 0, 0, W, H)
    }
    wipe(growing)
    chunks(growing, stroke.tool === 'sticker' ? stroke : { ...stroke, points: partWay(stroke, far[at], share) })
    if (stroke.regionClip) studio.clip(growing, stroke.regionClip)
    const keep = (picture: CanvasImageSource, how: GlobalCompositeOperation) => {
      growing.globalCompositeOperation = how
      growing.drawImage(picture, 0, 0, W, H)
      growing.globalCompositeOperation = 'source-over'
    }
    if (lock) keep(lock, 'destination-in')
    if (stroke.tool === 'shade' || stroke.tool === 'light') keep(layerOf(stroke).canvas, 'destination-in')
    const photo = studio.photo()
    if (photo && stroke.tool === 'eraser') keep(photo, 'source-in')
  }

  const showGrowing = (stroke: Stroke, share: number) => {
    if (stroke.tool === 'smudge') return
    out.save()
    if (spreads(stroke)) {
      const [x, y] = stroke.points[0]
      out.beginPath()
      out.arc(x, y, ease(share) * Math.hypot(W, H), 0, Math.PI * 2)
      out.clip()
      out.globalAlpha = stroke.opacity
      out.drawImage(bloom.canvas, 0, 0, W, H)
    } else {
      out.globalAlpha = stroke.tool === 'sticker' ? stroke.opacity * share : stroke.opacity
      if (stroke.tool === 'marker' || stroke.tool === 'watercolor') out.globalCompositeOperation = 'multiply'
      out.drawImage(growing.canvas, 0, 0, W, H)
    }
    out.restore()
  }

  const names = (active: string) => {
    out.textBaseline = 'middle'
    out.textAlign = 'left'
    out.font = `600 36px ${FONT}`
    const chips = painters.map((name) => ({ name, width: Math.min(440, out.measureText(name).width + 56) }))
    // As many rows as it takes, each centred.
    const rows: (typeof chips)[] = [[]]
    for (const chip of chips) {
      const row = rows[rows.length - 1]
      if (row.length && row.reduce((w, c) => w + c.width + 16, chip.width) > 1000) rows.push([chip])
      else row.push(chip)
    }
    rows.slice(0, 2).forEach((row, i) => {
      let x = (FRAME_W - row.reduce((w, c) => w + c.width + 16, -16)) / 2
      for (const { name, width } of row) {
        const y = 1690 + i * 70
        out.fillStyle = name === active ? '#18172c' : '#ffffff'
        out.beginPath()
        out.roundRect(x, y - 30, width, 60, 30)
        out.fill()
        out.fillStyle = name === active ? '#ffffff' : '#18172c'
        out.fillText(name, x + 28, y + 2, width - 56)
        x += width + 16
      }
    })
  }

  let last = Infinity
  /** The frame at `time` milliseconds. */
  const draw = (time: number) => {
    if (time < last) rewind()
    last = time
    while (at < strokes.length && time >= ends[at]) {
      const stroke = strokes[at]
      if (stroke.tool === 'smudge') smearTo(stroke, stroke.points.length)
      else studio.paint(layerOf(stroke), stroke)
      at++
      stale = true
      next()
    }
    const stroke = strokes[at]
    const share = stroke ? Math.max(0, (time - (ends[at - 1] ?? 0)) / (ends[at] - (ends[at - 1] ?? 0))) : 0
    if (stroke) grow(stroke, share)

    // The reveal: move in, then ease slowly back out.
    const reveal = time - playing
    const zoom = reveal <= 0 ? 1 : reveal < ZOOM_IN ? 1 + (CLOSE - 1) * ease(reveal / ZOOM_IN) : 1 + (CLOSE - 1) * (1 - ease(Math.min(1, (reveal - ZOOM_IN) / ZOOM_OUT)))

    out.save()
    out.beginPath()
    out.rect(card.x, card.y, card.w, card.h)
    out.clip()
    if (reveal > 0 && !stroke) {
      if (!finished) complete()
      const [w, h] = [card.w * zoom, card.h * zoom]
      out.drawImage(whole.canvas, card.x - (w - card.w) / 2, card.y - (h - card.h) / 2, w, h)
    } else {
      if (stale) refresh()
      const growingNow = () => {
        out.save()
        out.translate(card.x, card.y)
        out.scale(fit, fit)
        showGrowing(stroke, share)
        out.restore()
      }
      out.drawImage(under.canvas, card.x, card.y)
      if (stroke?.back) growingNow()
      out.drawImage(over.canvas, card.x, card.y)
      if (stroke && !stroke.back) growingNow()
      if (film.paper && film.paper !== 'white') {
        out.save()
        out.translate(card.x, card.y)
        out.scale(fit, fit)
        studio.texture(out, film.paper)
        out.restore()
      }
      out.drawImage(ink.canvas, card.x, card.y)
    }
    out.restore()

    // A soft band of light crosses the finished page once.
    const sweep = (reveal - ZOOM_IN - 500) / 2200
    if (sweep > 0 && sweep < 1) {
      const x = card.x - 500 + ease(sweep) * (card.w + 1000)
      const shine = out.createLinearGradient(x - 260, card.y, x + 260, card.y + 220)
      shine.addColorStop(0, 'rgba(255, 255, 255, 0)')
      shine.addColorStop(0.5, `rgba(255, 255, 255, ${0.55 * Math.sin(Math.PI * sweep)})`)
      shine.addColorStop(1, 'rgba(255, 255, 255, 0)')
      out.fillStyle = shine
      out.fillRect(card.x, card.y, card.w, card.h)
    }
    if (together && labels) {
      out.drawImage(backdrop.canvas, 0, 1650, FRAME_W, 140, 0, 1650, FRAME_W, 140) // clear the old names
      names(who(stroke))
    }
  }

  return { duration, draw }
}
