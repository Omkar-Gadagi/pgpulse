// Tables & Indexes: where the disk space goes, how tables are read, what
// needs vacuuming, and which indexes cost writes without ever being used.
// Data: GET /api/tables (refreshed every 30s). URL: ?table=<relid> opens the drawer.
import { useCallback, useRef, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { Database, Download, HardDrive, ListX, RefreshCw, Skull, Table2, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { KpiCard } from '@/components/dashboard/KpiCard'
import { Findings } from '@/components/tables/Findings'
import { SpaceTreemap } from '@/components/tables/SpaceTreemap'
import { SortableTable, type Column } from '@/components/tables/SortableTable'
import { TableDrawer } from '@/components/tables/TableDrawer'
import { useTables } from '@/hooks/useTables'
import { downloadCsv, type CsvColumn } from '@/lib/csv'
import { formatBytes, formatInteger, formatRatio, formatSince } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { IndexStats, TableStats } from '@/lib/types'

function Section({ title, description, action, children, className }: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <Card className={cn('gap-3 px-4 py-4', className)}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  )
}

const TABLE_COLUMNS: Column<TableStats>[] = [
  {
    key: 'name',
    label: 'Table',
    sortValue: (t) => t.name,
    render: (t) => <span className="font-mono">{t.schema === 'public' ? t.name : `${t.schema}.${t.name}`}</span>,
  },
  { key: 'size', label: 'Total size', align: 'right', sortValue: (t) => t.totalBytes, render: (t) => formatBytes(t.totalBytes) },
  { key: 'idx', label: 'Index size', align: 'right', sortValue: (t) => t.indexBytes, render: (t) => formatBytes(t.indexBytes) },
  { key: 'rows', label: 'Rows', align: 'right', sortValue: (t) => t.liveRows, render: (t) => formatInteger(t.liveRows) },
  {
    key: 'dead',
    label: 'Dead',
    align: 'right',
    sortValue: (t) => t.deadRatio,
    render: (t) => (
      <span className={t.deadRatio >= 0.1 && t.deadRows >= 10_000 ? 'text-warning' : undefined}>
        {formatRatio(t.deadRatio, 1)}
      </span>
    ),
  },
  { key: 'seq', label: 'Seq scans', align: 'right', sortValue: (t) => t.seqScans, render: (t) => formatInteger(t.seqScans) },
  {
    key: 'idxuse',
    label: 'Index use',
    align: 'right',
    sortValue: (t) => t.indexScanRatio,
    render: (t) =>
      t.indexCount === 0 ? <span className="text-critical">no index</span> : formatRatio(t.indexScanRatio, 0),
  },
  {
    key: 'vacuum',
    label: 'Last vacuum',
    align: 'right',
    sortValue: (t) => (t.lastVacuum ? Date.parse(t.lastVacuum) : null),
    render: (t) => formatSince(t.lastVacuum),
  },
  {
    key: 'analyze',
    label: 'Last analyze',
    align: 'right',
    sortValue: (t) => (t.lastAnalyze ? Date.parse(t.lastAnalyze) : null),
    render: (t) => formatSince(t.lastAnalyze),
  },
]

const INDEX_COLUMNS: Column<IndexStats>[] = [
  { key: 'name', label: 'Index', sortValue: (i) => i.name, render: (i) => <span className="font-mono">{i.name}</span> },
  { key: 'table', label: 'Table', sortValue: (i) => i.table, render: (i) => <span className="font-mono">{i.table}</span> },
  { key: 'size', label: 'Size', align: 'right', sortValue: (i) => i.bytes, render: (i) => formatBytes(i.bytes) },
  {
    key: 'scans',
    label: 'Scans',
    align: 'right',
    sortValue: (i) => i.scans,
    render: (i) => <span className={i.unused ? 'text-critical' : undefined}>{formatInteger(i.scans)}</span>,
  },
  {
    key: 'last',
    label: 'Last used',
    align: 'right',
    sortValue: (i) => (i.lastScan ? Date.parse(i.lastScan) : null),
    render: (i) => formatSince(i.lastScan),
  },
  {
    key: 'type',
    label: 'Type',
    render: (i) => (
      <span className="flex flex-wrap gap-1">
        {i.isPrimary ? (
          <span className="rounded bg-muted px-1.5 text-[11px]">primary key</span>
        ) : i.isUnique ? (
          <span className="rounded bg-muted px-1.5 text-[11px]">unique</span>
        ) : (
          <span className="rounded bg-muted px-1.5 text-[11px]">index</span>
        )}
        {i.unused && <span className="rounded bg-critical/15 px-1.5 text-[11px] text-critical">unused</span>}
        {!i.isValid && <span className="rounded bg-warning/15 px-1.5 text-[11px] text-warning">invalid</span>}
      </span>
    ),
  },
]

/** Raw numbers (bytes, 0–1 ratios) and ISO times, so a spreadsheet can work with them. */
const TABLES_CSV: CsvColumn<TableStats>[] = [
  { header: 'schema', value: (t) => t.schema },
  { header: 'table', value: (t) => t.name },
  { header: 'total_bytes', value: (t) => t.totalBytes },
  { header: 'table_bytes', value: (t) => t.tableBytes },
  { header: 'index_bytes', value: (t) => t.indexBytes },
  { header: 'live_rows', value: (t) => t.liveRows },
  { header: 'dead_rows', value: (t) => t.deadRows },
  { header: 'dead_ratio', value: (t) => t.deadRatio },
  { header: 'seq_scans', value: (t) => t.seqScans },
  { header: 'index_scans', value: (t) => t.idxScans },
  { header: 'last_vacuum', value: (t) => t.lastVacuum },
  { header: 'last_analyze', value: (t) => t.lastAnalyze },
]

const INDEXES_CSV: CsvColumn<IndexStats>[] = [
  { header: 'schema', value: (i) => i.schema },
  { header: 'table', value: (i) => i.table },
  { header: 'index', value: (i) => i.name },
  { header: 'bytes', value: (i) => i.bytes },
  { header: 'scans', value: (i) => i.scans },
  { header: 'last_used', value: (i) => i.lastScan },
  { header: 'unused', value: (i) => i.unused },
  { header: 'primary_key', value: (i) => i.isPrimary },
  { header: 'unique', value: (i) => i.isUnique },
  { header: 'definition', value: (i) => i.definition },
]

function ExportButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled: boolean }) {
  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={disabled} aria-label={label}>
      <Download aria-hidden /> CSV
    </Button>
  )
}

