// Stickers and pattern stamps, drawn as vectors so every device shows the same thing.
// Each fits a circle of radius 1 around (0, 0).
const path = (build: (p: Path2D) => void) => {
  const p = new Path2D()
  build(p)
  return p
}

const star = path((p) => {
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2
    const r = i % 2 ? 0.45 : 1
    p.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  p.closePath()
})

const petals = path((p) => {
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    p.moveTo(Math.cos(a) * 0.6 + 0.4, Math.sin(a) * 0.6)
    p.arc(Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0.4, 0, Math.PI * 2)
  }
  p.moveTo(0.45, 0)
  p.arc(0, 0, 0.45, 0, Math.PI * 2)
})

export const SHAPES = {
  star: { d: star },
  heart: { d: new Path2D('M0 .85C-.3 .6-1 .15-1-.35C-1-.95-.25-1.05 0-.5C.25-1.05 1-.95 1-.35C1 .15.3 .6 0 .85Z') },
  flower: { d: petals },
  moon: { d: new Path2D('M.35-.95A1 1 0 1 0 .95.35A.8 .8 0 0 1 .35-.95Z') },
  cloud: { d: new Path2D('M-.6 .5C-1.15 .5-1.15-.25-.55-.25C-.55-.85.3-.95.45-.35C1.15-.45 1.2.5.55.5Z') },
  dot: { d: path((p) => p.arc(0, 0, 0.8, 0, Math.PI * 2)) },
}

export type Shape = keyof typeof SHAPES
export const SHAPE_NAMES = Object.keys(SHAPES) as Shape[]

export function drawShape(ctx: CanvasRenderingContext2D, name: string | undefined, x: number, y: number, radius: number, angle: number, color: string) {
  const { d } = SHAPES[name as Shape] ?? SHAPES.star
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(radius, radius)
  ctx.fillStyle = color
  ctx.fill(d)
  ctx.restore()
}
