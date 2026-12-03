import type { LucideIcon } from 'lucide-react'
import { Activity, Bell, Gauge, Lock, ScrollText, Settings, Table2 } from 'lucide-react'

export interface NavItem {
  label: string
  icon: LucideIcon
  to: string
}

// Single list used by the sidebar, the mobile drawer and the command palette.
export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', icon: Gauge, to: '/' },
  { label: 'Queries', icon: ScrollText, to: '/queries' },
  { label: 'Activity & Locks', icon: Lock, to: '/activity' },
  { label: 'Tables & Indexes', icon: Table2, to: '/tables' },
  { label: 'Alerts', icon: Bell, to: '/alerts' },
  { label: 'Settings', icon: Settings, to: '/settings' },
]

export const BRAND_ICON = Activity
