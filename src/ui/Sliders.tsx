import type { Options } from '../canvas/engine'

interface Props {
  easy: boolean
  tool: Options['tool']
  size: number
  opacity: number
  onSize: (size: number) => void
  onOpacity: (opacity: number) => void
  smoothing: number
  onSmoothing: (smoothing: number) => void
}

// Fixed height, so the page does not jump when the tool changes.
export function Sliders({ easy, tool, size, opacity, onSize, onOpacity, smoothing, onSmoothing }: Props) {
  const sized = tool !== 'fill' && tool !== 'gradient' && tool !== 'eyedropper'
  const faded = !easy && tool !== 'eraser' && tool !== 'eyedropper' && tool !== 'sticker'
  const row = 'flex min-w-0 flex-1 flex-col text-[0.6875rem] text-neutral-600 side:flex-none side:text-sm'
  return (
    <div className="mx-auto flex h-11 max-w-md items-center gap-3 px-4 side:h-36 side:flex-col side:items-stretch side:justify-start">
      {sized && (
        <label className={row}>
          <span className="flex justify-between gap-1">
            Size
            <output className="tabular-nums">{size}</output>
          </span>
          <input type="range" min={4} max={tool === 'sticker' ? 200 : 120} value={size} onChange={(e) => onSize(Number(e.target.value))} className="min-w-0 accent-neutral-900" />
        </label>
      )}
      {faded && (
        <label className={row}>
          <span className="flex justify-between gap-1">
            Opacity
            <output className="tabular-nums">{Math.round(opacity * 100)}%</output>
          </span>
          <input type="range" min={10} max={100} value={Math.round(opacity * 100)} onChange={(e) => onOpacity(Number(e.target.value) / 100)} className="min-w-0 accent-neutral-900" />
        </label>
      )}
      {!easy && sized && tool !== 'sticker' && (
        <label className={row}>
          <span className="flex justify-between gap-1">
            Smoothing
            <output className="tabular-nums">{Math.round(smoothing * 100)}%</output>
          </span>
          <input type="range" min={0} max={100} value={Math.round(smoothing * 100)} onChange={(e) => onSmoothing(Number(e.target.value) / 100)} className="min-w-0 accent-neutral-900" />
        </label>
      )}
      {tool === 'gradient' && !faded && <p className="w-full text-center text-sm text-neutral-600">Tap a shape to blend two colours</p>}
      {tool === 'eyedropper' && <p className="w-full text-center text-sm text-neutral-600">Tap the page to pick a colour</p>}
    </div>
  )
}
