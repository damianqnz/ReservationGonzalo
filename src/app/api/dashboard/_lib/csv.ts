/** UTF-8 byte order mark so Excel opens the CSV with the right encoding. */
export const CSV_BOM = '﻿'

/**
 * Serialises one CSV cell. Cells that a spreadsheet would read as a formula
 * (leading `=`, `+`, `-`, `@`, tab or CR) are prefixed with `'` so they stay text.
 */
export function csvCell(value: string | number | null | undefined): string {
  let str = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  if (/["\n\r,]/.test(str)) return `"${str.replace(/"/g, '""')}"`
  return str
}

export function csvRow(cells: (string | number | null | undefined)[]): string {
  return cells.map(csvCell).join(',')
}
