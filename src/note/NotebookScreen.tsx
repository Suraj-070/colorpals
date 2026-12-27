import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { Presence, RoomPanel } from '../room/RoomPanel'
import type { Session, Status } from '../room/session'
import { loadNotebook, saveNotebook } from '../storage/db'
import { ask, toast } from '../ui/feedback'
import { Icon } from '../ui/Icons'
import { boundsOf, boxAt, forgetShapes, indentOf, paintInk, shapeOf, textRows, textWidth, touches, type Ink } from './ink'
import { figure, FIGURES, type Figure } from './shapes'
import { createScratch, GAPS, GRADES, loadPencil, pressureFor, savePencil, type Pencil } from './pencil'
import { familyOf, FONTS, loadFonts } from './fonts'
import { drawJournal, PAGE, pageAt, pageTop, seatOnPage } from './journal'
import { makePdf } from './pdf'
import { drawPaper, lineFor, PAPERS, seatText, type PaperStyle } from './paper'
import { SHAPE_NAMES, type Shape } from '../drawing/shapes'
import { SHAPE_ICONS } from '../ui/ToolExtras'

type Tool = 'pencil' | 'pen' | 'highlighter' | 'text' | 'eraser' | 'shape' | 'doodle' | 'sticker'
const TOOLS = [
  { id: 'pencil', name: 'Pencil', icon: 'pencil' },
  { id: 'pen', name: 'Pen', icon: 'pen' },
  { id: 'highlighter', name: 'Marker', icon: 'marker' },
  { id: 'text', name: 'Text', icon: 'type' },
  { id: 'shape', name: 'Shapes', icon: 'shapes' },
  { id: 'eraser', name: 'Eraser', icon: 'eraser' },
  { id: 'doodle', name: 'Doodle', icon: 'brush' },
  { id: 'sticker', name: 'Sticker', icon: 'sticker' },
] as const
const HEADINGS = [
  { name: 'Title', size: 44, bold: true },
  { name: 'Heading', size: 32, bold: true },
  { name: 'Body', size: 24, bold: false },
  { name: 'Small', size: 18, bold: false },
]
const LISTS = [
  { id: 'bullet', name: 'Bulleted list', label: '•' },
  { id: 'number', name: 'Numbered list', label: '1.' },
  { id: 'check', name: 'Checklist', label: '☑' },
] as const
const ALIGNS = [
  { id: undefined, name: 'Align left', d: 'M4 6h16M4 12h10M4 18h13' },
  { id: 'center', name: 'Centre', d: 'M4 6h16M7 12h10M6 18h12' },
  { id: 'right', name: 'Align right', d: 'M4 6h16M10 12h10M7 18h13' },
] as const
const STYLES = [
  { id: 'bold', name: 'Bold', label: 'B', look: 'font-extrabold' },
  { id: 'italic', name: 'Italic', label: 'I', look: 'italic font-serif' },
  { id: 'underline', name: 'Underline', label: 'U', look: 'underline' },
  { id: 'strike', name: 'Strikethrough', label: 'S', look: 'line-through' },
] as const
const MARKS = ['#ffea00', '#39ff14', '#00e5ff', '#ff6fb5']
type Format = Pick<Ink, 'bold' | 'italic' | 'underline' | 'strike' | 'align' | 'list' | 'mark' | 'checked'>
type Editing = Format & { x: number; y: number; line: number; size: number; color: string; font: string; wrap?: number; old?: Ink }
/** Only the settings that are on, so saved text stays small. */
const formatOf = (f: Format): Format =>
  Object.fromEntries((['bold', 'italic', 'underline', 'strike', 'align', 'list', 'mark', 'checked'] as const).flatMap((k) => (f[k] ? [[k, f[k]]] : [])))
const DOODLES = ['crayon', 'neon', 'glitter', 'pattern'] as const
const BRIGHT = ['#e5484d', '#ff9f1c', '#30a46c', '#2f6fed', '#8e4ec6', '#ff6fb5', '#1c1c1e']
const PAPER = '#fdfcf8'
const DESK = '#e6e0d4' // around the journal pages
const STRIP = { zoom: 2.6, h: 150 } // the close-up writing area
const COLORS = {
  pencil: ['#3a3a42', '#2f6fed', '#c0392b', '#2e7d4f', '#7a46a8'],
  pen: ['#1c1c1e', '#2f6fed', '#e5484d', '#30a46c', '#8e4ec6'],
  text: ['#1c1c1e', '#2f6fed', '#e5484d', '#30a46c', '#8e4ec6'],
  highlighter: ['#ffea00', '#39ff14', '#00e5ff', '#ff6fb5', '#ff9f1c'],
  doodle: BRIGHT,
  shape: ['#1c1c1e', '#2f6fed', '#e5484d', '#30a46c', '#8e4ec6'],
  sticker: BRIGHT,
}
const RANGE = { pencil: [1.5, 12, 0.5], pen: [1, 20, 0.5], highlighter: [8, 48, 1], eraser: [6, 60, 1], text: [14, 60, 2], doodle: [6, 60, 1], shape: [1, 20, 0.5], sticker: [30, 200, 5] }
const SMOOTH = [
  { label: 'Off', passes: 0 },
  { label: 'Medium', passes: 3 },
  { label: 'High', passes: 8 },
]
const NIBS = [
  { label: 'Ball', thinning: 0 },
  { label: 'Normal', thinning: 0.5 },
  { label: 'Fountain', thinning: 0.8 },
]
type Change = { added: Ink[]; removed: Ink[] }

