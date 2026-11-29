// Alert thresholds are stored in base units (ratio 0–1, bytes, seconds…) but
// people think in %, MB, etc. These helpers convert for display and input.
import type { AlertMetric } from './types'
import { formatBytes } from './format'

type Unit = AlertMetric['unit']

const MB = 1024 * 1024

/** Suffix shown next to the threshold input. */
export function inputSuffix(unit: Unit): string {
  switch (unit) {
    case 'ratio':
      return '%'
    case 'seconds':
      return 's'
    case 'bytes':
      return 'MB'
    case 'per_second':
      return '/s'
    default:
      return ''
  }
}

/** Stored value → number shown in the form (0.95 → 95). */
export function toInput(unit: Unit, value: number): number {
  if (unit === 'ratio') return Math.round(value * 100 * 100) / 100
  if (unit === 'bytes') return Math.round((value / MB) * 100) / 100
  return value
}

/** Number typed in the form → stored value (95 → 0.95). */
export function fromInput(unit: Unit, value: number): number {
  if (unit === 'ratio') return value / 100
  if (unit === 'bytes') return value * MB
  return value
}

/** Display a metric value: 0.9312 ratio → "93.12%". */
export function formatMetric(unit: Unit | undefined, value: number | null): string {
  if (value === null || value === undefined) return '—'
  switch (unit) {
    case 'ratio':
      return `${(value * 100).toFixed(2)}%`
    case 'seconds':
      return `${value.toFixed(1)}s`
    case 'bytes':
      return formatBytes(value)
    case 'per_second':
      return `${value.toFixed(1)}/s`
    case 'boolean':
      return value >= 1 ? 'yes' : 'no'
    default:
      return String(Math.round(value * 100) / 100)
  }
}

/** "Cache hit ratio < 95.00% for 60s" */
export function describeCondition(
  metric: AlertMetric | undefined,
  operator: '>' | '<',
  threshold: number,
  durationSeconds: number,
): string {
  if (metric?.unit === 'boolean') {
    return `${metric.label} is ${operator === '<' ? 'no' : 'yes'}${durationSeconds ? ` for ${durationSeconds}s` : ''}`
  }
  const label = metric?.label ?? 'value'
  const hold = durationSeconds ? ` for ${durationSeconds}s` : ''
  return `${label} ${operator} ${formatMetric(metric?.unit, threshold)}${hold}`
}
