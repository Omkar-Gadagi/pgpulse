// Detail drawer for one table: where its space goes, row churn, how it's
// read, vacuum/analyze state, its findings and every index on it.
import type { ReactNode } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { formatBytes, formatInteger, formatRatio, formatSince } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Finding, IndexStats, TableStats } from '@/lib/types'
import { Findings } from './Findings'

interface TableDrawerProps {
  table: TableStats | null
  indexes: IndexStats[]
  findings: Finding[]
  open: boolean
  onClose: () => void
  getReturnFocus: () => HTMLElement | null
}

function Stat({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      <dt className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className={cn('tabular mt-1 text-sm font-semibold', className)}>{value}</dd>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

export function TableDrawer({ table: t, indexes, findings, open, onClose, getReturnFocus }: TableDrawerProps) {
  const ownIndexes = t ? indexes.filter((i) => i.relid === t.relid) : []
  const ownFindings = t ? findings.filter((f) => f.table === t.name || f.table === `${t.schema}.${t.name}`) : []
  const hotShare = t && t.updates > 0 ? t.hotUpdates / t.updates : null

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          const target = getReturnFocus()
          if (target) {
            event.preventDefault()
            target.focus()
          }
        }}
      >
        <SheetHeader className="border-b border-border">
          <SheetTitle className="font-mono">{t ? (t.schema === 'public' ? t.name : `${t.schema}.${t.name}`) : 'Table'}</SheetTitle>
          <SheetDescription>{t ? `${formatBytes(t.totalBytes)} on disk · ${formatInteger(t.liveRows)} rows` : 'Not found'}</SheetDescription>
        </SheetHeader>

        {t && (
          <div className="flex flex-col gap-5 p-4">
            {ownFindings.length > 0 && <Findings findings={ownFindings} />}

            <Section title="Space">
              <dl className="grid grid-cols-3 gap-2">
                <Stat label="Table data" value={formatBytes(t.tableBytes)} />
                <Stat label="Indexes" value={formatBytes(t.indexBytes)} />
                <Stat label="Total" value={formatBytes(t.totalBytes)} />
              </dl>
            </Section>

            <Section title="Rows">
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <Stat label="Live" value={formatInteger(t.liveRows)} />
                <Stat
                  label="Dead"
                  value={`${formatInteger(t.deadRows)} (${formatRatio(t.deadRatio, 1)})`}
                  className={t.deadRatio >= 0.1 && t.deadRows >= 10_000 ? 'text-warning' : undefined}
                />
                <Stat label="Changed since analyze" value={formatInteger(t.modifiedSinceAnalyze)} />
                <Stat label="Inserts" value={formatInteger(t.inserts)} />
                <Stat label="Updates" value={formatInteger(t.updates)} />
                <Stat label="Deletes" value={formatInteger(t.deletes)} />
              </dl>
              <p className="mt-2 text-xs text-muted-foreground">
                HOT updates: {hotShare === null ? '—' : formatRatio(hotShare, 0)}. A HOT update rewrites the row without
                touching any index, which is only possible when no indexed column changes.
              </p>
            </Section>

            <Section title="How it's read">
              <dl className="grid grid-cols-3 gap-2">
                <Stat label="Seq scans" value={formatInteger(t.seqScans)} />
                <Stat label="Rows via seq scan" value={formatInteger(t.seqRowsRead)} />
                <Stat label="Index scans" value={t.idxScans === null ? 'no index' : formatInteger(t.idxScans)} />
              </dl>
            </Section>

            <Section title="Maintenance">
              <dl className="grid grid-cols-3 gap-2">
                <Stat label="Last vacuum" value={formatSince(t.lastVacuum)} />
                <Stat label="Last analyze" value={formatSince(t.lastAnalyze)} />
                <Stat label="Vacuums" value={formatInteger(t.vacuumCount)} />
              </dl>
            </Section>

            <Section title={`Indexes (${ownIndexes.length})`}>
              {ownIndexes.length === 0 ? (
                <p className="text-sm text-muted-foreground">This table has no indexes, so every lookup is a full scan.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {ownIndexes.map((ix) => (
                    <li key={ix.indexrelid} className="rounded-xl border border-border bg-card px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono font-medium">{ix.name}</span>
                        {ix.isPrimary && <span className="rounded bg-muted px-1.5 text-[11px]">primary key</span>}
                        {ix.isUnique && !ix.isPrimary && <span className="rounded bg-muted px-1.5 text-[11px]">unique</span>}
                        {ix.unused && <span className="rounded bg-critical/15 px-1.5 text-[11px] text-critical">unused</span>}
                        <span className="tabular ml-auto text-xs text-muted-foreground">
                          {formatBytes(ix.bytes)} · {formatInteger(ix.scans)} scans · last {formatSince(ix.lastScan)}
                        </span>
                      </div>
                      <code className="mt-1 block text-xs break-all text-muted-foreground">{ix.definition}</code>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
