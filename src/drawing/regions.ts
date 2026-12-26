export const GAP = 3 // closes line gaps up to about twice this, in page pixels
const GROW = GAP + 4 // pushes colour back under the line, so there is no white halo

export interface Regions {
  labels: Int32Array
  boxes: [x0: number, y0: number, x1: number, y1: number][] // index = label
}

/** alpha: line art opacity per pixel. Label 0 means no region. */
export function findRegions(alpha: Uint8Array, w: number, h: number): Regions {
  const n = w * h
  const wall = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    if (alpha[i] < 128) continue
    const x = i % w
    const y = (i / w) | 0
    for (let dy = -GAP; dy <= GAP; dy++)
      for (let dx = -GAP; dx <= GAP; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (dx * dx + dy * dy <= GAP * GAP && nx >= 0 && ny >= 0 && nx < w && ny < h) wall[ny * w + nx] = 1
      }
  }

  const labels = new Int32Array(n)
  const queue = new Int32Array(n)
  const neighbours = (i: number) => [i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i - w, i + w < n ? i + w : -1]
  let count = 0
  for (let start = 0; start < n; start++) {
    if (wall[start] || labels[start]) continue
    labels[start] = ++count
    queue[0] = start
    for (let head = 0, tail = 1; head < tail; head++)
      for (const j of neighbours(queue[head]))
        if (j >= 0 && !wall[j] && !labels[j]) {
          labels[j] = count
          queue[tail++] = j
        }
  }

  // Sharp tips and narrow corners are too thin to start a region: hand them to the
  // region they open into, without crossing any line.
  const open = (i: number) => alpha[i] < 128 && !labels[i]
  let tail = 0
  for (let i = 0; i < n; i++) if (labels[i]) queue[tail++] = i
  const spread = (head: number) => {
    for (; head < tail; head++)
      for (const j of neighbours(queue[head]))
        if (j >= 0 && open(j)) {
          labels[j] = labels[queue[head]]
          queue[tail++] = j
        }
  }
  spread(0)
  // Slivers closed in on all sides become shapes of their own. They are numbered
  // after the others, so saved paintings still match their shapes.
  for (let start = 0; start < n; start++) {
    if (!open(start)) continue
    labels[start] = ++count
    const head = tail
    queue[tail++] = start
    spread(head)
  }

  let edge: number[] = []
  for (let i = 0; i < n; i++) if (labels[i]) edge.push(i)
  for (let step = 0; step < GROW; step++) {
    const next: number[] = []
    for (const i of edge)
      for (const j of neighbours(i))
        if (j >= 0 && !labels[j]) {
          labels[j] = labels[i]
          next.push(j)
        }
    edge = next
  }

  const boxes: Regions['boxes'] = Array.from({ length: count + 1 }, () => [w, h, 0, 0])
  for (let i = 0; i < n; i++) {
    const box = boxes[labels[i]]
    const x = i % w
    const y = (i / w) | 0
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x + 1)
    box[3] = Math.max(box[3], y + 1)
  }
  return { labels, boxes }
}
