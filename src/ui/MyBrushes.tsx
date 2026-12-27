import { useState } from 'react'
import type { Options } from '../canvas/engine'

export interface Brush {
  tool: Options['tool']
  size: number
  opacity: number
  color: string
}

const KEY = 'colorpals.brushes'
const MAX = 8

function load(): Brush[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

/** Saved tool, size, strength and colour, to switch back to in one tap. */
export function MyBrushes({ current, onPick, onClose }: { current: Brush; onPick: (brush: Brush) => void; onClose: () => void }) {
  const [list, setList] = useState(load)
  const keep = (next: Brush[]) => {
    setList(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // private mode: keep it for this visit only
    }
  }
  return (
    <div className="pop absolute inset-x-2 top-2 z-10 rounded-3xl bg-white p-3 shadow-lg" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">My brushes</h2>
        <button className="px-2 text-sm text-neutral-500" onClick={onClose}>Close</button>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {list.map((brush, i) => (
          <span key={i} className="flex items-center rounded-full bg-neutral-100">
            <button className="flex h-10 items-center gap-2 pl-2 pr-1 text-xs font-medium capitalize" onClick={() => onPick(brush)}>
              <span aria-hidden="true" className="h-6 w-6 rounded-full border border-black/10" style={{ background: brush.color, opacity: brush.opacity }} />
              {brush.tool} {Math.round(brush.size)}
            </button>
            <button aria-label={`Delete brush ${i + 1}`} className="h-10 px-2 text-neutral-500" onClick={() => keep(list.filter((_, j) => j !== i))}>×</button>
          </span>
        ))}
        {list.length < MAX && (
          <button className="h-10 rounded-full bg-neutral-900 px-4 text-xs font-medium text-white" onClick={() => keep([...list, current])}>
            + Save current
          </button>
        )}
      </div>
    </div>
  )
}
