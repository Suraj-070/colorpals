import type { Point } from './types'

/** A clean line or ellipse if the stroke was clearly meant as one, else null. */
export function snapShape(points: Point[]): Point[] | null {
  if (points.length < 8) return null
  const [first, last] = [points[0], points[points.length - 1]]
  let length = 0
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  const chord = Math.hypot(last[0] - first[0], last[1] - first[1])
  const at = (x: number, y: number, t: number): Point => [x, y, 0.6, first[3] + t * (last[3] - first[3])]

  if (chord > 40) {
    const off = points.map((p) => Math.abs((last[0] - first[0]) * (first[1] - p[1]) - (first[0] - p[0]) * (last[1] - first[1])) / chord)
    if (Math.max(...off) < chord * 0.09 && length < chord * 1.3)
      return Array.from({ length: 24 }, (_, i) => at(first[0] + ((last[0] - first[0]) * i) / 23, first[1] + ((last[1] - first[1]) * i) / 23, i / 23))
  }

  if (length < 90 || chord > length * 0.2) return null // not closed
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2
  let rx = (Math.max(...xs) - Math.min(...xs)) / 2
  let ry = (Math.max(...ys) - Math.min(...ys)) / 2
  if (rx < 12 || ry < 12) return null
  const error = points.reduce((sum, p) => sum + Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1), 0) / points.length
  if (error > 0.14) return null
  if (Math.abs(rx - ry) < Math.max(rx, ry) * 0.15) rx = ry = (rx + ry) / 2 // near enough a circle
  return Array.from({ length: 73 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2
    return at(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, i / 72)
  })
}
