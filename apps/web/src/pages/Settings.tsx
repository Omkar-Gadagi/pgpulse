// Settings: your account, user management (admins), and this instance's configuration.
import { useEffect, useState, type ReactNode } from 'react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ChangePassword } from '@/components/settings/ChangePassword'
import { UsersManager } from '@/components/settings/UsersManager'
import { useAuth } from '@/hooks/useAuth'
import { api, errorMessage } from '@/lib/api'
import type { InstanceSettings } from '@/lib/types'

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card className="gap-4 px-5 py-5">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </Card>
  )
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border py-2 text-sm last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-mono text-xs">{value}</dd>
    </div>
  )
}

export default function Settings() {
  const { user, isAdmin } = useAuth()
  const [instance, setInstance] = useState<InstanceSettings | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    api
      .settings(controller.signal)
      .then(setInstance)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(err))
      })
    return () => controller.abort()
  }, [])

  return (
    <>
      <PageHeader title="Settings" description="Your account, users and how this pgPulse instance is configured." />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Your account" description={`Signed in as ${user?.email} (${user?.role}).`}>
          <ChangePassword />
        </Section>

        <Section title="This instance" description="Read-only. Configured through environment variables (.env).">
          {error && <p className="text-sm text-critical">{error}</p>}
          {!instance && !error && <Skeleton className="h-48" />}
          {instance && (
            <dl>
              <Row label="Monitored database" value={instance.target.database} />
              <Row label="Host" value={instance.target.host} />
              <Row label="Connects as" value={`${instance.target.user ?? '?'} (read-only, pg_monitor)`} />
              <Row label="Statement timeout" value={`${instance.target.statementTimeoutMs / 1000}s`} />
              <Row label="Max connections" value={instance.target.poolMax} />
              <Row label="Live refresh" value={`every ${instance.intervals.collectMs / 1000}s`} />
              <Row label="History sample" value={`every ${instance.intervals.sampleMs / 1000}s`} />
              <Row label="Alert evaluation" value={`every ${instance.intervals.alertMs / 1000}s`} />
              <Row label="Session length" value={`${instance.auth.sessionTtlHours}h`} />
              <Row label="Secure (HTTPS-only) cookie" value={instance.auth.cookieSecure ? 'on' : 'off'} />
              <Row label="pgPulse version" value={instance.version} />
            </dl>
          )}
        </Section>

        {isAdmin && (
          <div className="xl:col-span-2">
            <Section title="Users" description="Admins manage users and alert rules. Viewers can see everything but change nothing.">
              <UsersManager />
            </Section>
          </div>
        )}
      </div>
    </>
  )
}
