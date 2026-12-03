// CSV export and the KPI trend lines.
import { describe, expect, test } from 'vitest'
import { toCsv } from './csv'
import { sparklinePath } from './sparkline'

describe('toCsv', () => {
  const one = (value: string | number | boolean | null) =>
    toCsv([value], [{ header: 'h', value: (v) => v }]).split('\r\n').slice(1, -1).join('\r\n')

  test('header, rows, CRLF line ends', () => {
    const csv = toCsv(
      [{ n: 'a', v: 1.5 }, { n: 'b', v: null }],
      [{ header: 'name', value: (r) => r.n }, { header: 'value', value: (r) => r.v }],
    )
    expect(csv).toBe('name,value\r\na,1.5\r\nb,\r\n')
  })

  test('commas, quotes and line breaks are quoted', () => {
    expect(one('a,b')).toBe('"a,b"')
    expect(one('say "hi"')).toBe('"say ""hi"""')
    expect(one('SELECT 1\nFROM t')).toBe('"SELECT 1\nFROM t"')
  })

  test('text that a spreadsheet would run as a formula is neutralised', () => {
    expect(one('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`)
    expect(one('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(one('  +1')).toBe("'  +1")
    expect(one('-- a comment')).toBe("'-- a comment")
  })

  test('real numbers stay numbers, even negative ones', () => {
    expect(one(-5)).toBe('-5')
    expect(one(false)).toBe('false')
  })
})

describe('sparklinePath', () => {
  const at = (...ys: number[]) => ys.map((y, i) => ({ x: i * 1000, y }))

  test('spans the full width, highest value at the top', () => {
    expect(sparklinePath(at(0, 10), 100, 32)).toBe('M0,30L100,2')
  })

  test('a flat line is drawn in the middle, also when it is all zeros', () => {
    expect(sparklinePath(at(5, 5), 100, 32)).toBe('M0,16L100,16')
    expect(sparklinePath(at(0, 0), 100, 32)).toBe('M0,16L100,16')
  })

  test('a tiny change on a big number is not blown up to full height', () => {
    const [, end] = sparklinePath(at(1000, 1001), 100, 32).split('L100,')
    expect(Math.abs(Number(end) - 16)).toBeLessThan(2)
  })

  test('too few points draw nothing', () => {
    expect(sparklinePath(at(1), 100, 32)).toBe('')
    expect(sparklinePath([{ x: 1, y: 1 }, { x: 1, y: 2 }], 100, 32)).toBe('')
  })
})
