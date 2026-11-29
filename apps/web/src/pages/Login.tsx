// Sign-in page. On success goes to ?next= (only same-app paths are allowed).
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { Activity, LoaderCircle, LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { safeNext } from '@/app/RequireAuth'
import { useAuth } from '@/hooks/useAuth'
import { api, errorMessage } from '@/lib/api'

export default function Login() {
  const { status, login } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [serverDown, setServerDown] = useState(false)
  const errorRef = useRef<HTMLParagraphElement>(null)

  // Tell people up front if the API isn't running at all
  useEffect(() => {
    api.health().then(
      () => setServerDown(false),
      () => setServerDown(true),
    )
  }, [])

  useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  if (status === 'authenticated') return <Navigate to={next} replace />

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await login(email.trim(), password)
      navigate(next, { replace: true })
    } catch (err) {
      setError(errorMessage(err))
      setPassword('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="grid min-h-svh place-items-center bg-background px-4">
      <Card className="w-full max-w-sm gap-6 px-6 py-7">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary">
            <Activity aria-hidden className="size-5" />
          </span>
          <h1 className="text-lg font-semibold">Sign in to pgPulse</h1>
          <p className="text-sm text-muted-foreground">PostgreSQL health and performance monitor</p>
        </div>

        {serverDown && (
          <p role="alert" className="rounded-md border border-critical/30 bg-critical/10 px-3 py-2 text-sm">
            Can't reach the pgPulse server. Start it with <code className="text-xs">npm run dev:server</code> or{' '}
            <code className="text-xs">docker compose up</code>.
          </p>
        )}

        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'login-error' : undefined}
            />
          </div>

          {error && (
            <p id="login-error" ref={errorRef} tabIndex={-1} role="alert" className="text-sm text-critical outline-none">
              {error}
            </p>
          )}

          <Button type="submit" disabled={submitting || !email || !password}>
            {submitting ? <LoaderCircle aria-hidden className="animate-spin" /> : <LogIn aria-hidden />}
            {submitting ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>

        <p className="text-center text-xs text-muted-foreground">
          First run? The admin account comes from <code>ADMIN_EMAIL</code> / <code>ADMIN_PASSWORD</code> in{' '}
          <code>.env</code>.
        </p>
      </Card>
    </main>
  )
}
