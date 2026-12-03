// Thin typed wrapper around fetch for the pgPulse REST API.
//
// Every request sends the session cookie (credentials: 'include'). A 401 on
// any request other than login means the session is gone (expired, logged
// out elsewhere, user removed), so we announce it and the AuthProvider
// sends the user back to the login page.
import type {
  Activity,
  AlertEvent,
  AlertMetric,
  AlertRule,
  AlertRuleInput,
  Health,
  HistoryRange,
  InstanceSettings,
  MetricsHistory,
  PlanAnalysis,
  QueryDetail,
  QueryList,
  QuerySort,
  Role,
  TablesReport,
  User,
} from './types'

/** Base URL of the pgPulse server. Baked in at build time by Vite. */
export const API_URL: string = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(
  /\/$/,
  '',
)

export const UNAUTHORIZED_EVENT = 'pgpulse:unauthorized'

export interface FieldError {
  path: string
  message: string
}

export class ApiError extends Error {
  /** HTTP status, or 0 when the server couldn't be reached at all */
  readonly status: number
  /** Per-field validation errors from the server, if any */
  readonly fields: FieldError[]

  constructor(message: string, status: number, fields: FieldError[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fields = fields
  }

  get isNetworkError() {
    return this.status === 0
  }

  /** The server's message for one form field, if it reported one. */
  fieldError(path: string): string | undefined {
    return this.fields.find((f) => f.path === path)?.message
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'

async function request<T>(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      signal,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError(`Can't reach the pgPulse server at ${API_URL}`, 0)
  }

  if (res.status === 401 && path !== '/api/auth/login') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
  }

  if (!res.ok) {
    // Server errors look like { error, detail?, fields? }
    let message = `Request failed with status ${res.status}`
    let fields: FieldError[] = []
    try {
      const data = (await res.json()) as { error?: string; detail?: string; fields?: FieldError[] }
      if (data.error) message = data.detail ? `${data.error}: ${data.detail}` : data.error
      fields = data.fields ?? []
    } catch {
      // non-JSON error body; keep the generic message
    }
    throw new ApiError(message, res.status, fields)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

const get = <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal)

export const api = {
  health: (signal?: AbortSignal) => get<Health>('/api/health', signal),

  // ── Auth ──
  login: (email: string, password: string) =>
    request<{ user: User }>('POST', '/api/auth/login', { email, password }),
  logout: () => request<void>('POST', '/api/auth/logout'),
  me: (signal?: AbortSignal) => get<{ user: User }>('/api/auth/me', signal),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('POST', '/api/auth/password', { currentPassword, newPassword }),

  // ── Users (admin) ──
  users: (signal?: AbortSignal) => get<{ users: User[] }>('/api/users', signal),
  createUser: (input: { email: string; password: string; role: Role }) =>
    request<{ user: User }>('POST', '/api/users', input),
  updateUserRole: (id: string, role: Role) => request<{ user: User }>('PATCH', `/api/users/${id}`, { role }),
  deleteUser: (id: string) => request<void>('DELETE', `/api/users/${id}`),

  // ── Monitoring ──
  history: (range: HistoryRange, signal?: AbortSignal) =>
    get<MetricsHistory>(`/api/metrics/history?range=${range}`, signal),

  queries: (params: { sort: QuerySort; limit: number; search?: string }, signal?: AbortSignal) => {
    const qs = new URLSearchParams({ sort: params.sort, limit: String(params.limit) })
    if (params.search) qs.set('search', params.search)
    return get<QueryList>(`/api/queries?${qs.toString()}`, signal)
  },

  query: (queryId: string, signal?: AbortSignal) =>
    get<QueryDetail>(`/api/queries/${encodeURIComponent(queryId)}`, signal),

  analyzeQuery: (queryId: string, signal?: AbortSignal) =>
    request<PlanAnalysis>('POST', `/api/queries/${encodeURIComponent(queryId)}/analyze`, undefined, signal),

  activity: (signal?: AbortSignal) => get<Activity>('/api/activity', signal),

  tables: (signal?: AbortSignal) => get<TablesReport>('/api/tables', signal),

  // ── Alerts ──
  alertMetrics: (signal?: AbortSignal) => get<{ metrics: AlertMetric[] }>('/api/alerts/metrics', signal),
  alertRules: (signal?: AbortSignal) => get<{ rules: AlertRule[] }>('/api/alerts/rules', signal),
  createAlertRule: (input: AlertRuleInput) => request<{ rule: AlertRule }>('POST', '/api/alerts/rules', input),
  updateAlertRule: (id: string, input: Partial<AlertRuleInput>) =>
    request<{ rule: AlertRule }>('PATCH', `/api/alerts/rules/${id}`, input),
  deleteAlertRule: (id: string) => request<void>('DELETE', `/api/alerts/rules/${id}`),
  alertEvents: (params: { status?: 'firing' | 'resolved'; limit?: number } = {}, signal?: AbortSignal) => {
    const qs = new URLSearchParams()
    if (params.status) qs.set('status', params.status)
    if (params.limit) qs.set('limit', String(params.limit))
    return get<{ events: AlertEvent[] }>(`/api/alerts/events?${qs.toString()}`, signal)
  },

  settings: (signal?: AbortSignal) => get<InstanceSettings>('/api/settings', signal),
}

/** Turn anything thrown into a message fit for the UI. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return 'Something went wrong'
}
