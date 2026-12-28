// Graphite grain, so pencil strokes already on a page still look right.
const grains = new Map<string, CanvasPattern>()
/** Speckled colour, so paper shows through like it does between graphite flakes. */
export function grain(ctx: CanvasRenderingContext2D, color: string) {
  let pattern = grains.get(color)
  if (pattern) return pattern
  const tile = document.createElement('canvas')
  tile.width = tile.height = 96
  const t = tile.getContext('2d')!
  t.fillStyle = color
  let seed = 7 // the same speckle on every screen
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      const r = random()
      t.globalAlpha = r < 0.12 ? 0.08 : 0.55 + r * 0.45
      t.fillRect(x, y, 1, 1)
    }
  pattern = ctx.createPattern(tile, 'repeat')!
  pattern.setTransform(new DOMMatrix().scale(0.5)) // fine grain, fixed to the paper
  grains.set(color, pattern)
  return pattern
}
