import { useEffect, useRef, type PointerEvent } from 'react'
import '@fontsource/caveat'

const W = 640
const H = 460
const INKS = ['#ff5d73', '#ff9f45', '#ffd23f', '#4cc38a', '#3da9fc', '#9b6dff']
const WORDS: [string, number][] = [['Color', 200], ['Pals', 415]] // text and baseline
const FONT = '900 215px ui-rounded, system-ui, "Segoe UI", Arial, sans-serif'

/** The banner: the brand name as a colouring page. Paint stays inside the letters. */
export function Hero({ onStart }: { onStart: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const ink = useRef<HTMLCanvasElement>(null) // the paint alone
  const last = useRef<[number, number]>(undefined)
  const travelled = useRef(0)

  const draw = () => {
    const ctx = canvas.current!.getContext('2d')!
    ctx.clearRect(0, 0, W, H)
    ctx.globalCompositeOperation = 'source-over'
    ctx.font = FONT
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    ctx.fillStyle = '#fff'
    for (const [word, y] of WORDS) ctx.fillText(word, W / 2, y, W - 24)
    ctx.globalCompositeOperation = 'source-atop' // only where the letters are
    ctx.drawImage(ink.current!, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = '#111'
    ctx.lineWidth = 7
    for (const [word, y] of WORDS) ctx.strokeText(word, W / 2, y, W - 24)
  }

  const dab = (x: number, y: number, color: string, r: number) => {
    const ctx = ink.current!.getContext('2d')!
    const fade = ctx.createRadialGradient(x, y, r * 0.5, x, y, r)
    fade.addColorStop(0, color)
    fade.addColorStop(1, `${color}00`)
    ctx.fillStyle = fade
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  // Colours the first letter itself, and leaves the rest to you.
  useEffect(() => {
    ink.current = document.createElement('canvas')
    ink.current.width = W
    ink.current.height = H
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let y = 40
    let frame = 0
    const step = () => {
      do {
        for (let x = 20; x < 175; x += 16) dab(x, y, INKS[Math.floor((y - 40) / 32) % INKS.length], 24)
        y += 6
      } while (still && y < 215)
      draw()
      if (y < 215) frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [])

  const paint = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * W
    const y = ((e.clientY - box.top) / box.height) * H
    const [px, py] = last.current ?? [x, y]
    const length = Math.hypot(x - px, y - py)
    for (let d = 0; d <= length; d += 8) {
      const k = length ? d / length : 0
      const color = INKS[Math.floor((travelled.current + d) / 160) % INKS.length]
      dab(px + (x - px) * k, py + (y - py) * k, color, 34)
    }
    travelled.current += length
    last.current = [x, y]
    draw()
  }
  const lift = () => {
    last.current = undefined
  }

  return (
    <section className="pop overflow-hidden rounded-[2rem] bg-neutral-900 text-white shadow-xl sm:flex sm:items-center">
      <div className="space-y-3 p-6 sm:w-2/5 sm:p-10">
        <h2 className="text-5xl leading-none" style={{ fontFamily: 'Caveat, cursive' }}>
          Paint it <span className="bg-gradient-to-r from-rose-400 via-amber-300 to-sky-400 bg-clip-text pr-1 text-transparent">your way.</span>
        </h2>
        <p className="max-w-xs text-sm text-neutral-300">Wet paint, real textures and friends on the same page. Colour our name to try it.</p>
        <button className="h-11 rounded-full bg-white px-6 font-semibold text-neutral-900" onClick={onStart}>Start colouring</button>
      </div>
      <div className="min-w-0 px-3 pb-5 sm:flex-1 sm:py-5">
        <canvas
          ref={canvas}
          width={W}
          height={H}
          role="img"
          aria-label="ColorPals. Paint inside the letters to try it."
          className="mx-auto block w-full max-w-lg touch-pan-y cursor-crosshair"
          onPointerDown={paint}
          onPointerMove={(e) => (e.pointerType !== 'pen' || e.buttons) && paint(e)}
          onPointerUp={lift}
          onPointerCancel={lift}
          onPointerLeave={lift}
        />
      </div>
    </section>
  )
}
