// Create / edit an alert rule (admins only; the server enforces it too).
import { useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ApiError, errorMessage } from '@/lib/api'
import { describeCondition, fromInput, inputSuffix, toInput } from '@/lib/alertUnits'
import type { AlertMetric, AlertMetricKey, AlertRule, AlertRuleInput, AlertSeverity } from '@/lib/types'

interface RuleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  metrics: AlertMetric[]
  /** null = create a new rule */
  rule: AlertRule | null
  onSave: (input: AlertRuleInput) => Promise<void>
}

interface FormState {
  name: string
  metric: AlertMetricKey
  operator: '>' | '<'
  threshold: string
  durationSeconds: string
  severity: AlertSeverity
  enabled: boolean
}

const EMPTY: FormState = {
  name: '',
  metric: 'longest_query_seconds',
  operator: '>',
  threshold: '30',
  durationSeconds: '0',
  severity: 'warning',
  enabled: true,
}

export function RuleDialog({ open, onOpenChange, metrics, rule, onSave }: RuleDialogProps) {
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const metric = metrics.find((m) => m.key === form.metric)
  const isBoolean = metric?.unit === 'boolean'

  // Reset the form each time the dialog opens
  useEffect(() => {
    if (!open) return
    setError(null)
    setFieldErrors({})
    if (rule) {
      const unit = metrics.find((m) => m.key === rule.metric)?.unit ?? 'count'
      setForm({
        name: rule.name,
        metric: rule.metric,
        operator: rule.operator,
        threshold: String(toInput(unit, rule.threshold)),
        durationSeconds: String(rule.durationSeconds),
        severity: rule.severity,
        enabled: rule.enabled,
      })
    } else {
      setForm(EMPTY)
    }
  }, [open, rule, metrics])

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const threshold = Number(form.threshold)
  const duration = Number(form.durationSeconds)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    const errors: Record<string, string> = {}
    if (!form.name.trim()) errors.name = 'Give the rule a name'
    if (!isBoolean && (form.threshold.trim() === '' || !Number.isFinite(threshold))) errors.threshold = 'Enter a number'
    if (!Number.isInteger(duration) || duration < 0 || duration > 86_400) errors.durationSeconds = '0 to 86400 seconds'
    setFieldErrors(errors)
    if (Object.keys(errors).length) return

    setSaving(true)
    setError(null)
    try {
      await onSave({
        name: form.name.trim(),
        metric: form.metric,
        // "Database reachable" only makes sense as "< 1" (= unreachable)
        operator: isBoolean ? '<' : form.operator,
        threshold: isBoolean ? 1 : fromInput(metric?.unit ?? 'count', threshold),
        durationSeconds: duration,
        severity: form.severity,
        enabled: form.enabled,
      })
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err))
      if (err instanceof ApiError) {
        setFieldErrors(Object.fromEntries(err.fields.map((f) => [f.path, f.message])))
      }
    } finally {
      setSaving(false)
    }
  }

  const preview =
    metric && (isBoolean || Number.isFinite(threshold))
      ? describeCondition(metric, isBoolean ? '<' : form.operator, isBoolean ? 1 : fromInput(metric.unit, threshold), Number.isFinite(duration) ? duration : 0)
      : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{rule ? 'Edit alert rule' : 'New alert rule'}</DialogTitle>
          <DialogDescription>Evaluated on the server every few seconds, even when nobody has pgPulse open.</DialogDescription>
        </DialogHeader>

        <form id="rule-form" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rule-name">Name</Label>
            <Input
              id="rule-name"
              value={form.name}
              onChange={(e) => update('name', e.target.value)}
              maxLength={100}
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={fieldErrors.name ? 'rule-name-error' : undefined}
            />
            {fieldErrors.name && <p id="rule-name-error" className="text-xs text-critical">{fieldErrors.name}</p>}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rule-metric">Metric</Label>
            <Select value={form.metric} onValueChange={(v) => update('metric', v as AlertMetricKey)}>
              <SelectTrigger id="rule-metric" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {metrics.map((m) => (
                  <SelectItem key={m.key} value={m.key}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {metric && <p className="text-xs text-muted-foreground">{metric.description}</p>}
          </div>

          {!isBoolean && (
            <div className="grid grid-cols-[110px_1fr] gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rule-operator">Condition</Label>
                <Select value={form.operator} onValueChange={(v) => update('operator', v as '>' | '<')}>
                  <SelectTrigger id="rule-operator" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value=">">above</SelectItem>
                    <SelectItem value="<">below</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rule-threshold">Threshold {metric && inputSuffix(metric.unit) ? `(${inputSuffix(metric.unit)})` : ''}</Label>
                <Input
                  id="rule-threshold"
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={form.threshold}
                  onChange={(e) => update('threshold', e.target.value)}
                  aria-invalid={fieldErrors.threshold ? true : undefined}
                  aria-describedby={fieldErrors.threshold ? 'rule-threshold-error' : undefined}
                />
                {fieldErrors.threshold && <p id="rule-threshold-error" className="text-xs text-critical">{fieldErrors.threshold}</p>}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rule-duration">For at least (seconds)</Label>
              <Input
                id="rule-duration"
                type="number"
                min={0}
                max={86400}
                step={1}
                value={form.durationSeconds}
                onChange={(e) => update('durationSeconds', e.target.value)}
                aria-invalid={fieldErrors.durationSeconds ? true : undefined}
                aria-describedby="rule-duration-help"
              />
              <p id="rule-duration-help" className="text-xs text-muted-foreground">
                {fieldErrors.durationSeconds ?? '0 = fire on the first check'}
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rule-severity">Severity</Label>
              <Select value={form.severity} onValueChange={(v) => update('severity', v as AlertSeverity)}>
                <SelectTrigger id="rule-severity" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="warning">Warning</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Switch id="rule-enabled" checked={form.enabled} onCheckedChange={(v) => update('enabled', v)} />
            <Label htmlFor="rule-enabled">Enabled</Label>
          </div>

          {preview && (
            <p className="rounded-md bg-muted/50 px-3 py-2 text-xs">
              Fires when <span className="font-medium">{preview}</span>.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-critical">
              {error}
            </p>
          )}
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} type="button">
            Cancel
          </Button>
          <Button type="submit" form="rule-form" disabled={saving}>
            {saving && <LoaderCircle aria-hidden className="animate-spin" />}
            {rule ? 'Save changes' : 'Create rule'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
