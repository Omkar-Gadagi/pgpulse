// Dashboard: 5 KPI cards → TPS + connections charts → top queries + cache gauge.
// Data flow is all in useMetrics(): history back-fill, then live socket updates.
// The range picker (?range=) sets how much time the two charts cover.
import { Activity, Database, Gauge, Plug, Timer } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { KpiCard } from '@/components/dashboard/KpiCard'
import { ChartCard } from '@/components/dashboard/ChartCard'
import { TpsChart } from '@/components/dashboard/TpsChart'
import { ConnectionsChart } from '@/components/dashboard/ConnectionsChart'
import { CacheGauge } from '@/components/dashboard/CacheGauge'
import { TopQueries } from '@/components/dashboard/TopQueries'
import { useSearchParams } from 'react-router'
import { RANGE_MS, useMetrics, type ChartRange } from '@/hooks/useMetrics'
import { formatBytes, formatDecimal, formatInteger, formatRatio, formatSeconds } from '@/lib/format'
import { cacheHitStatus, longestQueryStatus } from '@/lib/thresholds'

const RANGES: { value: ChartRange; label: string }[] = [
  { value: '15m', label: '15 min' },
  { value: '1h', label: '1 h' },
  { value: '6h', label: '6 h' },
  { value: '24h', label: '24 h' },
]
const isRange = (v: string | null): v is ChartRange => RANGES.some((r) => r.value === v)

function RangePicker({ value, onChange }: { value: ChartRange; onChange: (r: ChartRange) => void }) {
  return (
    <div role="group" aria-label="Chart time range" className="inline-flex rounded-lg border border-border p-0.5">
      {RANGES.map((r) => (
        <button
          key={r.value}
          type="button"
          aria-pressed={r.value === value}
          onClick={() => onChange(r.value)}
          className={
            'rounded-md px-2.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
            (r.value === value ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground')
          }
        >
          {r.label}
        </button>
      ))}
    </div>
  )
}

export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const rangeParam = params.get('range')
  const range: ChartRange = isRange(rangeParam) ? rangeParam : '15m'
  const setRange = (r: ChartRange) => setParams(r === '15m' ? {} : { range: r }, { replace: true })

  const { latest, cacheHitAvg, topQueries, historyStatus, getPoints, subscribeLive } = useMetrics(range)

  const loading = latest === null
  // Prefer the 30s average; fall back to the latest single reading on first load
  const cacheHit = cacheHitAvg ?? latest?.cacheHitRatio ?? null
  const chartsLoading = historyStatus === 'loading'
  const feed = { getPoints, subscribeLive, windowMs: RANGE_MS[range] }
  const rangeLabel = RANGES.find((r) => r.value === range)?.label

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Live health and performance of the monitored database."
        actions={<RangePicker value={range} onChange={setRange} />}
      />

      <div className="flex flex-col gap-4">
        {/* Row 1: KPIs */}
        <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <KpiCard
            label="Active connections"
            icon={Plug}
            value={latest?.connections.active ?? null}
            format={formatInteger}
            hint={latest ? `${latest.connections.total} total · ${latest.connections.idle} idle` : undefined}
            loading={loading}
          />
          <KpiCard
            label="Transactions / sec"
            icon={Activity}
            value={latest?.tps ?? null}
            format={formatDecimal}
            hint="commits + rollbacks"
            loading={loading}
          />
          <KpiCard
            label="Cache hit"
            icon={Gauge}
            value={cacheHit}
            format={formatRatio}
            status={cacheHitStatus(cacheHit)}
            hint="30s average · warn < 99%"
            loading={loading}
          />
          <KpiCard
            label="Database size"
            icon={Database}
            value={latest?.dbSizeBytes ?? null}
            format={formatBytes}
            hint="pg_database_size"
            loading={loading}
          />
          <KpiCard
            label="Longest query"
            icon={Timer}
            value={latest?.longestQuerySeconds ?? null}
            format={formatSeconds}
            status={longestQueryStatus(latest?.longestQuerySeconds ?? null)}
            hint="running now · warn > 5s"
            loading={loading}
          />
        </section>

        {/* Row 2: live charts */}
        <section aria-label="Live charts" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard title="Transactions/sec" meta={`last ${rangeLabel} · live`} loading={chartsLoading}>
            {/* key: a new range rebuilds the chart from that range's history */}
            <TpsChart key={range} {...feed} />
          </ChartCard>
          <ChartCard title="Connections by state" meta={`last ${rangeLabel} · live`} loading={chartsLoading}>
            <ConnectionsChart key={range} {...feed} />
          </ChartCard>
        </section>

        {/* Row 3: top queries + gauge */}
        <section aria-label="Queries and cache" className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
          <TopQueries data={topQueries} />
          <ChartCard title="Cache hit ratio" meta="avg last 30s" loading={loading} height={220}>
            <CacheGauge ratio={cacheHit} />
          </ChartCard>
        </section>
      </div>
    </>
  )
}
