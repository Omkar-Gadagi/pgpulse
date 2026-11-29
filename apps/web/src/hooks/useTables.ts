// Loads GET /api/tables on mount, on Refresh, and every 30s while the tab is
// visible. Sizes and vacuum state change slowly, so there's no need for the
// 2–3s cadence of the live pages.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { api, errorMessage } from '@/lib/api'
import type { TablesReport } from '@/lib/types'

const REFRESH_MS = 30_000

function subscribeVisibility(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}
const isVisible = () => document.visibilityState === 'visible'

export function useTables() {
  const [data, setData] = useState<TablesReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshToken, setRefreshToken] = useState(0)
  const visible = useSyncExternalStore(subscribeVisibility, isVisible, () => true)
  const inFlight = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    setLoading(true)
    try {
      setData(await api.tables(controller.signal))
      setError(null)
    } catch (err) {
      if (!controller.signal.aborted) setError(errorMessage(err))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const id = visible ? window.setInterval(load, REFRESH_MS) : undefined
    return () => {
      window.clearInterval(id)
      inFlight.current?.abort()
    }
  }, [load, visible, refreshToken])

  return { data, error, loading, refresh: () => setRefreshToken((n) => n + 1) }
}
