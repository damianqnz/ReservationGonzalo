import {
  BLOCK_REASON_CODES,
  encodeBlockReason,
  parseBlockReason,
  formatBlockReason,
} from '../blockReasons'
import { blockDatesSchema } from '../../validations/calendarSchema'

const labels: Record<string, string> = {
  'reasons.owner_use': 'Owner use',
  'reasons.maintenance': 'Maintenance',
  'reasons.external': 'External booking',
  'reasons.other': 'Other',
}
const translate = (key: string) => labels[key] ?? `missing:${key}`

describe('encodeBlockReason', () => {
  it('stores a bare code for the predefined reasons', () => {
    expect(encodeBlockReason('owner_use')).toBe('owner_use')
    expect(encodeBlockReason('maintenance', 'ignored note')).toBe('maintenance')
  })

  it('keeps the free-text note next to the "other" code', () => {
    expect(encodeBlockReason('other', '  Painting the hall ')).toBe('other:Painting the hall')
    expect(encodeBlockReason('other', '   ')).toBe('other')
    expect(encodeBlockReason('other')).toBe('other')
  })

  it('never exceeds the 200 chars the API accepts', () => {
    expect(encodeBlockReason('other', 'x'.repeat(500)).length).toBe(200)
  })
})

describe('parseBlockReason', () => {
  it('reads codes written by encodeBlockReason', () => {
    expect(parseBlockReason('maintenance')).toEqual({ code: 'maintenance', note: null })
    expect(parseBlockReason('other:Painting the hall')).toEqual({ code: 'other', note: 'Painting the hall' })
    expect(parseBlockReason('other:Fix: boiler')).toEqual({ code: 'other', note: 'Fix: boiler' })
  })

  it.each([
    ['Uso pessoal', 'owner_use'],
    ['Manutenção', 'maintenance'],
    ['Reserva externa (Airbnb/Booking)', 'external'],
    ['Outro', 'other'],
  ])('maps the legacy Portuguese string %s to %s', (legacy, code) => {
    expect(parseBlockReason(legacy)).toEqual({ code, note: null })
  })

  it('treats any other legacy free text as an "other" note', () => {
    expect(parseBlockReason('Obras na cozinha')).toEqual({ code: 'other', note: 'Obras na cozinha' })
  })

  it('leaves iCal sync markers readable instead of coding them', () => {
    expect(parseBlockReason('Sync: Airbnb')).toEqual({ code: null, note: 'Sync: Airbnb' })
  })

  it('returns nothing for an empty reason', () => {
    expect(parseBlockReason(null)).toEqual({ code: null, note: null })
    expect(parseBlockReason('')).toEqual({ code: null, note: null })
  })
})

describe('formatBlockReason', () => {
  it('translates the code and appends the note', () => {
    expect(formatBlockReason('maintenance', translate)).toBe('Maintenance')
    expect(formatBlockReason('Manutenção', translate)).toBe('Maintenance')
    expect(formatBlockReason('other:Painting', translate)).toBe('Other: Painting')
    expect(formatBlockReason('Obras na cozinha', translate)).toBe('Other: Obras na cozinha')
  })

  it('returns an empty string when there is no reason', () => {
    expect(formatBlockReason(null, translate)).toBe('')
  })

  it('shows sync markers verbatim', () => {
    expect(formatBlockReason('Sync: Airbnb', translate)).toBe('Sync: Airbnb')
  })

  it('has a translation key for every code', () => {
    for (const code of BLOCK_REASON_CODES) {
      expect(formatBlockReason(code, translate)).not.toMatch(/^missing:/)
    }
  })
})

describe('POST /api/calendar/block validation (reason field)', () => {
  const base = { propertyId: 'p1', startDate: '2026-01-01', endDate: '2026-01-02' }

  it.each(['owner_use', 'maintenance', 'external', 'other', 'other:Painting the hall'])(
    'accepts the code %s',
    (reason) => {
      expect(blockDatesSchema.safeParse({ ...base, reason }).success).toBe(true)
    },
  )

  it('accepts a request without reason', () => {
    expect(blockDatesSchema.safeParse(base).success).toBe(true)
  })

  it.each(['Uso pessoal', 'banana', 'maintenance:note', 'other:' + 'x'.repeat(200)])(
    'rejects %s',
    (reason) => {
      expect(blockDatesSchema.safeParse({ ...base, reason }).success).toBe(false)
    },
  )
})
