// Helpers for "last N minutes/hours" live charts.
import type { Series } from 'highcharts'

export const LIVE_WINDOW_MS = 15 * 60 * 1000

/** Target max points per chart: plenty of detail, cheap to redraw. */
const MAX_POINTS_PER_WINDOW = 900

/**
 * Minimum gap between plotted live points for a window. Live updates arrive
 * every 2s; on a 24h chart that would be 43,200 points, so wider windows keep
 * only one point per window/900 (1s for 15 min … 96s for 24 h).
 */
export function minSpacingFor(windowMs: number): number {
  return windowMs / MAX_POINTS_PER_WINDOW
}

/**
 * Append a live point to a series, keeping only the last `windowMs`.
 * Uses series.addPoint(point, redraw, shift): `shift` drops the oldest point
 * once it falls out of the window, so the chart scrolls instead of growing.
 * Redraw is left to the caller so several series can be updated in one paint.
 * Returns false when the point was skipped (duplicate, or too close to the last one).
 */
export function appendLivePoint(series: Series, x: number, y: number | null, windowMs = LIVE_WINDOW_MS): boolean {
  const data = series.data
  const lastX = data.length ? data[data.length - 1].x : -Infinity
  if (x <= lastX) return false // duplicate or out of order
  if (x - lastX < minSpacingFor(windowMs)) return false // keep wide charts light

  const oldestX = data.length ? data[0].x : x
  const shift = data.length > 1 && oldestX < x - windowMs
  series.addPoint([x, y], false, shift, false)

  // A long pause (e.g. laptop asleep) can leave several stale points at once
  while (series.data.length > 1 && series.data[0].x < x - windowMs) {
    series.data[0].remove(false, false)
  }
  return true
}
