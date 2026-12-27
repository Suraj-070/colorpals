export type Point = [x: number, y: number, pressure: number, time: number, tilt?: number]

export interface Stroke {
  id: string
  userId: string
  tool: 'brush' | 'crayon' | 'marker' | 'pencil' | 'eraser' | 'fill' | 'clear' | 'glitter' | 'neon' | 'airbrush' | 'watercolor' | 'pattern' | 'gradient' | 'sticker' | 'shade' | 'light' | 'metallic' | 'holo' | 'smudge'
  back?: boolean // painted on the layer behind
  lock?: [r: number, g: number, b: number, a: number] // only changes this colour
  mirror?: [copies: number, x: number, y: number] // repeated around this point
  color: string
  variant?: string // Pro mode: which pencil or brush
  color2?: string // gradient fill: the colour at the bottom
  shape?: string // stickers and pattern
  angle?: number // stickers, in degrees
  size: number
  opacity: number
  smoothing?: number // 0 to 1; missing on older saved strokes
  points: Point[]
  seed: number
  /** Real pen pressure; if false, width is simulated from speed. */
  hasPressure: boolean
  regionClip: number | null
  order: number | null // set by the server, step 8
}
