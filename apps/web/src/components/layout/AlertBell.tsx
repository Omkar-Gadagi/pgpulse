// Bell with the number of alerts firing right now; links to the Alerts page.
import { Link } from 'react-router'
import { Bell } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAlerts } from '@/hooks/useAlerts'

export function AlertBell() {
  const { firing } = useAlerts()
  const count = firing.length
  const critical = firing.some((e) => e.severity === 'critical')

  return (
    <Link
      to="/alerts"
      aria-label={count === 0 ? 'Alerts: none firing' : `Alerts: ${count} firing`}
      className="relative grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Bell aria-hidden className="size-4" />
      {count > 0 && (
        <span
          aria-hidden
          className={cn(
            'tabular absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-semibold text-background',
            critical ? 'bg-critical' : 'bg-warning',
          )}
        >
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Link>
  )
}