/** One blank sheet that goes on in every direction. */
export function NotebookScreen({ onBack, onShare, room }: { onBack: () => void; onShare?: () => void; room?: Session }) {
  const [status, setStatus] = useState<Status>()
  useEffect(() => room?.watch(setStatus), [room])
  const [panel, setPanel] = useState(false)
  // In a room you can only write while connected and not locked out.
  const locked = !!room && (!status || !!status.gone || (status.locked && !status.host))
  const me = useRef('')
  const others = useRef(new Map<string, { name: string; ink: Ink | null; cursor?: [number, number]; at?: [number, number] }>())
  // You can keep writing while the line is down: it is sent when you are back.
  const hosting = useRef(false)
  hosting.current = !!status?.host
  const keep = useRef<{ own: Ink[]; seen: Set<number> } | null>(null) // the host's notebook on this device
  const keepTimer = useRef(0)
  const sent = useRef({ at: 0, points: 0 })
  const style = useRef<PaperStyle>('blank')
  const leaf = useRef(0) // the journal page that is open
  const [openLeaf, setOpenLeaf] = useState(0)
  const flipping = useRef(false)
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null)
  const [paperStyle, setPaperStyle] = useState<PaperStyle>('blank')
  const paper = useRef<HTMLCanvasElement>(null)
  const top = useRef<HTMLCanvasElement>(null)
  const inks = useRef<Ink[]>([])
  const done = useRef<Change[]>([])
  const undone = useRef<Change[]>([])
  const view = useRef({ x: 0, y: 0, scale: 1 }) // screen = paper * scale + (x, y)
  const drawing = useRef<{ id: number; ink: Ink | null; erased: Ink[]; ahead: Ink['points']; page: number | null; from?: [number, number]; strip?: boolean; last?: { x: number; y: number; t: number; p: number } } | null>(null)
  const moving = useRef<{ old: Ink; now: Ink } | null>(null) // typed text being dragged
  const dragging = useRef<number | null>(null) // a pointer pulling the journal from the desk
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const frame = useRef(0)
  const liveFrame = useRef(0)
  const loaded = useRef(false)
  const [ready, setReady] = useState(false)
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState({ pencil: COLORS.pencil[0], pen: COLORS.pen[0], highlighter: COLORS.highlighter[0], text: COLORS.text[0], doodle: BRIGHT[0], shape: COLORS.pen[0], sticker: BRIGHT[1] })
  const [size, setSize] = useState({ pencil: 4, pen: 4, highlighter: 22, eraser: 16, text: 24, doodle: 24, shape: 4, sticker: 90 })
  const [kind, setKind] = useState<(typeof DOODLES)[number]>('crayon')
  const [shape, setShape] = useState<Shape>('star')
  const [fig, setFig] = useState<Figure>('line')
  const [format, setFormat] = useState<Format>({})
  const [menu, setMenu] = useState(false)
  const [pencil, setPencil] = useState(loadPencil)
  const setLead = (change: Partial<Pencil>) => {
    const next = { ...pencil, ...change }
    setPencil(next)
    savePencil(next)
  }
  const scratch = useRef<ReturnType<typeof createScratch>>(null)
  scratch.current ??= createScratch()
  const lead = useRef<HTMLDivElement>(null) // the pencil drawn under your finger
  // The close-up: which part of the paper it shows.
  const [zoomed, setZoomed] = useState(false)
  const [win, setWin] = useState({ x: 40, y: 80, left: 40 })
  const winNow = useRef(win)
  winNow.current = win
  const stripOn = zoomed && tool === 'pencil'
  const stripNow = useRef(stripOn)
  stripNow.current = stripOn
  const strip = useRef<HTMLCanvasElement>(null)
  const advance = useRef(0)
  const stripWidth = () => (strip.current?.clientWidth ?? 390) / STRIP.zoom
  const [font, setFont] = useState(() => {
    try {
      return localStorage.getItem('colorpals.font') ?? 'caveat'
    } catch {
      return 'caveat'
    }
  })
  const [fontList, setFontList] = useState(false)
  const [smooth, setSmooth] = useState(() => {
    try {
      return Number(localStorage.getItem('colorpals.smooth') ?? 1) % SMOOTH.length || 0
    } catch {
      return 1
    }
  })
  const nextSmooth = () => {
    const next = (smooth + 1) % SMOOTH.length
    setSmooth(next)
    try {
      localStorage.setItem('colorpals.smooth', String(next))
    } catch {
      // private mode: keep it for this visit only
    }
  }
  const [nib, setNib] = useState(() => {
    try {
      return Number(localStorage.getItem('colorpals.nib') ?? 1) % NIBS.length || 0
    } catch {
      return 1
    }
  })
  const nextNib = () => {
    const next = (nib + 1) % NIBS.length
    setNib(next)
    try {
      localStorage.setItem('colorpals.nib', String(next))
    } catch {
      // private mode: keep it for this visit only
    }
  }
  // The box being typed in, if any.
  const [edit, setEdit] = useState<Editing>()
  const editNow = useRef<Editing | undefined>(undefined)
  editNow.current = edit
  const box = useRef<HTMLTextAreaElement>(null)
  const editing = useRef<Ink | undefined>(undefined)
  const tap = useRef<{ id: number; x: number; y: number; dragged: boolean; text?: Ink } | null>(null)
  const [history, setHistory] = useState({ undo: false, redo: false })
  // Once a stylus is used, fingers only move the paper.
  const [fingerDraws, setFingerDraws] = useState(() => {
    try {
      return localStorage.getItem('colorpals.fingerDraws') !== 'no'
    } catch {
      return true
    }
  })
  const chooseFinger = (on: boolean) => {
    setFingerDraws(on)
    try {
      localStorage.setItem('colorpals.fingerDraws', on ? 'yes' : 'no')
    } catch {
      // private mode: keep it for this visit only
    }
  }

  const context = (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')!
    const dpr = window.devicePixelRatio || 1
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const { x, y, scale } = view.current
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * x, dpr * y)
    return ctx
  }

  // Each paper keeps its own writing.
  const onPaper = (ink: Ink) => ink.paper === style.current
  const visible = () => inks.current.filter(onPaper)
  const leafOf = (ink: Ink) => Math.max(0, Math.floor(ink.points[0][1] / (PAGE.h + PAGE.gap)))
  const onLeaf = (ink: Ink) => style.current !== 'journal' || leafOf(ink) === leaf.current
  // One blank page is always waiting after the last one written on.
  const lastPage = () => visible().reduce((n, ink) => Math.max(n, leafOf(ink)), -1)
  const pageCount = () => lastPage() + 2
  const fitPage = () => {
    const { clientWidth: w, clientHeight: h } = paper.current ?? { clientWidth: PAGE.w, clientHeight: PAGE.h }
    return Math.min(1.4, (w - 24) / PAGE.w, (h - 72) / PAGE.h) // room for the page buttons
  }
  const setLeaf = (n: number) => {
    leaf.current = n
    setOpenLeaf(n)
  }
  // One journal page at a time: centred, and never dragged away.
  const hold = (v: typeof view.current) => {
    const canvas = paper.current
    if (style.current !== 'journal' || !canvas) return v
    const { clientWidth: w, clientHeight: h } = canvas
    const width = PAGE.w * v.scale
    const height = PAGE.h * v.scale
    const top = pageTop(leaf.current) * v.scale
    const room = h - 56 // above the page buttons
    return {
      scale: v.scale,
      x: width + 24 <= w ? (w - width) / 2 : Math.min(12, Math.max(w - width - 12, v.x)),
      y: height + 16 <= room ? (room - height) / 2 - top : Math.min(8 - top, Math.max(room - height - 8 - top, v.y)),
    }
  }

  // Only what is on screen is drawn, so a long sheet stays quick.
  const render = () => {
    frame.current = 0
    const canvas = paper.current
    if (!canvas) return
    const ctx = context(canvas)
    const { x, y, scale } = view.current
    const left = -x / scale
    const up = -y / scale
    const right = left + canvas.clientWidth / scale
    const down = up + canvas.clientHeight / scale
    if (style.current === 'journal') drawJournal(ctx, pageCount(), pageTop(leaf.current), pageTop(leaf.current) + PAGE.h)
    else drawPaper(ctx, style.current, left, up, right, down)
    for (const ink of inks.current) {
      if (!onPaper(ink) || !onLeaf(ink)) continue
      if (ink.id === editing.current?.id || ink.id === moving.current?.old.id) continue // shown by the typing box, or being dragged
      const { box } = shapeOf(ink)
      if (box.x1 > left && box.x0 < right && box.y1 > up && box.y0 < down) paintInk(ctx, ink)
    }
    renderLive()
  }
  const redraw = () => {
    frame.current ||= requestAnimationFrame(render)
  }
  const renderLive = () => {
    liveFrame.current = 0
    if (!top.current) return
    const ctx = context(top.current)
    const active = drawing.current
    // The predicted tip is shown only; it is never saved or sent.
    if (active?.ink) paintInk(ctx, { ...active.ink, points: [...active.ink.points, ...active.ahead] }, true)
    if (moving.current) paintInk(ctx, moving.current.now)
    const typed = editNow.current
    if (typed && box.current && (typed.list || typed.mark))
      paintInk(ctx, { id: 0, tool: 'text', pen: false, ...typed, text: box.current.value, typing: true, points: [[typed.x, typed.y, 0]] })
    const { scale } = view.current
    let gliding = false
    for (const them of others.current.values()) {
      const { name, ink: theirs, cursor } = them
      if (theirs) paintInk(ctx, theirs, true)
      if (!cursor) continue
      // Cursors glide to where they were last seen instead of jumping.
      const [x, y] = them.at ?? cursor
      const at: [number, number] = [x + (cursor[0] - x) * 0.35, y + (cursor[1] - y) * 0.35]
      them.at = at
      gliding ||= Math.hypot(cursor[0] - at[0], cursor[1] - at[1]) * scale > 0.5
      ctx.fillStyle = '#5646e5'
      ctx.beginPath()
      ctx.arc(at[0], at[1], 4 / scale, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = `600 ${12 / scale}px system-ui, sans-serif`
      ctx.fillText(name, at[0] + 8 / scale, at[1] - 6 / scale)
    }
    if (gliding) redrawLive()
    if (stripNow.current) {
      ctx.strokeStyle = '#5646e5'
      ctx.lineWidth = 1.5 / scale
      ctx.setLineDash([5 / scale, 4 / scale])
      ctx.strokeRect(winNow.current.x, winNow.current.y, stripWidth(), STRIP.h / STRIP.zoom)
      ctx.setLineDash([])
      renderStrip()
    }
  }
  const renderStrip = () => {
    const canvas = strip.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(canvas.clientWidth * dpr) || canvas.height !== Math.round(canvas.clientHeight * dpr)) {
      canvas.width = Math.round(canvas.clientWidth * dpr)
      canvas.height = Math.round(canvas.clientHeight * dpr)
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const { x, y } = winNow.current
    const k = STRIP.zoom
    ctx.setTransform(dpr * k, 0, 0, dpr * k, -x * k * dpr, -y * k * dpr)
    const right = x + canvas.clientWidth / k
    const bottom = y + STRIP.h / k
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, right - x, bottom - y)
    ctx.clip()
    if (style.current === 'journal') drawJournal(ctx, pageCount(), y, bottom)
    else drawPaper(ctx, style.current, x, y, right, bottom)
    for (const ink of inks.current) {
      if (!onPaper(ink) || !onLeaf(ink)) continue
      const { box } = shapeOf(ink)
      if (box.x1 > x && box.x0 < right && box.y1 > y && box.y0 < bottom) paintInk(ctx, ink)
    }
    const active = drawing.current
    if (active?.ink) paintInk(ctx, active.ink, true)
    ctx.restore()
  }
  /** Adds one finished line on top, without repainting everything under it. */
  const stamp = (ink: Ink) => {
    const canvas = paper.current
    if (!canvas || frame.current) return redraw()
    const ctx = canvas.getContext('2d')!
    const dpr = window.devicePixelRatio || 1
    const { x, y, scale } = view.current
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * x, dpr * y)
    paintInk(ctx, ink)
  }

  const redrawLive = () => {
    liveFrame.current ||= requestAnimationFrame(renderLive)
  }

  const openJournal = () => {
    setLeaf(Math.max(0, lastPage()))
    view.current = hold({ scale: fitPage(), x: 0, y: 0 })
  }
  const showPaper = (next: PaperStyle) => {
    if (next === style.current) return
    box.current?.blur() // typing belongs to the paper it started on
    style.current = next
    setPaperStyle(next)
    // Undo must never change a paper you cannot see.
    done.current = []
    undone.current = []
    setHistory({ undo: false, redo: false })
    if (next === 'journal') openJournal()
    else view.current = { x: 0, y: 0, scale: 1 }
    redraw()
  }
  const choosePaper = (next: PaperStyle) => {
    showPaper(next)
    if (room) room.setPaper(next)
    else save()
  }

  const save = () => {
    if (!loaded.current) return // never write over a notebook that has not been read yet
    setHistory({ undo: done.current.length > 0, redo: undone.current.length > 0 })
    if (room) return keepCopy() // the server holds shared notebooks
    saveNotebook({ inks: inks.current, view: view.current, paper: style.current }).catch(() => toast('Could not save. Storage may be full.'))
  }

  /** The host's own notebook follows the shared one. Nothing that was never shared is touched. */
  const saveCopy = () => {
    clearTimeout(keepTimer.current)
    keepTimer.current = 0
    const mine = keep.current
    if (!mine || !hosting.current) return
    const shared = inks.current.map(({ order: _o, userId: _u, ...ink }) => ink)
    saveNotebook({ inks: [...mine.own.filter((ink) => !mine.seen.has(ink.id)), ...shared], view: view.current, paper: style.current }).catch(() => toast('Could not save. Storage may be full.'))
  }
  const keepCopy = () => {
    for (const ink of inks.current) keep.current?.seen.add(ink.id)
    keepTimer.current ||= window.setTimeout(saveCopy, 600)
  }
  /** A guest (or anyone) can take the shared writing home without losing their own. */
  const takeCopy = async () => {
    try {
      const saved = await loadNotebook()
      const have = new Set(saved?.inks.map((ink) => ink.id))
      const added = inks.current.filter((ink) => !have.has(ink.id)).map(({ order: _o, userId: _u, ...ink }) => ink)
      await saveNotebook({ inks: [...(saved?.inks ?? []), ...added], view: saved?.view ?? view.current, paper: saved?.paper ?? style.current })
      toast(added.length ? 'Copied into your notebook' : 'Your notebook already has all of this')
    } catch {
      toast('Could not save. Storage may be full.')
    }
  }

  const apply = ({ added, removed }: Change) => {
    const gone = new Set([...removed, ...added].map((ink) => ink.id))
    inks.current = [...inks.current.filter((ink) => !gone.has(ink.id)), ...added]
    sort()
  }
  // Solo: by time written. Shared: in the server's order, unsent lines on top.
  const sort = () => inks.current.sort((a, b) => (room ? (a.order ?? Infinity) - (b.order ?? Infinity) : a.id - b.id))
  const publish = ({ added, removed }: Change) => {
    if (!room) return
    removed.forEach((ink) => room.removeInk(ink.id))
    added.forEach((ink) => {
      delete ink.order
      room.addInk(ink)
    })
  }
  const undo = () => {
    if (locked) return
    const change = done.current.pop()
    if (!change) return
    const back = { added: change.removed, removed: change.added }
    apply(back)
    publish(back)
    undone.current.push(change)
    redraw()
    save()
  }
  const redo = () => {
    if (locked) return
    const change = undone.current.pop()
    if (!change) return
    apply(change)
    publish(change)
    done.current.push(change)
    redraw()
    save()
  }
  const record = (change: Change) => {
    publish(change)
    done.current.push(change)
    if (done.current.length > 200) done.current.shift()
    undone.current = []
    save()
  }

  const chooseFont = (id: string) => {
    setFont(id)
    setFontList(false)
    try {
      localStorage.setItem('colorpals.font', id)
    } catch {
      // private mode: keep it for this visit only
    }
  }

  useEffect(() => {
    let stale = false
    loadFonts().then(() => {
      if (stale) return
      forgetShapes()
      redraw()
    })
    const resize = () => {
      if (!paper.current || !top.current) return
      const dpr = window.devicePixelRatio || 1
      for (const canvas of [paper.current!, top.current!]) {
        canvas.width = Math.round(canvas.clientWidth * dpr)
        canvas.height = Math.round(canvas.clientHeight * dpr)
      }
      if (style.current === 'journal') view.current = hold({ scale: fitPage(), x: 0, y: 0 })
      render()
    }
    const observer = new ResizeObserver(resize)
    // Read once, before the room's own copy starts changing it.
    if (room) loadNotebook().then((saved) => (keep.current = { own: saved?.inks ?? [], seen: new Set(inks.current.map((ink) => ink.id)) })).catch(() => {})
    observer.observe(paper.current!)
    if (room) {
      let joinedBefore = false
      room.attachNotes({
        reset: (list, userId, shared) => {
          me.current = userId
          style.current = shared ?? 'blank'
          inks.current = list.map((ink) => ({ ...ink, paper: ink.paper ?? style.current }))
          others.current.clear()
          setPaperStyle(style.current)
          loaded.current = true
          setReady(true)
          keepCopy()
          if (!joinedBefore && style.current === 'journal') openJournal()
          else if (!joinedBefore && visible().length) findWriting()
          joinedBefore = true
          render()
        },
        add: (ink) => {
          const them = others.current.get(ink.userId!)
          if (them?.ink?.id === ink.id) them.ink = null
          const mine = inks.current.find((i) => i.id === ink.id)
          if (mine) Object.assign(mine, { order: ink.order, userId: ink.userId })
          else inks.current.push({ ...ink, paper: ink.paper ?? style.current })
          sort()
          keepCopy()
          redraw()
        },
        remove: (id) => {
          keep.current?.seen.add(id)
          inks.current = inks.current.filter((ink) => ink.id !== id)
          keepCopy()
          redraw()
        },
        paper: showPaper,
        live: ({ userId, name, stroke, from, points, cursor, cancel }) => {
          const them = others.current.get(userId) ?? { name, ink: null }
          others.current.set(userId, them)
          if (cursor) them.cursor = cursor
          if (stroke?.tool === 'text' && points?.length) them.ink = { ...stroke, points } // typing, as it happens
          else if (cancel) them.ink = null
          else if (stroke && points?.length) {
            if (from === 0) them.ink = { ...stroke, points: [...points] }
            else if (them.ink?.id === stroke.id && them.ink.points.length === from) them.ink.points.push(...points)
          }
          renderLive()
        },
        left: (userId) => {
          others.current.delete(userId)
          renderLive()
        },
      })
    } else
      loadNotebook()
        .then((saved) => {
          if (stale) return
          if (saved) {
            style.current = saved.paper ?? 'blank'
            // Older notes did not record their paper: they stay on the one in use.
            inks.current = saved.inks.map((ink) => ({ ...ink, paper: ink.paper ?? style.current }))
            view.current = saved.view
            setPaperStyle(style.current)
            if (style.current === 'journal') openJournal()
            render()
          }
          loaded.current = true
          setReady(true)
        })
        .catch(() => toast('Could not open your notebook. Go back and try again.'))

    // iPad Safari would otherwise scroll, select or start Scribble under the Pencil.
    const events = new AbortController()
    const block = (e: Event) => e.preventDefault()
    for (const type of ['touchstart', 'touchmove', 'contextmenu'])
      top.current!.addEventListener(type, block, { passive: false, signal: events.signal })
    top.current!.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.01), local(e))
        else move(-e.deltaX, -e.deltaY)
      },
      { passive: false, signal: events.signal },
    )
    return () => {
      stale = true
      if (keepTimer.current) saveCopy()
      room?.detach()
      observer.disconnect()
      events.abort()
      cancelAnimationFrame(frame.current)
      cancelAnimationFrame(liveFrame.current)
      liveFrame.current = 0
      frame.current = 0
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return // the box has its own undo
      if (style.current === 'journal' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !document.querySelector('[aria-modal]')) return turn(e.key === 'ArrowRight' ? 1 : -1)
      const key = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || (key !== 'z' && key !== 'y') || document.querySelector('[aria-modal]')) return
      e.preventDefault()
      if (key === 'y' || e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Remember where you were on the sheet.
  const viewTimer = useRef(0)
  const rememberView = () => {
    clearTimeout(viewTimer.current)
    viewTimer.current = window.setTimeout(save, 400)
  }

  const local = (e: { clientX: number; clientY: number }) => {
    const rect = top.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  const move = (dx: number, dy: number) => {
    box.current?.blur()
    view.current = hold({ ...view.current, x: view.current.x + dx, y: view.current.y + dy })
    redraw()
    rememberView()
  }
  const zoom = (factor: number, at: { x: number; y: number }) => {
    box.current?.blur()
    const { x, y, scale } = view.current
    const next = Math.min(6, Math.max(0.2, scale * factor))
    const k = next / scale
    view.current = hold({ scale: next, x: at.x - (at.x - x) * k, y: at.y - (at.y - y) * k })
    redraw()
    rememberView()
  }

  const point = (e: { clientX: number; clientY: number; pressure: number }): Ink['points'][number] => {
    const p = local(e)
    const { x, y, scale } = view.current
    return [(p.x - x) / scale, (p.y - y) / scale, e.pressure || 0.5]
  }

  // With the pencil, a fingertip writes a little above and beside itself, so it hides nothing.
  const offsetFor = (e: { pointerType: string }) =>
    tool === 'pencil' && e.pointerType === 'touch' ? { x: pencil.left ? 18 : -18, y: -GAPS[pencil.gap] } : { x: 0, y: 0 }
  const aim = (e: { clientX: number; clientY: number; pressure: number }, by: { x: number; y: number }) => ({ clientX: e.clientX + by.x, clientY: e.clientY + by.y, pressure: e.pressure })
  const showLead = (at: { clientX: number; clientY: number } | null) => {
    const el = lead.current
    if (!el) return
    if (!at) return void (el.style.opacity = '0.35')
    el.style.opacity = '1'
    el.style.transform = `translate(${at.clientX}px, ${at.clientY}px)`
  }
  /** How hard the finger seems to press: a real stylus tells us, a finger is judged by its speed. */
  const press = (e: { clientX: number; clientY: number; pressure: number; pointerType: string; timeStamp: number }) => {
    const active = drawing.current!
    const last = active.last!
    const distance = Math.hypot(e.clientX - last.x, e.clientY - last.y)
    const speed = distance / Math.max(8, e.timeStamp - last.t)
    const p = e.pointerType === 'pen' && e.pressure ? e.pressure : pressureFor(speed, last.p)
    active.last = { x: e.clientX, y: e.clientY, t: e.timeStamp, p }
    if (distance && pencil.sound) scratch.current!.move(speed)
    return p
  }
  const startLead = (e: PointerEvent) => {
    drawing.current!.last = { x: e.clientX, y: e.clientY, t: e.timeStamp, p: 0.7 }
    drawing.current!.ink!.points[0][2] = 0.7
    if (pencil.sound) scratch.current!.start()
    navigator.vibrate?.(6) // a small tick where the phone allows it
  }

  // The close-up writes straight onto the paper it shows.
  const stripPoint = (e: { clientX: number; clientY: number }): Ink['points'][number] => {
    const rect = strip.current!.getBoundingClientRect()
    const { x, y } = winNow.current
    return [x + (e.clientX - rect.left) / STRIP.zoom, y + Math.min(STRIP.h, Math.max(0, e.clientY - rect.top)) / STRIP.zoom, 0.7]
  }
  const stripDown = (e: PointerEvent) => {
    if (!ready || locked || e.button !== 0 || drawing.current) return
    e.preventDefault()
    clearTimeout(advance.current)
    strip.current!.setPointerCapture(e.pointerId)
    const at = aim(e.nativeEvent, offsetFor(e))
    const p = stripPoint(at)
    drawing.current = {
      id: e.pointerId, erased: [], ahead: [], strip: true,
      page: style.current === 'journal' ? leaf.current : null,
      ink: { id: newId(), paper: style.current, tool: 'pencil', color: color.pencil, size: size.pencil * 0.6, dark: GRADES[pencil.grade], pen: false, smooth: SMOOTH[smooth].passes, points: [p] },
    }
    sent.current = { at: 0, points: 0 }
    startLead(e)
    showLead(at)
    redrawLive()
  }
  const stripMove = (e: PointerEvent) => {
    const active = drawing.current
    if (active?.id !== e.pointerId || !active.strip || !active.ink) return
    const by = offsetFor(e)
    const samples = e.nativeEvent.getCoalescedEvents?.() ?? []
    for (const sample of samples.length ? samples : [e.nativeEvent]) {
      const p = stripPoint(aim(sample, by))
      const [x, y] = active.ink.points[active.ink.points.length - 1]
      if (Math.hypot(p[0] - x, p[1] - y) * STRIP.zoom >= 0.7) active.ink.points.push([p[0], p[1], press(sample)])
    }
    showLead(aim(e, by))
    const [px, py] = stripPoint(aim(e, by))
    share([px, py])
    redrawLive()
  }
  /** Moves the close-up along, and down a line at the right edge. */
  const step = (direction: 'on' | 'back' | 'line') => {
    clearTimeout(advance.current)
    const width = stripWidth()
    const view_ = view.current
    const edge = style.current === 'journal' ? PAGE.w - 20 : ((paper.current?.clientWidth ?? 390) - view_.x) / view_.scale
    const at = winNow.current
    let next = { ...at, x: at.x + (direction === 'back' ? -0.6 : 0.6) * width }
    if (direction === 'line' || (direction === 'on' && next.x + width * 0.5 > edge)) next = { ...at, x: at.left, y: at.y + 36 }
    setWin(next)
    // Keep the dashed window in sight on the page above.
    const low = (next.y + STRIP.h / STRIP.zoom) * view_.scale + view_.y - (paper.current?.clientHeight ?? 0)
    if (low > 0) move(0, -low - 8)
  }
  const stripUp = (e: PointerEvent) => {
    const active = drawing.current
    if (active?.id !== e.pointerId || !active.strip) return
    const last = active.ink!.points[active.ink!.points.length - 1]
    up(e)
    // Wait for a pause, so the window never slides in the middle of a word.
    if (last[0] > winNow.current.x + stripWidth() * 0.72) advance.current = window.setTimeout(() => step('on'), 800)
  }
  /** Touching the page while the close-up is open moves the window there. */
  const placeWindow = (e: { clientX: number; clientY: number }) => {
    const [x, y] = point({ ...e, pressure: 0 })
    const left = Math.max(0, x - stripWidth() * 0.2)
    setWin({ x: left, y: y - STRIP.h / STRIP.zoom / 2, left })
  }
  useEffect(() => {
    if (stripOn) redrawLive()
    else redraw()
  }, [stripOn, win]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    clearTimeout(advance.current)
    scratch.current?.close()
  }, [])

  const mine = (ink: Ink) => onPaper(ink) && onLeaf(ink) && (!room || !ink.userId || ink.userId === me.current)

  const erase = (x: number, y: number) => {
    const radius = size.eraser / 2 / view.current.scale
    const hit = inks.current.filter((ink) => mine(ink) && touches(ink, x, y, radius))
    if (!hit.length) return
    drawing.current!.erased.push(...hit)
    apply({ added: [], removed: hit })
    redraw() // others hear of it when the eraser lifts
  }

  const textAt = (at: { clientX: number; clientY: number }) => {
    const [px, py] = point({ ...at, pressure: 0 })
    const find = (y: number) => [...inks.current].reverse().find((ink) => ink.tool === 'text' && mine(ink) && touches(ink, px, y, 4))
    // Above the first line a tap moves down onto it, so look for writing there too.
    return find(py) ?? (style.current === 'journal' && pageAt(px, py) !== null ? find(seatOnPage(px, py, size.text).y - size.text * 0.3) : undefined)
  }
  const openText = (at: { clientX: number; clientY: number }, old = textAt(at)) => {
    const [px, py] = point({ ...at, pressure: 0 })
    const journal = style.current === 'journal'
    if (!old && journal && pageAt(px, py) !== leaf.current) return
    // Tapping a check box ticks it.
    const tick = old ? boxAt(old, px, py) : null
    if (old && tick !== null) {
      const checked = old.checked?.includes(tick) ? old.checked.filter((n) => n !== tick) : [...(old.checked ?? []), tick]
      return replace(old, { ...old, id: newId(), checked })
    }
    editing.current = old
    let next: Editing
    if (old) next = { ...formatOf(old), x: old.points[0][0], y: old.points[0][1], line: old.line!, size: old.size, color: old.color, font: old.font ?? 'plain', wrap: old.wrap, old }
    else {
      const seat = journal ? seatOnPage(px, py, size.text) : seatText(style.current, px, py, size.text)
      // Long lines wrap at the edge of the screen instead of running off it.
      const room = ((paper.current?.clientWidth ?? 600) - 16 - (seat.x * view.current.scale + view.current.x)) / view.current.scale
      next = { ...formatOf({ ...format, checked: undefined }), size: size.text, wrap: Math.round(Math.min(1200, Math.max(size.text * 8, room))), ...seat, color: color.text, font }
    }
    // Show and focus the box right away: iPad only opens the keyboard during a tap.
    flushSync(() => setEdit(next))
    box.current?.focus()
    fit()
    redraw()
  }
  // The box grows with what is typed.
  const fit = () => {
    const el = box.current
    const now = editNow.current
    if (!el || !now) return
    const scaled = parseFloat(el.style.fontSize)
    const indent = indentOf(now)
    if (!now.wrap) el.style.width = `${textWidth(el.value || 'Type here', scaled, now) + scaled}px`
    el.rows = textRows(el.value, now.size, now.wrap && now.wrap - indent, now).length
    redrawLive()
  }
  useEffect(() => fit(), [edit]) // eslint-disable-line react-hooks/exhaustive-deps

  const newId = () => Date.now() + Math.random()
  /** Swap one piece of writing for another, as a single step to undo. */
  const replace = (old: Ink, next: Ink) => {
    delete next.order
    delete next.userId
    if (room) next.userId = me.current
    const change = { added: [next], removed: [old] }
    apply(change)
    record(change)
    redraw()
  }

  // Friends see the words appear while they are typed.
  const typingSent = useRef(0)
  const shareTyping = () => {
    const now = editNow.current
    if (!room || locked || !now || !box.current || performance.now() - typingSent.current < 150) return
    typingSent.current = performance.now()
    const { x, y, old, ...rest } = now
    room.liveInk({ stroke: { ...rest, id: old?.id ?? 0, paper: style.current, tool: 'text', pen: false, text: box.current.value.slice(0, 2000) }, from: 0, points: [[x, y, 0]] })
  }

  const finishText = () => {
    if (!edit || !box.current) return
    const text = box.current.value.trimEnd().slice(0, 2000)
    const { old, x, y, line, size, color, wrap, font } = edit
    editing.current = undefined
    editNow.current = undefined
    setEdit(undefined)
    room?.liveInk({ cancel: true })
    const look = (ink: Partial<Ink>) => JSON.stringify([ink.text ?? '', ink.size, ink.color, ink.font ?? 'plain', formatOf(ink)])
    const next: Ink = { id: newId(), paper: style.current, tool: 'text', text, line, size, wrap, font, color, pen: false, points: [[x, y, 0]], ...formatOf(edit) }
    if (!locked && (old ? look(old) !== look(next) : !!text.trim())) {
      const change = { added: text.trim() ? [next] : [], removed: old ? [old] : [] }
      apply(change)
      record(change)
    }
    redraw()
  }

  /** Changes the look of the text being typed, and of what is typed next. */
  const restyle = (change: Partial<Editing>) => {
    const { size: nextSize, color: nextColor, font: nextFont, line: _line, ...look } = change
    if (nextSize) setSize((all) => ({ ...all, text: nextSize }))
    if (nextColor) setColor((all) => ({ ...all, text: nextColor }))
    if (nextFont) chooseFont(nextFont)
    setFormat((now) => ({ ...now, ...look }))
    if (edit) setEdit({ ...edit, ...change, ...(nextSize && { line: lineFor(style.current, nextSize) }) })
  }
  const deleteText = () => {
    if (!box.current) return
    box.current.value = ''
    box.current.blur()
  }
  const copyText = async () => {
    setMenu(false)
    const words = visible()
      .filter((ink) => ink.tool === 'text' && onLeaf(ink))
      .sort((a, b) => a.points[0][1] - b.points[0][1] || a.points[0][0] - b.points[0][0])
      .map((ink) => ink.text)
      .join('\n')
    if (!words) return toast('No typed text here yet')
    try {
      await navigator.clipboard.writeText(words)
      toast('Text copied')
    } catch {
      toast('This browser would not let the app copy.')
    }
  }

  const down = (e: PointerEvent) => {
    if (!ready || e.button !== 0 || flipping.current) return
    // A sideways flick beside the page, or with a finger that only moves, turns the page.
    swipe.current = null
    if (style.current === 'journal' && view.current.scale <= fitPage() * 1.05) {
      const p = point(e.nativeEvent)
      if (pageAt(p[0], p[1]) !== leaf.current || (e.pointerType === 'touch' && !fingerDraws)) swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    }
    const blocked = locked && e.pointerType !== 'touch'
    if (blocked) return
    e.preventDefault()
    if (edit) return box.current?.blur() // a tap outside finishes the text
    top.current!.setPointerCapture(e.pointerId)
    if (stripOn && e.isPrimary) {
      placeWindow(e)
      fingers.current.set(e.pointerId, local(e))
      dragging.current = null
      return
    }
    if (e.pointerType === 'pen' && fingerDraws) chooseFinger(false)
    if (tool === 'text') {
      if (e.pointerType !== 'touch') fingers.current.clear()
      fingers.current.set(e.pointerId, local(e))
      tap.current = fingers.current.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false, text: locked ? undefined : textAt(e) } : null
      return
    }
    if (e.pointerType === 'touch') {
      if (drawing.current && !fingers.current.has(drawing.current.id)) return // palm while the pen writes
      fingers.current.set(e.pointerId, local(e))
      if (fingers.current.size > 1) {
        // Two fingers move the paper; drop the line the first one started.
        if (drawing.current?.erased.length) record({ added: [], removed: drawing.current.erased })
        drawing.current = null
        room?.liveInk({ cancel: true })
        renderLive()
        return
      }
      if ((!fingerDraws && tool !== 'pencil') || locked) return
    } else {
      fingers.current.clear() // the pen wins over a resting hand
    }
    const at = aim(e.nativeEvent, offsetFor(e))
    const p = point(at)
    const page = style.current === 'journal' ? pageAt(p[0], p[1]) : null
    if (style.current === 'journal' && page !== leaf.current && tool !== 'eraser') {
      // Off the page: pull the journal around instead.
      dragging.current = e.pointerId
      fingers.current.set(e.pointerId, local(e))
      return
    }
    drawing.current = {
      id: e.pointerId,
      erased: [],
      ahead: [],
      page,
      from: [p[0], p[1]],
      ink: tool === 'eraser' ? null : {
        id: Date.now() + Math.random(),
        paper: style.current,
        ...(tool === 'pencil' ? { tool, dark: GRADES[pencil.grade] } : tool === 'shape' ? { tool: 'pen' as const } : tool === 'doodle' ? { tool, kind, ...(kind === 'pattern' && { shape }) } : tool === 'sticker' ? { tool: 'doodle' as const, kind: tool, shape } : { tool }),
        color: color[tool], size: size[tool], points: [p],
        // Shapes keep one even width and sharp corners.
        ...(tool === 'shape' ? { pen: true, smooth: 0, thinning: 0 } : { pen: e.pointerType === 'pen', smooth: SMOOTH[smooth].passes, thinning: NIBS[nib].thinning }),
      },
    }
    sent.current = { at: 0, points: 0 }
    if (tool === 'pencil') {
      startLead(e)
      showLead(at)
    }
    if (tool === 'eraser') erase(p[0], p[1])
    else renderLive()
  }

  // At most 20 messages a second: the new part of my line, and where I am.
  const share = (cursor: [number, number]) => {
    const now = performance.now()
    if (!room || now - sent.current.at < 50) return
    const ink = drawing.current?.ink
    if (!ink) room.liveInk({ cursor })
    else {
      const { points, ...stroke } = ink
      room.liveInk({ cursor, stroke, from: sent.current.points, points: points.slice(sent.current.points) })
      sent.current.points = points.length
    }
    sent.current.at = now
  }

  const moved = (e: PointerEvent) => {
    if (stripNow.current && !drawing.current && fingers.current.size === 1 && fingers.current.has(e.pointerId)) return placeWindow(e)
    const active = drawing.current?.id === e.pointerId ? drawing.current : null
    const before = fingers.current.get(e.pointerId)
    if (before && !active) {
      const after = local(e)
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1]
      fingers.current.set(e.pointerId, after)
      if (other) {
        const was = Math.hypot(before.x - other.x, before.y - other.y) || 1
        const now = Math.hypot(after.x - other.x, after.y - other.y) || 1
        zoom(now / was, { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 })
        move((after.x - before.x) / 2, (after.y - before.y) / 2)
      } else if (tool === 'text') {
        const t = tap.current
        if (t && Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8) t.dragged = true
        if (t?.dragged && t.text) {
          // Drag typed text to put it somewhere else.
          moving.current ??= { old: t.text, now: t.text }
          const [[x, y, pressure]] = moving.current.now.points
          const k = view.current.scale
          moving.current.now = { ...moving.current.now, points: [[x + (after.x - before.x) / k, y + (after.y - before.y) / k, pressure]] }
          redraw()
        } else if (!t || t.dragged) move(after.x - before.x, after.y - before.y)
      } else if (!fingerDraws || dragging.current === e.pointerId) move(after.x - before.x, after.y - before.y)
      return
    }
    const by = offsetFor(e)
    if (room && !locked) {
      const [x, y] = point(aim(e.nativeEvent, by))
      share([x, y])
    }
    if (!active) return
    const native = e.nativeEvent
    const samples = native.getCoalescedEvents?.() ?? []
    for (const sample of samples.length ? samples : [native]) {
      let p = point(aim(sample, by))
      if (active.page !== null && active.ink) {
        const top = pageTop(active.page)
        p = [Math.min(PAGE.w, Math.max(0, p[0])), Math.min(top + PAGE.h, Math.max(top, p[1])), p[2]]
      }
      if (!active.ink) erase(p[0], p[1])
      else if (tool === 'shape') {
        let [x, y] = p
        const [ax, ay] = active.from!
        // A line that is nearly level or upright is made exactly so.
        if (fig === 'line' || fig === 'arrow') {
          if (Math.abs(y - ay) < Math.abs(x - ax) * 0.07) y = ay
          else if (Math.abs(x - ax) < Math.abs(y - ay) * 0.07) x = ax
        }
        active.ink.points = figure(fig, active.from!, [x, y])
        sent.current.points = 0
      } else if (active.ink.kind === 'sticker') {
        active.ink.points = [p] // the sticker follows until lifted
        sent.current.points = 0
      } else {
        // Samples closer than this on screen are only noise.
        const [x, y] = active.ink.points[active.ink.points.length - 1]
        if (Math.hypot(p[0] - x, p[1] - y) * view.current.scale >= 0.7)
          active.ink.points.push(active.ink.tool === 'pencil' ? [p[0], p[1], press(sample)] : p)
      }
    }
    if (tool === 'pencil') showLead(aim(e, by))
    if (active.ink) {
      // Where the browser thinks the Pencil is heading, to hide some of the lag.
      active.ahead = e.pointerType === 'pen' && active.ink.kind !== 'sticker' && tool !== 'shape' ? (native.getPredictedEvents?.() ?? []).slice(0, 2).map(point) : []
      redrawLive()
    }
  }

  const up = (e: PointerEvent) => {
    const flick = swipe.current?.id === e.pointerId ? swipe.current : null
    if (flick) {
      swipe.current = null
      const dx = e.clientX - flick.x
      if (e.type === 'pointerup' && fingers.current.size < 2 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - flick.y) * 1.5) turn(dx < 0 ? 1 : -1)
    }
    fingers.current.delete(e.pointerId)
    if (dragging.current === e.pointerId) dragging.current = null
    const t = tap.current
    if (t?.id === e.pointerId) {
      tap.current = null
      const moved = moving.current
      moving.current = null
      if (moved && !locked) replace(moved.old, { ...moved.now, id: newId() })
      else if (!t.dragged && e.type === 'pointerup' && !locked) openText(e, t.text)
      return
    }
    const active = drawing.current
    if (active?.id !== e.pointerId) return
    drawing.current = null
    scratch.current!.stop()
    showLead(null)
    const ink = active.ink
    // A shape that was only tapped is nothing.
    const tiny = ink && tool === 'shape' && ink.points.every((p) => Math.hypot(p[0] - active.from![0], p[1] - active.from![1]) < 4)
    if (ink && !tiny) {
      apply({ added: [ink], removed: [] })
      record({ added: [ink], removed: [] })
      stamp(ink) // paint first, then clear the preview, so the line never blinks
    } else {
      if (tiny) room?.liveInk({ cancel: true })
      if (active.erased.length) record({ added: [], removed: active.erased })
      render()
    }
    renderLive()
  }

  /** A picture of one journal page, at `scale` pixels per paper unit. */
  const drawLeaf = (n: number, scale: number) => {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(PAGE.w * scale)
    canvas.height = Math.round(PAGE.h * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.scale(scale, scale)
    ctx.translate(0, -pageTop(n))
    drawJournal(ctx, n + 1, pageTop(n), pageTop(n) + PAGE.h)
    for (const ink of visible()) if (leafOf(ink) === n) paintInk(ctx, ink)
    return canvas
  }

  /** Turn forward (1) or back (-1): the sheet swings on the binding. */
  const turn = (step: number) => {
    const from = leaf.current
    const to = from + step
    if (style.current !== 'journal' || flipping.current || to < 0 || to >= pageCount()) return
    box.current?.blur()
    const open = () => {
      setLeaf(to)
      view.current = hold({ scale: fitPage(), x: 0, y: 0 })
      render()
      rememberView()
    }
    const stage = paper.current?.parentElement
    if (!stage || matchMedia('(prefers-reduced-motion: reduce)').matches) return open()

    const scale = fitPage()
    const home = hold({ scale, x: 0, y: 0 })
    const sheet = drawLeaf(step > 0 ? from : to, scale * (window.devicePixelRatio || 1))
    Object.assign(sheet.style, {
      position: 'absolute',
      pointerEvents: 'none',
      left: `${home.x}px`,
      top: `${home.y + pageTop(from) * scale}px`,
      width: `${PAGE.w * scale}px`,
      height: `${PAGE.h * scale}px`,
      transformOrigin: 'left center',
      backfaceVisibility: 'hidden',
      boxShadow: '12px 6px 28px rgba(60,45,20,.3)',
    })
    const flat = { transform: 'perspective(1800px) rotateY(0deg)', filter: 'brightness(1)' }
    const lifted = { transform: 'perspective(1800px) rotateY(-100deg)', filter: 'brightness(.75)' }
    flipping.current = true
    stage.appendChild(sheet)
    if (step > 0) open() // the next page waits underneath
    const swing = sheet.animate(step > 0 ? [flat, lifted] : [lifted, flat], { duration: 550, easing: 'cubic-bezier(.4,.1,.3,1)', fill: 'forwards' })
    swing.finished.finally(() => {
      if (step < 0) open()
      sheet.remove()
      flipping.current = false
    })
  }

  const allBounds = () =>
    visible().map(boundsOf).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }))

  const findWriting = () => {
    if (!visible().length) return toast('Nothing written yet')
    if (!paper.current) return
    const { clientWidth: w, clientHeight: h } = paper.current
    if (style.current === 'journal') {
      openJournal()
      redraw()
      return rememberView()
    }
    const box = allBounds()
    const scale = Math.min(1, Math.max(0.2, Math.min(w / (box.x1 - box.x0 + 40), h / (box.y1 - box.y0 + 40))))
    view.current = { scale, x: w / 2 - ((box.x0 + box.x1) / 2) * scale, y: h / 2 - ((box.y0 + box.y1) / 2) * scale }
    redraw()
    rememberView()
  }

  // Phones get the share sheet; elsewhere it downloads.
  const deliver = async (blob: Blob, name: string) => {
    const file = new File([blob], name, { type: blob.type })
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        return await navigator.share({ files: [file] })
      } catch (error) {
        if ((error as Error).name === 'AbortError') return
      }
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    toast('Saved to your downloads')
  }

  const exportPicture = () => {
    if (!visible().length) return toast('Nothing written yet')
    // The journal becomes a PDF with every page up to the last one written on.
    if (style.current === 'journal') {
      const pages = Array.from({ length: lastPage() + 1 }, (_, n) => drawLeaf(n, 2))
      return deliver(makePdf(pages), 'colorpals-journal.pdf')
    }
    const box = allBounds()
    const w = box.x1 - box.x0 + 40
    const h = box.y1 - box.y0 + 40
    const scale = Math.min(2, 4096 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(w * scale)
    canvas.height = Math.ceil(h * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.scale(scale, scale)
    ctx.translate(20 - box.x0, 20 - box.y0)
    drawPaper(ctx, style.current, box.x0 - 20, box.y0 - 20, box.x1 + 20, box.y1 + 20)
    visible().forEach((ink) => paintInk(ctx, ink))
    canvas.toBlob((blob) => (blob ? deliver(blob, 'colorpals-notes.png') : toast('Could not save the picture.')))
  }

  const clearAll = async () => {
    const question = room ? 'Clear everything you wrote on this paper? You can undo this.' : 'Clear this paper? You can undo this.'
    if (locked || !inks.current.some(mine) || !(await ask(question, 'Clear'))) return
    const change = { added: [], removed: inks.current.filter(mine) }
    apply(change)
    record(change)
    redraw()
  }

  const icon = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-neutral-100 active:scale-95 transition disabled:opacity-30'
  const chip = 'flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-full bg-neutral-100 px-3 text-sm font-semibold hover:bg-neutral-200 active:scale-95 transition'
  const chosen = '!bg-accent text-white'
  const divider = <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-black/10" />
  // Keeps the keyboard and the text box open while a button is used.
  const stay = (e: { preventDefault: () => void }) => e.preventDefault()
  // iPad Safari zooms the whole page for text under 16px, so draw big and scale down.
  const shownSize = edit ? edit.size * view.current.scale : 16
  const fontSize = Math.max(16, shownSize)
  const shrink = shownSize / fontSize
  const palette = tool === 'eraser' ? [] : COLORS[tool]
  const look: Format = edit ?? format
  const textSize = edit?.size ?? size.text
  const textFont = edit?.font ?? font
  const textColor = edit?.color ?? color.text
  const pick = (c: string) => (tool === 'text' ? restyle({ color: c }) : setColor({ ...color, [tool]: c }))
  const now = tool === 'text' ? textColor : tool === 'eraser' ? '' : color[tool]
  const menuItem = 'flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium hover:bg-neutral-100'

  const colours = tool !== 'eraser' && (
    <>
      {palette.map((c) => (
        <button key={c} aria-label={c} aria-pressed={now === c} onPointerDown={stay} onClick={() => pick(c)} className={`h-8 w-8 shrink-0 rounded-full border border-black/10 transition active:scale-90 ${now === c ? 'ring-2 ring-accent ring-offset-2' : ''}`} style={{ background: c }} />
      ))}
      <label title="Any colour" className={`relative h-8 w-8 shrink-0 cursor-pointer rounded-full border border-black/10 ${now && !palette.includes(now) ? 'ring-2 ring-accent ring-offset-2' : ''}`} style={{ background: 'conic-gradient(#e5484d, #ffea00, #30a46c, #00e5ff, #2f6fed, #ff6fb5, #e5484d)' }}>
        <input type="color" aria-label="Any colour" value={now || '#000000'} onChange={(e) => pick(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </>
  )

  return (
    <main className="fixed inset-0 flex flex-col" style={{ background: paperStyle === 'journal' ? DESK : PAPER }}>
      <header className="relative z-20 flex items-center gap-1 border-b border-black/5 bg-white px-2 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top))]">
        <button className={icon} title="Back to pages" aria-label="Back to pages" onClick={onBack}><Icon name="back" /></button>
        <label className="min-w-0">
          <span className="sr-only">Paper</span>
          <select value={paperStyle} disabled={locked} onChange={(e) => choosePaper(e.target.value as PaperStyle)} className="h-10 max-w-28 rounded-full bg-neutral-100 px-3 text-sm font-semibold">
            {Object.entries(PAPERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <span className="flex-1" />
        <button className={icon} title="Undo (Ctrl + Z)" aria-label="Undo" disabled={!history.undo} onClick={undo}><Icon name="undo" /></button>
        <button className={icon} title="Redo (Ctrl + Y)" aria-label="Redo" disabled={!history.redo} onClick={redo}><Icon name="redo" /></button>
        {(room || onShare) && (
          <button className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3 text-sm font-semibold text-white active:scale-95" title={room ? 'Room' : 'Write together'} aria-label={room ? 'Room' : 'Write together'} onClick={room ? () => setPanel((open) => !open) : onShare}>
            <Icon name="people" />{room ? (status?.people.length ?? 0) : <span className="hidden sm:inline">Together</span>}
          </button>
        )}
        <button className={icon} title="More" aria-label="More" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" /></button>
        {menu && (
          <>
            <button aria-label="Close menu" className="fixed inset-0 cursor-default" onClick={() => setMenu(false)} />
            <div role="group" aria-label="Notebook menu" className="sheet absolute right-2 top-full mt-1 w-60 rounded-2xl border border-black/10 bg-white p-1.5 shadow-xl">
              <button className={menuItem} onClick={() => { setMenu(false); findWriting() }}><Icon name="search" />Find my writing</button>
              <button className={menuItem} onClick={() => { setMenu(false); exportPicture() }}><Icon name="save" />{paperStyle === 'journal' ? 'Save as PDF' : 'Save as picture'}</button>
              <button className={menuItem} onClick={copyText}><Icon name="type" />Copy typed text</button>
              {room && <button className={menuItem} onClick={() => { setMenu(false); takeCopy() }}><Icon name="book" />Copy to my notebook</button>}
              <button className={menuItem} aria-pressed={fingerDraws} onClick={() => chooseFinger(!fingerDraws)}>
                <Icon name="pen" />Draw with finger<span className={`ml-auto ${fingerDraws ? 'text-accent' : 'text-neutral-400'}`}>{fingerDraws ? 'On' : 'Off'}</span>
              </button>
              <button className={`${menuItem} text-red-600`} onClick={() => { setMenu(false); clearAll() }}><Icon name="clear" />Clear this paper</button>
            </div>
          </>
        )}
      </header>

      {/* Options for the tool in hand. Above the paper, so the keyboard never covers them. */}
      {/* The pencil follows the tip. It is placed in screen coordinates, over everything. */}
      {tool === 'pencil' && (
        <div ref={lead} aria-hidden="true" data-testid="lead" className="pointer-events-none fixed left-0 top-0 z-30 opacity-0">
          <svg width="90" height="150" viewBox="-45 0 90 150" className="absolute -left-[45px] top-0 overflow-visible drop-shadow-md">
            <g transform={`rotate(${pencil.left ? 18 : -18})`}>
              <path d="M0 0L-7 20H7Z" fill="#e8c39e" />
              <path d="M0 0L-2.5 7H2.5Z" fill={color.pencil} />
              <rect x="-7" y="20" width="14" height="74" fill="#f5b82e" />
              <rect x="-2" y="20" width="4" height="74" fill="#e09f12" />
              <rect x="-7" y="94" width="14" height="9" fill="#b9bcc6" />
              <rect x="-7" y="103" width="14" height="12" rx="4" fill="#f08a9b" />
            </g>
          </svg>
        </div>
      )}

      <div role="toolbar" aria-label="Tool options" className="relative z-10 flex items-center gap-1.5 overflow-x-auto border-b border-black/5 bg-white px-3 py-2 [scrollbar-width:none]">
        {tool === 'text' ? (
          <>
            {HEADINGS.map((h) => (
              <button key={h.name} className={`${chip} ${textSize === h.size && !!look.bold === h.bold ? chosen : ''}`} onPointerDown={stay} onClick={() => restyle({ size: h.size, bold: h.bold || undefined })}>{h.name}</button>
            ))}
            {divider}
            <button className={chip} aria-label="Smaller text" onPointerDown={stay} onClick={() => restyle({ size: Math.max(14, textSize - 2) })}>A−</button>
            <output aria-label="Text size" className="w-6 shrink-0 text-center text-sm tabular-nums">{textSize}</output>
            <button className={chip} aria-label="Bigger text" onPointerDown={stay} onClick={() => restyle({ size: Math.min(60, textSize + 2) })}>A+</button>
            {divider}
            {STYLES.map((st) => (
              <button key={st.id} aria-label={st.name} title={st.name} aria-pressed={!!look[st.id]} className={`${chip} ${st.look} ${look[st.id] ? chosen : ''}`} onPointerDown={stay} onClick={() => restyle({ [st.id]: look[st.id] ? undefined : true })}>{st.label}</button>
            ))}
            {divider}
            {LISTS.map((l) => (
              <button key={l.id} aria-label={l.name} title={l.name} aria-pressed={look.list === l.id} className={`${chip} ${look.list === l.id ? chosen : ''}`} onPointerDown={stay} onClick={() => restyle({ list: look.list === l.id ? undefined : l.id, checked: undefined })}>{l.label}</button>
            ))}
            {divider}
            {ALIGNS.map((a) => (
              <button key={a.name} aria-label={a.name} title={a.name} aria-pressed={look.align === a.id} className={`${chip} ${look.align === a.id ? chosen : ''}`} onPointerDown={stay} onClick={() => restyle({ align: a.id })}>
                <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={a.d} /></svg>
              </button>
            ))}
            {divider}
            <button className={chip} aria-expanded={fontList} onPointerDown={stay} onClick={() => setFontList(!fontList)}>
              <span style={{ fontFamily: familyOf(textFont) }}>{FONTS.find((f) => f.id === textFont)?.name}</span> ▾
            </button>
            {divider}
            {colours}
            {divider}
            <span className="shrink-0 text-xs text-neutral-500">Behind</span>
            {MARKS.map((c) => (
              <button key={c} aria-label={`Highlight ${c}`} aria-pressed={look.mark === c} onPointerDown={stay} onClick={() => restyle({ mark: look.mark === c ? undefined : c })} className={`h-8 w-8 shrink-0 rounded-lg border border-black/10 ${look.mark === c ? 'ring-2 ring-accent ring-offset-2' : ''}`} style={{ background: c }} />
            ))}
            {edit && (
              <div className="sticky -right-3 ml-auto flex shrink-0 gap-1.5 border-l border-black/10 bg-white py-0.5 pl-2 pr-3">
                <button className={chip} aria-label="Delete text" title="Delete this text" onPointerDown={stay} onClick={deleteText}><Icon name="clear" className="h-4 w-4" /></button>
                <button className={`${chip} ${chosen}`} onPointerDown={stay} onClick={() => box.current?.blur()}>Done</button>
              </div>
            )}
          </>
        ) : (
          <>
            {tool === 'pencil' && (
              <>
                <button className={`${chip} ${zoomed ? chosen : ''}`} aria-pressed={zoomed} onClick={() => {
                  if (!zoomed) {
                    // Start the close-up near the top of what is on screen.
                    const { x, y, scale } = view.current
                    const left = style.current === 'journal' ? 74 : Math.max(0, (20 - x) / scale)
                    setWin({ x: left, y: style.current === 'journal' ? pageTop(leaf.current) + 108 - 36 : (60 - y) / scale, left })
                  }
                  setZoomed(!zoomed)
                }}><Icon name="search" className="h-4 w-4" />Zoom write</button>
                {(Object.keys(GRADES) as Pencil['grade'][]).map((g) => (
                  <button key={g} aria-pressed={pencil.grade === g} className={`${chip} ${pencil.grade === g ? chosen : ''}`} onClick={() => setLead({ grade: g })}>{g}</button>
                ))}
                {divider}
                <button className={chip} title="How far the tip sits above your finger" onClick={() => setLead({ gap: pencil.gap === 'Near' ? 'Mid' : pencil.gap === 'Mid' ? 'Far' : 'Near' })}>Tip: {pencil.gap}</button>
                <button className={chip} onClick={() => setLead({ left: !pencil.left })}>{pencil.left ? 'Left hand' : 'Right hand'}</button>
                <button className={chip} aria-pressed={pencil.sound} onClick={() => setLead({ sound: !pencil.sound })}>Sound: {pencil.sound ? 'On' : 'Off'}</button>
                {divider}
              </>
            )}
            {tool === 'shape' && FIGURES.map((name) => (
              <button key={name} aria-pressed={fig === name} className={`${chip} capitalize ${fig === name ? chosen : ''}`} onClick={() => setFig(name)}>{name}</button>
            ))}
            {tool === 'doodle' && DOODLES.map((name) => (
              <button key={name} aria-pressed={kind === name} className={`${chip} capitalize ${kind === name ? chosen : ''}`} onClick={() => setKind(name)}>{name}</button>
            ))}
            {(tool === 'sticker' || (tool === 'doodle' && kind === 'pattern')) && SHAPE_NAMES.map((name) => (
              <button key={name} aria-label={name} aria-pressed={shape === name} className={`${chip} !px-0 ${shape === name ? chosen : ''}`} onClick={() => setShape(name)}>
                <svg viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true" className="h-5 w-5" fill="currentColor"><path d={SHAPE_ICONS[name]} /></svg>
              </button>
            ))}
            {(tool === 'shape' || tool === 'doodle' || tool === 'sticker') && divider}
            <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden">
              <span className="shrink-0 rounded-full border border-black/20" style={{ width: Math.min(34, size[tool]), height: Math.min(34, size[tool]), background: tool === 'eraser' ? '#fff' : color[tool] }} />
            </span>
            <input type="range" aria-label="Size" min={RANGE[tool][0]} max={RANGE[tool][1]} step={RANGE[tool][2]} value={size[tool]} onChange={(e) => setSize({ ...size, [tool]: Number(e.target.value) })} className="w-28 shrink-0 accent-accent" />
            {tool === 'pen' && <button className={chip} title="Pen style" onClick={nextNib}>{NIBS[nib].label}</button>}
            {tool !== 'eraser' && tool !== 'sticker' && tool !== 'shape' && (
              <button className={chip} title="How much to smooth your writing" onClick={nextSmooth}>Smooth: {SMOOTH[smooth].label}</button>
            )}
            {tool !== 'eraser' && divider}
            {colours}
          </>
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <canvas ref={paper} className="absolute inset-0 h-full w-full" />
        <canvas
          ref={top}
          aria-label="Paper"
          className={`absolute inset-0 h-full w-full touch-none ${tool === 'text' ? 'cursor-text' : 'cursor-crosshair'}`}
          onPointerDown={down}
          onPointerMove={moved}
          onPointerUp={up}
          onPointerCancel={up}
        />
        {edit && (
          <textarea
            key={edit.old?.id ?? `${edit.x},${edit.y}`}
            ref={box}
            aria-label="Text"
            placeholder="Type here"
            defaultValue={edit.old?.text ?? ''}
            wrap={edit.wrap ? 'soft' : 'off'}
            rows={1}
            maxLength={2000}
            spellCheck
            onInput={() => { fit(); shareTyping() }}
            onBlur={finishText}
            onKeyDown={(e) => {
              if (e.key === 'Escape') return box.current?.blur()
              const style = (e.ctrlKey || e.metaKey) && { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]
              if (!style) return
              e.preventDefault()
              restyle({ [style]: edit[style as 'bold'] ? undefined : true })
            }}
            className={`${edit.wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'} absolute box-content resize-none select-text overflow-hidden rounded-sm bg-transparent p-0 outline-2 outline-offset-4 outline-accent/40`}
            style={{
              width: edit.wrap && ((edit.wrap - indentOf(edit)) * view.current.scale) / shrink,
              paddingLeft: (indentOf(edit) * view.current.scale) / shrink,
              left: view.current.x + edit.x * view.current.scale,
              top: view.current.y + edit.y * view.current.scale - ((edit.line - edit.size) / 2 + edit.size * 0.83) * view.current.scale,
              fontFamily: familyOf(edit.font),
              fontSize,
              fontWeight: edit.bold ? 700 : 400,
              fontStyle: edit.italic ? 'italic' : 'normal',
              textDecorationLine: [edit.underline && 'underline', edit.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
              textAlign: edit.align ?? 'left',
              lineHeight: `${(edit.line * view.current.scale) / shrink}px`,
              color: edit.color,
              transform: `scale(${shrink})`,
              transformOrigin: '0 0',
            }}
          />
        )}
        {fontList && tool === 'text' && (
          <div role="group" aria-label="Fonts" className="sheet absolute inset-x-2 top-2 z-10 mx-auto grid max-h-[60%] max-w-md grid-cols-2 gap-1 overflow-y-auto rounded-2xl border border-black/10 bg-white p-2 shadow-xl sm:grid-cols-3">
            {FONTS.map((f) => (
              <button key={f.id} className={`h-12 rounded-xl bg-neutral-100 text-xl ${textFont === f.id ? chosen : ''}`} style={{ fontFamily: familyOf(f.id) }} aria-pressed={textFont === f.id} onPointerDown={stay} onClick={() => restyle({ font: f.id })}>
                {f.name}
              </button>
            ))}
          </div>
        )}
        {paperStyle === 'journal' && (
          <div className="absolute inset-x-0 bottom-2 mx-auto flex w-fit items-center gap-1 rounded-full bg-white p-1 shadow-lg">
            <button aria-label="Previous page" className="h-10 w-10 rounded-full text-xl disabled:opacity-30" disabled={openLeaf === 0} onClick={() => turn(-1)}>‹</button>
            <span className="min-w-24 text-center text-sm tabular-nums">Page {openLeaf + 1} of {pageCount()}</span>
            <button aria-label="Next page" className="h-10 w-10 rounded-full text-xl disabled:opacity-30" disabled={openLeaf >= pageCount() - 1} onClick={() => turn(1)}>›</button>
          </div>
        )}
        {room && status && !status.gone && (status.error || locked || !status.online) && (
          <p role="status" className="absolute inset-x-0 top-16 z-10 mx-auto w-fit max-w-[92%] rounded-full bg-neutral-900 px-3 py-1 text-center text-sm text-white">
            {status.error || (status.online ? 'The host locked writing' : 'Reconnecting… keep writing')}
            {!status.online && <button className="ml-3 font-semibold underline" onClick={room.reconnect}>Retry now</button>}
          </p>
        )}
        {room && status && !status.gone && <Presence status={status} onOpen={() => setPanel(true)} />}
        {room && status && panel && !status.gone && <RoomPanel session={room} status={status} onClose={() => setPanel(false)} />}
        {status?.gone && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/50 text-white">
            <p className="px-6 text-center">{status.gone}</p>
            <button className="h-11 rounded-full bg-white px-5 font-medium text-neutral-900" onClick={onBack}>Back to pages</button>
          </div>
        )}
      </div>

      {stripOn && (
        <section aria-label="Zoom writing" className="border-t-2 border-accent bg-white">
          <div className="flex items-center gap-1.5 px-3 py-1.5">
            <span className="mr-auto text-xs text-neutral-500">Write below. Tap the page to move.</span>
            <button className={chip} aria-label="Move back" onClick={() => step('back')}>←</button>
            <button className={chip} aria-label="Move on" onClick={() => step('on')}>→</button>
            <button className={chip} aria-label="New line" onClick={() => step('line')}>↵</button>
            <button className={chip} aria-label="Close zoom writing" onClick={() => setZoomed(false)}><Icon name="close" className="h-4 w-4" /></button>
          </div>
          {/* The shaded part under the paper is room for your finger while the tip writes above it. */}
          <canvas
            ref={strip}
            aria-label="Close-up paper"
            className="block w-full touch-none select-none"
            style={{ height: STRIP.h + GAPS[pencil.gap], background: '#eeeefc' }}
            onPointerDown={stripDown}
            onPointerMove={stripMove}
            onPointerUp={stripUp}
            onPointerCancel={stripUp}
            onContextMenu={(e) => e.preventDefault()}
          />
        </section>
      )}

      <nav aria-label="Writing tools" className="flex justify-center border-t border-black/5 bg-white px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <div className="flex w-full max-w-xl justify-between">
          {TOOLS.map((t) => (
            <button key={t.id} aria-pressed={tool === t.id} onPointerDown={stay} onClick={() => { box.current?.blur(); setTool(t.id); setFontList(false) }} className={`flex min-w-0 flex-1 flex-col items-center gap-1 rounded-2xl py-1.5 text-[0.625rem] font-semibold transition active:scale-95 ${tool === t.id ? 'bg-accent-soft text-accent' : 'text-neutral-500 hover:bg-neutral-100'}`}>
              <Icon name={t.icon} />
              {t.name}
            </button>
          ))}
        </div>
      </nav>
    </main>
  )
}
