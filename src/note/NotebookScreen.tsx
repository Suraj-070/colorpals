import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { Presence, RoomPanel } from '../room/RoomPanel'
import type { Session, Status } from '../room/session'
import { loadNotebook, saveNotebook } from '../storage/db'
import { ask, toast } from '../ui/feedback'
import { Icon } from '../ui/Icons'
import { boundsOf, forgetShapes, paintInk, shapeOf, textRows, textWidth, touches, type Ink } from './ink'
import { familyOf, FONTS, loadFonts } from './fonts'
import { drawJournal, PAGE, pageAt, pageTop, seatOnPage } from './journal'
import { makePdf } from './pdf'
import { drawPaper, PAPERS, seatText, type PaperStyle } from './paper'
import { SHAPE_NAMES, type Shape } from '../drawing/shapes'
import { SHAPE_ICONS } from '../ui/ToolExtras'

type Tool = 'pen' | 'highlighter' | 'text' | 'eraser' | 'doodle' | 'sticker'
const DOODLES = ['crayon', 'neon', 'glitter', 'pattern'] as const
const BRIGHT = ['#e5484d', '#ff9f1c', '#30a46c', '#2f6fed', '#8e4ec6', '#ff6fb5', '#1c1c1e']
const PAPER = '#fdfcf8'
const DESK = '#e6e0d4' // around the journal pages
const COLORS = {
  pen: ['#1c1c1e', '#2f6fed', '#e5484d', '#30a46c', '#8e4ec6'],
  text: ['#1c1c1e', '#2f6fed', '#e5484d', '#30a46c', '#8e4ec6'],
  highlighter: ['#ffea00', '#39ff14', '#00e5ff', '#ff6fb5', '#ff9f1c'],
  doodle: BRIGHT,
  sticker: BRIGHT,
}
const RANGE = { pen: [1, 20, 0.5], highlighter: [8, 48, 1], eraser: [6, 60, 1], text: [14, 60, 2], doodle: [6, 60, 1], sticker: [30, 200, 5] }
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
  const locked = !!room && (!status?.online || !!status.gone || (status.locked && !status.host))
  const me = useRef('')
  const others = useRef(new Map<string, { name: string; ink: Ink | null; cursor?: [number, number] }>())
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
  const drawing = useRef<{ id: number; ink: Ink | null; erased: Ink[]; ahead: Ink['points']; page: number | null } | null>(null)
  const dragging = useRef<number | null>(null) // a pointer pulling the journal from the desk
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const frame = useRef(0)
  const liveFrame = useRef(0)
  const loaded = useRef(false)
  const [ready, setReady] = useState(false)
  const [tool, setTool] = useState<Tool>('pen')
  const [color, setColor] = useState({ pen: COLORS.pen[0], highlighter: COLORS.highlighter[0], text: COLORS.text[0], doodle: BRIGHT[0], sticker: BRIGHT[1] })
  const [size, setSize] = useState({ pen: 4, highlighter: 22, eraser: 16, text: 24, doodle: 24, sticker: 90 })
  const [kind, setKind] = useState<(typeof DOODLES)[number]>('crayon')
  const [shape, setShape] = useState<Shape>('star')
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
  const [edit, setEdit] = useState<{ x: number; y: number; line: number; size: number; color: string; font: string; wrap?: number; old?: Ink }>()
  const box = useRef<HTMLTextAreaElement>(null)
  const editing = useRef<Ink | undefined>(undefined)
  const tap = useRef<{ id: number; x: number; y: number; dragged: boolean } | null>(null)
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

  useEffect(() => {
    if (paperStyle !== 'blank' && (tool === 'doodle' || tool === 'sticker')) setTool('pen')
  }, [paperStyle, tool])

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
      if (ink.id === editing.current?.id) continue // shown by the typing box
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
    const { scale } = view.current
    for (const { name, ink: theirs, cursor } of others.current.values()) {
      if (theirs) paintInk(ctx, theirs, true)
      if (!cursor) continue
      ctx.fillStyle = '#111'
      ctx.beginPath()
      ctx.arc(cursor[0], cursor[1], 4 / scale, 0, Math.PI * 2)
      ctx.fill()
      ctx.font = `${12 / scale}px system-ui, sans-serif`
      ctx.fillText(name, cursor[0] + 8 / scale, cursor[1] - 6 / scale)
    }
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
    if (room) return // the server holds shared notebooks
    saveNotebook({ inks: inks.current, view: view.current, paper: style.current }).catch(() => toast('Could not save. Storage may be full.'))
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
    if (edit) setEdit({ ...edit, font: id }) // restyle what is being typed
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
          redraw()
        },
        remove: (id) => {
          inks.current = inks.current.filter((ink) => ink.id !== id)
          redraw()
        },
        paper: showPaper,
        live: ({ userId, name, stroke, from, points, cursor, cancel }) => {
          const them = others.current.get(userId) ?? { name, ink: null }
          others.current.set(userId, them)
          if (cursor) them.cursor = cursor
          if (cancel) them.ink = null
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
      if (e.target instanceof HTMLTextAreaElement) return // the box has its own undo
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

  const mine = (ink: Ink) => onPaper(ink) && onLeaf(ink) && (!room || !ink.userId || ink.userId === me.current)

  const erase = (x: number, y: number) => {
    const radius = size.eraser / 2 / view.current.scale
    const hit = inks.current.filter((ink) => mine(ink) && touches(ink, x, y, radius))
    if (!hit.length) return
    drawing.current!.erased.push(...hit)
    apply({ added: [], removed: hit })
    redraw() // others hear of it when the eraser lifts
  }

  const openText = (at: { clientX: number; clientY: number }) => {
    const [px, py] = point({ ...at, pressure: 0 })
    const textAt = (y: number) => [...inks.current].reverse().find((ink) => ink.tool === 'text' && mine(ink) && touches(ink, px, y, 4))
    const journal = style.current === 'journal'
    // Above the first line a tap moves down onto it, so look for writing there too.
    const old = textAt(py) ?? (journal && pageAt(px, py) !== null ? textAt(seatOnPage(px, py, size.text).y - size.text * 0.3) : undefined)
    if (!old && journal && pageAt(px, py) !== leaf.current) return
    editing.current = old
    // Show and focus the box right away: iPad only opens the keyboard during a tap.
    flushSync(() =>
      setEdit(
        old
          ? { x: old.points[0][0], y: old.points[0][1], line: old.line!, size: old.size, color: old.color, font: old.font ?? 'plain', wrap: old.wrap, old }
          : { size: size.text, ...(journal ? seatOnPage(px, py, size.text) : seatText(style.current, px, py, size.text)), color: color.text, font },
      ),
    )
    box.current?.focus()
    fit()
    redraw()
  }
  // The box grows with what is typed.
  const fit = () => {
    const el = box.current
    if (!el) return
    const font = parseFloat(el.style.fontSize)
    const wrap = Number(el.dataset.wrap) || 0
    if (!wrap) el.style.width = `${textWidth(el.value || 'Type here', font, el.dataset.font) + font}px`
    el.rows = textRows(el.value, Number(el.dataset.size), wrap, el.dataset.font).length
  }
  useEffect(() => fit(), [edit?.font]) // eslint-disable-line react-hooks/exhaustive-deps
  const finishText = () => {
    if (!edit || !box.current) return
    const text = box.current.value.trimEnd().slice(0, 2000)
    const { old, x, y, line, size, color, wrap, font } = edit
    editing.current = undefined
    setEdit(undefined)
    if ((text !== (old?.text ?? '') || (old && font !== (old.font ?? 'plain'))) && !locked) {
      const added: Ink[] = text.trim() ? [{ id: Date.now() + Math.random(), paper: style.current, tool: 'text', text, line, size, wrap, font, color, pen: false, points: [[x, y, 0]] }] : []
      const change = { added, removed: old ? [old] : [] }
      apply(change)
      record(change)
    }
    redraw()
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
    if (e.pointerType === 'pen' && fingerDraws) chooseFinger(false)
    if (tool === 'text') {
      if (e.pointerType !== 'touch') fingers.current.clear()
      fingers.current.set(e.pointerId, local(e))
      tap.current = fingers.current.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false } : null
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
      if (!fingerDraws || locked) return
    } else {
      fingers.current.clear() // the pen wins over a resting hand
    }
    const p = point(e)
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
      ink: tool === 'eraser' ? null : {
        id: Date.now() + Math.random(),
        paper: style.current,
        ...(tool === 'doodle' ? { tool, kind, ...(kind === 'pattern' && { shape }) } : tool === 'sticker' ? { tool: 'doodle' as const, kind: tool, shape } : { tool }),
        color: color[tool], size: size[tool], pen: e.pointerType === 'pen', smooth: SMOOTH[smooth].passes, thinning: NIBS[nib].thinning, points: [p],
      },
    }
    sent.current = { at: 0, points: 0 }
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
        if (!t || t.dragged) move(after.x - before.x, after.y - before.y)
      } else if (!fingerDraws || dragging.current === e.pointerId) move(after.x - before.x, after.y - before.y)
      return
    }
    if (room && !locked) {
      const [x, y] = point(e.nativeEvent)
      share([x, y])
    }
    if (!active) return
    const native = e.nativeEvent
    const samples = native.getCoalescedEvents?.() ?? []
    for (const sample of samples.length ? samples : [native]) {
      let p = point(sample)
      if (active.page !== null && active.ink) {
        const top = pageTop(active.page)
        p = [Math.min(PAGE.w, Math.max(0, p[0])), Math.min(top + PAGE.h, Math.max(top, p[1])), p[2]]
      }
      if (!active.ink) erase(p[0], p[1])
      else if (active.ink.kind === 'sticker') {
        active.ink.points = [p] // the sticker follows until lifted
        sent.current.points = 0
      } else {
        // Samples closer than this on screen are only noise.
        const [x, y] = active.ink.points[active.ink.points.length - 1]
        if (Math.hypot(p[0] - x, p[1] - y) * view.current.scale >= 0.7) active.ink.points.push(p)
      }
    }
    if (active.ink) {
      // Where the browser thinks the Pencil is heading, to hide some of the lag.
      active.ahead = e.pointerType === 'pen' && active.ink.kind !== 'sticker' ? (native.getPredictedEvents?.() ?? []).slice(0, 2).map(point) : []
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
      if (!t.dragged && e.type === 'pointerup' && !locked) openText(e)
      return
    }
    const active = drawing.current
    if (active?.id !== e.pointerId) return
    drawing.current = null
    if (active.ink) {
      apply({ added: [active.ink], removed: [] })
      record({ added: [active.ink], removed: [] })
    } else if (active.erased.length) record({ added: [], removed: active.erased })
    render() // paint first, then clear the preview, so the line never blinks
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

  const button = 'flex h-11 min-w-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl bg-neutral-100 px-1 text-[0.625rem] font-semibold leading-none hover:bg-neutral-200 disabled:opacity-35'
  const chosen = '!bg-accent text-white'
  // iPad Safari zooms the whole page for text under 16px, so draw big and scale down.
  const shownSize = edit ? edit.size * view.current.scale : 16
  const fontSize = Math.max(16, shownSize)
  const shrink = shownSize / fontSize
  const palette = tool === 'eraser' ? [] : COLORS[tool]

  return (
    <main className="fixed inset-0 flex flex-col" style={{ background: paperStyle === 'journal' ? DESK : PAPER }}>
      <header className="flex flex-wrap items-center gap-1 border-b border-black/5 bg-white px-2 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top))]">
        <button className={button} title="Back to pages" onClick={onBack}><Icon name="back" />Pages</button>
        <button className={button} title="Undo (Ctrl + Z)" disabled={!history.undo} onClick={undo}><Icon name="undo" />Undo</button>
        <button className={button} title="Redo (Ctrl + Y)" disabled={!history.redo} onClick={redo}><Icon name="redo" />Redo</button>
        <button className={button} title="Show all my writing" onClick={findWriting}><Icon name="lines" />Find</button>
        <button className={button} title={paperStyle === 'journal' ? 'Save the journal as a PDF' : 'Save as picture'} onClick={exportPicture}><Icon name="save" />{paperStyle === 'journal' ? 'PDF' : 'Save'}</button>
        <button className={button} title="Clear this paper" onClick={clearAll}><Icon name="clear" />Clear</button>
        {(room || onShare) && (
          <button className={button} title={room ? 'Room' : 'Write together'} onClick={room ? () => setPanel((open) => !open) : onShare}>
            <Icon name="share" />{room ? `Room ${status?.people.length ?? 0}` : 'Together'}
          </button>
        )}
        <label className="ml-auto flex items-center gap-1 text-[0.625rem] font-medium">
          Paper
          <select value={paperStyle} disabled={locked} onChange={(e) => choosePaper(e.target.value as PaperStyle)} className="h-11 rounded-2xl bg-neutral-100 px-2 text-sm">
            {Object.entries(PAPERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button className={`${button} ${fingerDraws ? chosen : ''}`} aria-pressed={fingerDraws} onClick={() => chooseFinger(!fingerDraws)}>
          Finger
          <span>{fingerDraws ? 'writes' : 'moves'}</span>
        </button>
      </header>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <canvas ref={paper} className="absolute inset-0 h-full w-full" />
        <canvas
          ref={top}
          aria-label="Paper"
          className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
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
            data-wrap={edit.wrap}
            data-size={edit.size}
            data-font={edit.font}
            rows={1}
            spellCheck
            onInput={fit}
            onBlur={finishText}
            onKeyDown={(e) => e.key === 'Escape' && box.current?.blur()}
            className={`${edit.wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'} absolute resize-none select-text overflow-hidden bg-transparent p-0 outline-1 outline-dashed outline-neutral-400`}
            style={{
              width: edit.wrap && (edit.wrap * view.current.scale) / shrink,
              left: view.current.x + edit.x * view.current.scale,
              top: view.current.y + edit.y * view.current.scale - ((edit.line - edit.size) / 2 + edit.size * 0.83) * view.current.scale,
              fontFamily: familyOf(edit.font),
              fontSize,
              lineHeight: `${(edit.line * view.current.scale) / shrink}px`,
              color: edit.color,
              transform: `scale(${shrink})`,
              transformOrigin: '0 0',
            }}
          />
        )}
        {paperStyle === 'journal' && (
          <div className="absolute inset-x-0 bottom-2 mx-auto flex w-fit items-center gap-1 rounded-full bg-white p-1 shadow-lg">
            <button aria-label="Previous page" className="h-10 w-10 rounded-full text-xl disabled:opacity-30" disabled={openLeaf === 0} onClick={() => turn(-1)}>‹</button>
            <span className="min-w-24 text-center text-sm tabular-nums">Page {openLeaf + 1} of {pageCount()}</span>
            <button aria-label="Next page" className="h-10 w-10 rounded-full text-xl disabled:opacity-30" disabled={openLeaf >= pageCount() - 1} onClick={() => turn(1)}>›</button>
          </div>
        )}
        {(tool === 'doodle' || tool === 'sticker') && (
          <div role="group" aria-label="Doodle choices" className="absolute inset-x-0 bottom-2 mx-auto flex w-fit max-w-[95%] flex-wrap items-center justify-center gap-1 rounded-3xl bg-white p-1.5 shadow-lg">
            {tool === 'doodle' &&
              DOODLES.map((name) => (
                <button key={name} aria-pressed={kind === name} className={`h-10 rounded-full px-3 text-sm capitalize ${kind === name ? chosen : 'bg-neutral-100'}`} onClick={() => setKind(name)}>
                  {name}
                </button>
              ))}
            {(tool === 'sticker' || kind === 'pattern') &&
              SHAPE_NAMES.map((name) => (
                <button key={name} aria-label={name} aria-pressed={shape === name} className={`h-10 w-10 rounded-full ${shape === name ? chosen : 'bg-neutral-100'}`} onClick={() => setShape(name)}>
                  <svg viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true" className="mx-auto h-6 w-6" fill="currentColor">
                    <path d={SHAPE_ICONS[name]} />
                  </svg>
                </button>
              ))}
          </div>
        )}
        {room && status && !status.gone && (status.error || locked) && (
          <p role="status" className="absolute inset-x-0 top-2 mx-auto w-fit rounded-full bg-neutral-900 px-3 py-1 text-sm text-white">
            {status.error || (status.online ? 'The host locked writing' : 'Connecting…')}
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
      <nav aria-label="Writing tools" className="flex flex-wrap items-center justify-center gap-2 border-t border-black/5 bg-white px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-wrap justify-center gap-1">
          {(['pen', 'highlighter', 'text', 'eraser', ...(paperStyle === 'blank' ? (['doodle', 'sticker'] as const) : [])] as const).map((name) => (
            <button key={name} className={`${button} px-2 capitalize ${tool === name ? chosen : ''}`} aria-pressed={tool === name} onClick={() => { setTool(name); setFontList(false) }}>
              {name}
            </button>
          ))}
        </div>
        <label className="flex h-11 items-center gap-2 text-[0.6875rem] text-neutral-600">
          Size
          <input type="range" aria-label="Size" min={RANGE[tool][0]} max={RANGE[tool][1]} step={RANGE[tool][2]} value={size[tool]} onChange={(e) => setSize({ ...size, [tool]: Number(e.target.value) })} className="w-28 accent-neutral-900" />
          <output className="w-7 text-sm tabular-nums">{size[tool]}</output>
          <span aria-hidden="true" className="flex h-11 w-11 items-center justify-center overflow-hidden">
            {tool === 'text' ? (
              <span style={{ fontSize: Math.min(40, size.text), color: color.text, fontFamily: familyOf(font) }}>A</span>
            ) : (
  <span className="shrink-0 rounded-full border border-black/20" style={{ width: Math.min(44, size[tool]), height: Math.min(44, size[tool]), background: tool === 'eraser' ? '#fff' : color[tool] }} />
            )}
          </span>
        </label>
        {tool === 'text' && (
          <div className="relative">
            {/* preventDefault keeps the keyboard and the text box open */}
            <button className={`${button} px-3`} aria-expanded={fontList} onPointerDown={(e) => e.preventDefault()} onClick={() => setFontList(!fontList)}>
              Font
              <span className="text-sm" style={{ fontFamily: familyOf(edit?.font ?? font) }}>{FONTS.find((f) => f.id === (edit?.font ?? font))?.name}</span>
            </button>
            {fontList && (
              <div role="group" aria-label="Fonts" className="fixed inset-x-2 bottom-40 z-10 mx-auto grid max-h-[50vh] max-w-md grid-cols-2 gap-1 overflow-y-auto rounded-2xl border border-black/10 bg-white p-2 shadow-xl sm:grid-cols-3">
                {FONTS.map((f) => (
                  <button key={f.id} className={`h-12 rounded-xl bg-neutral-100 text-xl ${(edit?.font ?? font) === f.id ? chosen : ''}`} style={{ fontFamily: familyOf(f.id) }} aria-pressed={(edit?.font ?? font) === f.id} onPointerDown={(e) => e.preventDefault()} onClick={() => chooseFont(f.id)}>
                    {f.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {tool !== 'eraser' && tool !== 'text' && (
          <>
          {tool === 'pen' && (
            <button className={`${button} px-2`} title="Pen style" onClick={nextNib}>
              Pen style
              <span>{NIBS[nib].label}</span>
            </button>
          )}
          {tool !== 'sticker' && (
          <button className={`${button} px-2`} title="How much to smooth your writing" onClick={nextSmooth}>
            Smooth
            <span>{SMOOTH[smooth].label}</span>
          </button>
          )}
          </>
        )}
        {tool !== 'eraser' && (
          <div className="flex gap-2">
            {palette.map((c) => (
              <button key={c} aria-label={c} aria-pressed={color[tool] === c} className={`h-9 w-9 rounded-full border border-black/10 ${color[tool] === c ? 'ring-2 ring-neutral-900 ring-offset-2' : ''}`} style={{ background: c }} onClick={() => setColor({ ...color, [tool]: c })} />
            ))}
          </div>
        )}
      </nav>
    </main>
  )
}
