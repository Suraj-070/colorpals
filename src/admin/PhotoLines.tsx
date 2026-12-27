import { useEffect, useRef, useState } from 'react'
import { canvasOf, pageSize, paintLines, readPhoto } from '../storage/photo'
import { Spinner } from '../ui/feedback'

export interface Drawn {
  image: string // base64 PNG, black on white
  width: number
  height: number
}

/** Turns an uploaded photo into border lines, the same way as "paint over photo". */
export function PhotoLines({ file, onDrawn }: { file: File; onDrawn: (drawn?: Drawn) => void }) {
  const view = useRef<HTMLCanvasElement>(null)
  const worker = useRef<Worker>(null)
  const request = useRef(0)
  const [photo, setPhoto] = useState<HTMLCanvasElement>()
  const [detail, setDetail] = useState(0.5)
  const [state, setState] = useState<'busy' | 'ready' | 'failed'>('busy')

  useEffect(() => {
    let stale = false
    setState('busy')
    onDrawn(undefined)
    readPhoto(file).then(
      (canvas) => !stale && setPhoto(canvas),
      () => !stale && setState('failed'),
    )
    return () => {
      stale = true
    }
  }, [file])

  // One worker per photo, so moving Detail does not run the model again.
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
    },
    [photo],
  )

  useEffect(() => {
    if (!photo) return
    const { width, height } = pageSize(photo)
    const small = canvasOf(width, height).getContext('2d')!
    small.drawImage(photo, 0, 0, width, height)
    worker.current ??= new Worker(new URL('../drawing/lineArt.worker.ts', import.meta.url), { type: 'module' })
    const id = ++request.current
    setState('busy')
    onDrawn(undefined)
    worker.current.onmessage = (e: MessageEvent<{ id: number; lines: Uint8Array }>) => {
      if (e.data.id !== request.current) return
      const canvas = view.current!
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
      paintLines(ctx, e.data.lines, width)
      setState('ready')
      onDrawn({ image: canvas.toDataURL('image/png').split(',')[1], width, height })
    }
    worker.current.postMessage({ id, rgba: small.getImageData(0, 0, width, height).data, w: width, h: height, detail })
  }, [photo, detail])

  return (
    <div className="space-y-2">
      {state === 'failed' ? <p className="text-sm text-red-600">Could not read that picture.</p> : null}
      {state === 'busy' && <Spinner label="Drawing the lines…" />}
      <canvas ref={view} className={`mx-auto max-h-72 max-w-full rounded-xl border border-black/10 ${state === 'ready' ? '' : 'hidden'}`} />
      <label className="flex items-center gap-3 text-sm">
        Detail
        <input type="range" min={0} max={100} value={Math.round(detail * 100)} onChange={(e) => setDetail(Number(e.target.value) / 100)} className="min-w-0 flex-1 accent-neutral-900" />
      </label>
    </div>
  )
}
