import { useEffect, useRef, useState } from 'react'
import { toast } from './feedback'

const PLAY_MS = 15000 // aim for the whole painting, within the step limits below
const HOLD_MS = 1800 // the finished picture stays

/** Plays a painting's snapshots, and can save them as a video. */
export function Replay({ frames, onClose }: { frames: Blob[]; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [run, setRun] = useState(0)
  const [saving, setSaving] = useState(false)
  const video = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream

  useEffect(() => {
    let stopped = false
    let tick = 0
    let recorder: MediaRecorder | undefined
    /** Calls `paint` on every screen frame for `ms`, with how far along it is (0 to 1). */
    const animate = (ms: number, paint: (done: number) => void) =>
      new Promise<void>((resolve) => {
        const start = performance.now()
        const step = () => {
          if (stopped) return
          const done = Math.min(1, (performance.now() - start) / ms)
          paint(done)
          if (done < 1) tick = requestAnimationFrame(step)
          else resolve()
        }
        step()
      })

    const play = async () => {
      // The newest snapshot sets the size: older ones may be smaller.
      const newest = await createImageBitmap(frames[frames.length - 1])
      // Only two are decoded at a time, so long replays don't run a phone out of memory.
      let shown = await createImageBitmap(frames[0])
      if (stopped) return
      const el = canvas.current!
      el.width = newest.width
      el.height = newest.height
      newest.close()
      const ctx = el.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      const draw = (picture: ImageBitmap, alpha = 1) => {
        ctx.globalAlpha = alpha
        ctx.drawImage(picture, 0, 0, el.width, el.height)
      }
      draw(shown)
      if (saving) {
        const type = ['video/mp4', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
        recorder = new MediaRecorder(el.captureStream(30), { ...(type && { mimeType: type }), videoBitsPerSecond: 8_000_000 })
        const parts: Blob[] = []
        recorder.ondataavailable = (e) => parts.push(e.data)
        recorder.onstop = () => {
          if (stopped) return
          const kind = recorder!.mimeType.includes('mp4') ? 'mp4' : 'webm'
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob(parts, { type: `video/${kind}` }))
          link.download = `colorpals-replay.${kind}`
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 5000)
          setSaving(false)
          toast('Video saved to your downloads')
        }
        recorder.start()
      }
      const stepMs = Math.min(280, Math.max(120, PLAY_MS / Math.max(1, frames.length - 1)))
      for (const frame of frames.slice(1)) {
        const next = await createImageBitmap(frame)
        if (stopped) return
        // Each snapshot fades into the next, so paint flows in instead of jumping.
        await animate(stepMs, (done) => {
          draw(shown)
          draw(next, done)
        })
        shown.close()
        shown = next
      }
      await animate(HOLD_MS, () => draw(shown)) // keeps drawing so the video gets the ending
      recorder?.stop()
    }
    play().catch(() => toast('Could not play the replay.'))
    return () => {
      stopped = true
      cancelAnimationFrame(tick)
      if (recorder?.state === 'recording') recorder.stop()
    }
  }, [frames, run, saving])

  const button = 'h-11 rounded-full bg-white px-5 text-sm font-medium text-neutral-900 disabled:opacity-50'
  return (
    <div role="dialog" aria-modal="true" aria-label="Time-lapse replay" className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-black/80 p-4">
      <canvas ref={canvas} className="max-h-[75%] max-w-full rounded-2xl bg-white" />
      <div className="flex gap-2">
        <button className={button} disabled={saving} onClick={() => setRun(run + 1)}>Play again</button>
        {video && <button className={button} disabled={saving} onClick={() => setSaving(true)}>{saving ? 'Recording…' : 'Save video'}</button>}
        <button className={button} onClick={onClose}>Close</button>
      </div>
    </div>
  )
}
