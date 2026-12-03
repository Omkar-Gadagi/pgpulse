// Alerts: what's firing now, the rules (admins can manage them), and history.
// Rules are evaluated by the server every few seconds whether or not anyone
// has pgPulse open; firing/resolved events also arrive live as toasts.
import { useCallback, useEffect, useState } from 'react'
import { BellOff, CircleCheck, OctagonAlert, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { RuleDialog } from '@/components/alerts/RuleDialog'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useAlerts } from '@/hooks/useAlerts'
import { useAuth } from '@/hooks/useAuth'
import { useNow } from '@/hooks/useNow'
import { api, errorMessage } from '@/lib/api'
import { describeCondition, formatMetric } from '@/lib/alertUnits'
import { formatDuration, formatSince } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { AlertEvent, AlertMetric, AlertRule, AlertRuleInput } from '@/lib/types'

function SeverityBadge({ severity }: { severity: 'warning' | 'critical' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] font-medium capitalize',
        severity === 'critical' ? 'bg-critical/15 text-critical' : 'bg-warning/15 text-warning',
      )}
    >
      {severity === 'critical' ? <OctagonAlert aria-hidden className="size-3" /> : <TriangleAlert aria-hidden className="size-3" />}
      {severity}
    </span>
  )
}

const durationBetween = (startIso: string, endMs: number) => formatDuration((endMs - Date.parse(startIso)) / 1000)

/** Ticks every second; its own component so the whole page doesn't re-render. */
function FiringFor({ since }: { since: string }) {
  return <>firing for {durationBetween(since, useNow(1000))}</>
}

