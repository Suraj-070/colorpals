import { useEffect, useRef, useState } from 'react'
import { toast } from './feedback'

const FRAME_MS = 130
const HOLD = 12 // frames the finished picture stays

/** Plays a painting's snapshots, and can save them as a video. */
export function Replay({ frames, onClose }: { frames: Blob[]; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [run, setRun] = useState(0)
  const [saving, setSaving] = useState(false)
  const video = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream

  useEffect(() => {
    let stopped = false
    let timer = 0
    let recorder: MediaRecorder | undefined
    Promise.all(frames.map((f) => createImageBitmap(f))).then((pictures) => {
      if (stopped) return
      const el = canvas.current!
      el.width = pictures[0].width
      el.height = pictures[0].height
      const ctx = el.getContext('2d')!
      ctx.drawImage(pictures[0], 0, 0)
      if (saving) {
        const type = ['video/mp4', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
        recorder = new MediaRecorder(el.captureStream(30), type ? { mimeType: type } : undefined)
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
      let i = 0
      timer = window.setInterval(() => {
        ctx.drawImage(pictures[Math.min(i, pictures.length - 1)], 0, 0)
        if (++i >= pictures.length + HOLD) {
          clearInterval(timer)
          recorder?.stop()
        }
      }, FRAME_MS)
    }, () => toast('Could not play the replay.'))
    return () => {
      stopped = true
      clearInterval(timer)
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