export default function Tables() {
  const { data, error, loading, refresh } = useTables()
  const [params, setParams] = useSearchParams()
  const selectedRelid = params.get('table')

  const returnFocus = useRef<HTMLElement | null>(null)
  const closingRelid = useRef<string | null>(null)

  const openTable = useCallback(
    (relid: string) => {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set('table', relid)
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )

  const closeTable = () => {
    closingRelid.current = selectedRelid
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('table')
        return next
      },
      { replace: true },
    )
  }

  /** Findings refer to tables by (qualified) name; map back to relid. */
  const openByName = (qualified: string) => {
    const t = data?.tables.find((x) => x.name === qualified || `${x.schema}.${x.name}` === qualified)
    if (t) openTable(t.relid)
  }

  const summary = data?.summary
  const selected = data?.tables.find((t) => t.relid === selectedRelid) ?? null
  const first = loading && !data

  return (
    <>
      <PageHeader
        title="Tables & Indexes"
        description="Disk usage, scan patterns, vacuum state and unused indexes."
        actions={
          <>
            {data && (
              <span className="text-xs text-muted-foreground">
                {data.statsReset
                  ? `Usage counters since ${formatSince(data.statsReset)}`
                  : 'Usage counters never reset (cover the whole history)'}
              </span>
            )}
            <Button variant="outline" size="icon" onClick={refresh} aria-label="Refresh table statistics" disabled={loading}>
              <RefreshCw aria-hidden className={loading ? 'animate-spin' : undefined} />
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="flex items-center gap-2 rounded-lg border border-critical/30 bg-critical/10 px-3 py-2 text-sm">
            <TriangleAlert aria-hidden className="size-4 text-critical" />
            Couldn't load table statistics: {error}
          </p>
        )}

        <section aria-label="Storage summary" className="grid grid-cols-2 gap-3 max-lg:*:last:col-span-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
          <KpiCard label="Tables" icon={Table2} value={summary?.tables ?? null} format={formatInteger} hint={summary ? `${summary.indexes} indexes` : undefined} loading={first} />
          <KpiCard label="Total size" icon={Database} value={summary?.totalBytes ?? null} format={formatBytes} hint="tables + indexes + TOAST" loading={first} />
          <KpiCard
            label="Index size"
            icon={HardDrive}
            value={summary?.indexBytes ?? null}
            format={formatBytes}
            hint={summary && summary.totalBytes > 0 ? `${Math.round((summary.indexBytes / summary.totalBytes) * 100)}% of total` : undefined}
            loading={first}
          />
          <KpiCard label="Dead rows" icon={Skull} value={summary?.deadRows ?? null} format={formatInteger} hint="waiting for VACUUM" loading={first} />
          <KpiCard
            label="Unused indexes"
            icon={ListX}
            value={summary?.unusedIndexes ?? null}
            format={formatInteger}
            status={summary ? (summary.unusedIndexes > 0 ? 'warning' : 'healthy') : 'neutral'}
            hint={summary && summary.unusedIndexes > 0 ? `${formatBytes(summary.unusedIndexBytes)} wasted` : 'none'}
            loading={first}
          />
        </section>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Section title="Findings" description="Worked out from pg_stat_user_tables and pg_stat_user_indexes. Click one to open its table.">
            {first ? <Skeleton className="h-32 w-full" /> : <Findings findings={data?.findings ?? []} onOpenTable={openByName} />}
          </Section>
          <Section title="Where the space goes" description="Each box is a table, split into its data and its indexes. Click to open.">
            {first || !data ? (
              <Skeleton className="h-[300px] w-full" />
            ) : (
              <SpaceTreemap tables={data.tables} indexes={data.indexes} onSelect={openTable} />
            )}
          </Section>
        </div>

        <Section
          title="Tables"
          description="Click a column to sort. Enter on a row for details."
          action={
            <ExportButton
              label="Export tables as CSV"
              disabled={!data?.tables.length}
              onClick={() => data && downloadCsv('pgpulse-tables', data.tables, TABLES_CSV)}
            />
          }
        >
          {first || !data ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <SortableTable
              label="Tables"
              rows={data.tables}
              columns={TABLE_COLUMNS}
              rowKey={(t) => t.relid}
              rowLabel={(t) => `Table ${t.name}, ${formatBytes(t.totalBytes)}, ${formatInteger(t.liveRows)} rows`}
              initialSort={{ key: 'size', desc: true }}
              onOpen={(t) => openTable(t.relid)}
              selectedKey={selectedRelid}
            />
          )}
        </Section>

        <Section
          title="Indexes"
          description="Primary keys and unique indexes enforce constraints, so they're never counted as unused."
          action={
            <ExportButton
              label="Export indexes as CSV"
              disabled={!data?.indexes.length}
              onClick={() => data && downloadCsv('pgpulse-indexes', data.indexes, INDEXES_CSV)}
            />
          }
        >
          {first || !data ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <SortableTable
              label="Indexes"
              rows={data.indexes}
              columns={INDEX_COLUMNS}
              rowKey={(i) => i.indexrelid}
              rowLabel={(i) => `Index ${i.name} on ${i.table}`}
              initialSort={{ key: 'size', desc: true }}
              onOpen={(i) => openTable(i.relid)}
              rowClassName={(i) => (i.unused ? 'shadow-[inset_3px_0_0_var(--critical)]' : undefined)}
            />
          )}
        </Section>
      </div>

      <TableDrawer
        open={selectedRelid !== null}
        table={selected}
        indexes={data?.indexes ?? []}
        findings={data?.findings ?? []}
        onClose={closeTable}
        getReturnFocus={() => {
          if (returnFocus.current?.isConnected) return returnFocus.current
          return (
            document.querySelector<HTMLElement>(`tr[data-key="${closingRelid.current}"]`) ?? document.getElementById('main')
          )
        }}
      />
    </>
  )
}
