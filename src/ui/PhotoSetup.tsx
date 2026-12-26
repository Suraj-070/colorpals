import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { LINE } from '../pages/pages'
import { addPhoto, canvasOf, pageSize, readPhoto } from '../storage/photo'
import { Spinner } from './feedback'

interface Props {
  file: File
  onCancel: () => void
  onDone: (id: string) => void
}

const FULL = { x: 0, y: 0, w: 1, h: 1 } // crop, as fractions of the picture
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]]
const MIN = 0.1

/** A tiny picture of what each choice gives. */
function Preview({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 64 48" aria-hidden="true" className="h-12 w-16 rounded-lg border border-black/10" stroke="#111" strokeWidth="1.5" strokeLinejoin="round">
      <rect width="64" height="48" stroke="none" fill={filled ? '#bfe3ff' : '#fff'} />
      <circle cx="47" cy="13" r="6" fill={filled ? '#ffd34d' : '#fff'} />
      <path d="M0 40L20 18L34 34L44 26L64 42V48H0Z" fill={filled ? '#7bc47f' : '#fff'} />
    </svg>
  )
}

/** Crop and rotate, then paint over the photo or turn it into line art. */
export function PhotoSetup({ file, onCancel, onDone }: Props) {
  const [source, setSource] = useState<HTMLCanvasElement>()
  const [crop, setCrop] = useState(FULL)
  const [cut, setCut] = useState<HTMLCanvasElement>() // set while choosing line detail
  const [over, setOver] = useState(false) // keep the photo behind the lines
  const [detail, setDetail] = useState(0.5)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const view = useRef<HTMLCanvasElement>(null)
  const lines = useRef<HTMLCanvasElement>(null)
  const worker = useRef<Worker | null>(null)
  const request = useRef(0)
  const drag = useRef<{ corner: number[] | null; x: number; y: number; from: typeof FULL } | null>(null)

  useEffect(() => {
    let stale = false
    readPhoto(file).then(
      (canvas) => !stale && setSource(canvas),
      () => !stale && setError('Could not read that photo. Try a JPG, PNG or WebP.'),
    )
    return () => {
      stale = true
    }
  }, [file])

  useEffect(() => {
    if (!source || cut || !view.current) return
    view.current.width = source.width
    view.current.height = source.height
    view.current.getContext('2d')!.drawImage(source, 0, 0)
  }, [source, cut])

  // One worker per crop, so moving Detail does not run the model again.
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
    },
    [cut],
  )

  useEffect(() => {
    if (!cut) return
    const { width, height } = pageSize(cut)
    const small = canvasOf(width, height).getContext('2d')!
    small.drawImage(cut, 0, 0, width, height)
    worker.current ??= new Worker(new URL('../drawing/lineArt.worker.ts', import.meta.url), { type: 'module' })
    const id = ++request.current
    setBusy(true)
    worker.current.onmessage = (e: MessageEvent<{ id: number; lines: Uint8Array }>) => {
      if (e.data.id !== request.current) return // the slider has moved on
      const canvas = lines.current!
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#111'
      ctx.beginPath()
      e.data.lines.forEach((edge, i) => {
        if (!edge) return
        const x = i % width
        const y = (i / width) | 0
        if (edge === 2) return ctx.rect(x, y, 1, 1)
        ctx.moveTo(x + LINE * 0.375, y)
        ctx.arc(x, y, LINE * 0.375, 0, Math.PI * 2)
      })
      ctx.fill()
      setBusy(false)
    }
    worker.current.postMessage({ id, rgba: small.getImageData(0, 0, width, height).data, w: width, h: height, detail })
  }, [cut, detail])

  const rotate = () => {
    const turned = canvasOf(source!.height, source!.width)
    const ctx = turned.getContext('2d')!
    ctx.translate(turned.width, 0)
    ctx.rotate(Math.PI / 2)
    ctx.drawImage(source!, 0, 0)
    setSource(turned)
    setCrop(FULL)
  }

  const cropped = () => {
    const s = source!
    const canvas = canvasOf(crop.w * s.width, crop.h * s.height)
    canvas.getContext('2d')!.drawImage(s, crop.x * s.width, crop.y * s.height, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    return canvas
  }

  const next = (keepPhoto: boolean) => {
    setOver(keepPhoto)
    setCut(cropped())
  }

  const save = () => {
    setBusy(true)
    addPhoto(lines.current!, over ? cut : undefined).then(onDone, () => {
      setBusy(false)
      setError('Could not save the picture. Storage may be full.')
    })
  }

  const start = (corner: number[] | null) => (e: PointerEvent) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { corner, x: e.clientX, y: e.clientY, from: crop }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const box = view.current!.getBoundingClientRect()
    const dx = (e.clientX - d.x) / box.width
    const dy = (e.clientY - d.y) / box.height
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
    const { x, y, w, h } = d.from
    if (!d.corner) return setCrop({ x: clamp(x + dx, 0, 1 - w), y: clamp(y + dy, 0, 1 - h), w, h })
    const [right, bottom] = d.corner
    const x0 = right ? x : clamp(x + dx, 0, x + w - MIN)
    const y0 = bottom ? y : clamp(y + dy, 0, y + h - MIN)
    const x1 = right ? clamp(x + w + dx, x + MIN, 1) : x + w
    const y1 = bottom ? clamp(y + h + dy, y + MIN, 1) : y + h
    setCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
  }
  const stop = () => {
    drag.current = null
  }

  const button = 'h-11 rounded-full bg-white px-4 text-sm font-medium shadow-sm disabled:opacity-35'
  const backdrop = useMemo(() => (cut && over ? `url(${cut.toDataURL('image/jpeg', 0.8)})` : undefined), [cut, over])
  const primary = `${button} !bg-neutral-900 text-white`
  const percent = (v: number) => `${v * 100}%`

  return (
    <main className="fixed inset-0 flex flex-col items-center gap-3 overflow-y-auto bg-neutral-100 p-4">
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!source && !error && <div className="m-auto"><Spinner label="Loading photo…" /></div>}
      {source && <p className="text-center text-sm text-neutral-600">{cut ? (busy ? 'Finding the lines…' : 'Move Detail to show more or fewer lines') : 'Drag the corners to crop'}</p>}
      {source && !cut && (
        <div className="relative m-auto shrink-0 overflow-hidden">
          <canvas ref={view} className="block max-h-[65vh] max-w-full" />
          <div
            className="absolute cursor-move touch-none border-2 border-white shadow-[0_0_0_2000px_rgba(0,0,0,.45)]"
            style={{ left: percent(crop.x), top: percent(crop.y), width: percent(crop.w), height: percent(crop.h) }}
            onPointerDown={start(null)} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop}
          >
            {CORNERS.map((corner) => (
              <span
                key={corner.join()}
                className="absolute h-11 w-11 touch-none"
                style={{ [corner[0] ? 'right' : 'left']: 0, [corner[1] ? 'bottom' : 'top']: 0 }}
                onPointerDown={start(corner)}
              >
                <span className="absolute h-5 w-5 bg-white" style={{ [corner[0] ? 'right' : 'left']: 0, [corner[1] ? 'bottom' : 'top']: 0 }} />
              </span>
            ))}
          </div>
        </div>
      )}
      {cut && (
        <>
          <canvas ref={lines} style={{ backgroundImage: backdrop, backgroundSize: '100% 100%' }} className={`m-auto block max-h-[60vh] max-w-full shrink-0 bg-white shadow ${busy ? 'opacity-50' : ''}`} />
          <label className="flex w-full max-w-sm flex-col text-sm">
            Detail
            <input type="range" min={0} max={100} value={Math.round(detail * 100)} onChange={(e) => setDetail(Number(e.target.value) / 100)} className="accent-neutral-900" />
          </label>
        </>
      )}
      {!cut && source && (
        <div className="grid w-full max-w-md shrink-0 grid-cols-2 gap-2">
          {[
            { keep: true, name: 'Paint over photo', about: 'Your picture stays, with lines on top' },
            { keep: false, name: 'Make colouring page', about: 'Only the lines, on white paper' },
          ].map((choice) => (
            <button key={choice.name} className="flex flex-col items-center gap-1.5 rounded-3xl bg-white p-3 text-center shadow-sm disabled:opacity-35" disabled={busy} onClick={() => next(choice.keep)}>
              <Preview filled={choice.keep} />
              <span className="text-sm font-semibold">{choice.name}</span>
              <span className="text-xs text-neutral-500">{choice.about}</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {cut ? (
          <>
            <button className={button} onClick={() => setCut(undefined)}>Back</button>
            <button className={primary} disabled={busy} onClick={save}>Use this page</button>
          </>
        ) : (
          <>
            <button className={button} onClick={onCancel}>Cancel</button>
            <button className={button} disabled={!source || busy} onClick={rotate}>Rotate</button>
          </>
        )}
      </div>
    </main>
  )
}
