// The bell must match the server, also when a rule is deleted while it's firing.
import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { api } from '@/lib/api'
import { useAlerts } from '@/hooks/useAlerts'
import { AlertsProvider } from './AlertsProvider'

const handlers = vi.hoisted(() => new Map<string, (arg?: unknown) => void>())
vi.mock('@/hooks/useSocket', () => ({
  useSocket: () => ({ socket: {}, connected: true }),
  useSocketEvent: (event: string, fn: (arg?: unknown) => void) => void handlers.set(event, fn),
}))

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const event = {
  id: '7', ruleId: '1', ruleName: 'Blocked', metric: 'blocked', severity: 'warning', status: 'firing',
  message: 'Blocked sessions is 3', startedAt: '2026-01-01T00:00:00Z', resolvedAt: null, peakValue: 3,
}

function Bell() {
  return <p>{useAlerts().firing.length} firing</p>
}

beforeEach(() => handlers.clear())

test('deleting a firing rule clears the bell', async () => {
  const events = vi.spyOn(api, 'alertEvents').mockResolvedValueOnce({ events: [event] } as never).mockResolvedValue({ events: [] } as never)
  render(<AlertsProvider><Bell /></AlertsProvider>)
  expect(await screen.findByText('1 firing')).toBeInTheDocument()

  act(() => handlers.get('alerts:changed')!())
  await waitFor(() => expect(screen.getByText('0 firing')).toBeInTheDocument())
  expect(events).toHaveBeenCalledTimes(2)
})

test('a resolved alert says how long it lasted, not the old bad reading', async () => {
  vi.spyOn(api, 'alertEvents').mockResolvedValue({ events: [event] } as never)
  render(<AlertsProvider><Bell /></AlertsProvider>)
  await screen.findByText('1 firing')

  act(() => handlers.get('alert:event')!({ ...event, status: 'resolved', resolvedAt: '2026-01-01T00:01:30Z' }))
  expect(screen.getByText('0 firing')).toBeInTheDocument()
  expect(toast.success).toHaveBeenCalledWith('Resolved: Blocked', expect.objectContaining({ description: 'Back to normal after 1m 30s' }))
})
