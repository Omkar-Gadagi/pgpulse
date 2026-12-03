// One KPI tile: label, big animated number, optional hint and trend line, and a
// status (healthy/warning/critical) shown as colour + text label.
import type { LucideIcon } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { SparkPoint } from '@/lib/sparkline'
import { STATUS_LABEL, type Status } from '@/lib/thresholds'
import { AnimatedNumber } from './AnimatedNumber'
import { Sparkline } from './Sparkline'

const STATUS_STYLES: Record<Status, { value: string; badge: string; card: string; trend: string }> = {
  healthy: { value: 'text-foreground', badge: '', card: '', trend: 'var(--success)' },
  warning: { value: 'text-warning', badge: 'text-warning bg-warning/15', card: 'border-warning/35', trend: 'var(--warning)' },
  critical: { value: 'text-critical', badge: 'text-critical bg-critical/15', card: 'border-critical/40', trend: 'var(--critical)' },
  neutral: { value: 'text-foreground', badge: '', card: '', trend: 'var(--primary)' },
}

interface KpiCardProps {
  label: string
  icon: LucideIcon
  value: number | null
  format: (value: number | null) => string
  status?: Status
  hint?: string
  loading?: boolean
  /** recent readings, oldest first */
  trend?: SparkPoint[]
}

export function KpiCard({ label, icon: Icon, value, format, status = 'neutral', hint, loading, trend }: KpiCardProps) {
  const styles = STATUS_STYLES[status]

  return (
    <Card className={cn('relative gap-0 px-4 pt-4', trend ? 'pb-12' : 'pb-4', styles.card)}>
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <Icon aria-hidden className="size-4 shrink-0 max-sm:hidden" />
        <span className="truncate">{label}</span>
      </div>

      <div className="mt-2 flex min-h-9 flex-wrap items-center gap-x-2.5">
        {loading ? (
          <Skeleton className="h-8 w-24" />
        ) : (
          <AnimatedNumber
            value={value}
            format={format}
            className={cn('tabular text-[1.75rem] leading-9 font-semibold tracking-tight', styles.value)}
          />
        )}
        {status !== 'neutral' && status !== 'healthy' && (
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', styles.badge)}>
            {STATUS_LABEL[status]}
          </span>
        )}
      </div>

      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      {trend && !loading && <Sparkline points={trend} color={styles.trend} />}
    </Card>
  )
}
