import { toast } from '../ui/feedback'
import { drawStroke } from '../drawing/brush'
import { createChunks } from '../drawing/chunks'
import { createWet } from '../drawing/wet'
import type { Regions } from '../drawing/regions'
import type { Point, Stroke } from '../drawing/types'
import type { LiveMessage, Session } from '../room/session'
import { LINE, PAGE_H as SHEET_H, PAGE_W as SHEET_W, type Sheet } from '../pages/pages'
import { loadArtwork, saveArtwork } from '../storage/db'
import { snapShape } from '../drawing/snap'
import { smudge } from '../drawing/smudge'
import { lockMask } from '../drawing/lock'
import { ahead } from '../drawing/predict'
import { paperPattern, type Texture } from '../drawing/texture'
import type { Studio } from '../drawing/movie'

const RES = 2 // paint bitmap pixels per page pixel
const UNDO_LIMIT = 30
const ROOM_UNDO_LIMIT = 150 // everyone's strokes together; must match the server

export interface Options {
  tool: Exclude<Stroke['tool'], 'clear'> | 'eyedropper'
  color: string
  size: number
  opacity: number
  smoothing: number
  inside: boolean
  variant?: string // Pro mode: which pencil or brush
  color2?: string // gradient bottom colour
  shape?: string // stickers and pattern
  angle?: number
  mirror?: number // Pro: copies of each stroke around the centre
  snap?: boolean // Pro: hold still to straighten a line or circle
  back?: boolean // Pro: paint on the layer behind
  lock?: boolean // only change the colour the stroke starts on
  locked?: boolean // the room host stopped painting; zoom and pan still work
}

const offscreen = (w: number, h: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d', { willReadFrequently: false })!
}

