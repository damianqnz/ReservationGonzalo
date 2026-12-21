import { CSV_BOM, csvRow } from '@/app/api/dashboard/_lib/csv'
import type { AnalyticsData } from '@/domains/analytics/types'

type Cells = (string | number)[]

type CsvSource = Pick<
  AnalyticsData,
  'yearTotals' | 'bookingsByMonth' | 'byProperty' | 'bySource' | 'byNationality' | 'byStatus'
>

/**
 * CSV of the analytics view for one year (and property): a header row per
 * section, sections separated by a blank line. Every cell goes through
 * `csvRow`, so formulas are neutralised (S10).
 */
export function analyticsToCsv(data: CsvSource, year: number): string {
  const sections: { title: string; header: string[]; rows: Cells[] }[] = [
    {
      title: `Resumo ${year}`,
      header: ['Reservas', 'Receita (EUR)', 'Reservas ano anterior', 'Receita ano anterior (EUR)'],
      rows: [[
        data.yearTotals.bookings,
        data.yearTotals.revenue,
        data.yearTotals.prevBookings,
        data.yearTotals.prevRevenue,
      ]],
    },
    {
      title: 'Por mês',
      header: ['Mês', 'Reservas', 'Receita (EUR)'],
      rows: data.bookingsByMonth.map((m) => [m.month, m.bookings, m.revenue]),
    },
    {
      title: 'Por propriedade',
      header: ['Propriedade', 'Reservas', 'Receita (EUR)', 'Ocupação (%)'],
      rows: data.byProperty.map((p) => [p.propertyTitle, p.bookings, p.revenue, p.occupancyRate]),
    },
    {
      title: 'Por canal',
      header: ['Canal', 'Reservas'],
      rows: data.bySource.map((s) => [s.source, s.count]),
    },
    {
      title: 'Por nacionalidade',
      header: ['País', 'Reservas'],
      rows: data.byNationality.map((n) => [n.countryName, n.bookings]),
    },
    {
      title: 'Por estado',
      header: ['Estado', 'Reservas'],
      rows: data.byStatus.map((s) => [s.status, s.count]),
    },
  ]

  const lines: string[] = []
  for (const section of sections) {
    if (lines.length > 0) lines.push('')
    lines.push(csvRow([section.title]), csvRow(section.header), ...section.rows.map(csvRow))
  }
  return CSV_BOM + lines.join('\r\n') + '\r\n'
}
