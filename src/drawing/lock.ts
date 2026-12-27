import type { Stroke } from './types'

/**
 * Where a colour-locked stroke may go: the pixels of source that match the colour it started on
 * (or bare paper, if it started there). x, y, w, h are in source pixels.
 */
export function lockMask(source: CanvasRenderingContext2D, lock: NonNullable<Stroke['lock']>, x: number, y: number, w: number, h: number) {
  const data = source.getImageData(x, y, w, h)
  const p = data.data
  const [r, g, b, a] = lock
  for (let i = 0; i < p.length; i += 4) {
    const keep = a < 40 ? p[i + 3] < 60 : p[i + 3] >= 40 && Math.abs(p[i] - r) + Math.abs(p[i + 1] - g) + Math.abs(p[i + 2] - b) < 90
    p[i + 3] = keep ? 255 : 0
  }
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.putImageData(data, 0, 0)
  return canvas
}
