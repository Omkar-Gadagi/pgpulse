// Login page: error handling, redirect target, and the open-redirect guard.
import { describe, expect, test, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { AuthContext, type AuthState } from '@/app/authContext'
import { ApiError } from '@/lib/api'
import Login from './Login'

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, api: { ...actual.api, health: vi.fn().mockResolvedValue({ ok: true, targetReachable: true }) } }
})

function renderLogin(auth: Partial<AuthState>, initialPath = '/login') {
  const value: AuthState = {
    status: 'anonymous',
    user: null,
    isAdmin: false,
    unavailableReason: null,
    login: vi.fn(),
    logout: vi.fn(),
    passwordChanged: vi.fn(),
    ...auth,
  }
  const router = createMemoryRouter(
    [
      { path: '/login', element: <Login /> },
      { path: '/', element: <p>Dashboard page</p> },
      { path: '/queries', element: <p>Queries page</p> },
    ],
    { initialEntries: [initialPath] },
  )
  render(
    <AuthContext.Provider value={value}>
      <RouterProvider router={router} />
    </AuthContext.Provider>,
  )
  return { router, value }
}

describe('Login', () => {
  beforeEach(() => vi.clearAllMocks())

  test('shows the server error, focuses it, and clears the password', async () => {
    const login = vi.fn().mockRejectedValue(new ApiError('Invalid email or password', 401))
    renderLogin({ login })

    await userEvent.type(screen.getByLabelText('Email'), 'admin@pgpulse.local')
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Invalid email or password')
    await waitFor(() => expect(alert).toHaveFocus())
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(login).toHaveBeenCalledWith('admin@pgpulse.local', 'wrong-password')
  })

  test('the submit button stays disabled until both fields are filled', async () => {
    renderLogin({})
    const button = screen.getByRole('button', { name: 'Sign in' })
    expect(button).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    expect(button).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Password'), 'x')
    expect(button).toBeEnabled()
  })

  test('after signing in it goes to ?next=', async () => {
    const login = vi.fn().mockResolvedValue({ id: '1', email: 'a@b.co', role: 'admin' })
    const { router } = renderLogin({ login }, '/login?next=%2Fqueries')
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co')
    await userEvent.type(screen.getByLabelText('Password'), 'right-password')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/queries'))
  })

  test('refuses to redirect to another site', async () => {
    const { router } = renderLogin({ status: 'authenticated' }, '/login?next=%2F%2Fevil.example')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  test('warns when the server is down', async () => {
    const { api } = await import('@/lib/api')
    vi.mocked(api.health).mockRejectedValueOnce(new ApiError("Can't reach the pgPulse server", 0))
    renderLogin({})
    expect(await screen.findByText(/Can't reach the pgPulse server/)).toBeInTheDocument()
  })
})
