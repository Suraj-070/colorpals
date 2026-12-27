import type { Point } from './types'

/**
 * A short guess at where the finger is heading, for the preview only. Uses the browser's own
 * prediction when there is one, otherwise carries on at the latest speed.
 */
export function ahead(points: Point[], guessed: Point[]): Point[] {
  if (guessed.length) return guessed
  const last = points[points.length - 1]
  let i = points.length - 2
  while (i > 0 && last[3] - points[i][3] < 24) i--
  const from = points[i]
  if (!from) return []
  const dt = last[3] - from[3]
  if (dt <= 0 || dt > 80) return [] // resting, or too long ago to say
  const k = 14 / dt // about one frame ahead
  const dx = (last[0] - from[0]) * k
  const dy = (last[1] - from[1]) * k
  const far = Math.hypot(dx, dy)
  if (far < 1) return []
  const cap = Math.min(1, 28 / far)
  return [[last[0] + dx * cap, last[1] + dy * cap, last[2], last[3] + 14, last[4]]]
}
