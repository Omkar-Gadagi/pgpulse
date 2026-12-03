import { afterEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlanWisePanel } from './PlanWisePanel'

const finding = {
  ruleId: 'SEQ_SCAN_LARGE',
  severity: 'critical',
  title: 'Large sequential scan',
  message: 'reads about 500,000 rows',
  suggestion: 'Add an index.',
  sqlSuggestion: 'CREATE INDEX CONCURRENTLY ON orders_archive (customer_id);',
}

function answer(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

test('asks only when clicked, then shows findings with severity in words', async () => {
  const fetchMock = answer(200, { genericPlan: true, totalCost: 1, totalFindings: 1, findings: [finding] })
  render(<PlanWisePanel queryId="-42" />)
  expect(fetchMock).not.toHaveBeenCalled()

  await userEvent.click(screen.getByRole('button', { name: 'Analyze with PlanWise' }))

  expect(await screen.findByText(/Critical/)).toHaveTextContent('Critical: Large sequential scan')
  expect(screen.getByText(finding.sqlSuggestion)).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledWith(
    expect.stringContaining('/api/queries/-42/analyze'),
    expect.objectContaining({ method: 'POST' }),
  )
})

test('says so when the plan is healthy', async () => {
  answer(200, { genericPlan: true, totalCost: 1, totalFindings: 0, findings: [] })
  render(<PlanWisePanel queryId="1" />)
  await userEvent.click(screen.getByRole('button'))
  expect(await screen.findByText(/found no problems/)).toBeInTheDocument()
})

test('shows why a statement cannot be analyzed, and allows another try', async () => {
  answer(422, { error: 'PlanWise only analyzes SELECT statements' })
  render(<PlanWisePanel queryId="1" />)
  await userEvent.click(screen.getByRole('button'))
  expect(await screen.findByText('PlanWise only analyzes SELECT statements')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Analyze with PlanWise' })).toBeEnabled()
})
