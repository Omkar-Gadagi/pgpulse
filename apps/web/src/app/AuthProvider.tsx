// Who is logged in, for the whole app.
//
//   on load       GET /api/auth/me (the httpOnly cookie is invisible to JS,
//                 so asking the server is the only way to know)
//   login()       POST /api/auth/login, then connect the socket
//   logout()      POST /api/auth/logout, disconnect the socket
//   any 401       (session expired / revoked) → back to anonymous
//
// The socket only connects while authenticated, because the server rejects
// unauthenticated handshakes anyway.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, ApiError, UNAUTHORIZED_EVENT } from '@/lib/api'
import { socket } from '@/lib/socket'
import type { User } from '@/lib/types'
import { AuthContext, type AuthState, type AuthStatus } from './authContext'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [user, setUser] = useState<User | null>(null)

  const becomeAnonymous = useCallback(() => {
    socket.disconnect()
    setUser(null)
    setStatus('anonymous')
  }, [])

  // Initial session check
  useEffect(() => {
    const controller = new AbortController()
    api
      .me(controller.signal)
      .then(({ user }) => {
        setUser(user)
        setStatus('authenticated')
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        // 401 = no session; network error = server down: both mean "show login"
        if (err instanceof ApiError || err instanceof Error) becomeAnonymous()
      })
    return () => controller.abort()
  }, [becomeAnonymous])

  // Connect the live socket only while logged in
  useEffect(() => {
    if (status === 'authenticated') socket.connect()
    return () => {
      if (status === 'authenticated') socket.disconnect()
    }
  }, [status])

  // Any API call answering 401, or the socket being refused, ends the session
  useEffect(() => {
    const onUnauthorized = () => becomeAnonymous()
    const onSocketError = (err: Error) => {
      if (err.message === 'unauthorized') becomeAnonymous()
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    socket.on('connect_error', onSocketError)
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
      socket.off('connect_error', onSocketError)
    }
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
    } finally {
      becomeAnonymous()
    }
  }, [becomeAnonymous])

  const value: AuthState = useMemo(
    () => ({ status, user, isAdmin: user?.role === 'admin', login, logout }),
    [status, user, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
