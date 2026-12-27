import { along } from './effects'
import type { Point, Stroke } from './types'

const canvas = document.createElement('canvas')
const patch = canvas.getContext('2d', { willReadFrequently: false })!

/**
 * Drags the paint already on target along the points, so colours run into each other.
 * target is the paint bitmap, res pixels per page pixel. mask keeps it inside one shape.
 */
export function smudge(target: CanvasRenderingContext2D, stroke: Stroke, points: Point[], res: number, mask?: { canvas: HTMLCanvasElement; x: number; y: number }) {
  if (points.length < 2) return
  const d = Math.max(4, Math.round(stroke.size * res))
  if (canvas.width !== d) canvas.width = canvas.height = d
  let from: [number, number] | null = null
  along(points, Math.max(2, stroke.size / 8), (x, y) => {
    if (from) {
      patch.globalCompositeOperation = 'source-over'
      patch.clearRect(0, 0, d, d)
      patch.drawImage(target.canvas, from[0] * res - d / 2, from[1] * res - d / 2, d, d, 0, 0, d, d)
      // Round with a soft edge.
      const fade = patch.createRadialGradient(d / 2, d / 2, 0, d / 2, d / 2, d / 2)
      fade.addColorStop(0.3, '#000')
      fade.addColorStop(1, 'rgba(0,0,0,0)')
      patch.globalCompositeOperation = 'destination-in'
      patch.fillStyle = fade
      patch.fillRect(0, 0, d, d)
      if (mask) patch.drawImage(mask.canvas, (mask.x - x) * res + d / 2, (mask.y - y) * res + d / 2, mask.canvas.width * res, mask.canvas.height * res)
      target.save()
      target.setTransform(1, 0, 0, 1, 0, 0)
      target.globalCompositeOperation = 'source-over'
      target.globalAlpha = stroke.opacity * 0.7
      target.drawImage(canvas, x * res - d / 2, y * res - d / 2)
      target.restore()
    }
    from = [x, y]
  })
}
