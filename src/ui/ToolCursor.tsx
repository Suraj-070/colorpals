import { forwardRef, useImperativeHandle, useRef, type PointerEvent } from 'react'
import type { Options } from '../canvas/engine'
import { art } from './ToolDrawer'

// Where each icon's painting tip is (in its 24 x 24 box), after turning it.
const TIPS: Record<Options['tool'], [x: number, y: number, turn?: number]> = {
  brush: [3, 19],
  crayon: [5.6, 18.4, -135],
  marker: [5.6, 18.4, -135],
  pencil: [4, 20],
  fill: [20, 19],
  eraser: [8, 20],
  eyedropper: [4, 21],
  glitter: [10, 11],
  neon: [4, 17],
  airbrush: [19, 5],
  watercolor: [5.6, 18.4, -135],
  pattern: [12, 12],
  gradient: [20, 19],
  sticker: [12, 12],
  shade: [12, 12],
  light: [12, 12],
  metallic: [4, 16],
  holo: [3, 18],
  smudge: [11, 4],
}
const SIZE = 34

export interface CursorHandle {
  move: (e: PointerEvent) => void
  hide: () => void
}

interface Props {
  tool: Options['tool']
  color: string
  width: () => number // brush width on screen, 0 for tools without one
}

/** The picked tool following a mouse or pen. Fingers would cover it, so touch has none. */
export const ToolCursor = forwardRef<CursorHandle, Props>(function ToolCursor({ tool, color, width }, ref) {
  const box = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLSpanElement>(null)

  useImperativeHandle(ref, () => ({
    move(e) {
      const el = box.current!
      // Only over the page itself, not over the panels floating on it.
      if (e.pointerType === 'touch' || !(e.target instanceof HTMLCanvasElement)) return void (el.style.display = 'none')
      const area = e.currentTarget.getBoundingClientRect()
      el.style.display = 'block'
      el.style.transform = `translate(${e.clientX - area.left}px, ${e.clientY - area.top}px)`
      const d = Math.max(6, width())
      Object.assign(ring.current!.style, { width: `${d}px`, height: `${d}px`, left: `${-d / 2}px`, top: `${-d / 2}px` })
    },
    hide() {
      box.current!.style.display = 'none'
    },
  }))

  const [x, y, turn] = TIPS[tool]
  const icon = tool === 'gradient' ? art(color).fill : art(color)[tool]
  return (
    <div ref={box} aria-hidden="true" data-cursor className="pointer-events-none absolute left-0 top-0 hidden">
      <span ref={ring} className="absolute rounded-full border border-neutral-900/70 shadow-[0_0_0_1px_rgba(255,255,255,.8)]" />
      <svg
        viewBox="0 0 24 24"
        width={SIZE}
        height={SIZE}
        className="absolute max-w-none text-neutral-900 drop-shadow-[0_0_2px_#fff]"
        style={{ left: (-x / 24) * SIZE, top: (-y / 24) * SIZE }}
        fill="#fff"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g transform={turn ? `rotate(${turn} 12 12)` : undefined}>{icon}</g>
      </svg>
    </div>
  )
})
