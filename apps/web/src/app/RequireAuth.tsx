// Route guard: renders its children only for a logged-in user; otherwise
// redirects to /login?next=<where you were going>.
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { Activity } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return (
      <div className="grid min-h-svh place-items-center" role="status" aria-label="Checking your session">
        <Activity aria-hidden className="size-6 animate-pulse text-primary" />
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
