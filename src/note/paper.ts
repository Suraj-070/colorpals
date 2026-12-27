// Paper styles, drawn in paper units so they move and zoom with the writing.
export const PAPERS = {
  blank: 'Blank',
  ruled: 'Ruled',
  twoLine: 'Two line',
  fourLine: 'Four line',
  grid: 'Grid',
  dots: 'Dots',
  journal: 'Journal',
}
export type PaperStyle = keyof typeof PAPERS

const BLUE = '#a9c4e8'
const RED = '#eba4a4' // the outer lines of four-line paper

// Lines repeat every `every` units down the sheet, at these offsets.
const ROWS: Partial<Record<PaperStyle, { every: number; lines: [at: number, color: string][] }>> = {
  ruled: { every: 36, lines: [[0, BLUE]] },
  twoLine: { every: 52, lines: [[0, BLUE], [24, BLUE]] },
  fourLine: { every: 76, lines: [[0, RED], [16, BLUE], [32, BLUE], [48, RED]] },
  grid: { every: 28, lines: [[0, '#d5deea']] },
}

export function drawPaper(ctx: CanvasRenderingContext2D, style: PaperStyle, left: number, top: number, right: number, bottom: number) {
  ctx.lineWidth = 1
  const rows = ROWS[style]
  if (rows) {
    for (let y = Math.floor(top / rows.every - 1) * rows.every; y < bottom; y += rows.every)
      for (const [at, color] of rows.lines) {
        ctx.fillStyle = color
        ctx.fillRect(left, y + at, right - left, 1)
      }
  }
  if (style === 'grid') {
    ctx.fillStyle = '#d5deea'
    for (let x = Math.floor(left / 28) * 28; x < right; x += 28) ctx.fillRect(x, top, 1, bottom - top)
  }
  if (style === 'dots') {
    ctx.fillStyle = '#b8bcc6'
    for (let y = Math.floor(top / 28) * 28; y < bottom; y += 28)
      for (let x = Math.floor(left / 28) * 28; x < right; x += 28) ctx.fillRect(x - 1, y - 1, 2, 2)
  }
}

// Where typed words sit on each paper: line spacing, and the line they rest on.
const BASE: Partial<Record<PaperStyle, [every: number, at: number]>> = {
  ruled: [36, -5],
  twoLine: [52, 22],
  fourLine: [76, 31],
  grid: [28, -5],
  dots: [28, -5],
}

/** Distance between typed lines of this size on this paper. */
export function lineFor(style: PaperStyle, size: number) {
  const every = style === 'journal' ? 36 : BASE[style]?.[0]
  return every ? Math.ceil((size * 1.15) / every) * every : size * 1.4
}

/** Line up a new piece of text with the paper under it. */
export function seatText(style: PaperStyle, x: number, y: number, size: number) {
  const base = BASE[style]
  if (!base) return { x, y: y + size * 0.35, line: size * 1.4 }
  const [every, at] = base
  return {
    x,
    y: Math.round((y + size * 0.35 - at) / every) * every + at,
    line: Math.ceil((size * 1.15) / every) * every,
  }
}
