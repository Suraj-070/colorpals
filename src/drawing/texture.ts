import { randomFrom } from './effects'

export const TEXTURES = { white: 'Smooth', cotton: 'Cotton', canvas: 'Canvas', kraft: 'Kraft' }
export type Texture = keyof typeof TEXTURES

const made = new Map<Texture, CanvasPattern>()

/** A tile to multiply over the paint; none for smooth paper. */
export function paperPattern(texture: Texture) {
  if (texture === 'white') return null
  let pattern = made.get(texture)
  if (pattern) return pattern
  const tile = document.createElement('canvas')
  tile.width = tile.height = 128
  const ctx = tile.getContext('2d')!
  ctx.fillStyle = texture === 'kraft' ? '#d9b98c' : '#ffffff'
  ctx.fillRect(0, 0, 128, 128)
  const random = randomFrom(11)
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(90,70,50,${random() * (texture === 'kraft' ? 0.3 : 0.13)})`
    const size = 1 + random() * 1.6
    ctx.fillRect(random() * 128, random() * 128, texture === 'kraft' ? size * 2 : size, size)
  }
  if (texture === 'canvas') {
    ctx.fillStyle = 'rgba(80,70,60,.09)'
    for (let i = 0; i < 128; i += 4) {
      ctx.fillRect(i, 0, 1.5, 128)
      ctx.fillRect(0, i, 128, 1.5)
    }
  }
  pattern = ctx.createPattern(tile, 'repeat')!
  made.set(texture, pattern)
  return pattern
}
