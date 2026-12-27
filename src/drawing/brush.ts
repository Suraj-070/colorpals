import getStroke from 'perfect-freehand'
import { drawEffect } from './effects'
import { drawGrain } from './grain'
import { drawVersion } from './versions'
import type { Stroke } from './types'

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, complete: boolean): void {
  if (stroke.mirror) {
    const [copies, x, y] = stroke.mirror
    for (let i = 0; i < copies; i++) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate((i * Math.PI * 2) / copies)
      ctx.translate(-x, -y)
      drawStroke(ctx, { ...stroke, mirror: undefined }, complete)
      ctx.restore()
    }
    return
  }
  if (stroke.tool === 'fill' || stroke.tool === 'gradient' || stroke.tool === 'smudge' || drawEffect(ctx, stroke) || drawVersion(ctx, stroke, complete)) return
  if (stroke.tool === 'crayon' || stroke.tool === 'pencil') return drawGrain(ctx, stroke, stroke.tool)
  const marker = stroke.tool === 'marker' || stroke.tool === 'eraser' // even width, no taper
  const outline = getStroke(stroke.points.map(([x, y, pressure]) => [x, y, pressure]), {
    size: stroke.size,
    thinning: marker ? 0 : 0.3,
    smoothing: 0.6,
    streamline: (stroke.smoothing ?? 0.5) * 0.7, // higher is smoother but lags behind the finger
    simulatePressure: !stroke.hasPressure,
    last: complete,
  })
  if (outline.length < 2) return

  const path = new Path2D()
  path.moveTo(outline[0][0], outline[0][1])
  for (let i = 0; i < outline.length; i++) {
    const [x, y] = outline[i]
    const [nx, ny] = outline[(i + 1) % outline.length]
    path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
  }
  path.closePath()

  ctx.fillStyle = stroke.color
  ctx.fill(path)
}
