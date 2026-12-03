// Component tests: rendering, keyboard behaviour and accessibility attributes.
import { describe, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Gauge } from 'lucide-react'
import { KpiCard } from '@/components/dashboard/KpiCard'
import { AnimatedNumber } from '@/components/dashboard/AnimatedNumber'
import { Findings } from '@/components/tables/Findings'
import { SortableTable, type Column } from '@/components/tables/SortableTable'
import { LiveDot } from '@/components/layout/LiveDot'
import type { Finding } from '@/lib/types'

describe('KpiCard', () => {
  test('shows the status as text, not just colour', () => {
    render(<KpiCard label="Cache hit" icon={Gauge} value={0.9} format={(v) => String(v)} status="critical" />)
    expect(screen.getByText('Critical')).toBeInTheDocument()
    expect(screen.getByText('Cache hit')).toBeInTheDocument()
  })

  test('healthy cards show no badge', () => {
    render(<KpiCard label="TPS" icon={Gauge} value={1} format={(v) => String(v)} status="healthy" />)
    expect(screen.queryByText('Healthy')).not.toBeInTheDocument()
  })
})

describe('AnimatedNumber', () => {
  test('small counts change at once, so they never contradict the list beside them', () => {
    const { container, rerender } = render(<AnimatedNumber value={3} format={String} />)
    rerender(<AnimatedNumber value={0} format={String} />)
    expect(container).toHaveTextContent(/^0$/)
  })
})

describe('LiveDot', () => {
  test('announces the connection state in words', () => {
    render(<LiveDot state="server-down" />)
    expect(screen.getByRole('status')).toHaveTextContent('Disconnected')
  })
})

describe('Findings', () => {
  const finding: Finding = {
    kind: 'unused_index',
    severity: 'warning',
    table: 'pgbench_history',
    index: 'pgbench_history_mtime_idx',
    title: 'Unused index pgbench_history_mtime_idx',
    detail: 'Never used.',
    bytes: 2048,
  }

  test('empty state says so', () => {
    render(<Findings findings={[]} />)
    expect(screen.getByText('Nothing to flag')).toBeInTheDocument()
  })

  test('clicking a finding opens its table; severity is in the accessible name', async () => {
    const onOpen = vi.fn()
    render(<Findings findings={[finding]} onOpenTable={onOpen} />)
    const button = screen.getByRole('button', { name: /Warning: Unused index/ })
    expect(within(button).getByText('2.0 KB')).toBeInTheDocument()
    await userEvent.click(button)
    expect(onOpen).toHaveBeenCalledWith('pgbench_history')
  })

  test('without a handler findings are not interactive', () => {
    render(<Findings findings={[finding]} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('SortableTable', () => {
  interface Row {
    id: string
    name: string
    size: number
  }
  const rows: Row[] = [
    { id: '1', name: 'alpha', size: 10 },
    { id: '2', name: 'bravo', size: 30 },
    { id: '3', name: 'charlie', size: 20 },
  ]
  const columns: Column<Row>[] = [
    { key: 'name', label: 'Name', sortValue: (r) => r.name, render: (r) => r.name },
    { key: 'size', label: 'Size', align: 'right', sortValue: (r) => r.size, render: (r) => String(r.size) },
  ]
  const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent)

  test('sorts by the initial column, toggles direction, and sets aria-sort', async () => {
    const onOpen = vi.fn()
    render(
      <SortableTable
        label="Things"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        initialSort={{ key: 'size', desc: true }}
        onOpen={onOpen}
      />,
    )
    expect(names()).toEqual(['bravo', 'charlie', 'alpha'])
    const sizeHeader = screen.getByRole('columnheader', { name: /Size/ })
    expect(sizeHeader).toHaveAttribute('aria-sort', 'descending')

    await userEvent.click(within(sizeHeader).getByRole('button'))
    expect(names()).toEqual(['alpha', 'charlie', 'bravo'])
    expect(sizeHeader).toHaveAttribute('aria-sort', 'ascending')

    await userEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveAttribute('aria-sort', 'descending')
    expect(sizeHeader).toHaveAttribute('aria-sort', 'none')
  })

  test('rows are keyboard-operable: arrows move focus, Enter opens', async () => {
    const onOpen = vi.fn()
    render(
      <SortableTable
        label="Things"
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        initialSort={{ key: 'name', desc: false }}
        onOpen={onOpen}
      />,
    )
    const [first, second] = screen.getAllByRole('row').slice(1)
    first.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(second).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onOpen).toHaveBeenCalledWith(rows[1])
  })
})
