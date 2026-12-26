/** Per pixel: 1 = draw a line dot here, 2 = keep exactly this pixel. detail: 0 to 1. */
export function findEdges(rgba: Uint8ClampedArray, w: number, h: number, detail: number) {
  const n = w * h
  let gray = new Float32Array(n)
  for (let i = 0; i < n; i++) gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]

  // A picture that is mostly white is already a drawing: keep its own lines.
  // Edge detection would outline both sides of every one of them.
  if (gray.reduce((count, v) => count + (v > 225 ? 1 : 0), 0) > n * 0.6) {
    const limit = 130 + detail * 100 // more detail keeps fainter lines
    return Uint8Array.from(gray, (v) => (v < limit ? 2 : 0))
  }

  // Repeated small blurs remove texture and noise; more detail blurs less.
  let temp = new Float32Array(n)
  const passes = Math.round(10 - detail * 7)
  for (let pass = 0; pass < passes; pass++) {
    for (const step of [1, w]) {
      temp.set(gray)
      for (let i = step; i < n - step; i++) temp[i] = (gray[i - step] + 2 * gray[i] + gray[i + step]) / 4
      ;[gray, temp] = [temp, gray]
    }
  }

  const size = new Float32Array(n)
  const across = new Int32Array(n) // offset to the neighbour across the edge
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1]
      const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1]
      size[i] = Math.hypot(gx, gy)
      const ax = Math.abs(gx), ay = Math.abs(gy)
      across[i] = ay < ax * 0.414 ? 1 : ax < ay * 0.414 ? w : gx * gy > 0 ? w + 1 : w - 1
    }

  // Keep only the ridge of each edge.
  const thin: number[] = []
  for (let i = w; i < n - w; i++)
    if (size[i] > 8 && size[i] >= size[i - across[i]] && size[i] > size[i + across[i]]) thin.push(i)
  const sorted = thin.map((i) => size[i]).sort((a, b) => a - b)
  const rank = sorted[Math.floor(sorted.length * (0.92 - detail * 0.35))] ?? 20
  const high = Math.min(60, Math.max(20, rank)) // a clear edge always counts
  const weak = new Uint8Array(n)
  for (const i of thin) if (size[i] >= high * 0.4) weak[i] = 1

  // A line stays if it has a strong pixel and is long enough.
  const edges = new Uint8Array(n)
  const minLength = Math.round(60 - detail * 45)
  const around = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  for (const start of thin) {
    if (weak[start] !== 1 || size[start] < high) continue
    weak[start] = 2
    const line = [start]
    for (let head = 0; head < line.length; head++)
      for (const d of around)
        if (weak[line[head] + d] === 1) {
          weak[line[head] + d] = 2
          line.push(line[head] + d)
        }
    if (line.length >= minLength) for (const i of line) edges[i] = 1
  }
  return edges
}
