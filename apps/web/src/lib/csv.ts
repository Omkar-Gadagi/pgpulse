// CSV export, done in the browser from data that's already on screen.

export interface CsvColumn<T> {
  header: string
  value: (row: T) => string | number | boolean | null | undefined
}

function cell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value !== 'string') return String(value)
  // CSV injection: Excel and Sheets run text that starts with = + - @ as a
  // FORMULA, and query text comes from whoever uses the database. A leading '
  // makes the spreadsheet treat it as plain text.
  const safe = /^\s*[=+\-@]|^[\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** RFC 4180 CSV: CRLF line ends, quotes only where needed. */
export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((c) => cell(c.header)), ...rows.map((row) => columns.map((c) => cell(c.value(row))))]
  return lines.map((line) => line.join(',')).join('\r\n') + '\r\n'
}

/** Download as "<name>-2026-01-31.csv". */
export function downloadCsv<T>(name: string, rows: T[], columns: CsvColumn<T>[]): void {
  // The BOM makes Excel read the file as UTF-8
  const blob = new Blob(['﻿', toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  // Give the browser a moment to start reading the blob before freeing it
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
