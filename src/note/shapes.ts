import type { Ink } from './ink'

export const FIGURES = ['line', 'arrow', 'box', 'circle'] as const
export type Figure = (typeof FIGURES)[number]

/** The points of a shape dragged from a to b, close together so the corners stay sharp. */
export function figure(kind: Figure, a: [number, number], b: [number, number]): Ink['points'] {
  const [x0, y0] = a
  const [x1, y1] = b
  const through = (corners: [number, number][]) =>
    corners.slice(1).flatMap(([x, y], i) => {
      const [px, py] = corners[i]
      const steps = Math.max(2, Math.ceil(Math.hypot(x - px, y - py) / 3))
      return Array.from({ length: steps + 1 }, (_, n): Ink['points'][number] => [px + ((x - px) * n) / steps, py + ((y - py) * n) / steps, 0.5])
    })
  if (kind === 'line') return through([a, b])
  if (kind === 'box') return through([a, [x1, y0], b, [x0, y1], a])
  if (kind === 'arrow') {
    const angle = Math.atan2(y1 - y0, x1 - x0)
    const head = Math.min(26, Math.hypot(x1 - x0, y1 - y0) * 0.35)
    const barb = (turn: number): [number, number] => [x1 - head * Math.cos(angle + turn), y1 - head * Math.sin(angle + turn)]
    return through([a, b, barb(0.5), b, barb(-0.5)])
  }
  const [cx, cy, rx, ry] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2]
  return Array.from({ length: 97 }, (_, i): Ink['points'][number] => [cx + rx * Math.cos((i / 96) * Math.PI * 2), cy + ry * Math.sin((i / 96) * Math.PI * 2), 0.5])
}
