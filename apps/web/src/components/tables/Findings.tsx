// Findings computed by the server (unused indexes, full-scan-heavy tables,
// dead rows, never analyzed), most severe first. Each opens its table.
import { CircleCheck, Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Finding, FindingSeverity } from '@/lib/types'

const SEVERITY: Record<FindingSeverity, { icon: LucideIcon; label: string; className: string }> = {
  critical: { icon: OctagonAlert, label: 'Critical', className: 'text-critical bg-critical/10 border-critical/25' },
  warning: { icon: TriangleAlert, label: 'Warning', className: 'text-warning bg-warning/10 border-warning/25' },
  info: { icon: Info, label: 'Info', className: 'text-primary bg-primary/10 border-primary/25' },
}

interface FindingsProps {
  findings: Finding[]
  /** open the table a finding is about (by qualified name); omit for static items */
  onOpenTable?: (qualifiedName: string) => void
}

export function Findings({ findings, onOpenTable }: FindingsProps) {
  if (findings.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-success/25 bg-success/5 px-4 py-3 text-sm">
        <CircleCheck aria-hidden className="size-5 text-success" />
        <div>
          <p className="font-medium">Nothing to flag</p>
          <p className="text-xs text-muted-foreground">No unused indexes, scan-heavy tables or dead-row build-up.</p>
        </div>
      </div>
    )
  }

  return (
    <ul className="flex flex-col gap-2" aria-label="Findings">
      {findings.map((f) => {
        const { icon: Icon, label, className } = SEVERITY[f.severity]
        const body = (
          <>
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="sr-only">{label}: </span>
                <span className="font-medium text-foreground">{f.title}</span>
                {f.bytes !== undefined && (
                  <span className="tabular text-xs text-muted-foreground">{formatBytes(f.bytes)}</span>
                )}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{f.detail}</span>
            </span>
          </>
        )
        const boxClass = cn('flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left', className)
        return (
          <li key={`${f.kind}:${f.index ?? f.table}`}>
            {onOpenTable ? (
              <button
                type="button"
                // Explicit name: browsers join the inner spans without spaces
                // ("Warning:Unused index …idx2.0 KBNever used.")
                aria-label={`${label}: ${f.title}${f.bytes !== undefined ? `, ${formatBytes(f.bytes)}` : ''}. ${f.detail} Open ${f.table}.`}
                onClick={() => onOpenTable(f.table)}
                className={cn(boxClass, 'outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring')}
              >
                {body}
              </button>
            ) : (
              <div className={boxClass}>{body}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
