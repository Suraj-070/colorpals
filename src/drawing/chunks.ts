// Glitter and watercolour lay thousands of specks, and laying them all again on every
// frame made long strokes stutter. While one is being painted, the specks already down
// are kept and only new ones are added. They match the finished stroke exactly.
import { drawStroke } from './brush'
import { GRAINY, randomFrom, walk, type Walk } from './effects'
import { smooth } from './grain'
import type { Stroke } from './types'

const TAIL = 8 // newest points that are redrawn each time, as they may still change

export function createChunks() {
  const kept = [document.createElement('canvas'), document.createElement('canvas')]
  let key = ''
  let walks: ({ at: Walk; steps: number } | undefined)[] = []
  let edge: Stroke['points'][number] | undefined

  return (target: CanvasRenderingContext2D, stroke: Stroke) => {
    if ((stroke.tool !== 'glitter' && stroke.tool !== 'watercolor') || stroke.mirror || stroke.variant) return drawStroke(target, stroke, false)
    const brush = GRAINY[stroke.tool]
    const view = target.getTransform()
    const { width, height } = target.canvas
    const points = smooth(stroke.points, stroke.smoothing ?? 0)
    const settled = stroke.points.length - TAIL
    // A new stroke, a moved page, or a line straightened into a shape starts again.
    const next = `${stroke.id} ${view.a} ${view.b} ${view.e} ${view.f} ${width} ${height}`
    const reached = walks[0]?.at.next ?? 0
    if (next !== key || (reached && stroke.points[reached - 1] !== edge)) {
      key = next
      walks = []
      for (const canvas of kept) {
        canvas.width = width // also clears it
        canvas.height = height
      }
    }
    target.save()
    target.lineCap = target.lineJoin = 'round'
    brush.before?.(target, stroke, points)
    brush.layers.forEach((layer, i) => {
      const step = layer.step(stroke)
      const seed = stroke.seed + layer.seed
      // The random numbers carry on from wherever a number of steps had got to.
      const from = (steps: number) => randomFrom((seed + Math.imul(steps * layer.draws, 0x6d2b79f5)) >>> 0)
      const lay = (ctx: CanvasRenderingContext2D, start: { at: Walk; steps: number } | undefined, end: number) => {
        const dots: [number, number][] = []
        const at = walk(points, step, (x, y) => dots.push([x, y]), start?.at, end)
        ctx.save()
        layer.paint(ctx, stroke, from(start?.steps ?? 0), dots)
        ctx.restore()
        return { at, steps: (start?.steps ?? 0) + dots.length }
      }
      if (settled > (walks[i]?.at.next ?? 1)) {
        const ctx = kept[i].getContext('2d')!
        ctx.setTransform(view)
        walks[i] = lay(ctx, walks[i], settled)
      }
      if (walks[i]) {
        target.save()
        target.setTransform(1, 0, 0, 1, 0, 0)
        target.globalAlpha = 1
        target.drawImage(kept[i], 0, 0)
        target.restore()
      }
      lay(target, walks[i], points.length)
    })
    edge = stroke.points[(walks[0]?.at.next ?? 0) - 1]
    brush.after?.(target, stroke, points)
    target.restore()
  }
}
