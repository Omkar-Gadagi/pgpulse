// Who is logged in, for the whole app.
//
//   on load       GET /api/auth/me (the httpOnly cookie is invisible to JS,
//                 so asking the server is the only way to know)
//   login()       POST /api/auth/login, then connect the socket
//   logout()      POST /api/auth/logout, disconnect the socket
//   any 401       (session expired / revoked) → back to anonymous
//
// Only a 401 means "not logged in". If the server or its database is down we
// don't know, so we say so and keep asking, instead of showing a login form to
// someone whose session is perfectly valid.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, ApiError, errorMessage, UNAUTHORIZED_EVENT } from '@/lib/api'
import { socket } from '@/lib/socket'
import type { User } from '@/lib/types'
import { AuthContext, type AuthState, type AuthStatus } from './authContext'

const RETRY_MS = 3000

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUser] = useState<User | null>(null)
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null)

  const becomeAnonymous = useCallback(() => {
    socket.disconnect()
    setUser(null)
    setStatus('anonymous')
  }, [])

  // Initial session check, retried until the server gives a real answer
  useEffect(() => {
    const controller = new AbortController()
    let retry: number | undefined
    const check = () =>
      api
        .me(controller.signal)
        .then(({ user }) => {
          setUser(user)
          setStatus('authenticated')
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return
          if (err instanceof ApiError && err.status === 401) return becomeAnonymous()
          setUnavailableReason(errorMessage(err))
          setStatus((prev) => (prev === 'loading' ? 'unavailable' : prev))
          retry = window.setTimeout(check, RETRY_MS)
        })
    check()
    return () => {
      controller.abort()
      window.clearTimeout(retry)
    }
  }, [becomeAnonymous])

  // The live socket exists only while logged in
  useEffect(() => {
    if (status !== 'authenticated') return
    let retry: number | undefined

    // Socket.IO reconnects by itself after network trouble, but NOT when the
    // server refused the handshake (e.g. its database was restarting) or closed
    // the connection on purpose. Those need a new connect() from us.
    const onConnectError = (err: Error) => {
      if (err.message === 'unauthorized') return becomeAnonymous()
      if (!socket.active) retry = window.setTimeout(() => socket.connect(), RETRY_MS)
    }
    const onDisconnect = (reason: string) => {
      // The server ends sockets whose session ended; reconnecting finds out:
      // refused as "unauthorized" → login page, otherwise we're live again
      if (reason === 'io server disconnect') socket.connect()
    }

    socket.on('connect_error', onConnectError)
    socket.on('disconnect', onDisconnect)
    socket.connect()
    return () => {
      window.clearTimeout(retry)
      socket.off('connect_error', onConnectError)
      socket.off('disconnect', onDisconnect)
      socket.disconnect()
    }
  }, [status, becomeAnonymous])

  // Any API call answering 401 ends the session
  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, becomeAnonymous)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, becomeAnonymous)
  }, [becomeAnonymous])

  const login = useCallback(async (email: string, password: string) => {
    const { user } = await api.login(email, password)
    setUser(user)
    setStatus('authenticated')
    return user
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      // The server clears the cookie even when its database is down; either way
      // this browser is signed out
    } finally {
      becomeAnonymous()
    }
  }, [becomeAnonymous])

  const passwordChanged = useCallback(() => {
    setUser((current) => (current ? { ...current, mustChangePassword: false } : current))
  }, [])

  const value: AuthState = useMemo(
    () => ({ status, user, isAdmin: user?.role === 'admin', unavailableReason, login, logout, passwordChanged }),
    [status, user, unavailableReason, login, logout, passwordChanged],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
