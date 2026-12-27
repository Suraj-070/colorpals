import type { ReactNode } from 'react'
import type { Options } from '../canvas/engine'
import { useScrollFade } from './useScrollFade'

// 24 x 24 icons. `c` is the selected colour, shown on the part that paints.
export const art = (c: string): Record<Options['tool'], ReactNode> => ({
  brush: (
    <>
      <path d="M20 3l1 1-8 10-3-3z" />
      <path d="M10 12c-4 0-3 5-7 7 4 3 10 1 10-4z" fill={c} />
    </>
  ),
  crayon: (
    <>
      <path d="M8 9l4-6 4 6z" fill={c} />
      <path d="M7 9h10v12H7z" fill={c} />
      <path d="M7 12h10M7 18h10" />
    </>
  ),
  marker: (
    <>
      <path d="M10 7V4l4-2v5z" fill={c} />
      <path d="M8 7h8v4H8z" />
      <rect x="6" y="11" width="12" height="11" rx="2" />
      <path d="M6 15h12v3H6z" fill={c} />
    </>
  ),
  pencil: (
    <>
      <path d="M4 20l1-5L16 4l4 4L9 19z" />
      <path d="M4 20l1-5 4 4z" fill={c} />
      <path d="M13 7l4 4" />
    </>
  ),
  fill: (
    <>
      <path d="M11 3l8 8-7 7a2 2 0 0 1-3 0l-5-5a2 2 0 0 1 0-3z" />
      <path d="M4 12h14l-6 6a2 2 0 0 1-3 0z" fill={c} />
      <path d="M20 15s2 2.500 2 4a2 2 0 0 1-4 0c0-1.500 2-4 2-4z" fill={c} />
    </>
  ),
  eraser: (
    <>
      <path d="M4 15L14 5l6 6-9 9H8z" />
      <path d="M9 10l6 6M11 20h10" />
    </>
  ),
  glitter: (
    <>
      <path d="M10 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill={c} />
      <path d="M18 15l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
    </>
  ),
  neon: (
    <>
      <path d="M4 17C8 3 14 23 20 8" stroke={c} strokeWidth="6" opacity=".35" />
      <path d="M4 17C8 3 14 23 20 8" />
    </>
  ),
  airbrush: (
    <>
      <rect x="6" y="10" width="8" height="12" rx="2" fill={c} />
      <path d="M8 10V6h4v4M15 5h.1M18 3h.1M18 7h.1M21 5h.1M21 9h.1" />
    </>
  ),
  watercolor: (
    <>
      <path d="M12 3s7 8 7 12a7 7 0 0 1-14 0c0-4 7-12 7-12z" fill={c} />
      <path d="M9 15a3 3 0 0 0 3 3" />
    </>
  ),
  pattern: (
    <>
      <circle cx="5" cy="18" r="2.500" fill={c} />
      <circle cx="12" cy="12" r="2.500" fill={c} />
      <circle cx="19" cy="6" r="2.500" fill={c} />
    </>
  ),
  gradient: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M4 12h16v5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill={c} />
      <path d="M4 9h16" stroke={c} strokeDasharray="2 2" />
    </>
  ),
  shade: (
    <>
      <circle cx="12" cy="12" r="9" fill={c} />
      <path d="M12 3a9 9 0 0 1 0 18z" fill="#000" opacity=".45" />
    </>
  ),
  light: (
    <>
      <circle cx="12" cy="12" r="5" fill={c} />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" />
    </>
  ),
  metallic: (
    <>
      <path d="M4 16l8-12 8 12-8 5z" fill={c} />
      <path d="M12 4l-2 12 2 5M4 16h16" />
    </>
  ),
  holo: (
    <>
      <path d="M3 18a9 9 0 0 1 18 0" stroke="#e11d48" strokeWidth="2.5" />
      <path d="M6 18a6 6 0 0 1 12 0" stroke="#f59e0b" strokeWidth="2.5" />
      <path d="M9 18a3 3 0 0 1 6 0" stroke="#0ea5e9" strokeWidth="2.5" />
    </>
  ),
  smudge: (
    <>
      <path d="M9 21c-3-2-4-6-2-8l2 1V5a2 2 0 0 1 4 0v6l4 1a2 2 0 0 1 2 2c0 4-2 7-5 7z" />
      <path d="M3 6c2-2 4-2 6 0" stroke={c} strokeWidth="3" />
    </>
  ),
  sticker: (
    <>
      <path d="M4 4h16v10l-6 6H4z" />
      <path d="M20 14h-6v6" />
      <path d="M11 7l1.500 3 3 .500-2.200 2 .500 3-2.800-1.500-2.800 1.500.500-3-2.200-2 3-.500z" fill={c} />
    </>
  ),
  eyedropper: (
    <>
      <path d="M15 4a2.800 2.800 0 0 1 5 5l-3 3-5-5z" />
      <path d="M10 7l7 7M13 10l-8 8-1 3 3-1 8-8" />
      <path d="M5 18l-1 3 3-1 3-3H7z" fill={c} />
    </>
  ),
})

