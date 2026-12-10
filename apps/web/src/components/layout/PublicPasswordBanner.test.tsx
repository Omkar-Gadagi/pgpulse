import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, test, vi } from 'vitest'
import { AuthContext, type AuthState } from '@/app/authContext'
import type { User } from '@/lib/types'
import { PublicPasswordBanner } from './PublicPasswordBanner'

const user: User = { id: '1', email: 'admin@pgpulse.local', role: 'admin', createdAt: null, lastLoginAt: null }

function renderBanner(u: User | null) {
  const auth: AuthState = {
    status: u ? 'authenticated' : 'anonymous',
    user: u,
    isAdmin: u?.role === 'admin',
    unavailableReason: null,
    login: vi.fn(),
    logout: vi.fn(),
    passwordChanged: vi.fn(),
  }
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <PublicPasswordBanner />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('PublicPasswordBanner', () => {
  test('warns and links to Settings when the account uses the example password', () => {
    renderBanner({ ...user, mustChangePassword: true })
    expect(screen.getByRole('alert')).toHaveTextContent(/public example password/i)
    expect(screen.getByRole('link', { name: 'Change password' })).toHaveAttribute('href', '/settings')
  })

  test('stays hidden for a normal password or when signed out', () => {
    const { container, unmount } = renderBanner({ ...user, mustChangePassword: false })
    expect(container).toBeEmptyDOMElement()
    unmount()
    expect(renderBanner(null).container).toBeEmptyDOMElement()
  })
})
