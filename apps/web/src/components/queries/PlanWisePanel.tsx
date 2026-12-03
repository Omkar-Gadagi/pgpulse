// "Why is this slow?": asks PlanWise (through the pgPulse server) to plan the statement and
// shows its top findings. Runs only when clicked, and never executes the query.
import { useEffect, useRef, useState } from 'react'
import { CircleCheck, Info, LoaderCircle, OctagonAlert, TriangleAlert, WandSparkles, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, errorMessage } from '@/lib/api'
import type { FindingSeverity, PlanAnalysis } from '@/lib/types'
import { cn } from '@/lib/utils'

const SEVERITY: Record<FindingSeverity, { icon: LucideIcon; label: string; className: string }> = {
  critical: { icon: OctagonAlert, label: 'Critical', className: 'text-critical' },
  warning: { icon: TriangleAlert, label: 'Warning', className: 'text-warning' },
  info: { icon: Info, label: 'Info', className: 'text-primary' },
}

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: PlanAnalysis }
  | { status: 'error'; error: string }

/** Give it key={queryId}, so another query starts with a clean panel. */
export function PlanWisePanel({ queryId }: { queryId: string }) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function analyze() {
    const controller = new AbortController()
    request.current = controller
    setState({ status: 'loading' })
    try {
      setState({ status: 'success', data: await api.analyzeQuery(queryId, controller.signal) })
    } catch (err) {
      if (!controller.signal.aborted) setState({ status: 'error', error: errorMessage(err) })
    }
  }

  const loading = state.status === 'loading'
  return (
    <section aria-label="PlanWise analysis" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Why is this slow?</h3>
        <Button variant="outline" size="sm" onClick={analyze} disabled={loading}>
          {loading ? <LoaderCircle aria-hidden className="animate-spin" /> : <WandSparkles aria-hidden />}
          {loading ? 'Analyzing…' : 'Analyze with PlanWise'}
        </Button>
      </div>

      {/* Always present, so screen readers announce what appears in it. */}
      <div aria-live="polite" className="flex flex-col gap-2">
        {state.status === 'error' && <p className="text-sm text-critical">{state.error}</p>}
        {state.status === 'success' && state.data.findings.length === 0 && (
          <p className="flex items-center gap-2 text-sm">
            <CircleCheck aria-hidden className="size-4 text-success" /> PlanWise found no problems in this plan.
          </p>
        )}
        {state.status === 'success' && state.data.findings.length > 0 && (
          <ul aria-label="PlanWise findings" className="flex flex-col gap-2">
            {state.data.findings.map((f, i) => {
              const { icon: Icon, label, className } = SEVERITY[f.severity]
              return (
                <li key={`${f.ruleId}-${i}`} className="rounded-lg border border-border bg-card p-3 text-sm">
                  <p className={cn('flex items-center gap-2 font-medium', className)}>
                    <Icon aria-hidden className="size-4 shrink-0" />
                    <span>
                      {label}: <span className="text-foreground">{f.title}</span>
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{f.message}</p>
                  <p className="mt-2 text-xs">{f.suggestion}</p>
                  {f.sqlSuggestion && (
                    <pre className="mt-2 rounded-md bg-muted p-2 font-mono text-xs break-words whitespace-pre-wrap">{f.sqlSuggestion}</pre>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {state.status === 'success' && state.data.totalFindings > state.data.findings.length && (
          <p className="text-xs text-muted-foreground">
            Showing the {state.data.findings.length} most important of {state.data.totalFindings} findings.
          </p>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        The query is planned, not run, so this is based on the planner&apos;s estimates.
      </p>
    </section>
  )
}
