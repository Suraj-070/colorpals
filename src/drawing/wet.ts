import type { Stroke } from './types'

const DRY_MS = 5000 // how long each spot takes to dry
const FRAME_MS = 50
const MAX_WET = 12
const SCALE = 0.5 // the wet layer is soft, so half resolution is enough for phones
const STEPS = 10 // shades between wet and dry

interface Box {
  x: number
  y: number
  w: number
  h: number
}

interface Wet {
  stroke: Stroke
  box: Box
  shape: CanvasRenderingContext2D // where the stroke is still the top paint
  shift: number // turns point times into this screen's clock
}

const isWet = (s: Stroke) => (s.tool === 'brush' || s.tool === 'watercolor') && !s.mirror && !s.back && !s.lock

function canvas(w: number, h: number) {
  const el = document.createElement('canvas')
  el.width = Math.max(1, Math.ceil(w * SCALE))
  el.height = Math.max(1, Math.ceil(h * SCALE))
  return el.getContext('2d')!
}

/**
 * A fading layer over fresh paint: slightly darker, with a glossy highlight.
 * Every spot dries from the moment it was painted.
 * It is only drawn on screen, so saving, export and undo see the dry colour.
 */
export function createWet(res: number, pageW: number, pageH: number, redraw: () => void) {
  let list: Wet[] = []
  let timer = 0
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches

  const boxOf = ({ points, size }: Stroke): Box => {
    const pad = size * 1.3
    const xs = points.map((p) => p[0])
    const ys = points.map((p) => p[1])
    const x = Math.max(0, Math.floor(Math.min(...xs) - pad))
    const y = Math.max(0, Math.floor(Math.min(...ys) - pad))
    return { x, y, w: Math.min(pageW, Math.ceil(Math.max(...xs) + pad)) - x, h: Math.min(pageH, Math.ceil(Math.max(...ys) + pad)) - y }
  }

  const age = (stroke: Stroke, shift: number) => performance.now() - (stroke.points[stroke.points.length - 1][3] + shift)

  /** Shade and shine for a stroke, strongest where the paint is newest. */
  const layer = (stroke: Stroke, box: Box, shift: number) => {
    const now = performance.now()
    const { points, size } = stroke

    // How wet each part is. Points run oldest to newest, so newer paint replaces older.
    const mask = canvas(box.w, box.h)
    mask.setTransform(SCALE, 0, 0, SCALE, -box.x * SCALE, -box.y * SCALE)
    mask.lineCap = mask.lineJoin = 'round'
    mask.lineWidth = size * 1.5
    const level = (i: number) => Math.ceil(Math.max(0, 1 - (now - points[i][3] - shift) / DRY_MS) * STEPS)
    for (let i = 0; i < points.length; ) {
      const wet = level(i)
      const path = new Path2D()
      const from = points[Math.max(0, i - 1)]
      path.moveTo(from[0], from[1])
      for (; i < points.length && level(i) === wet; i++) path.lineTo(points[i][0] + 0.01, points[i][1])
      mask.globalCompositeOperation = 'destination-out'
      mask.strokeStyle = '#000'
      mask.stroke(path)
      mask.globalCompositeOperation = 'source-over'
      mask.strokeStyle = `rgba(0,0,0,${wet / STEPS})`
      mask.stroke(path)
    }

    const ctx = canvas(box.w, box.h)
    ctx.fillStyle = 'rgba(0,0,0,.16)' // wet paint looks deeper
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.setTransform(SCALE, 0, 0, SCALE, -box.x * SCALE, -box.y * SCALE)
    ctx.lineCap = ctx.lineJoin = 'round'
    const off = size * 0.18 // light from the top left
    const shine = new Path2D()
    shine.moveTo(points[0][0] - off, points[0][1] - off)
    for (const [x, y] of points) shine.lineTo(x - off + 0.01, y - off)
    for (const [width, alpha] of [[0.3, 0.14], [0.16, 0.2], [0.07, 0.35]]) {
      ctx.lineWidth = size * width
      ctx.strokeStyle = `rgba(255,255,255,${alpha})`
      ctx.stroke(shine)
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(mask.canvas, 0, 0)
    return ctx
  }

  // The shine costs more as a stroke grows, so while painting it is refreshed a few times a second.
  let shine: { id: string; box: Box; canvas: HTMLCanvasElement; until: number } | null = null

  const tick = () => {
    timer = 0
    list = list.filter((w) => age(w.stroke, w.shift) < DRY_MS)
    redraw()
    if (list.length) timer = window.setTimeout(tick, FRAME_MS)
  }

  return {
    /** While painting: ctx holds only this stroke, in page coordinates. Returns true while wet. */
    live(ctx: CanvasRenderingContext2D, stroke: Stroke) {
      if (still || !isWet(stroke) || age(stroke, 0) >= DRY_MS) return false
      const now = performance.now()
      if (shine?.id !== stroke.id || now >= shine.until) {
        const box = boxOf(stroke)
        if (box.w <= 0 || box.h <= 0) return false
        const made = layer(stroke, box, 0).canvas
        shine = { id: stroke.id, box, canvas: made, until: now + Math.max(120, (performance.now() - now) * 8) }
      }
      const { box } = shine
      ctx.globalCompositeOperation = 'source-atop' // stays on the paint
      ctx.drawImage(shine.canvas, box.x, box.y, box.w, box.h)
      ctx.globalCompositeOperation = 'source-over'
      return true
    },
    /** A finished stroke. shape holds it at paint resolution. */
    start(stroke: Stroke, shape: HTMLCanvasElement) {
      if (still || !isWet(stroke)) return
      const box = boxOf(stroke)
      if (box.w <= 0 || box.h <= 0) return
      // My own strokes carry on drying. Others' and redone ones arrive fresh.
      const passed = age(stroke, 0)
      const shift = passed >= 0 && passed < DRY_MS ? 0 : passed
      const ctx = canvas(box.w, box.h)
      ctx.drawImage(shape, box.x * res, box.y * res, box.w * res, box.h * res, 0, 0, box.w * SCALE, box.h * SCALE)
      list = [...list, { stroke, box, shape: ctx, shift }].slice(-MAX_WET)
      timer ||= window.setTimeout(tick, FRAME_MS)
    },
    /** New paint or erasing hides the wetness underneath it. */
    cover(shape: HTMLCanvasElement) {
      for (const { shape: ctx, box } of list) {
        ctx.globalCompositeOperation = 'destination-out'
        ctx.drawImage(shape, box.x * res, box.y * res, box.w * res, box.h * res, 0, 0, box.w * SCALE, box.h * SCALE)
      }
    },
    /** target must be in page coordinates. */
    draw(target: CanvasRenderingContext2D) {
      for (const { stroke, box, shape, shift } of list) {
        const wet = layer(stroke, box, shift)
        wet.globalCompositeOperation = 'destination-in'
        wet.drawImage(shape.canvas, 0, 0)
        target.globalAlpha = stroke.opacity
        target.drawImage(wet.canvas, box.x, box.y, box.w, box.h)
      }
      target.globalAlpha = 1
    },
    clear() {
      list = []
      clearTimeout(timer)
      timer = 0
    },
  }
}
