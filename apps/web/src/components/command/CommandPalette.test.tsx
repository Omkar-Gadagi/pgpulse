import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { AuthContext, type AuthState } from '@/app/authContext'
import { api } from '@/lib/api'
import { filterCommands } from '@/lib/commands'
import { CommandPalette } from './CommandPalette'

const logout = vi.fn().mockResolvedValue(undefined)
const auth = { status: 'authenticated', logout } as unknown as AuthState

function renderPalette() {
  const router = createMemoryRouter([{ path: '*', element: <CommandPalette /> }], { initialEntries: ['/'] })
  render(
    <AuthContext.Provider value={auth}>
      <RouterProvider router={router} />
    </AuthContext.Provider>,
  )
  return { router, user: userEvent.setup() }
}

const where = (router: ReturnType<typeof renderPalette>['router']) =>
  router.state.location.pathname + router.state.location.search
const selected = () => screen.getByRole('option', { selected: true })

beforeEach(() => {
  vi.spyOn(api, 'tables').mockResolvedValue({
    tables: [{ relid: '16401', schema: 'public', name: 'pgbench_accounts', totalBytes: 2048 }],
  } as never)
})

describe('CommandPalette', () => {
  test('Ctrl+K opens it with focus in the box; Ctrl+K again closes it', async () => {
    const { user } = renderPalette()
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.getByRole('combobox')).toHaveFocus()
    await user.keyboard('{Control>}k{/Control}')
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
  })

  test('arrows move through the list and wrap; the box points at the active option', async () => {
    const { user } = renderPalette()
    await user.click(screen.getByRole('button', { name: 'Open command palette' }))
    expect(selected()).toHaveTextContent('Dashboard')
    await user.keyboard('{ArrowDown}')
    expect(selected()).toHaveTextContent('Queries')
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-activedescendant', selected().id)
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(selected()).toHaveTextContent('Sign out')
  })

  test('typing a keyword and Enter goes to the page', async () => {
    const { router, user } = renderPalette()
    await user.keyboard('{Control>}k{/Control}')
    await user.keyboard('vacuum{Enter}')
    expect(where(router)).toBe('/tables')
    await waitFor(() => expect(screen.queryByRole('combobox')).not.toBeInTheDocument())
  })

  test('tables are found by name and open their drawer', async () => {
    const { router, user } = renderPalette()
    await user.keyboard('{Control>}k{/Control}')
    await user.keyboard('accounts')
    await user.click(await screen.findByRole('option', { name: /pgbench_accounts/ }))
    expect(where(router)).toBe('/tables?table=16401')
  })

  test('any other text becomes a query search, safely encoded', async () => {
    const { router, user } = renderPalette()
    await user.keyboard('{Control>}k{/Control}')
    await user.keyboard('a&b=c{Enter}')
    expect(where(router)).toBe('/queries?q=a%26b%3Dc')
  })

  test('still works when the database is down', async () => {
    vi.spyOn(api, 'tables').mockRejectedValue(new Error('503'))
    const { user } = renderPalette()
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.getByRole('option', { name: /Alerts/ })).toBeInTheDocument()
  })
})

describe('filterCommands', () => {
  const list = [
    { id: '1', group: 'g', label: 'Activity & Locks', keywords: 'sessions' },
    { id: '2', group: 'g', label: 'order_items' },
    { id: '3', group: 'g', label: 'items' },
  ]
  const ids = (text: string) => filterCommands(list, text).map((c) => c.id)

  test('empty text lists everything, and every word must match', () => {
    expect(ids('  ')).toEqual(['1', '2', '3'])
    expect(ids('activity sessions')).toEqual(['1'])
    expect(ids('activity items')).toEqual([])
  })

  test('names starting with the text come first', () => {
    expect(ids('items')).toEqual(['3', '2'])
  })
})
