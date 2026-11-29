import { createContext } from 'react'
import type { AlertEvent } from '@/lib/types'

export interface AlertsState {
  /** Alerts firing right now, newest first */
  firing: AlertEvent[]
  /** Bumps whenever any alert event arrives (pages can refetch history) */
  version: number
  refresh: () => void
}

export const AlertsContext = createContext<AlertsState | null>(null)