/** Owns all drawing state, so painting never re-renders React. */
export function createEngine(
  paint: HTMLCanvasElement,
  live: HTMLCanvasElement,
  lines: HTMLCanvasElement,
  page: Sheet,
  options: { current: Options },
  onHistory: (state: { undo: boolean; redo: boolean }, painted?: string) => void,
  onEyedrop: (color: string) => void,
  shared?: { session: Session; canvas: HTMLCanvasElement },
  onReady?: () => void,
) {
  const room = shared?.session
  const othersCtx = shared?.canvas.getContext('2d')
  const ghost = offscreen(1, 1) // one other person's stroke at a time, screen size
  // cursor is where they are; at and shown ease towards what has arrived.
  const others = new Map<string, { name: string; stroke: Stroke | null; cursor?: [number, number]; view?: [number, number, number]; at?: [number, number]; shown: number }>()
  const pending = new Set<string>() // my strokes the server has not ordered yet
  let me = 'local'
  let sent = { at: 0, points: 0 }
  const PAGE_W = page.width ?? SHEET_W
  const PAGE_H = page.height ?? SHEET_H
  let photo: ImageBitmap | null = null
  let outline: ImageBitmap | null = null
  const paintCtx = paint.getContext('2d')!
  const liveCtx = live.getContext('2d')!
  const lineCtx = lines.getContext('2d')!
  const bitmap = offscreen(PAGE_W * RES, PAGE_H * RES) // all finished paint
  const scratch = offscreen(PAGE_W * RES, PAGE_H * RES)
  const paths = page.paths.map((d) => new Path2D(d))
  const strokes: Stroke[] = []
  const undone: Stroke[] = []
  const base = offscreen(PAGE_W * RES, PAGE_H * RES) // strokes too old to undo
  let baked = 0 // how many strokes are in base
  // The layer behind, made the first time something needs it.
  let backLayer: { bitmap: CanvasRenderingContext2D; base: CanvasRenderingContext2D } | null = null
  const behind = () => (backLayer ??= { bitmap: offscreen(PAGE_W * RES, PAGE_H * RES), base: offscreen(PAGE_W * RES, PAGE_H * RES) })
  let based = false // older paint came back from storage
  // For the time-lapse: strokes from earlier visits that are already in base.
  let past: Stroke[] = []
  let origin: { front?: Blob | null; back?: Blob | null } | undefined
  let seed: ImageBitmap | null = null // brought into the room by its host
  let seedBack: ImageBitmap | null = null
  let active: { pointerId: number; pointerType: string; stroke: Stroke } | null = null
  let regions: Regions | null = null
  let mask: { label: number; canvas: HTMLCanvasElement } | null = null
  let picking: { pointerId: number; x: number; y: number } | null = null

  // screen = page * scale + (x, y)
  const view = { scale: 1, x: 0, y: 0, angle: 0 }
  let fit = 1
  let dpr = 1
  const touches = new Map<number, { x: number; y: number }>()
  let pinch: { x: number; y: number; dist: number } | null = null
  let locked = false // after a pinch, no drawing until every finger lifts
  let frame = 0
  let viewFrame = 0
  let liveTimer = 0

  const drawLines = (ctx: CanvasRenderingContext2D) => {
    ctx.strokeStyle = '#111'
    ctx.lineWidth = LINE
    ctx.lineJoin = 'round'
    ctx.lineCap = 'butt'
    paths.forEach((path) => ctx.stroke(path))
    if (outline) ctx.drawImage(outline, 0, 0, PAGE_W, PAGE_H)
  }

  const worker = new Worker(new URL('../drawing/regions.worker.ts', import.meta.url), { type: 'module' })
  let destroyed = false
  worker.onmessage = async (e: MessageEvent<Regions>) => {
    const art = room ? undefined : await loadArtwork(page.id).catch(() => undefined)
    const image = art?.base ? await createImageBitmap(art.base) : null
    const picture = page.photo ? await createImageBitmap(page.photo) : null
    seed = room && page.paint ? await createImageBitmap(page.paint).catch(() => null) : null
    seedBack = room && page.paintBack ? await createImageBitmap(page.paintBack).catch(() => null) : null
    const behindImage = art?.back ? await createImageBitmap(art.back) : null
    if (destroyed) return
    photo = picture
    regions = e.data // painting stays blocked until saved work is back
    room?.attach({ reset, receive, remove, live: onLive, left: onLeft })
    onReady?.()
    if (!art) return renderView()
    if (image) base.drawImage(image, 0, 0)
    bitmap.drawImage(base.canvas, 0, 0)
    baseBlob = art.base
    past = art.earlier ?? []
    origin = art.start ?? (!art.earlier && (art.base || art.back) ? { front: art.base, back: art.back } : undefined)
    based = !!image || !!behindImage
    if (behindImage) {
      behind().base.drawImage(behindImage, 0, 0)
      behind().bitmap.drawImage(behindImage, 0, 0)
      backBlob = art.back
    }
    for (const stroke of art.strokes) {
      paintStroke(stroke.back ? behind().bitmap : bitmap, stroke)
      strokes.push(stroke)
    }
    renderView()
    report()
  }

  // Makes the white of a generated drawing see-through, leaving only its lines.
  const inkOnly = async (url: string) => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`No picture at ${url}`)
    const picture = await createImageBitmap(await response.blob())
    const ctx = offscreen(PAGE_W, PAGE_H)
    ctx.drawImage(picture, 0, 0, PAGE_W, PAGE_H)
    picture.close()
    const data = ctx.getImageData(0, 0, PAGE_W, PAGE_H)
    const px = data.data
    for (let i = 0; i < px.length; i += 4) {
      const light = (px[i] + px[i + 1] + px[i + 2]) / 3
      px[i + 3] = Math.max(0, Math.min(255, (210 - light) * 4)) // solid below 146, clear above 210
      px[i] = px[i + 1] = px[i + 2] = 17
    }
    ctx.putImageData(data, 0, 0)
    return createImageBitmap(ctx.canvas)
  }

  // Find the regions once per page, off the main thread.
  const findLines = async () => {
    const image = page.image ? await inkOnly(page.image) : page.outline ? await createImageBitmap(page.outline) : null
    if (destroyed) return
    outline = image
    const source = offscreen(PAGE_W, PAGE_H)
    drawLines(source)
    const rgba = source.getImageData(0, 0, PAGE_W, PAGE_H).data
    const alpha = new Uint8Array(PAGE_W * PAGE_H)
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3]
    worker.postMessage({ alpha, w: PAGE_W, h: PAGE_H })
  }
  findLines().catch((error) => {
    console.warn('Could not load line art', error)
    toast('Could not open this page. Go back and try again.')
  })

  const regionMask = (label: number) => {
    if (mask?.label === label) return mask.canvas
    const [x0, y0, x1, y1] = regions!.boxes[label]
    const ctx = offscreen(x1 - x0, y1 - y0)
    const image = ctx.createImageData(x1 - x0, y1 - y0)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++)
        if (regions!.labels[y * PAGE_W + x] === label) image.data[((y - y0) * (x1 - x0) + x - x0) * 4 + 3] = 255
    ctx.putImageData(image, 0, 0)
    mask = { label, canvas: ctx.canvas }
    return ctx.canvas
  }

  /** Keep only what falls inside the region. ctx must be in page coordinates. */
  const clip = (ctx: CanvasRenderingContext2D, label: number) => {
    const [x0, y0] = regions!.boxes[label]
    ctx.globalCompositeOperation = 'destination-in'
    ctx.globalAlpha = 1
    ctx.drawImage(regionMask(label), x0, y0)
    ctx.globalCompositeOperation = 'source-over'
  }

  const clear = (ctx: CanvasRenderingContext2D) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  }

  const applyView = (ctx: CanvasRenderingContext2D) => {
    const k = dpr * view.scale
    const [cos, sin] = [Math.cos(view.angle) * k, Math.sin(view.angle) * k]
    ctx.setTransform(cos, sin, -sin, cos, dpr * view.x, dpr * view.y)
  }

  /** A vector turned by `angle` and scaled. */
  const turn = (x: number, y: number, angle: number, k = 1) => [(x * Math.cos(angle) - y * Math.sin(angle)) * k, (x * Math.sin(angle) + y * Math.cos(angle)) * k]
  const toScreen = (x: number, y: number) => {
    const [sx, sy] = turn(x, y, view.angle, view.scale)
    return [sx + view.x, sy + view.y]
  }
  const toPage = (x: number, y: number) => turn(x - view.x, y - view.y, -view.angle, 1 / view.scale)

  /** Trims the stroke on scratch to the locked colour, judged by what is on target now. */
  const keepColor = (target: CanvasRenderingContext2D, stroke: Stroke) => {
    const pad = stroke.size + 4
    const xs = stroke.points.map((p) => p[0])
    const ys = stroke.points.map((p) => p[1])
    const x = Math.max(0, Math.floor((Math.min(...xs) - pad) * RES))
    const y = Math.max(0, Math.floor((Math.min(...ys) - pad) * RES))
    const w = Math.min(PAGE_W * RES, Math.ceil((Math.max(...xs) + pad) * RES)) - x
    const h = Math.min(PAGE_H * RES, Math.ceil((Math.max(...ys) + pad) * RES)) - y
    if (w <= 0 || h <= 0) return
    scratch.globalCompositeOperation = 'destination-in'
    scratch.drawImage(lockMask(target, stroke.lock!, x, y, w, h), x / RES, y / RES, w / RES, h / RES)
    scratch.globalCompositeOperation = 'source-over'
  }
  // For previews: the whole page at half detail, worked out once per stroke.
  const locks = new Map<string, HTMLCanvasElement>()
  const previewLock = (stroke: Stroke) => {
    let found = locks.get(stroke.id)
    if (!found) {
      const small = offscreen(PAGE_W, PAGE_H)
      small.drawImage((stroke.back ? behind().bitmap : bitmap).canvas, 0, 0, PAGE_W, PAGE_H)
      found = lockMask(small, stroke.lock!, 0, 0, PAGE_W, PAGE_H)
      locks.set(stroke.id, found)
    }
    return found
  }

  const paintStroke = (target: CanvasRenderingContext2D, stroke: Stroke) => {
    if (stroke.tool === 'clear') return clear(target)
    if (stroke.tool === 'smudge') {
      const label = stroke.regionClip
      return smudge(target, stroke, stroke.points, RES, label ? { canvas: regionMask(label), x: regions!.boxes[label][0], y: regions!.boxes[label][1] } : undefined)
    }
    clear(scratch)
    scratch.setTransform(RES, 0, 0, RES, 0, 0)
    scratch.globalAlpha = 1
    if (stroke.tool === 'fill') {
      scratch.fillStyle = stroke.color
      scratch.fillRect(0, 0, PAGE_W, PAGE_H)
    } else if (stroke.tool === 'gradient') {
      // Top to bottom of the shape that was tapped.
      const box = stroke.regionClip ? regions!.boxes[stroke.regionClip] : [0, 0, PAGE_W, PAGE_H]
      const blend = scratch.createLinearGradient(0, box[1], 0, box[3])
      blend.addColorStop(0, stroke.color)
      blend.addColorStop(1, stroke.color2 ?? stroke.color)
      scratch.fillStyle = blend
      scratch.fillRect(0, 0, PAGE_W, PAGE_H)
    } else drawStroke(scratch, stroke, true)
    if (stroke.regionClip) clip(scratch, stroke.regionClip)
    if (stroke.lock) keepColor(target, stroke)
    target.globalAlpha = stroke.opacity
    // Marker ink darkens whatever is already under it.
    target.globalCompositeOperation =
      stroke.tool === 'marker' || stroke.tool === 'watercolor'
        ? 'multiply'
        : stroke.tool === 'eraser'
          ? 'destination-out'
          : stroke.tool === 'shade' || stroke.tool === 'light'
            ? 'source-atop' // only over paint that is there
            : 'source-over'
    target.drawImage(scratch.canvas, 0, 0)
  }

  const report = (painted?: string) =>
    onHistory({ undo: room ? strokes.slice(baked).some((s) => s.userId === me) : strokes.length > baked, redo: undone.length > 0 }, painted)

  const bake = () => {
    const limit = room ? ROOM_UNDO_LIMIT : UNDO_LIMIT
    while (strokes.length - baked > limit && !pending.has(strokes[baked].id)) {
      const stroke = strokes[baked++]
      if (stroke.tool === 'clear') {
        clear(base)
        if (backLayer) clear(backLayer.base)
        baseBlob = backBlob = undefined
      } else if (stroke.back) {
        paintStroke(behind().base, stroke)
        backBlob = undefined // needs encoding again
      } else {
        paintStroke(base, stroke)
        baseBlob = undefined
      }
    }
  }

  // Start from base and replay the recent strokes.
  const rebuild = () => {
    wet.clear()
    clear(bitmap)
    bitmap.globalAlpha = 1
    bitmap.globalCompositeOperation = 'source-over'
    bitmap.drawImage(base.canvas, 0, 0)
    if (backLayer) {
      clear(backLayer.bitmap)
      backLayer.bitmap.drawImage(backLayer.base.canvas, 0, 0)
    }
    for (let i = baked; i < strokes.length; i++) draw(strokes[i])
    renderView()
  }

  // Onto whichever layer the stroke belongs to.
  const draw = (stroke: Stroke) => {
    if (stroke.tool === 'clear') {
      clear(bitmap)
      if (backLayer) clear(backLayer.bitmap)
    } else paintStroke(stroke.back ? behind().bitmap : bitmap, stroke)
  }

  let onPainted: (() => void) | undefined
  const add = (stroke: Stroke, fresh = false) => {
    draw(stroke)
    if (stroke.tool === 'clear') wet.clear()
    else if (!stroke.back && stroke.tool !== 'smudge') {
      wet.cover(scratch.canvas)
      if (fresh) wet.start(stroke, scratch.canvas)
    }
    strokes.push(stroke)
    bake()
    onPainted?.()
  }

  // Undefined means base changed since it was last encoded.
  let baseBlob: Blob | null | undefined = null
  let backBlob: Blob | null | undefined = null
  let saving = Promise.resolve()
  const save = () => {
    if (room) return // the server holds room paintings
    // Capture both now, so the saved pair always matches.
    const recent = strokes.slice(baked)
    let earlier = [...past, ...strokes.slice(0, baked)]
    const cleared = earlier.map((s) => s.tool).lastIndexOf('clear')
    if (cleared >= 0) earlier = earlier.slice(cleared + 1)
    const start = cleared >= 0 ? undefined : origin
    const encoded =
      baseBlob !== undefined
        ? Promise.resolve(baseBlob)
        : new Promise<Blob | null>((resolve) => base.canvas.toBlob(resolve))
    const encodedBack =
      backBlob !== undefined
        ? Promise.resolve(backBlob)
        : new Promise<Blob | null>((resolve) => behind().base.canvas.toBlob(resolve))
    const at = baked
    saving = saving
      .then(async () => {
        const blob = await encoded
        const back = await encodedBack
        if (at === baked) [baseBlob, backBlob] = [blob, back]
        await saveArtwork(page.id, { base: blob, back, strokes: recent, earlier, start })
      })
      .catch((error) => console.warn('Autosave failed', error))
  }

  const commit = (stroke: Stroke) => {
    if (room) pending.add(stroke.id)
    add(stroke, true)
    room?.commit(stroke)
    undone.length = 0
    save()
    report(stroke.tool === 'eraser' || stroke.tool === 'clear' ? undefined : stroke.color)
  }

  const undo = () => {
    if (active || options.current.locked) return
    if (room) return room.undo() // comes back through remove()
    if (strokes.length <= baked) return
    undone.push(strokes.pop()!)
    rebuild()
    save()
    report()
  }

  const redo = () => {
    if (active || options.current.locked || !undone.length) return
    // In a room it goes back on top, as a new action.
    const stroke = undone.pop()!
    if (room) {
      const again = { ...stroke, id: newId(), order: null }
      pending.add(again.id)
      add(again)
      room.commit(again)
    } else add(stroke, true)
    renderView()
    save()
    report()
  }

  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

  const clearPage = () => {
    if (room || active || !regions) return
    commit({ id: newId(), userId: me, tool: 'clear', color: '', size: 0, opacity: 1, points: [], seed: 0, hasPressure: false, regionClip: null, order: null })
    renderView()
  }

  let guess: Point[] = []
  let guessTimer = 0
  const renderLive = () => {
    frame = 0
    clear(liveCtx)
    if (!active || active.stroke.tool === 'smudge') return
    applyView(liveCtx)
    liveCtx.globalAlpha = 1 // opacity is on the canvas, so the preview matches the result
    // Draw a little ahead of the finger to hide the delay. Never part of the saved stroke.
    const early = guess.length && !snapped && active.stroke.tool !== 'sticker' && active.stroke.tool !== 'fill' && active.stroke.tool !== 'gradient'
    preview(liveCtx, early ? { ...active.stroke, points: [...active.stroke.points, ...guess] } : active.stroke, mine)
    // Keep drying even while the finger rests.
    clearTimeout(liveTimer)
    if (wet.live(liveCtx, active.stroke)) liveTimer = window.setTimeout(schedule, 50)
  }

  // One for my stroke and one for each friend's.
  const mine = createChunks()
  const theirs = new Map<string, ReturnType<typeof createChunks>>()

  const preview = (ctx: CanvasRenderingContext2D, stroke: Stroke, draw: ReturnType<typeof createChunks>) => {
    draw(ctx, stroke)
    if (stroke.regionClip) clip(ctx, stroke.regionClip)
    if (stroke.lock) {
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(previewLock(stroke), 0, 0, PAGE_W, PAGE_H)
      ctx.globalCompositeOperation = 'source-over'
    }
    if (stroke.tool === 'shade' || stroke.tool === 'light') {
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage((stroke.back ? behind().bitmap : bitmap).canvas, 0, 0, PAGE_W, PAGE_H)
      ctx.globalCompositeOperation = 'source-over'
    }
    // Over a photo, erasing previews the photo itself instead of white.
    if (photo && stroke.tool === 'eraser') {
      ctx.globalCompositeOperation = 'source-in'
      ctx.drawImage(photo, 0, 0, PAGE_W, PAGE_H)
      ctx.globalCompositeOperation = 'source-over'
    }
  }

  const renderOthers = () => {
    if (!othersCtx) return
    clear(othersCtx)
 
    for (const [userId, { name, stroke: all, at, shown }] of others) {
      const stroke = all && shown < all.points.length ? { ...all, points: all.points.slice(0, Math.max(1, Math.ceil(shown))) } : all
      if (stroke && stroke.tool !== 'fill' && stroke.tool !== 'gradient' && stroke.tool !== 'smudge') {
        clear(ghost)
        applyView(ghost)
        ghost.globalAlpha = 1
        let draw = theirs.get(userId)
        if (!draw) theirs.set(userId, (draw = createChunks()))
        preview(ghost, stroke, draw)
        othersCtx.setTransform(1, 0, 0, 1, 0, 0)
        othersCtx.globalAlpha = stroke.opacity
        othersCtx.drawImage(ghost.canvas, 0, 0)
      }
      if (!at) continue
      // While they draw, the dot rides the end of the line.
      const tip = stroke && stroke.tool !== 'sticker' ? stroke.points[stroke.points.length - 1] : at
      const [x, y] = toScreen(tip[0], tip[1])
      othersCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
      othersCtx.globalAlpha = 1
      othersCtx.fillStyle = '#111'
      othersCtx.beginPath()
      othersCtx.arc(x, y, 4, 0, Math.PI * 2)
      othersCtx.fill()
      othersCtx.font = '12px system-ui, sans-serif'
      othersCtx.fillText(name, x + 8, y - 6)
    }
  }

  // News arrives 20 times a second; this fills in the frames between.
  let glide = 0
  let glideAt = 0
  const step = (now: number) => {
    const t = 1 - Math.exp(-Math.min(64, now - glideAt) / 45)
    glideAt = now
    let moving = false
    for (const them of others.values()) {
      const { cursor, at, stroke } = them
      if (cursor && at) {
        const [dx, dy] = [cursor[0] - at[0], cursor[1] - at[1]]
        if (Math.hypot(dx, dy) > 0.5) {
          them.at = [at[0] + dx * t, at[1] + dy * t]
          moving = true
        } else them.at = cursor
      }
      if (stroke && them.shown < stroke.points.length) {
        them.shown = Math.min(stroke.points.length, them.shown + Math.max(0.5, (stroke.points.length - them.shown) * t))
        moving = true
      }
    }
    renderOthers()
    glide = moving ? requestAnimationFrame(step) : 0
  }
  const animate = () => {
    if (glide) return
    glideAt = performance.now()
    glide = requestAnimationFrame(step)
  }

  // Devices can number regions differently, so find it again from the first point.
  const localise = (stroke: Stroke): Stroke => {
    if (stroke.regionClip == null) return stroke
    const [x, y] = stroke.points[0]
    return { ...stroke, regionClip: regions!.labels[Math.floor(y) * PAGE_W + Math.floor(x)] || null }
  }

  const reset = (list: Stroke[], userId: string) => {
    me = userId
    const have = new Set(list.map((s) => s.id))
    const unsent = strokes.filter((s) => pending.has(s.id) && !have.has(s.id))
    pending.clear()
    strokes.length = 0
    baked = 0
    clear(base)
    if (seed) base.drawImage(seed, 0, 0)
    if (backLayer) clear(backLayer.base)
    if (seedBack) behind().base.drawImage(seedBack, 0, 0)
    clear(bitmap)
    if (backLayer) clear(backLayer.bitmap)
    others.clear()
    for (const stroke of list) add(localise(stroke))
    for (const stroke of unsent) {
      pending.add(stroke.id)
      add({ ...stroke, userId })
      room!.commit(stroke)
    }
    rebuild()
    report()
  }

  // Strokes arrive in server order. Mine that are still pending stay on top.
  /** Where a stroke can change the picture: [left, top, right, bottom]. */
  const reach = ({ tool, mirror, points, size }: Stroke) => {
    if (mirror || tool === 'fill' || tool === 'gradient' || tool === 'clear' || tool === 'smudge') return [-Infinity, -Infinity, Infinity, Infinity]
    const box = [Infinity, Infinity, -Infinity, -Infinity]
    const pad = size * 1.3 // neon glows past its width
    for (const [x, y] of points) {
      box[0] = Math.min(box[0], x - pad)
      box[1] = Math.min(box[1], y - pad)
      box[2] = Math.max(box[2], x + pad)
      box[3] = Math.max(box[3], y + pad)
    }
    return box
  }
  const touching = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
  const seeThrough = (s: Stroke) => s.opacity < 1 || ['marker', 'watercolor', 'glitter', 'neon', 'shade', 'light', 'airbrush', 'smudge'].includes(s.tool)

  // Repainting everything takes long enough to be felt, so it waits for a pause.
  let settling = 0
  const settle = () => {
    clearTimeout(settling)
    settling = window.setTimeout(() => {
      if (destroyed) return
      if (active || pending.size) return settle()
      rebuild()
    }, 1500)
  }

  /** A friend's stroke that came before mine were confirmed: it belongs underneath them. */
  const slipUnder = (stroke: Stroke) => {
    const mine = strokes.slice(strokes.length - pending.size)
    strokes.splice(strokes.length - pending.size, 0, stroke)
    draw(stroke)
    if (!stroke.back && stroke.tool !== 'smudge' && stroke.tool !== 'clear') wet.cover(scratch.canvas)
    // Only where they cross does the order show: paint those of mine on top again.
    const area = reach(stroke)
    const over = mine.filter((s) => (s.back ?? false) === (stroke.back ?? false) && touching(area, reach(s)))
    for (const s of over) draw(s)
    // See-through paint is now doubled a little where they cross: tidy that up later.
    if (over.some(seeThrough)) settle()
    bake()
    renderView()
    onPainted?.()
  }

  const receive = (stroke: Stroke) => {
    const theirs = others.get(stroke.userId)
    if (theirs && theirs.stroke?.id === stroke.id) theirs.stroke = null
    locks.delete(stroke.id)
    if (pending.delete(stroke.id)) bake()
    else if (!strokes.some((s) => s.id === stroke.id)) {
      if (pending.size) slipUnder(localise(stroke))
      else {
        add(localise(stroke), true)
        renderView()
      }
    }
    renderOthers()
    report()
  }

  const remove = (id: string) => {
    pending.delete(id) // refused while locked
    const i = strokes.findIndex((s) => s.id === id)
    if (i < baked) return
    const [gone] = strokes.splice(i, 1)
    if (gone.userId === me) undone.push(gone)
    rebuild()
    report()
  }

  const onLive = ({ userId, name, stroke, from, points, cursor, view: seen, cancel }: LiveMessage & { userId: string; name: string }) => {
    const them = others.get(userId) ?? { name, stroke: null, shown: 0 }
    others.set(userId, them)
    if (cursor) {
      them.cursor = cursor
      them.at ??= cursor
    }
    if (seen) {
      them.view = seen
      if (userId === following) goTo(seen)
    }
    if (cancel) them.stroke = null
    else if (stroke && points?.length) {
      if (from === 0) {
        // The same stroke sent whole again (a straightened line) is shown at once.
        them.shown = them.stroke?.id === stroke.id ? points.length : 1
        them.stroke = localise({ ...stroke, userId, points: [...points] })
      }
      else if (them.stroke?.id === stroke.id && them.stroke.points.length === from) them.stroke.points.push(...points)
    }
    animate()
  }

  const onLeft = (userId: string) => {
    others.delete(userId)
    theirs.delete(userId)
    renderOthers()
  }

  // At most 20 messages a second: new points of my stroke, and where I am.
  const share = (cursor: [number, number]) => {
    const now = performance.now()
    if (!room || now - sent.at < 50) return
    if (!active || active.stroke.tool === 'sticker') room.live({ cursor })
    else {
      const { points, ...stroke } = active.stroke
      room.live({ cursor, stroke, from: sent.points, points: points.slice(sent.points) })
      sent.points = points.length
    }
    sent.at = now
  }

  const schedule = () => {
    frame ||= requestAnimationFrame(renderLive)
  }

  const renderPaint = () => {
    clear(paintCtx)
    applyView(paintCtx)
    paintCtx.fillStyle = '#fff'
    paintCtx.fillRect(0, 0, PAGE_W, PAGE_H)
    if (photo) paintCtx.drawImage(photo, 0, 0, PAGE_W, PAGE_H)
    compose(paintCtx)
    wet.draw(paintCtx)
    texture(paintCtx)
  }

  /** Both layers, the back one first. While smudging, its trial copy stands in. */
  const compose = (ctx: CanvasRenderingContext2D) => {
    const trial = smearing?.stroke.back ? 'back' : smearing ? 'front' : null
    if (trial === 'back') ctx.drawImage(smearing!.copy.canvas, 0, 0, PAGE_W, PAGE_H)
    else if (backLayer) ctx.drawImage(backLayer.bitmap.canvas, 0, 0, PAGE_W, PAGE_H)
    ctx.drawImage((trial === 'front' ? smearing!.copy : bitmap).canvas, 0, 0, PAGE_W, PAGE_H)
  }
  // A smudge changes paint that is there, so it is tried out on a copy while the finger moves.
  let smearing: { stroke: Stroke; copy: CanvasRenderingContext2D; done: number } | null = null
  const smear = () => {
    if (!smearing) return
    const { stroke, copy, done } = smearing
    const label = stroke.regionClip
    smudge(copy, stroke, stroke.points.slice(Math.max(0, done - 1)), RES, label ? { canvas: regionMask(label), x: regions!.boxes[label][0], y: regions!.boxes[label][1] } : undefined)
    smearing.done = stroke.points.length
    scheduleView()
  }

  let grain: Texture = 'white'
  const texture = (ctx: CanvasRenderingContext2D, paper = grain) => {
    const pattern = paperPattern(paper)
    if (!pattern) return
    ctx.save()
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = pattern
    ctx.fillRect(0, 0, PAGE_W, PAGE_H)
    ctx.restore()
  }
  const setPaper = (next: Texture) => {
    grain = next
    scheduleView()
  }

  const wet = createWet(RES, PAGE_W, PAGE_H, renderPaint)

  const renderView = () => {
    viewFrame = 0
    renderPaint()
    clear(lineCtx)
    applyView(lineCtx)
    drawLines(lineCtx)
    schedule()
    renderOthers()
  }

  const scheduleView = () => {
    viewFrame ||= requestAnimationFrame(renderView)
  }

  const setView = (scale: number, x: number, y: number) => {
    const { width, height } = paint.getBoundingClientRect()
    // The box around the page as it is turned.
    const corners = [[0, 0], [PAGE_W, 0], [0, PAGE_H], [PAGE_W, PAGE_H]].map(([px, py]) => turn(px, py, view.angle, scale))
    // Centre the page when it is smaller than the screen, otherwise keep the screen covered.
    const bound = (pos: number, screen: number, values: number[]) => {
      const low = Math.min(...values)
      const size = Math.max(...values) - low
      const at = size <= screen ? (screen - size) / 2 : Math.min(0, Math.max(screen - size, pos + low))
      return at - low
    }
    view.scale = scale
    view.x = bound(x, width, corners.map((c) => c[0]))
    view.y = bound(y, height, corners.map((c) => c[1]))
    scheduleView()
    shareView()
  }

  /** Zoom (and turn) around `from`, moving that spot to `to`. */
  const zoom = (factor: number, from: { x: number; y: number }, to = from, angle = view.angle) => {
    const scale = Math.min(fit * 6, Math.max(fit, view.scale * factor))
    const [dx, dy] = turn(from.x - view.x, from.y - view.y, angle - view.angle, scale / view.scale)
    view.angle = angle
    setView(scale, to.x - dx, to.y - dy)
  }

  // Following: others are told which spot is in the middle of my screen, and how close.
  let following: string | null = null
  let viewTimer = 0
  let applying = false
  const myView = (): [number, number, number] => {
    const { width, height } = paint.getBoundingClientRect()
    const [x, y] = toPage(width / 2, height / 2)
    return [x, y, view.scale / fit]
  }
  const shareView = () => {
    if (!room || applying || viewTimer) return
    viewTimer = window.setTimeout(() => {
      viewTimer = 0
      room.live({ view: myView() })
    }, 80)
  }
  const goTo = ([x, y, close]: [number, number, number]) => {
    const { width, height } = paint.getBoundingClientRect()
    const scale = Math.min(fit * 6, Math.max(fit, fit * close))
    const [sx, sy] = turn(x, y, view.angle, scale)
    applying = true
    setView(scale, width / 2 - sx, height / 2 - sy)
    applying = false
  }
  const follow = (userId: string | null) => {
    following = userId
    const theirs = userId ? others.get(userId)?.view : undefined
    if (theirs) goTo(theirs)
  }
  const straighten = () => zoom(1, { x: paint.clientWidth / 2, y: paint.clientHeight / 2 }, undefined, 0)
  const turnPage = () => zoom(1, { x: paint.clientWidth / 2, y: paint.clientHeight / 2 }, undefined, view.angle + Math.PI / 12)
  // Moving the page yourself stops following.
  const lead = () => {
    if (!following) return
    following = null
    onUnfollow?.()
  }
  let onUnfollow: (() => void) | undefined

  const resize = () => {
    const { width, height } = paint.getBoundingClientRect()
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    for (const canvas of [paint, live, lines, ghost.canvas, ...(shared ? [shared.canvas] : [])]) {
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }
    const zoomed = view.scale / fit
    fit = Math.min(width / PAGE_W, height / PAGE_H)
    setView(fit * zoomed, view.x, view.y)
  }

  const local = (e: { clientX: number; clientY: number }) => {
    const rect = live.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const toPoint = (e: PointerEvent): Point => {
    const p = local(e)
    const tilt = Math.min(1, Math.max(Math.abs(e.tiltX), Math.abs(e.tiltY)) / 75)
    const [x, y] = toPage(p.x, p.y)
    return [x, y, e.pressure || 0.5, e.timeStamp, tilt]
  }

  const pinchState = () => {
    const [a, b] = [...touches.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
  }

  /** The paint under a spot, on one layer: the most solid pixel nearby, as grain leaves holes. */
  const colorAt = (x: number, y: number, back?: boolean): [number, number, number, number] => {
    const { data } = (back ? behind().bitmap : bitmap).getImageData(Math.max(0, x * RES - 4), Math.max(0, y * RES - 4), 9, 9)
    let best = 0
    for (let i = 4; i < data.length; i += 4) if (data[i + 3] > data[best + 3]) best = i
    return data[best + 3] < 40 ? [0, 0, 0, 0] : [data[best], data[best + 1], data[best + 2], data[best + 3]]
  }

  // Most solid pixel nearby (grain leaves holes), as it looks on the paper or photo.
  const sample = (x: number, y: number) => {
    const both = offscreen(9, 9)
    const [left, top] = [Math.max(0, x * RES - 4), Math.max(0, y * RES - 4)]
    for (const layer of [backLayer?.bitmap, bitmap]) if (layer) both.drawImage(layer.canvas, left, top, 9, 9, 0, 0, 9, 9)
    const { data } = both.getImageData(0, 0, 9, 9)
    let best = 0
    for (let i = 4; i < data.length; i += 4) if (data[i + 3] > data[best + 3]) best = i
    const a = data[best + 3] / 255
    const under = [255, 255, 255]
    if (photo) {
      const dot = offscreen(1, 1)
      const k = photo.width / PAGE_W
      dot.drawImage(photo, x * k, y * k, 1, 1, 0, 0, 1, 1)
      under.splice(0, 3, ...dot.getImageData(0, 0, 1, 1).data.slice(0, 3))
    }
    const hex = (i: number) => Math.round(data[best + i] * a + under[i] * (1 - a)).toString(16).padStart(2, '0')
    return `#${hex(0)}${hex(1)}${hex(2)}`
  }

  // Resting the finger at the end of a line or circle tidies it.
  let still = { x: 0, y: 0, timer: 0 }
  let snapped = false
  const hold = (x: number, y: number) => {
    if (!options.current.snap || Math.hypot(x - still.x, y - still.y) * view.scale < 6) return
    clearTimeout(still.timer)
    still = {
      x,
      y,
      timer: window.setTimeout(() => {
        if (!active || ['eraser', 'sticker', 'fill', 'gradient', 'smudge'].includes(active.stroke.tool)) return
        const tidy = snapShape(active.stroke.points)
        if (!tidy) return
        active.stroke.points = tidy
        active.stroke.smoothing = 0
        snapped = true
        sent.points = 0 // send the new shape whole
        share([x, y])
        schedule()
      }, 550),
    }
  }

  const discard = () => {
    clearTimeout(still.timer)
    clearTimeout(press)
    clearTimeout(guessTimer)
    guess = []
    locks.clear()
    if (active) room?.live({ cancel: true })
    picking = null
    active = null
    if (smearing) {
      smearing = null
      scheduleView()
    }
    clear(liveCtx)
  }

  // A pen in use (or just lifted) means a touching hand is resting, not painting.
  let penDown = false
  let penAt = -Infinity
  const penNear = () => penDown || performance.now() - penAt < 1500

  // A quick still tap with two fingers undoes, with three redoes.
  let tap = { at: 0, fingers: 0, moved: false, from: new Map<number, { x: number; y: number }>() }
  let press = 0 // long press: pick up the colour under the finger
  let pressed = { x: 0, y: 0 }
  const longPress = (e: PointerEvent, x: number, y: number) => {
    clearTimeout(press)
    const tool = options.current.tool
    if (e.pointerType === 'mouse' || tool === 'eraser' || tool === 'sticker' || tool === 'eyedropper') return
    pressed = local(e)
    press = window.setTimeout(() => {
      // Bare paper has no colour worth taking.
      if (!photo && ![backLayer?.bitmap, bitmap].some((layer) => layer && layer.getImageData(Math.floor(x * RES), Math.floor(y * RES), 1, 1).data[3] > 0)) return
      discard()
      clear(liveCtx)
      navigator.vibrate?.(10)
      onEyedrop(sample(x, y))
    }, 500)
  }

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    live.setPointerCapture(e.pointerId)
    if (e.pointerType === 'pen') {
      penDown = true
      // Whatever the hand started before the tip landed is taken back.
      if (touches.size) {
        discard()
        touches.clear()
        pinch = null
        tap.fingers = 0
      }
    }
    if (e.pointerType === 'touch') {
      if (penDown) return
      if (e.isPrimary) {
        touches.clear()
        locked = false
      }
      touches.set(e.pointerId, local(e))
      if (e.isPrimary) tap = { at: e.timeStamp, fingers: 0, moved: false, from: new Map() }
      tap.fingers = Math.max(tap.fingers, touches.size)
      tap.from.set(e.pointerId, local(e))
      if (touches.size === 2) {
        if (active && e.timeStamp - active.stroke.points[0][3] > 300) return
        discard()
        locked = true
        pinch = pinchState()
      }
      if (locked || touches.size > 1 || penNear()) return
    } else {
      pinch = null
      if (active && !(e.pointerType === 'pen' && active.pointerType === 'touch')) return
    }

    if (options.current.locked) return
    const point = toPoint(e)
    const [x, y] = [Math.floor(point[0]), Math.floor(point[1])]
    if (!regions || x < 0 || y < 0 || x >= PAGE_W || y >= PAGE_H) return
    const { tool, variant, color, color2, shape, angle, size, opacity, smoothing, inside, mirror, back, lock } = options.current
    const fills = tool === 'fill' || tool === 'gradient'
    if (tool === 'eyedropper') {
      picking = { pointerId: e.pointerId, x, y } // picked on lift, so a pinch picks nothing
      return
    }
    const label = regions.labels[y * PAGE_W + x]
    // Mirrored copies land in other shapes, so they are not kept inside one.
    const mirrored = !!mirror && mirror > 1 && !fills && tool !== 'sticker' && tool !== 'smudge'
    if (!label && tool !== 'sticker' && !mirrored && (inside || fills)) return
    active = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      stroke: {
        id: newId(),
        userId: me,
        tool,
        color: tool === 'eraser' ? '#ffffff' : color, // previews as white paper
        size,
        opacity: tool === 'eraser' ? 1 : tool === 'marker' ? opacity * 0.85 : tool === 'watercolor' ? opacity * 0.6 : opacity,
        ...(variant && { variant }),
        ...(back && { back: true }),
        ...(tool === 'gradient' && { color2 }),
        ...((tool === 'sticker' || tool === 'pattern') && { shape }),
        ...(tool === 'sticker' && { angle }),
        smoothing,
        points: [point],
        seed: Math.floor(Math.random() * 2 ** 31),
        hasPressure: e.pointerType === 'pen',
        regionClip: tool !== 'sticker' && !mirrored && (fills || inside) ? label : null,
        ...(mirrored && { mirror: [mirror, PAGE_W / 2, PAGE_H / 2] as [number, number, number] }),
        order: null,
      },
    }
    if (lock && !mirrored && !fills && tool !== 'sticker' && tool !== 'smudge') active.stroke.lock = colorAt(x, y, back)
    if (tool === 'smudge') {
      const copy = offscreen(PAGE_W * RES, PAGE_H * RES)
      copy.drawImage((back ? behind().bitmap : bitmap).canvas, 0, 0)
      smearing = { stroke: active.stroke, copy, done: 0 }
    }
    live.style.mixBlendMode = tool === 'marker' || tool === 'watercolor' ? 'multiply' : 'normal'
    live.style.opacity = String(active.stroke.opacity)
    sent = { at: 0, points: 0 }
    snapped = false
    hold(point[0], point[1])
    share([point[0], point[1]])
    longPress(e, x, y)
    if (!fills) schedule()
  }

  const move = (e: PointerEvent) => {
    if (e.pointerType === 'pen') penAt = performance.now()
    if (touches.has(e.pointerId)) {
      const now = local(e)
      touches.set(e.pointerId, now)
      const from = tap.from.get(e.pointerId)
      if (from && Math.hypot(now.x - from.x, now.y - from.y) > 12) tap.moved = true
    }
    if (e.pointerId === active?.pointerId) {
      const now = local(e)
      if (Math.hypot(now.x - pressed.x, now.y - pressed.y) > 8) clearTimeout(press)
    }
    if (pinch && touches.size >= 2) {
      // Hold the page still until it is clear this is not a tap.
      if (!tap.moved && e.timeStamp - tap.at < 300) {
        pinch = pinchState()
        return
      }
      const next = pinchState()
      lead()
      zoom(next.dist / pinch.dist, pinch, next) // never turns: that is in the More menu
      pinch = next
      return
    }
    if (room && !active) {
      const [x, y] = toPoint(e)
      share([x, y])
    }
    if (e.pointerId !== active?.pointerId || active.stroke.tool === 'fill' || active.stroke.tool === 'gradient') return
    if (active.stroke.tool === 'sticker') {
      active.stroke.points = [toPoint(e)] // the sticker follows the finger until lifted
      return schedule()
    }
    const samples = e.getCoalescedEvents?.() ?? []
    if (snapped) return
    for (const sample of samples.length ? samples : [e]) active.stroke.points.push(toPoint(sample))
    const [x, y] = toPoint(e)
    hold(x, y)
    share([x, y])
    if (active.stroke.tool === 'smudge') smear()
    else {
      guess = ahead(active.stroke.points, (e.getPredictedEvents?.() ?? []).slice(0, 2).map(toPoint))
      // A resting finger has no heading.
      clearTimeout(guessTimer)
      guessTimer = window.setTimeout(() => {
        guess = []
        schedule()
      }, 60)
      schedule()
    }
  }

  const release = (e: PointerEvent) => {
    if (e.pointerType === 'pen') {
      penDown = false
      penAt = performance.now()
    }
    touches.delete(e.pointerId)
    if (touches.size < 2) pinch = null
  }

  // Fill happens on lift, so a pinch never leaves a fill behind.
  const up = (e: PointerEvent) => {
    release(e)
    if (e.pointerType === 'touch' && !touches.size && !tap.moved && tap.fingers > 1 && e.timeStamp - tap.at < 300) {
      if (tap.fingers === 2) undo()
      else if (tap.fingers === 3) redo()
      tap.fingers = 0
    }
    if (e.pointerId === picking?.pointerId) {
      onEyedrop(sample(picking.x, picking.y))
      picking = null
    }
    if (e.pointerId !== active?.pointerId) return
    smearing = null
    commit(active.stroke)
    active = null // finished, not cancelled
    discard()
    renderView()
  }

  const cancel = (e: PointerEvent) => {
    release(e)
    tap.fingers = 0
    if (e.pointerId === active?.pointerId || e.pointerId === picking?.pointerId) discard()
  }

  // Trackpad pinch or Ctrl + wheel zooms; plain scroll pans.
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    if (active) return
    lead()
    if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.01), local(e))
    else setView(view.scale, view.x - e.deltaX, view.y - e.deltaY)
  }

  // iOS Safari can still scroll or show the magnifier without this.
  const block = (e: Event) => e.preventDefault()

  const events = new AbortController()
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
    live.addEventListener(type, fn, { passive: false, signal: events.signal })
  on('pointerdown', down)
  on('pointermove', move)
  on('pointerup', up)
  on('pointercancel', cancel)
  on('touchstart', block)
  on('touchmove', block)
  on('contextmenu', block)
  on('wheel', wheel)

  const observer = new ResizeObserver(resize)
  observer.observe(paint)

  const destroy = () => {
    destroyed = true
      wet.clear()
      clearTimeout(liveTimer)
    room?.detach()
    events.abort()
    observer.disconnect()
    worker.terminate()
    clearTimeout(viewTimer)
    clearTimeout(press)
    clearTimeout(guessTimer)
    cancelAnimationFrame(glide)
    cancelAnimationFrame(frame)
    cancelAnimationFrame(viewFrame)
  }

  // The picture as seen on screen, at full paint resolution.
  const exportPNG = () => {
    const out = offscreen(PAGE_W * RES, PAGE_H * RES)
    out.scale(RES, RES)
    out.fillStyle = '#fff'
    out.fillRect(0, 0, PAGE_W, PAGE_H)
    if (photo) out.drawImage(photo, 0, 0, PAGE_W, PAGE_H)
    compose(out)
    texture(out)
    drawLines(out)
    return new Promise<Blob | null>((resolve) => out.canvas.toBlob(resolve, 'image/png'))
  }

  // Is there anything on the page to call finished?
  const hasPaint = () => !!regions && strokes[strokes.length - 1]?.tool !== 'clear' && (strokes.length > 0 || based || !!seed || !!seedBack)

  /** Everything since the page was last cleared, for the time-lapse. */
  const history = () => {
    const all = [...past, ...strokes]
    const cleared = all.map((s) => s.tool).lastIndexOf('clear')
    const seeded = page.paint || page.paintBack ? { front: page.paint, back: page.paintBack } : undefined
    return { strokes: all.slice(cleared + 1), start: cleared >= 0 ? undefined : room ? seeded : origin }
  }
  const studio = (): Studio => ({
    width: PAGE_W,
    height: PAGE_H,
    res: RES,
    paint: paintStroke,
    clip,
    mask: (label) => ({ canvas: regionMask(label), x: regions!.boxes[label][0], y: regions!.boxes[label][1] }),
    lines: drawLines,
    texture: (ctx, paper) => texture(ctx, paper),
    photo: () => photo,
  })

  return { undo, redo, clear: clearPage, exportPNG, hasPaint, setPaper, destroy, history, studio, follow, straighten, turnPage,
    watch: (painted: () => void, unfollowed: () => void) => {
      onPainted = painted
      onUnfollow = unfollowed
    }, zoomLevel: () => view.scale }
}

export type Engine = ReturnType<typeof createEngine>