const EASY: Options['tool'][] = ['brush', 'crayon', 'marker', 'fill', 'eraser', 'glitter', 'sticker']
const ARTIST: Options['tool'][] = ['brush', 'crayon', 'marker', 'pencil', 'fill', 'eraser', 'eyedropper', 'glitter', 'neon', 'airbrush', 'watercolor', 'pattern', 'gradient']
const PRO: Options['tool'][] = [...ARTIST.slice(0, 4), 'shade', 'light', 'metallic', 'holo', 'smudge', ...ARTIST.slice(4)]
export const toolsFor = (easy: boolean, pro = false) => (easy ? EASY : pro ? PRO : ARTIST)
const NAMES: Record<Options['tool'], string> = { brush: 'Brush', crayon: 'Crayon', marker: 'Marker', pencil: 'Pencil', fill: 'Fill', eraser: 'Eraser', eyedropper: 'Picker', glitter: 'Glitter', neon: 'Neon', airbrush: 'Spray', watercolor: 'Water', pattern: 'Pattern', gradient: 'Blend', sticker: 'Sticker', shade: 'Shadow', light: 'Light', metallic: 'Metal', holo: 'Holo', smudge: 'Smudge' }

interface Props {
  easy: boolean
  pro?: boolean
  tool: Options['tool']
  color: string
  onPick: (tool: Options['tool']) => void
  versionName?: (tool: Options['tool']) => string | undefined // Pro mode
}

export function ToolDrawer({ easy, pro, tool, color, onPick, versionName }: Props) {
  const drawings = art(color)
  const fade = useScrollFade()
  return (
    <div ref={fade} className="flex justify-[safe_center] gap-0.5 overflow-x-auto border-b border-black/5 px-1 pb-1.5 side:grid side:grid-cols-5 side:gap-1.5 side:overflow-visible side:px-3 side:pb-3">
      {toolsFor(easy, pro).map((name) => (
        <button
          key={name}
          aria-label={name}
          aria-pressed={tool === name}
          className={`flex min-w-12 max-w-16 flex-1 shrink-0 flex-col items-center gap-1 rounded-2xl py-1.5 text-[0.625rem] font-medium side:max-w-none ${tool === name ? 'bg-accent text-white shadow-md' : 'text-neutral-700 hover:bg-neutral-100'}`}
          onClick={() => onPick(name)}
        >
          <span className="rounded-lg bg-white p-0.5 text-neutral-800">
            <svg viewBox="0 0 24 24" aria-hidden="true" className={easy ? 'h-8 w-8' : 'h-6 w-6'} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              {drawings[name]}
            </svg>
          </span>
          <span>
            {NAMES[name]}
            {versionName?.(name) !== undefined && <span aria-hidden="true"> ▾</span>}
            {/* A hint that another tap opens the sliders */}
            {tool === name && versionName?.(name) === undefined && <span aria-hidden="true" className="side:hidden"> ▴</span>}
          </span>
          {versionName && <span aria-hidden="true" className="h-2.5 max-w-full truncate text-[0.5625rem] leading-none opacity-70">{versionName(name)}</span>}
        </button>
      ))}
    </div>
  )
}
