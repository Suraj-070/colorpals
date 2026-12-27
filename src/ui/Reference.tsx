import { useRef, useState } from 'react'

/** A picture pinned over the page: drag to move it, tap it to pick up a colour. */
export function Reference({ src, onColor, onClose }: { src: string; onColor: (color: string) => void; onClose: () => void }) {
  const [at, setAt] = useState({ x: 8, y: 8 })
  const [large, setLarge] = useState(false)
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean }>(undefined)

  const pick = (img: HTMLImageElement, clientX: number, clientY: number) => {
    const box = img.getBoundingClientRect()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')!
    const x = ((clientX - box.left) / box.width) * img.naturalWidth
    const y = ((clientY - box.top) / box.height) * img.naturalHeight
    ctx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    onColor('#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''))
  }

  return (
    <div className="absolute z-10 overflow-hidden rounded-2xl bg-white shadow-lg" style={{ left: at.x, top: at.y, width: large ? 240 : 130 }} onPointerDown={(e) => e.stopPropagation()}>
      <img
        src={src}
        alt="Reference"
        draggable={false}
        className="block max-h-72 w-full touch-none select-none object-contain"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY, left: at.x, top: at.y, moved: false }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true
          if (!d.moved) return
          // Never dragged so far that it cannot be caught again.
          const area = e.currentTarget.parentElement!.parentElement!
          const within = (v: number, max: number) => Math.min(Math.max(0, max), Math.max(0, v))
          setAt({ x: within(d.left + e.clientX - d.x, area.clientWidth - 60), y: within(d.top + e.clientY - d.y, area.clientHeight - 60) })
        }}
        onPointerUp={(e) => {
          if (drag.current && !drag.current.moved) pick(e.currentTarget, e.clientX, e.clientY)
          drag.current = undefined
        }}
        onPointerCancel={() => (drag.current = undefined)}
      />
      <div className="flex justify-between text-xs font-medium">
        <button className="flex-1 py-2" onClick={() => setLarge(!large)}>{large ? 'Smaller' : 'Bigger'}</button>
        <button className="flex-1 py-2" onClick={onClose}>Remove</button>
      </div>
    </div>
  )
}
