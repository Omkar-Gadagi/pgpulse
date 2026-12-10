import { createContext } from 'react'
import type { User } from '@/lib/types'

/** unavailable = the server (or its database) can't tell us yet; still retrying */
export type AuthStatus = 'loading' | 'unavailable' | 'authenticated' | 'anonymous'

export interface AuthState {
  status: AuthStatus
  user: User | null
  isAdmin: boolean
  /** Why we don't know who you are (status 'unavailable') */
  unavailableReason: string | null
  /** Throws ApiError on bad credentials / rate limit. */
  login: (email: string, password: string) => Promise<User>
  logout: () => Promise<void>
  /** The password was just changed: drop the "change your password" warning */
  passwordChanged: () => void
}

export const AuthContext = createContext<AuthState | null>(null)
