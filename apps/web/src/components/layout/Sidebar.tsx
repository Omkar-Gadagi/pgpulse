// Left navigation: a floating glass panel. Items are <NavLink>s (focusable,
// Enter to open, and aria-current="page" on the active one).
import { NavLink } from 'react-router'
import { cn } from '@/lib/utils'
import { BRAND_ICON as BrandIcon, NAV_ITEMS } from './nav'

interface NavListProps {
  /** Called after a link is chosen (closes the mobile drawer). */
  onNavigate?: () => void
}

export function NavList({ onNavigate }: NavListProps) {
  return (
    <ul className="flex flex-col gap-1">
      {NAV_ITEMS.map(({ label, icon: Icon, to }) => (
        <li key={to}>
          <NavLink
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                'outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                isActive
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_0_1px_0_oklch(1_0_0/12%)]'
                  : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon aria-hidden className={cn('size-4.5', isActive ? 'text-sidebar-primary' : 'opacity-80')} />
                {label}
              </>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  )
}

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-xl border border-primary/30 bg-primary/15 text-primary shadow-[inset_0_1px_0_oklch(1_0_0/20%)]',
        className,
      )}
    >
      <BrandIcon aria-hidden className="size-5" />
    </span>
  )
}

export function Brand() {
  return (
    <div className="flex items-center gap-3 px-4">
      <BrandMark />
      <div className="leading-tight">
        <p className="font-semibold tracking-tight">pgPulse</p>
        <p className="text-xs text-muted-foreground">Postgres monitor</p>
      </div>
    </div>
  )
}

/** Desktop sidebar (lg and up). Small screens use MobileNav instead. */
export function Sidebar() {
  return (
    <aside className="glass-bar sticky top-3 my-3 ml-3 hidden h-[calc(100svh-1.5rem)] w-60 shrink-0 flex-col gap-7 rounded-2xl py-5 lg:flex">
      <Brand />
      <nav aria-label="Main" className="px-2.5">
        <NavList />
      </nav>
      <p className="mt-auto px-5 text-xs text-muted-foreground">Read-only access to your database</p>
    </aside>
  )
}
