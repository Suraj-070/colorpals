// The journal is a real notebook: pages of one fixed shape, one under another.
export const PAGE = { w: 700, h: 990, gap: 28 }
const FIRST = 108 // first ruled line
const EVERY = 36
const LAST = PAGE.h - 54
const MARGIN = 64

export const pageTop = (n: number) => n * (PAGE.h + PAGE.gap)

/** Which page is at this point, or null on the desk around them. */
export function pageAt(x: number, y: number) {
  const n = Math.floor(y / (PAGE.h + PAGE.gap))
  return n >= 0 && x >= 0 && x <= PAGE.w && y - pageTop(n) <= PAGE.h ? n : null
}

/** Put a new piece of text on the nearest line, inside the page. */
export function seatOnPage(x: number, y: number, size: number) {
  const top = pageTop(Math.max(0, Math.floor(y / (PAGE.h + PAGE.gap))))
  // A tap on the date writes on its blank, a little smaller so it fits.
  if (y - top < 72 && x > PAGE.w - 200) {
    const left = PAGE.w - 148
    return { x: left, y: top + 50, line: EVERY, wrap: PAGE.w - 24 - left, size: Math.min(size, 18) }
  }
  const line = Math.ceil((size * 1.15) / EVERY) * EVERY
  const rows = Math.round((y - top + size * 0.35 - FIRST + 5) / EVERY)
  const left = Math.min(PAGE.w - 160, Math.max(MARGIN + 12, x))
  return {
    x: left,
    y: top + FIRST - 5 + Math.max(0, Math.min((LAST - FIRST) / EVERY, rows)) * EVERY,
    line,
    wrap: PAGE.w - 24 - left,
  }
}

export function drawJournal(ctx: CanvasRenderingContext2D, pages: number, top: number, bottom: number) {
  for (let n = 0; n < pages; n++) {
    const y = pageTop(n)
    if (y + PAGE.h < top || y > bottom) continue
    ctx.save()
    ctx.shadowColor = 'rgba(60, 45, 20, 0.22)'
    ctx.shadowBlur = 16
    ctx.shadowOffsetY = 4
    ctx.fillStyle = '#fdfcf8'
    ctx.beginPath()
    ctx.roundRect(0, y, PAGE.w, PAGE.h, [4, 14, 14, 4])
    ctx.fill()
    ctx.restore()

    // Shade along the binding, then the stitches.
    const fold = ctx.createLinearGradient(0, 0, 34, 0)
    fold.addColorStop(0, 'rgba(90, 70, 40, 0.16)')
    fold.addColorStop(1, 'rgba(90, 70, 40, 0)')
    ctx.fillStyle = fold
    ctx.fillRect(0, y, 34, PAGE.h)
    ctx.fillStyle = '#b9ad98'
    for (let at = 45; at < PAGE.h; at += 90) ctx.fillRect(9, y + at, 2, 26)

    ctx.fillStyle = '#a9c4e8'
    for (let at = FIRST; at <= LAST; at += EVERY) ctx.fillRect(0, y + at, PAGE.w, 1)
    ctx.fillStyle = '#eba4a4'
    ctx.fillRect(MARGIN, y, 1.5, PAGE.h)

    ctx.fillStyle = '#8b8d98'
    ctx.font = '15px system-ui, sans-serif'
    ctx.fillText('Date: ______________', PAGE.w - 190, y + 52)
    ctx.fillText(String(n + 1), PAGE.w / 2, y + PAGE.h - 22)
  }
}
