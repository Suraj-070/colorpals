import type { Options } from '../canvas/engine'
import { SHAPE_NAMES, type Shape } from '../drawing/shapes'

interface Props {
  options: Options
  second: boolean // gradient: the palette is setting the bottom colour
  onSecond: (second: boolean) => void
  onShape: (shape: Shape) => void
  onAngle: (angle: number) => void
}

export const SHAPE_ICONS: Record<Shape, string> = {
  star: 'M0-1L.26-.36L.95-.31L.43.14L.59.81L0 .45L-.59.81L-.43.14L-.95-.31L-.26-.36Z',
  heart: 'M0 .85C-.3 .6-1 .15-1-.35C-1-.95-.25-1.05 0-.5C.25-1.05 1-.95 1-.35C1 .15.3 .6 0 .85Z',
  flower: 'M-.4-.8a.4.4 0 0 1 .8 0a.4.4 0 0 1 .5.8a.4.4 0 0 1-.5.8a.4.4 0 0 1-.8 0a.4.4 0 0 1-.5-.8a.4.4 0 0 1 .5-.8Z',
  moon: 'M.35-.95A1 1 0 1 0 .95.35A.8 .8 0 0 1 .35-.95Z',
  cloud: 'M-.6 .5C-1.15 .5-1.15-.25-.55-.25C-.55-.85.3-.95.45-.35C1.15-.45 1.2.5.55.5Z',
  dot: 'M-.8 0a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0Z',
}

/** Floats over the page for the tools that need one more choice. */
export function ToolExtras({ options, second, onSecond, onShape, onAngle }: Props) {
  const { tool, color, color2, shape, angle = 0 } = options
  if (tool !== 'sticker' && tool !== 'pattern' && tool !== 'gradient') return null
  return (
    <div className="absolute inset-x-0 bottom-2 mx-auto flex w-fit max-w-[95%] flex-wrap items-center justify-center gap-1 rounded-3xl bg-white p-1.5 shadow-lg">
      {tool === 'gradient' ? (
        [false, true].map((isSecond) => (
          <button
            key={String(isSecond)}
            aria-pressed={second === isSecond}
            className={`flex h-10 items-center gap-2 rounded-full px-3 text-sm ${second === isSecond ? 'bg-neutral-900 text-white' : 'bg-neutral-100'}`}
            onClick={() => onSecond(isSecond)}
          >
            <span className="h-5 w-5 rounded-full border border-white" style={{ background: isSecond ? color2 : color }} />
            {isSecond ? 'Bottom' : 'Top'}
          </button>
        ))
      ) : (
        <>
          {SHAPE_NAMES.map((name) => (
            <button key={name} aria-label={name} aria-pressed={shape === name} className={`h-10 w-10 rounded-full ${shape === name ? 'bg-neutral-900 text-white' : 'bg-neutral-100'}`} onClick={() => onShape(name)}>
              <svg viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true" className="mx-auto h-6 w-6" fill="currentColor">
                <path d={SHAPE_ICONS[name]} />
              </svg>
            </button>
          ))}
          {tool === 'sticker' && (
            <label className="flex items-center gap-2 px-2 text-sm">
              Turn
              <input type="range" min={0} max={360} step={15} value={angle} onChange={(e) => onAngle(Number(e.target.value))} className="w-28 accent-neutral-900" />
            </label>
          )}
        </>
      )}
    </div>
  )
}
