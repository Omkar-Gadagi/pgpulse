// Top bar: which database we're watching, whether we're live, and how fresh
// the data is. The "Xs ago" text lives in its own component so the per-second
// tick re-renders only that span, not the whole bar.
import { Database } from 'lucide-react'
import { useLiveStatus } from '@/hooks/useLiveStatus'
import { useNow } from '@/hooks/useNow'
import { formatAge } from '@/lib/format'
import { CommandPalette } from '@/components/command/CommandPalette'
import { AlertBell } from './AlertBell'
import { LiveDot } from './LiveDot'
import { MobileNav } from './MobileNav'
import { UserMenu } from './UserMenu'

function UpdatedAgo({ at }: { at: number | null }) {
  const now = useNow(1000)
  return (
    <span className="tabular hidden text-sm whitespace-nowrap text-muted-foreground xl:inline">
      updated {formatAge(at, now)}
    </span>
  )
}

export function Topbar() {
  const { state, database, postgresVersion, lastUpdateAt } = useLiveStatus()

  return (
    // The outer strip fades content out before it can peek above the floating bar
    <div className="topbar-fade sticky top-0 z-30 px-3 pt-3 md:px-6 lg:px-5">
      <header className="glass-bar flex h-14 items-center gap-3 rounded-2xl px-3 sm:px-4">
        <MobileNav />

        <div className="flex min-w-0 items-center gap-2">
          <Database aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="sr-only">Monitored database:</span>
          <span className="truncate font-mono text-sm font-medium">{database ?? '…'}</span>
          {postgresVersion && (
            <span className="hidden shrink-0 rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground md:inline">
              PostgreSQL {postgresVersion}
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-3 sm:gap-4">
          <CommandPalette />
          <UpdatedAgo at={lastUpdateAt} />
          <LiveDot state={state} />
          <div className="flex items-center gap-1">
            <AlertBell />
            <UserMenu />
          </div>
        </div>
      </header>
    </div>
  )
}
