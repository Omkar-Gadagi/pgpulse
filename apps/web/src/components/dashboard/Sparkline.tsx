// Tiny trend line inside a KPI card. Decorative (the big number and the full
// charts carry the information), so it's hidden from screen readers.
import { useId } from 'react'
import { sparklinePath, type SparkPoint } from '@/lib/sparkline'

const WIDTH = 100
const HEIGHT = 32

export function Sparkline({ points, color }: { points: SparkPoint[]; color: string }) {
  const gradient = useId()
  const line = sparklinePath(points, WIDTH, HEIGHT)
  if (!line) return null
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-10 w-full"
      style={{ color }}
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L${WIDTH},${HEIGHT}L0,${HEIGHT}Z`} fill={`url(#${gradient})`} />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.8"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
