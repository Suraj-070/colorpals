import { LINE, PAGE_H } from '../pages/pages'
import { savePhoto } from './db'

const MAX = PAGE_H * 2 // longest side kept, matches the paint bitmap

export function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  return canvas
}

/** Upright and resized. Redrawing drops location and all other metadata. */
export async function readPhoto(file: Blob) {
  const decode = (blob: Blob) => createImageBitmap(blob, { imageOrientation: 'from-image' })
  const image = await decode(file).catch(async () => {
    // Most likely HEIC in a browser that cannot read it.
    const { default: heic2any } = await import('heic2any')
    return decode((await heic2any({ blob: file, toType: 'image/jpeg' })) as Blob)
  })
  const k = Math.min(1, MAX / Math.max(image.width, image.height))
  const canvas = canvasOf(image.width * k, image.height * k)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff' // transparent PNGs would turn black as JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return canvas
}

/** Page size for a picture: longest side matches a coloring page. */
export function pageSize({ width, height }: { width: number; height: number }) {
  const k = PAGE_H / Math.max(width, height)
  return { width: Math.round(width * k), height: Math.round(height * k) }
}

export const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode picture'))), type, 0.9),
  )

/** Saves line art, with the photo behind it if it is to be painted over. Returns the new id. */
export async function addPhoto(outline: HTMLCanvasElement, photo?: HTMLCanvasElement) {
  const id = `photo-${Date.now().toString(36)}`
  await savePhoto(id, {
    outline: await toBlob(outline, 'image/png'),
    photo: photo && (await toBlob(photo, 'image/jpeg')),
    ...pageSize(outline),
  })
  return id
}

/** Draws what the line-art worker found. */
export function paintLines(ctx: CanvasRenderingContext2D, lines: Uint8Array, width: number) {
  ctx.fillStyle = '#111'
  ctx.beginPath()
  lines.forEach((edge, i) => {
    if (!edge) return
    const x = i % width
    const y = (i / width) | 0
    if (edge === 2) return ctx.rect(x, y, 1, 1)
    ctx.moveTo(x + LINE * 0.375, y)
    ctx.arc(x, y, LINE * 0.375, 0, Math.PI * 2)
  })
  ctx.fill()
}
