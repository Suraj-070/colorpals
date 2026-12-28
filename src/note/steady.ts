/**
 * Steadies a fingertip without making it drag (the "one euro" filter): slow, careful
 * movement is smoothed hard to remove shake, fast movement is followed almost exactly,
 * so small loops and corners keep their shape.
 */
export function steady(x: number, y: number, time: number) {
  const at = { x, y, dx: 0, dy: 0, time }
  const share = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt))
  return (nx: number, ny: number, now: number): [number, number] => {
    const dt = Math.min(0.1, Math.max(0.004, (now - at.time) / 1000))
    const d = share(2, dt)
    at.dx += d * ((nx - at.x) / dt - at.dx)
    at.dy += d * ((ny - at.y) / dt - at.dy)
    const a = share(3 + 0.3 * Math.hypot(at.dx, at.dy), dt) // screen pixels
    at.x += a * (nx - at.x)
    at.y += a * (ny - at.y)
    at.time = now
    return [at.x, at.y]
  }
}
