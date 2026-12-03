// Turns recent readings into an SVG path for the KPI cards' trend lines.
export interface SparkPoint {
  /** time, ms since epoch */
  x: number
  y: number
}

/**
 * "M0,12.3L4,11…" scaled to width × height, or '' when there's nothing to draw.
 * A flat line sits in the middle instead of dividing by zero, and a wobble under
 * 2% of the value stays small instead of being blown up to full height.
 */
export function sparklinePath(points: SparkPoint[], width: number, height: number): string {
  if (points.length < 2) return ''
  const x0 = points[0].x
  const spanX = points[points.length - 1].x - x0
  if (spanX <= 0) return ''

  let min = Infinity
  let max = -Infinity
  for (const { y } of points) {
    if (y < min) min = y
    if (y > max) max = y
  }
  const spanY = Math.max(max - min, Math.abs(max) * 0.02, Number.EPSILON)
  const middle = (min + max) / 2
  const pad = 2 // keeps the stroke inside the box
  const round = (n: number) => Math.round(n * 100) / 100

  return points
    .map(({ x, y }, i) => {
      const px = ((x - x0) / spanX) * width
      const py = height / 2 - ((y - middle) / spanY) * (height - pad * 2)
      return `${i ? 'L' : 'M'}${round(px)},${round(py)}`
    })
    .join('')
}
