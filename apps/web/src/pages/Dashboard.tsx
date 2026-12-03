// Dashboard: 5 KPI cards → TPS + connections charts → top queries + cache gauge.
// Data flow is all in useMetrics(): history back-fill, then live socket updates.
// The range picker (?range=) sets how much time the two charts cover.
import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { Activity, Database, Gauge, Plug, Timer } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { KpiCard } from '@/components/dashboard/KpiCard'
import { ChartCard } from '@/components/dashboard/ChartCard'
import { TpsChart } from '@/components/dashboard/TpsChart'
import { ConnectionsChart } from '@/components/dashboard/ConnectionsChart'
import { CacheGauge } from '@/components/dashboard/CacheGauge'
import { TopQueries } from '@/components/dashboard/TopQueries'
import { Segmented } from '@/components/ui/segmented'
import { RANGE_MS, useMetrics, type ChartRange } from '@/hooks/useMetrics'
import { formatBytes, formatDecimal, formatInteger, formatRatio, formatSeconds } from '@/lib/format'
import { cacheHitStatus, longestQueryStatus } from '@/lib/thresholds'
import type { MetricsSnapshot } from '@/lib/types'

const RANGES: { value: ChartRange; label: string }[] = [
  { value: '15m', label: '15 min' },
  { value: '1h', label: '1 h' },
  { value: '6h', label: '6 h' },
  { value: '24h', label: '24 h' },
]
const isRange = (v: string | null): v is ChartRange => RANGES.some((r) => r.value === v)

/** Trend lines on the cards cover the last few minutes, whatever the chart range. */
const TREND_MS = 5 * 60_000

function trendOf(points: MetricsSnapshot[], pick: (s: MetricsSnapshot) => number | null) {
  return points.flatMap((p) => {
    const y = pick(p)
    return y === null ? [] : [{ x: Date.parse(p.ts), y }]
  })
}

export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const rangeParam = params.get('range')
  const range: ChartRange = isRange(rangeParam) ? rangeParam : '15m'
  const setRange = (r: ChartRange) => setParams(r === '15m' ? {} : { range: r }, { replace: true })

  const { latest, cacheHitAvg, topQueries, historyStatus, getPoints, subscribeLive } = useMetrics(range)

  const loading = latest === null
  // Recomputed once per live update (latest) and when the back-fill arrives
  // (historyStatus: the points themselves live in a ref)
  const trends = useMemo(() => {
    const now = latest ? Date.parse(latest.ts) : 0
    const recent = getPoints().filter((p) => now - Date.parse(p.ts) <= TREND_MS)
    return {
      active: trendOf(recent, (s) => s.connections.active),
      tps: trendOf(recent, (s) => s.tps),
      cache: trendOf(recent, (s) => s.cacheHitRatio),
      size: trendOf(recent, (s) => s.dbSizeBytes),
      longest: trendOf(recent, (s) => s.longestQuerySeconds ?? 0),
    }
  }, [latest, historyStatus, getPoints])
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
        actions={<Segmented label="Chart time range" value={range} options={RANGES} onChange={setRange} />}
      />

      <div className="flex flex-col gap-4">
        {/* Row 1: KPIs */}
        <section aria-label="Key metrics" className="grid grid-cols-2 gap-3 max-lg:*:last:col-span-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
          <KpiCard
            label="Active connections"
            icon={Plug}
            value={latest?.connections.active ?? null}
            trend={trends.active}
            format={formatInteger}
            hint={latest ? `${latest.connections.total} total · ${latest.connections.idle} idle` : undefined}
            loading={loading}
          />
          <KpiCard
            label="Transactions / sec"
            icon={Activity}
            value={latest?.tps ?? null}
            trend={trends.tps}
            format={formatDecimal}
            hint="commits + rollbacks"
            loading={loading}
          />
          <KpiCard
            label="Cache hit"
            icon={Gauge}
            value={cacheHit}
            trend={trends.cache}
            format={formatRatio}
            status={cacheHitStatus(cacheHit)}
            hint="30s average · warn < 99%"
            loading={loading}
          />
          <KpiCard
            label="Database size"
            icon={Database}
            value={latest?.dbSizeBytes ?? null}
            trend={trends.size}
            format={formatBytes}
            hint="pg_database_size"
            loading={loading}
          />
          <KpiCard
            label="Longest query"
            icon={Timer}
            value={latest?.longestQuerySeconds ?? null}
            trend={trends.longest}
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
