// Route guard: renders its children only for a logged-in user; otherwise
// redirects to /login?next=<where you were going>.
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { Activity, ServerCrash } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, unavailableReason } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return (
      <div className="grid min-h-svh place-items-center" role="status" aria-label="Checking your session">
        <Activity aria-hidden className="size-6 animate-pulse text-primary" />
      </div>
    )
  }
  if (status === 'unavailable') {
    return (
      <div className="grid min-h-svh place-items-center px-4">
        <div role="alert" className="glass grid max-w-md justify-items-center gap-3 rounded-2xl px-8 py-10 text-center">
          <ServerCrash aria-hidden className="size-8 text-warning" />
          <h1 className="text-lg font-semibold">pgPulse is temporarily unavailable</h1>
          <p className="text-sm text-muted-foreground">{unavailableReason}</p>
          <p className="text-sm text-muted-foreground">Trying again automatically. You don't need to sign in again.</p>
        </div>
      </div>
    )
  }
  if (status === 'anonymous') {
    const next = location.pathname + location.search
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />
  }
  return children
}

/** Only allow same-app paths in ?next= (no //evil.com or https://…): open-redirect guard. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/'
  return next
}
