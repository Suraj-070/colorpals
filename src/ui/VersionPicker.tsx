import { useEffect, useRef } from 'react'
import { drawStroke } from '../drawing/brush'
import type { Point } from '../drawing/types'
import { VERSIONS, type Versioned } from '../drawing/versions'

// A wave with a press in the middle, so each version shows its character.
const WAVE: Point[] = Array.from({ length: 40 }, (_, i) => [12 + i * 3.5, 24 - Math.sin((i / 39) * Math.PI * 2) * 11, 0.3 + Math.sin((i / 39) * Math.PI) * 0.6, i * 12])

function Sample({ tool, variant, color }: { tool: Versioned; variant?: string; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, 160, 48)
    drawStroke(ctx, { id: 'sample', userId: '', tool, variant, color, size: tool === 'brush' ? 14 : 6, opacity: 1, smoothing: 0, points: WAVE, seed: 7, hasPressure: true, regionClip: null, order: null }, true)
  }, [tool, variant, color])
  return <canvas ref={canvas} width={320} height={96} aria-hidden="true" className="h-12 w-full" />
}

interface Props {
  tool: Versioned
  color: string
  picked?: string
  onPick: (id: string) => void
  onClose: () => void
}

export function VersionPicker({ tool, color, picked, onPick, onClose }: Props) {
  return (
    <>
      <div className="absolute inset-0" onPointerDown={(e) => (e.stopPropagation(), onClose())} />
      <div role="group" aria-label={`${tool} versions`} className="absolute inset-x-2 bottom-2 mx-auto grid max-w-md grid-cols-2 gap-1 rounded-3xl bg-white p-2 shadow-xl">
        {VERSIONS[tool].map((v, i) => {
          const active = picked ? v.id === picked : i === 0
          return (
            <button key={v.id} aria-pressed={active} className={`rounded-2xl p-1.5 text-sm font-medium ${active ? 'bg-neutral-900 text-white' : 'bg-neutral-100'}`} onClick={() => onPick(v.id)}>
              <span className="block rounded-xl bg-white">
                <Sample tool={tool} variant={i ? v.id : undefined} color={color === '#ffffff' ? '#1c1c1e' : color} />
              </span>
              {v.name}
            </button>
          )
        })}
      </div>
    </>
  )
}
