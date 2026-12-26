import { useCallback } from 'react'

const FADE = '1.75rem'

/** A ref that fades whichever side of a scrolling row has more to show. */
export function useScrollFade() {
  return useCallback((row: HTMLElement | null) => {
    if (!row) return
    const update = () => {
      const left = row.scrollLeft > 1
      const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1
      row.style.maskImage = left || right ? `linear-gradient(to right, transparent, #000 ${left ? FADE : '0'}, #000 calc(100% - ${right ? FADE : '0px'}), transparent)` : ''
    }
    const size = new ResizeObserver(update)
    size.observe(row)
    const items = new MutationObserver(update) // another palette or tool set
    items.observe(row, { childList: true })
    row.addEventListener('scroll', update, { passive: true })
    return () => {
      size.disconnect()
      items.disconnect()
      row.removeEventListener('scroll', update)
    }
  }, [])
}
