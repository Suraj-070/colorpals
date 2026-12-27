export const PALETTES = {
  Basics: ['#e5484d', '#f76b15', '#f5c518', '#30a46c', '#2f6fed', '#8e4ec6', '#e93d82', '#8d5a3b', '#111111', '#8b8d98', '#d9d9e0', '#ffffff'],
  Pastels: ['#ffc2d1', '#ffd6a5', '#fdf0a6', '#caffbf', '#b8f2e6', '#a9d6ff', '#bdb2ff', '#e0bbe4', '#ffcfd2', '#d8f3dc', '#cde7f0', '#fff1e6'],
  Skin: ['#fbe3d1', '#f5cfb3', '#eebb99', '#e0a57e', '#d29066', '#bd7b50', '#a8673f', '#8f5533', '#754328', '#5c331f', '#442518', '#2f1a12'],
  Nature: ['#2d6a4f', '#52b788', '#95d5b2', '#606c38', '#87ceeb', '#0077b6', '#03045e', '#c2b280', '#8b5e34', '#6f4518', '#8d99ae', '#495057'],
  Animals: ['#d4a017', '#e8c07d', '#e36414', '#9a3412', '#7c5c46', '#3f2e22', '#9ca3af', '#4b5563', '#f4a9a8', '#f8f4e3', '#1f2937', '#b08968'],
  Neon: ['#ff206e', '#ff5400', '#ffea00', '#aaff00', '#39ff14', '#00f5d4', '#00e5ff', '#2979ff', '#651fff', '#d500f9', '#ff00a8', '#ff1744'],
  Seasons: ['#ffb7c5', '#8bc34a', '#ffd60a', '#00b4d8', '#bc4b00', '#d68c45', '#7f1d1d', '#606c38', '#caf0f8', '#90b8d8', '#c1121f', '#1b5e3a'],
}

const hex = (values: number[]) => '#' + values.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')

function hsl(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l)
  return hex([0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }))
}

/** Colours that go well with the one in hand. */
export function matching(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  const l = (max + min) / 2
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0
  const h = !d ? 0 : 60 * (max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4)
  const turned = [30, -30, 180, 150, 210, 120, 240].map((t) => hsl((h + t + 360) % 360, s, l))
  return [...new Set([color, ...turned, hsl((h + 360) % 360, s, Math.min(0.9, l + 0.25)), hsl((h + 360) % 360, s, Math.max(0.12, l - 0.25))])]
}

/** The main colours of a picture, most common first and not too alike. */
export async function fromPhoto(file: Blob) {
  const image = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, 64, 64)
  image.close()
  const data = ctx.getImageData(0, 0, 64, 64).data
  const groups = new Map<number, number[]>()
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5)
    const g = groups.get(key) ?? [0, 0, 0, 0]
    groups.set(key, [g[0] + data[i], g[1] + data[i + 1], g[2] + data[i + 2], g[3] + 1])
  }
  const picked: number[][] = []
  for (const [r, g, b, n] of [...groups.values()].sort((a, b) => b[3] - a[3])) {
    const c = [r / n, g / n, b / n]
    if (picked.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 55)) picked.push(c)
    if (picked.length === 10) break
  }
  return picked.map(hex)
}

/** The colour in hand from very light to very dark. */
export function shades(color: string) {
  const own = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  const toward = (end: number, t: number) => hex(own.map((v) => v + (end - v) * t))
  return [...new Set([...[0.8, 0.6, 0.4, 0.2].map((t) => toward(255, t)), color, ...[0.15, 0.3, 0.45, 0.6, 0.75].map((t) => toward(0, t))])]
}
