import { addDays, addMonths, diffDays, formatDay, monthGrid, parseMonth, todayIn, toDay } from '../calendarDays'

// Calendar days are strings; run this file under several TZ values: results must not change.
describe('calendar days', () => {
  it('adds and counts days across both Lisbon DST changes without shifting', () => {
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28')
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29')
    expect(diffDays('2027-03-27', '2027-03-29')).toBe(2)
    expect(addDays('2027-10-31', 1)).toBe('2027-11-01')
    expect(diffDays('2027-10-30', '2027-11-01')).toBe(2)
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('moves months across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
  })

  it('builds only the Monday-first weeks the month needs', () => {
    const march = monthGrid('2027-03')
    expect([march.length, march[0], march.at(-1)]).toEqual([35, '2027-03-01', '2027-04-04'])
    expect(monthGrid('2027-02')).toHaveLength(28)
    const august = monthGrid('2027-08')
    expect([august.length, august[0], august.at(-1)]).toEqual([42, '2027-07-26', '2027-09-05'])
  })

  it('falls back on a missing or malformed month', () => {
    expect(parseMonth('2027-03', '2030-01')).toBe('2027-03')
    for (const bad of [undefined, '', '2027-13', '2027-3', 'abc']) expect(parseMonth(bad, '2030-01')).toBe('2030-01')
  })

  it('takes today from the property time zone', () => {
    expect(todayIn('Europe/Lisbon', new Date('2027-06-30T23:30:00Z'))).toBe('2027-07-01')
    expect(todayIn('Europe/Lisbon', new Date('2027-01-31T23:30:00Z'))).toBe('2027-01-31')
  })

  it('reads and formats a stored day as the same day', () => {
    expect(toDay(new Date('2027-03-10T00:00:00Z'))).toBe('2027-03-10')
    expect(formatDay('2027-03-10', 'en', { day: 'numeric', month: 'long' })).toBe('March 10')
  })
})
