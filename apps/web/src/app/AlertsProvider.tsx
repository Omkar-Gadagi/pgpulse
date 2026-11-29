// Keeps the list of currently firing alerts for the whole app, and shows a
// toast whenever an alert fires or resolves (pushed by the server over the
// socket as `alert:event`, evaluated even when nobody is looking).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { useSocket, useSocketEvent } from '@/hooks/useSocket'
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
      toast.success(`Resolved: ${event.ruleName ?? 'alert'}`, { description: event.message, duration: 5_000 })
    }
  })

  const refresh = useCallback(() => setReloadToken((n) => n + 1), [])
  const value: AlertsState = useMemo(() => ({ firing, version, refresh }), [firing, version, refresh])

  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>
}
