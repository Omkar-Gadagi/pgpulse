// Keeps the list of currently firing alerts for the whole app, and shows a
// toast whenever an alert fires or resolves (pushed by the server over the
// socket as `alert:event`, evaluated even when nobody is looking).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useSocket, useSocketEvent } from '@/hooks/useSocket'
import { formatDuration } from '@/lib/format'
import type { AlertEvent } from '@/lib/types'
import { AlertsContext, type AlertsState } from './alertsContext'

export function AlertsProvider({ children }: { children: ReactNode }) {
  const [firing, setFiring] = useState<AlertEvent[]>([])
  const [version, setVersion] = useState(0)
  const [reloadToken, setReloadToken] = useState(0)
  const { connected } = useSocket()

  // Load on mount, on manual refresh, and after every (re)connect, because
  // events emitted while we were disconnected never reached us
  useEffect(() => {
    const controller = new AbortController()
    api
      .alertEvents({ status: 'firing', limit: 100 }, controller.signal)
      .then(({ events }) => setFiring(events))
      .catch(() => {
        // not fatal: the bell just stays at its last value
      })
    return () => controller.abort()
  }, [reloadToken, connected])

  useSocketEvent('alert:event', (event) => {
    setVersion((v) => v + 1)
    if (event.status === 'firing') {
      setFiring((prev) => [event, ...prev.filter((e) => e.id !== event.id)])
      const show = event.severity === 'critical' ? toast.error : toast.warning
      show(event.ruleName ?? 'Alert firing', { description: event.message, duration: 10_000 })
    } else {
      setFiring((prev) => prev.filter((e) => e.id !== event.id))
      // event.message is the reading that FIRED it, which would read as still true
      const lasted = event.resolvedAt ? (Date.parse(event.resolvedAt) - Date.parse(event.startedAt)) / 1000 : null
      toast.success(`Resolved: ${event.ruleName ?? 'alert'}`, {
        description: lasted === null ? undefined : `Back to normal after ${formatDuration(lasted)}`,
        duration: 5_000,
      })
    }
  })

  const refresh = useCallback(() => setReloadToken((n) => n + 1), [])

  // Someone changed the rules. Deleting a rule deletes its alerts too, so the
  // bell must be recounted or it would show an alert that no longer exists.
  useSocketEvent('alerts:changed', () => {
    setVersion((v) => v + 1)
    refresh()
  })
  const value: AlertsState = useMemo(() => ({ firing, version, refresh }), [firing, version, refresh])

  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>
}
