// Small generic table with client-side sorting, used for both tables and
// indexes. Headers are buttons (Enter/Space to sort, again to reverse) and
// the sorted column carries aria-sort. Rows behave like the other pages:
// focusable, ↑/↓ to move, Enter or Space to open.
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

export interface Column<T> {
  key: string
  label: string
  /** value used for sorting; omit to make the column unsortable */
  sortValue?: (row: T) => number | string | null
  render: (row: T) => ReactNode
  align?: 'left' | 'right'
  className?: string
}

interface SortableTableProps<T> {
  label: string
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  rowLabel: (row: T) => string
  initialSort: { key: string; desc: boolean }
  onOpen?: (row: T) => void
  rowClassName?: (row: T) => string | undefined
  selectedKey?: string | null
}

function compare(a: number | string | null, b: number | string | null): number {
  if (a === b) return 0
  if (a === null) return 1 // nulls last in both directions
  if (b === null) return -1
  return a < b ? -1 : 1
}

export function SortableTable<T>({
  label,
  rows,
  columns,
  rowKey,
  rowLabel,
  initialSort,
  onOpen,
  rowClassName,
  selectedKey,
}: SortableTableProps<T>) {
  const [sort, setSort] = useState(initialSort)

  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort.key)
    if (!col?.sortValue) return rows
    const get = col.sortValue
    return [...rows].sort((a, b) => {
      const va = get(a)
      const vb = get(b)
      if (va === null || vb === null) return compare(va, vb)
      return sort.desc ? compare(vb, va) : compare(va, vb)
    })
  }, [rows, columns, sort])

  const toggle = (key: string) =>
    setSort((prev) => (prev.key === key ? { key, desc: !prev.desc } : { key, desc: true }))

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if ((event.key === 'Enter' || event.key === ' ') && onOpen) {
      event.preventDefault()
      onOpen(row)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const sibling =
        event.key === 'ArrowDown' ? event.currentTarget.nextElementSibling : event.currentTarget.previousElementSibling
      if (sibling instanceof HTMLTableRowElement) sibling.focus()
    }
  }

  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {columns.map((col) => {
            const active = sort.key === col.key
            return (
              <TableHead
                key={col.key}
                className={cn(col.align === 'right' && 'text-right', col.className)}
                aria-sort={col.sortValue ? (active ? (sort.desc ? 'descending' : 'ascending') : 'none') : undefined}
              >
                {col.sortValue ? (
                  <button
                    type="button"
                    onClick={() => toggle(col.key)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                      active && 'text-foreground',
                    )}
                  >
                    {col.label}
                    {active &&
                      (sort.desc ? (
                        <ArrowDown aria-hidden className="size-3 text-primary" />
                      ) : (
                        <ArrowUp aria-hidden className="size-3 text-primary" />
                      ))}
                  </button>
                ) : (
                  col.label
                )}
              </TableHead>
            )
          })}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((row) => {
          const key = rowKey(row)
          return (
            <TableRow
              key={key}
              data-key={key}
              tabIndex={onOpen ? 0 : undefined}
              aria-label={onOpen ? `${rowLabel(row)}. Press Enter for details.` : undefined}
              aria-selected={onOpen ? key === selectedKey : undefined}
              data-state={key === selectedKey ? 'selected' : undefined}
              onClick={onOpen ? () => onOpen(row) : undefined}
              onKeyDown={onOpen ? (e) => onRowKeyDown(e, row) : undefined}
              className={cn(
                onOpen &&
                  'cursor-pointer outline-none focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                'data-[state=selected]:bg-primary/10',
                rowClassName?.(row),
              )}
            >
              {columns.map((col) => (
                <TableCell key={col.key} className={cn('text-xs', col.align === 'right' && 'tabular text-right', col.className)}>
                  {col.render(row)}
                </TableCell>
              ))}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
