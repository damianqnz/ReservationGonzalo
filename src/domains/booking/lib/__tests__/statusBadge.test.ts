import { bookingStatusBadge, BOOKING_STATUS_BADGE, CHECKED_IN_STATUS } from '../statusBadge'

describe('bookingStatusBadge (S14, S24)', () => {
  it('maps every API status to a translation key and a coloured class', () => {
    expect(bookingStatusBadge('PENDING').labelKey).toBe('pending')
    expect(bookingStatusBadge('CONFIRMED').labelKey).toBe('confirmed')
    expect(bookingStatusBadge('CANCELLED').labelKey).toBe('cancelled')
    expect(bookingStatusBadge('COMPLETED').labelKey).toBe('completed')
    expect(bookingStatusBadge('NO_SHOW').labelKey).toBe('noShow')
    expect(bookingStatusBadge('CONFIRMED').cls).toContain('emerald')
    expect(bookingStatusBadge('CANCELLED').cls).toContain('red')
  })

  it('gives the optimistic checked_in marker a translated key, not the raw string', () => {
    expect(CHECKED_IN_STATUS).toBe('checked_in')
    expect(bookingStatusBadge('checked_in').labelKey).toBe('checkedIn')
  })

  it('falls back to a neutral badge without a key for unknown statuses', () => {
    const badge = bookingStatusBadge('SOMETHING_NEW')
    expect(badge.labelKey).toBeNull()
    expect(badge.cls).toContain('text-text-main')
  })

  it('uses only static class names (no interpolated Tailwind classes)', () => {
    for (const { cls } of [...Object.values(BOOKING_STATUS_BADGE), bookingStatusBadge('?')]) {
      expect(cls).not.toMatch(/[${}]/)
      expect(cls).not.toMatch(/\bbg-slate-|\btext-slate-/)
    }
  })
})
