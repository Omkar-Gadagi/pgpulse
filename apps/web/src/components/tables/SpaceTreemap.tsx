// Treemap of disk usage: one box per table, split into its heap (the table's
// own data), each of its indexes, and "other" (TOAST + free-space/visibility
// maps). Unused indexes are red, so wasted space jumps out.
// Clicking a box opens that table's drawer.
import { useMemo } from 'react'
import { HighchartsReact } from 'highcharts-react-official'
import type { Options, PointOptionsObject } from 'highcharts'
import { Highcharts } from '@/charts/highcharts'
import { palette } from '@/charts/palette'
import { formatBytes } from '@/lib/format'
import type { IndexStats, TableStats } from '@/lib/types'

interface SpaceTreemapProps {
  tables: TableStats[]
  indexes: IndexStats[]
  onSelect: (relid: string) => void
}

// Tinted glass: the palette hues at part strength, so the white table names on
// top stay readable
const COLORS = {
  heap: 'rgba(88,189,245,0.42)', // palette.accent
  index: 'rgba(178,157,245,0.5)', // palette.violet
  unusedIndex: 'rgba(251,132,132,0.62)', // palette.critical
  other: 'rgba(148,163,184,0.3)',
}

interface BoxCustom {
  relid: string
  kind: string
}

export function SpaceTreemap({ tables, indexes, onSelect }: SpaceTreemapProps) {
  const options = useMemo<Options>(() => {
    const data: PointOptionsObject[] = []

    for (const t of tables) {
      if (t.totalBytes <= 0) continue
      data.push({ id: t.relid, name: t.name, custom: { relid: t.relid, kind: 'table' } satisfies BoxCustom })
      data.push({
        parent: t.relid,
        name: `${t.name} (data)`,
        value: t.tableBytes,
        color: COLORS.heap,
        custom: { relid: t.relid, kind: 'Table data' } satisfies BoxCustom,
      })
      for (const ix of indexes.filter((i) => i.relid === t.relid && i.bytes > 0)) {
        data.push({
          parent: t.relid,
          name: ix.name,
          value: ix.bytes,
          color: ix.unused ? COLORS.unusedIndex : COLORS.index,
          custom: { relid: t.relid, kind: ix.unused ? 'Unused index' : 'Index' } satisfies BoxCustom,
        })
      }
      const other = t.totalBytes - t.tableBytes - t.indexBytes
      if (other > t.totalBytes * 0.01) {
        data.push({
          parent: t.relid,
          name: `${t.name} (TOAST & maps)`,
          value: other,
          color: COLORS.other,
          custom: { relid: t.relid, kind: 'TOAST, free-space & visibility maps' } satisfies BoxCustom,
        })
      }
    }

    return {
      chart: { height: 300 },
      accessibility: { description: 'Disk space per table, split into table data, indexes and other storage.' },
      tooltip: {
        pointFormatter() {
          const custom = (this.options.custom ?? {}) as Partial<BoxCustom>
          const value = (this as unknown as { value?: number }).value
          if (custom.kind === 'table') return `<b>${this.name}</b>`
          return `<b>${this.name}</b><br/>${custom.kind}: ${formatBytes(value ?? null)}`
        },
      },
      series: [
        {
          type: 'treemap',
          name: 'Disk space',
          layoutAlgorithm: 'squarified',
          // Parent boxes (tables) get a heading; children are coloured by kind
          levels: [
            {
              level: 1,
              borderWidth: 3,
              borderColor: palette.card,
              dataLabels: {
                enabled: true,
                align: 'left',
                verticalAlign: 'top',
                style: { fontSize: '12px', fontWeight: '600', color: palette.text, textOutline: 'none' },
              },
            },
            {
              level: 2,
              borderWidth: 1,
              borderColor: palette.card,
              dataLabels: { enabled: false },
            },
          ],
          cursor: 'pointer',
          point: {
            events: {
              click() {
                const custom = (this.options.custom ?? {}) as Partial<BoxCustom>
                if (custom.relid) onSelect(custom.relid)
              },
            },
          },
          data,
        },
      ],
    }
  }, [tables, indexes, onSelect])

  return (
    <div>
      <HighchartsReact highcharts={Highcharts} options={options} />
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
        {[
          ['Table data', COLORS.heap],
          ['Index', COLORS.index],
          ['Unused index', COLORS.unusedIndex],
          ['TOAST & maps', COLORS.other],
        ].map(([label, color]) => (
          <li key={label} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ background: color }} />
            {label}
          </li>
        ))}
      </ul>
    </div>
  )
}
