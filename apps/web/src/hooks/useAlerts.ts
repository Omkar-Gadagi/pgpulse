import { useContext } from 'react'
import { AlertsContext, type AlertsState } from '@/app/alertsContext'

export function useAlerts(): AlertsState {
  const value = useContext(AlertsContext)
  if (!value) throw new Error('useAlerts must be used inside <AlertsProvider>')
  return value
}
