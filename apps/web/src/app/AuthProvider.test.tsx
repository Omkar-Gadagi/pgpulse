// Session handling when things go wrong: an outage must never look like a logout,
// and the live socket must come back by itself.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { api, ApiError } from '@/lib/api'
import { AuthProvider } from './AuthProvider'
import { RequireAuth } from './RequireAuth'

const fake = vi.hoisted(() => {
  const handlers = new Map<string, Set<(arg: unknown) => void>>()
  return {
    active: true,
    connect: vi.fn(),
    disconnect: vi.fn(),
    on(event: string, fn: (arg: unknown) => void) {
      handlers.set(event, (handlers.get(event) ?? new Set()).add(fn))
    },
    off(event: string, fn: (arg: unknown) => void) {
      handlers.get(event)?.delete(fn)
    },
    trigger(event: string, arg: unknown) {
      handlers.get(event)?.forEach((fn) => fn(arg))
    },
  }
})
vi.mock('@/lib/socket', () => ({ socket: fake }))

const user = { id: '1', email: 'admin@example.com', role: 'admin' } as unknown as Awaited<ReturnType<typeof api.me>>['user']
const unavailable = () => new ApiError("pgPulse can't reach its database right now.", 503)

async function renderApp() {
  const router = createMemoryRouter([
    { path: '/', element: <RequireAuth><p>Private page</p></RequireAuth> },
    { path: '/login', element: <p>Login page</p> },
  ])
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>)
  await act(() => vi.advanceTimersByTimeAsync(0))
}

beforeEach(() => {
  vi.useFakeTimers()
  fake.active = true
  fake.connect.mockClear()
  fake.disconnect.mockClear()
})
afterEach(() => vi.useRealTimers())

describe('first session check', () => {
  test('a 401 goes to the login page', async () => {
    vi.spyOn(api, 'me').mockRejectedValue(new ApiError('Sign in first', 401))
    await renderApp()
    expect(screen.getByText('Login page')).toBeInTheDocument()
  })

  test('an outage does NOT ask for the password; it retries until the server answers', async () => {
    const me = vi.spyOn(api, 'me').mockRejectedValueOnce(unavailable()).mockRejectedValueOnce(unavailable()).mockResolvedValue({ user })
    await renderApp()
    expect(screen.getByRole('alert')).toHaveTextContent('temporarily unavailable')
    expect(screen.queryByText('Login page')).not.toBeInTheDocument()

    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('Private page')).toBeInTheDocument()
    expect(me).toHaveBeenCalledTimes(3)
  })
})

describe('live socket', () => {
  beforeEach(async () => {
    vi.spyOn(api, 'me').mockResolvedValue({ user })
    await renderApp()
    expect(fake.connect).toHaveBeenCalledTimes(1)
  })

  test('refused because the session ended → login page', () => {
    act(() => fake.trigger('connect_error', new Error('unauthorized')))
    expect(screen.getByText('Login page')).toBeInTheDocument()
  })

  test('refused because the database is restarting → stays signed in and tries again', async () => {
    fake.active = false // Socket.IO gives up after a refused handshake
    act(() => fake.trigger('connect_error', new Error('unavailable')))
    expect(screen.getByText('Private page')).toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(fake.connect).toHaveBeenCalledTimes(2)
  })

  test('plain network trouble is left to Socket.IO', async () => {
    act(() => fake.trigger('connect_error', new Error('websocket error')))
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect(fake.connect).toHaveBeenCalledTimes(1)
  })

  test('closed by the server → reconnects to find out why', () => {
    act(() => fake.trigger('disconnect', 'io server disconnect'))
    expect(fake.connect).toHaveBeenCalledTimes(2)
  })
})
