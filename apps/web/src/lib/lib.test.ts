// Pure helpers: formatting, thresholds, alert units, blocking tree, redirects.
import { describe, expect, test } from 'vitest'
import { formatAge, formatBytes, formatDuration, formatInteger, formatMs, formatPercent, formatRatio, formatSeconds, formatSince, oneLineSql } from './format'
import { cacheHitStatus, longestQueryStatus, longTransactionStatus, blockedStatus } from './thresholds'
import { describeCondition, formatMetric, fromInput, toInput } from './alertUnits'
import { buildBlockingTrees, countWaiting } from './blockingTree'
import { safeNext } from '@/app/RequireAuth'
import type { AlertMetric, Session } from './types'

describe('format', () => {
  test('bytes use binary units like pg_size_pretty', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(368_073_751)).toBe('351 MB')
    expect(formatBytes(null)).toBe('—')
  })

  test('milliseconds scale to s and min', () => {
    expect(formatMs(0.29)).toBe('0.29 ms')
    expect(formatMs(361.9)).toBe('362 ms')
    expect(formatMs(21_979)).toBe('22.0 s')
    expect(formatMs(120_000)).toBe('2.0 min')
  })

  test('ratios, percents, integers, seconds', () => {
    expect(formatRatio(0.99517)).toBe('99.52%')
    expect(formatPercent(40.57)).toBe('40.6%')
    expect(formatInteger(2_555_412)).toBe('2,555,412')
    expect(formatSeconds(95)).toBe('1m 35s')
    expect(formatSeconds(Number.NaN)).toBe('—')
  })

  test('durations never show 60 seconds or hundreds of minutes', () => {
    expect(formatSeconds(0.6)).toBe('0.6 s')
    expect(formatSeconds(59.97)).toBe('1m 0s') // used to be "60.0 s"
    expect(formatSeconds(119.6)).toBe('2m 0s') // used to be "1m 60s"
    expect(formatSeconds(18_300)).toBe('5h 5m') // used to be "305m 0s"
    expect(formatDuration(90_000)).toBe('1d 1h')
    expect(formatDuration(-3)).toBe('0s') // clock skew between browser and server
  })

  test('relative times', () => {
    expect(formatAge(null, 0)).toBe('never')
    expect(formatAge(0, 5_000)).toBe('5s ago')
    expect(formatSince(null)).toBe('never')
    expect(formatSince('2026-01-01T00:00:00Z', Date.parse('2026-01-02T12:00:00Z'))).toBe('36h ago')
    expect(formatSince('2026-01-01T00:00:00Z', Date.parse('2026-01-05T00:00:00Z'))).toBe('4d ago')
  })

  test('SQL is collapsed to one line', () => {
    expect(oneLineSql('SELECT *\n  FROM t\n WHERE  x = 1')).toBe('SELECT * FROM t WHERE x = 1')
  })
})

describe('thresholds', () => {
  test('cache hit: amber below 99%, red below 95%', () => {
    expect(cacheHitStatus(0.995)).toBe('healthy')
    expect(cacheHitStatus(0.97)).toBe('warning')
    expect(cacheHitStatus(0.9)).toBe('critical')
    expect(cacheHitStatus(null)).toBe('neutral')
  })

  test('longest query: amber above 5s, red above 30s', () => {
    expect(longestQueryStatus(5)).toBe('healthy')
    expect(longestQueryStatus(6)).toBe('warning')
    expect(longestQueryStatus(31)).toBe('critical')
  })

  test('transactions and blocking', () => {
    expect(longTransactionStatus(61)).toBe('warning')
    expect(longTransactionStatus(301)).toBe('critical')
    expect(blockedStatus(0)).toBe('healthy')
    expect(blockedStatus(1)).toBe('critical')
  })
})

describe('alert units', () => {
  const ratio: AlertMetric = { key: 'cache_hit_ratio', label: 'Cache hit ratio', unit: 'ratio', description: '' }
  const bool: AlertMetric = { key: 'target_reachable', label: 'Database reachable', unit: 'boolean', description: '' }

  test('ratios are typed as percentages and stored as fractions', () => {
    expect(fromInput('ratio', 95)).toBe(0.95)
    expect(toInput('ratio', 0.95)).toBe(95)
    expect(fromInput('bytes', 1)).toBe(1024 * 1024)
  })

  test('conditions read naturally', () => {
    expect(describeCondition(ratio, '<', 0.95, 60)).toBe('Cache hit ratio < 95.00% for 60s')
    expect(describeCondition(bool, '<', 1, 30)).toBe('Database reachable is no for 30s')
    expect(formatMetric('seconds', 31.25)).toBe('31.3s')
  })
})

describe('blocking tree', () => {
  const session = (pid: number, blockedBy: number[], blocking: number[]): Session => ({
    pid,
    username: 'u',
    applicationName: `app-${pid}`,
    clientAddr: null,
    state: blockedBy.length ? 'active' : 'idle in transaction',
    waitEventType: null,
    waitEvent: null,
    query: '',
    connectedSeconds: 1,
    xactSeconds: pid === 1 ? 20 : 5,
    querySeconds: 1,
    stateSeconds: 1,
    blockedBy,
    blocking,
    waitingFor: null,
  })

  test('builds holder → waiter → waiter chains', () => {
    const trees = buildBlockingTrees([session(1, [], [2]), session(2, [1], [3]), session(3, [2], []), session(9, [], [])])
    expect(trees).toHaveLength(1)
    expect(trees[0].session.pid).toBe(1)
    expect(trees[0].children[0].session.pid).toBe(2)
    expect(trees[0].children[0].children[0].session.pid).toBe(3)
    expect(countWaiting(trees[0])).toBe(2)
  })

  test('no blocking gives an empty forest', () => {
    expect(buildBlockingTrees([session(1, [], []), session(2, [], [])])).toEqual([])
  })

  test('a deadlock-style cycle still renders and terminates', () => {
    const trees = buildBlockingTrees([session(1, [2], [2]), session(2, [1], [1])])
    expect(trees).toHaveLength(1)
    expect(trees[0].session.pid).toBe(1)
    expect(trees[0].children[0].children).toEqual([])
  })
})

describe('safeNext (open-redirect guard)', () => {
  test('keeps same-app paths', () => {
    expect(safeNext('/queries?sort=calls')).toBe('/queries?sort=calls')
  })
  test('rejects other sites and protocol-relative URLs', () => {
    expect(safeNext('https://evil.example')).toBe('/')
    expect(safeNext('//evil.example')).toBe('/')
    expect(safeNext('/\\evil.example')).toBe('/')
    expect(safeNext(null)).toBe('/')
  })
})
