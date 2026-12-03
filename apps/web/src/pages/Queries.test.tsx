// The search box and the URL must always agree.
import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { api } from '@/lib/api'
import Queries from './Queries'

vi.mock('@/components/queries/QueryPie', () => ({ QueryPie: () => null }))

beforeEach(() => {
  vi.spyOn(api, 'queries').mockResolvedValue({ sort: 'total_time', totalExecTimeMs: 0, queries: [] } as never)
})

function renderAt(path: string) {
  const router = createMemoryRouter([{ path: '/queries', element: <Queries /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return { router, box: screen.getByRole('searchbox') }
}

test('typing ends up in the URL', async () => {
  const { router, box } = renderAt('/queries')
  await userEvent.type(box, 'orders')
  await waitFor(() => expect(router.state.location.search).toBe('?q=orders'))
})

test('clicking "Queries" in the sidebar clears the search and it stays cleared', async () => {
  const { router, box } = renderAt('/queries?q=orders')
  expect(box).toHaveValue('orders')
  await act(() => router.navigate('/queries'))
  expect(box).toHaveValue('')
  await act(() => new Promise((r) => setTimeout(r, 450))) // longer than the debounce
  expect(box).toHaveValue('')
  expect(router.state.location.search).toBe('')
})

test('Back to an earlier search restores its text', async () => {
  const { router, box } = renderAt('/queries?q=orders')
  await act(() => router.navigate('/queries?q=users'))
  expect(box).toHaveValue('users')
  await act(() => router.navigate(-1))
  await waitFor(() => expect(box).toHaveValue('orders'))
})