export default function Alerts() {
  const { isAdmin } = useAuth()
  const { firing, version } = useAlerts()

  const [metrics, setMetrics] = useState<AlertMetric[]>([])
  const [rules, setRules] = useState<AlertRule[] | null>(null)
  const [history, setHistory] = useState<AlertEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [editing, setEditing] = useState<AlertRule | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [deleting, setDeleting] = useState<AlertRule | null>(null)

  const loadRules = useCallback(async () => {
    try {
      const [{ metrics }, { rules }] = await Promise.all([api.alertMetrics(), api.alertRules()])
      setMetrics(metrics)
      setRules(rules)
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  // Also reloads when another admin edits the rules
  useEffect(() => {
    loadRules()
  }, [loadRules, version])

  // History reloads whenever an alert event arrives over the socket
  useEffect(() => {
    const controller = new AbortController()
    api
      .alertEvents({ limit: 100 }, controller.signal)
      .then(({ events }) => setHistory(events))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(err))
      })
    return () => controller.abort()
  }, [version])

  const metricOf = (key: string | null) => metrics.find((m) => m.key === key)

  async function saveRule(input: AlertRuleInput) {
    if (editing) await api.updateAlertRule(editing.id, input)
    else await api.createAlertRule(input)
    await loadRules()
  }

  async function toggleRule(rule: AlertRule, enabled: boolean) {
    setRules((prev) => prev?.map((r) => (r.id === rule.id ? { ...r, enabled } : r)) ?? prev) // optimistic
    try {
      await api.updateAlertRule(rule.id, { enabled })
    } catch (err) {
      setError(errorMessage(err))
      await loadRules()
    }
  }

  return (
    <>
      <PageHeader
        title="Alerts"
        description="Threshold rules checked by the server every few seconds, even when nobody is watching."
        actions={
          isAdmin && (
            <Button
              onClick={() => {
                setEditing(null)
                setDialogOpen(true)
              }}
            >
              <Plus aria-hidden /> New rule
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="rounded-lg border border-critical/30 bg-critical/10 px-3 py-2 text-sm">
            {error}
          </p>
        )}

        <Card className="gap-3 px-4 py-4">
          <h2 className="text-sm font-semibold">Firing now</h2>
          {firing.length === 0 ? (
            <div className="flex items-center gap-3 rounded-lg border border-success/25 bg-success/5 px-4 py-3 text-sm">
              <CircleCheck aria-hidden className="size-5 text-success" />
              All clear: no alert is firing.
            </div>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Firing alerts">
              {firing.map((e) => (
                <li
                  key={e.id}
                  className={cn(
                    'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2.5 text-sm',
                    e.severity === 'critical' ? 'border-critical/30 bg-critical/10' : 'border-warning/30 bg-warning/10',
                  )}
                >
                  <SeverityBadge severity={e.severity} />
                  <span className="font-medium">{e.ruleName}</span>
                  <span className="text-muted-foreground">{e.message}</span>
                  <span className="tabular ml-auto text-xs text-muted-foreground">
                    <FiringFor since={e.startedAt} />
                    {e.peakValue !== null && ` · worst ${formatMetric(metricOf(e.metric)?.unit, e.peakValue)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="gap-2 px-2 py-3">
          <div className="px-2">
            <h2 className="text-sm font-semibold">Rules</h2>
            {!isAdmin && <p className="text-xs text-muted-foreground">Only admins can change rules.</p>}
          </div>
          {rules === null ? (
            <Skeleton className="mx-2 h-32" />
          ) : rules.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-8 text-sm text-muted-foreground">
              <BellOff aria-hidden className="size-4" /> No rules yet.
            </p>
          ) : (
            <Table aria-label="Alert rules">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Enabled</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Fires when</TableHead>
                  <TableHead>Severity</TableHead>
                  {isAdmin && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rules.map((rule) => (
                  <TableRow key={rule.id} className={cn(!rule.enabled && 'opacity-60')}>
                    <TableCell>
                      <Switch
                        checked={rule.enabled}
                        disabled={!isAdmin}
                        onCheckedChange={(v) => toggleRule(rule, v)}
                        aria-label={`${rule.enabled ? 'Disable' : 'Enable'} rule ${rule.name}`}
                      />
                    </TableCell>
                    <TableCell className="font-medium">{rule.name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {describeCondition(metricOf(rule.metric), rule.operator, rule.threshold, rule.durationSeconds)}
                    </TableCell>
                    <TableCell>
                      <SeverityBadge severity={rule.severity} />
                    </TableCell>
                    {isAdmin && (
                      <TableCell className="text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit rule ${rule.name}`}
                          onClick={() => {
                            setEditing(rule)
                            setDialogOpen(true)
                          }}
                        >
                          <Pencil aria-hidden />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Delete rule ${rule.name}`} onClick={() => setDeleting(rule)}>
                          <Trash2 aria-hidden />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        <Card className="gap-2 px-2 py-3">
          <h2 className="px-2 text-sm font-semibold">History</h2>
          {history === null ? (
            <Skeleton className="mx-2 h-32" />
          ) : history.length === 0 ? (
            <p className="px-2 py-8 text-sm text-muted-foreground">No alerts have fired yet.</p>
          ) : (
            <Table aria-label="Alert history">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Status</TableHead>
                  <TableHead>Rule</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead className="text-right">Started</TableHead>
                  <TableHead className="text-right">Lasted</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>
                      {e.status === 'firing' ? (
                        <SeverityBadge severity={e.severity} />
                      ) : (
                        <span className="inline-flex rounded-full bg-success/15 px-2 py-px text-[11px] font-medium text-success">
                          resolved
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm font-medium">{e.ruleName}</TableCell>
                    <TableCell className="max-w-96 truncate text-xs text-muted-foreground" title={e.message}>
                      {e.message}
                    </TableCell>
                    <TableCell className="tabular text-right text-xs" title={new Date(e.startedAt).toLocaleString()}>
                      {formatSince(e.startedAt)}
                    </TableCell>
                    <TableCell className="tabular text-right text-xs">
                      {e.resolvedAt ? durationBetween(e.startedAt, Date.parse(e.resolvedAt)) : 'ongoing'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>

      {isAdmin && (
        <>
          <RuleDialog open={dialogOpen} onOpenChange={setDialogOpen} metrics={metrics} rule={editing} onSave={saveRule} />
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={(open) => !open && setDeleting(null)}
            title={`Delete "${deleting?.name}"?`}
            description="The rule and its alert history are removed. This can't be undone."
            confirmLabel="Delete rule"
            onConfirm={async () => {
              if (!deleting) return
              await api.deleteAlertRule(deleting.id)
              setDeleting(null)
              await loadRules()
            }}
          />
        </>
      )}
    </>
  )
}
