/**
 * @jest-environment node
 *
 * Rules of the invoicing settings, with the database and InvoiceXpress faked.
 */
import { db } from '@/shared/lib/db'
import { InvoiceXpressError } from '@/domains/invoicing/lib/invoicexpress/errors'
import { checkConnection, listSequences, listTaxes } from '@/domains/invoicing/lib/invoicexpress/client'
import {
  checkInvoicingConnection,
  getInvoicingSettings,
  getSavedInvoicingSettings,
  listInvoicingOwners,
  updateInvoicingSettings,
} from '../invoicingSettingsService'
import { settingsUpdateSchema, type SettingsUpdate } from '@/domains/invoicing/validations/settingsSchema'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: {
    invoicingSettings: { findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    property: { count: jest.fn() },
    user: { findMany: jest.fn() },
  },
}))
jest.mock('@/domains/invoicing/lib/invoicexpress/client', () => ({
  checkConnection: jest.fn(),
  listSequences: jest.fn(),
  listTaxes: jest.fn(),
}))

const KEY = 'ix-SECRET-KEY-123'
const owner = { id: 'o1', role: 'OWNER' }
const other = { id: 'o2', role: 'OWNER' }
const admin = { id: 'a1', role: 'ADMIN' }

type Row = Record<string, unknown>
let row: Row | null

const fake = db as unknown as {
  invoicingSettings: { findUnique: jest.Mock; create: jest.Mock; updateMany: jest.Mock }
  property: { count: jest.Mock }
}

const complete = (over: Row = {}): Row => ({
  id: 1, ownerId: 'o1', autoIssue: false, vatRate: 6, exemptionCode: null, seriesId: null, seriesName: null,
  lastConnectionCheckAt: null, lastConnectionCheckOk: null, updatedAt: new Date(0), ...over,
})

let version = 0
/** What another request writes while this one waits */
const meanwhile = (data: Row) => Object.assign(row!, data, { updatedAt: new Date(++version) })

beforeEach(() => {
  jest.clearAllMocks()
  row = null
  process.env.INVOICEXPRESS_API_KEY = KEY
  fake.invoicingSettings.findUnique.mockImplementation(async () => (row ? { ...row } : null))
  fake.invoicingSettings.create.mockImplementation(async ({ data }: { data: Row }) => (row = complete({ vatRate: null, ...data })))
  fake.invoicingSettings.updateMany.mockImplementation(async ({ where, data }: { where: Row; data: Row }) => {
    const changed = (key: string) => where[key] !== undefined && where[key]?.valueOf() !== row![key]?.valueOf()
    if (changed('ownerId') || changed('updatedAt')) return { count: 0 }
    meanwhile(data)
    return { count: 1 }
  })
  fake.property.count.mockResolvedValue(1)
  jest.mocked(listSequences).mockResolvedValue([{ id: 7, name: 'WEB', isDefault: true }])
  jest.mocked(listTaxes).mockResolvedValue([
    { id: 1, name: 'IVA6', value: 6, code: null, region: 'PT', isDefault: false },
    { id: 2, name: 'Isento', value: 0, code: null, region: 'PT', isDefault: false },
  ])
  jest.mocked(checkConnection).mockResolvedValue({ organizationName: 'Org' })
})

const update = (user: typeof owner, input: SettingsUpdate) => updateInvoicingSettings(user, input)
const reason = async (result: Promise<{ ok: boolean; reason?: string }>) => (await result).reason
const written = () => fake.invoicingSettings.create.mock.calls.length + fake.invoicingSettings.updateMany.mock.calls.length

describe('input', () => {
  it.each([
    ['a bad exemption code', { exemptionCode: 'M1' }],
    ['a lowercase exemption code', { exemptionCode: 'm10' }],
    ['a negative rate', { vatRate: -1 }],
    ['a rate over 100', { vatRate: 101 }],
    ['a rate with three decimals', { vatRate: 6.125 }],
    ['a non numeric series', { seriesId: 'abc' }],
    ['an unknown field', { seriesName: 'x' }],
    ['a text autoIssue', { autoIssue: 'yes' }],
    ['nothing', {}],
  ])('rejects %s', (_name, input) => {
    expect(settingsUpdateSchema.safeParse(input).success).toBe(false)
  })

  it('accepts a complete update', () => {
    const input = { autoIssue: true, vatRate: 0, exemptionCode: 'M10', seriesId: '7', ownerId: 'o1' }
    expect(settingsUpdateSchema.parse(input)).toEqual(input)
  })
})

describe('reading', () => {
  it('offers the series and rates of the account and says only that the key is set', async () => {
    const result = await getInvoicingSettings(owner)
    expect(result).toEqual({
      ok: true,
      view: {
        apiKeyConfigured: true,
        settings: null,
        options: {
          series: [{ id: '7', name: 'WEB', isDefault: true }],
          vatRates: [{ value: 6, name: 'IVA6', region: 'PT' }, { value: 0, name: 'Isento', region: 'PT' }],
          error: null,
        },
      },
    })
    expect(JSON.stringify(result)).not.toContain('SECRET')
  })

  it('without a key offers nothing and calls nothing', async () => {
    delete process.env.INVOICEXPRESS_API_KEY
    const result = await getInvoicingSettings(owner)
    expect(result).toMatchObject({
      ok: true,
      view: { apiKeyConfigured: false, options: { series: [], vatRates: [], error: 'NOT_CONFIGURED' } },
    })
    expect(listTaxes).not.toHaveBeenCalled()
  })

  it.each([
    ['unauthorized', 'UNAUTHORIZED'],
    ['temporary', 'UNREACHABLE'],
  ] as const)('still returns the settings when the account answers %s', async (kind, code) => {
    row = complete()
    jest.mocked(listTaxes).mockRejectedValue(new InvoiceXpressError(kind, 'x'))
    const result = await getInvoicingSettings(owner)
    expect(result).toMatchObject({ ok: true, view: { settings: { vatRate: 6 }, options: { error: code } } })
  })

  it('refuses another owner without naming the one who has them, and tells an ADMIN', async () => {
    row = complete()
    expect(await getInvoicingSettings(other)).toEqual({ ok: false, reason: 'OTHER_OWNER' })
    expect(listTaxes).not.toHaveBeenCalled()
    expect(await getInvoicingSettings(admin)).toMatchObject({ ok: true, view: { settings: { ownerId: 'o1' } } })
    expect(await getInvoicingSettings(owner)).not.toHaveProperty('view.settings.ownerId')
  })
})

describe('saving', () => {
  it('creates the row of the caller with automatic issuing off', async () => {
    const result = await update(owner, { vatRate: 6, seriesId: '7' })
    expect(result).toMatchObject({
      ok: true,
      view: { apiKeyConfigured: true, settings: { autoIssue: false, vatRate: 6, seriesId: '7', seriesName: 'WEB' } },
    })
    expect(row).toMatchObject({ ownerId: 'o1', vatRate: 6, seriesId: '7', seriesName: 'WEB' })
  })

  it.each([
    ['a series the account does not have', { seriesId: '8' }, 'SERIES_NOT_FOUND'],
    ['a rate the account does not have', { vatRate: 23 }, 'VAT_RATE_NOT_FOUND'],
    ['rate 0 without exemption code', { vatRate: 0 }, 'EXEMPTION_REQUIRED'],
    ['automatic issuing without a rate', { autoIssue: true }, 'SETTINGS_INCOMPLETE'],
    ["another owner's id", { ownerId: 'o2' }, 'FORBIDDEN_OWNER'],
  ])('rejects %s and saves nothing', async (_name, input, expected) => {
    expect(await reason(update(owner, input))).toBe(expected)
    expect(written()).toBe(0)
  })

  it('refuses a second owner, saving nothing', async () => {
    row = complete()
    expect(await update(other, { vatRate: 6 })).toEqual({ ok: false, reason: 'OTHER_OWNER' })
    expect(written()).toBe(0)
  })

  it('refuses when another owner creates the row first', async () => {
    fake.invoicingSettings.create.mockImplementation(async () => {
      row = complete()
      throw Object.assign(new Error('unique'), { code: 'P2002' })
    })
    expect(await reason(update(other, { vatRate: 6 }))).toBe('OTHER_OWNER')
  })

  /** A series lookup during which the given thing happens, the first time only */
  const slowSeries = (happens: () => void) =>
    jest.mocked(listSequences).mockImplementationOnce(async () => {
      happens()
      return [{ id: 7, name: 'WEB', isDefault: true }]
    })

  it.each([owner, admin])('refuses when the row changed hands while saving (%o)', async (user) => {
    row = complete()
    slowSeries(() => meanwhile({ ownerId: 'o2' }))
    expect(await reason(update(user, { seriesId: '7' }))).toBe('OTHER_OWNER')
    expect(row).toMatchObject({ ownerId: 'o2', seriesId: null })
  })

  it('keeps automatic issuing off when it was turned off during a slow save', async () => {
    row = complete({ autoIssue: true })
    slowSeries(() => meanwhile({ autoIssue: false }))
    expect(await update(owner, { seriesId: '7' })).toMatchObject({ ok: true })
    expect(row).toMatchObject({ autoIssue: false, seriesId: '7' })
  })

  it('judges the fresh row again, never combining two saves into an invalid one', async () => {
    row = complete()
    slowSeries(() => meanwhile({ vatRate: null }))
    expect(await reason(update(owner, { autoIssue: true, seriesId: '7' }))).toBe('SETTINGS_INCOMPLETE')
    expect(row).toMatchObject({ autoIssue: false, seriesId: null })
  })

  it('gives up after three saves of a row that keeps changing', async () => {
    row = complete()
    jest.mocked(listSequences).mockImplementation(async () => {
      meanwhile({})
      return [{ id: 7, name: 'WEB', isDefault: true }]
    })
    expect(await reason(update(owner, { seriesId: '7' }))).toBe('SETTINGS_CHANGED')
    expect(listSequences).toHaveBeenCalledTimes(3)
    expect(row).toMatchObject({ seriesId: null })
  })

  it('carries on when the caller turns out to have created the row meanwhile', async () => {
    fake.invoicingSettings.create.mockImplementationOnce(async () => {
      row = complete()
      throw Object.assign(new Error('unique'), { code: 'P2002' })
    })
    expect(await update(owner, { vatRate: 6 })).toMatchObject({ ok: true })
  })

  it('refuses to create the row for an OWNER without a property', async () => {
    fake.property.count.mockResolvedValue(0)
    expect(await reason(update(owner, { vatRate: 6 }))).toBe('OWNER_HAS_NO_PROPERTY')
    expect(written()).toBe(0)
  })

  it.each<[string, Row, string]>([
    ['rate', { vatRate: 23 }, 'VAT_RATE_NOT_FOUND'],
    ['series', { seriesId: '8', seriesName: 'OLD' }, 'SERIES_NOT_FOUND'],
  ])('does not turn automatic issuing on with a stored %s the account no longer has', async (_name, stored, code) => {
    row = complete(stored)
    expect(await reason(update(owner, { autoIssue: true }))).toBe(code)
    expect(row).toMatchObject({ autoIssue: false })
    expect(written()).toBe(0)
  })

  it('keeps the exemption code only with rate 0', async () => {
    await update(owner, { vatRate: 0, exemptionCode: 'M10' })
    expect(row).toMatchObject({ vatRate: 0, exemptionCode: 'M10' })
    await update(owner, { vatRate: 6 })
    expect(row).toMatchObject({ vatRate: 6, exemptionCode: null })
  })

  it.each<[string, Row | null, SettingsUpdate]>([
    ['only a code and no row', null, { exemptionCode: 'M10' }],
    ['a code with rate 6', null, { vatRate: 6, exemptionCode: 'M10' }],
    ['a code while the stored rate is 6', complete(), { exemptionCode: 'M10' }],
  ])('refuses %s, saving nothing and calling nothing', async (_name, stored, input) => {
    row = stored
    expect(await reason(update(owner, input))).toBe('EXEMPTION_NOT_APPLICABLE')
    expect(written()).toBe(0)
    expect(listTaxes).not.toHaveBeenCalled()
    expect(listSequences).not.toHaveBeenCalled()
  })

  it('turns automatic issuing on only with a key and complete settings', async () => {
    row = complete()
    delete process.env.INVOICEXPRESS_API_KEY
    expect(await reason(update(owner, { autoIssue: true }))).toBe('NOT_CONFIGURED')
    process.env.INVOICEXPRESS_API_KEY = KEY
    expect(await update(owner, { autoIssue: true })).toMatchObject({ ok: true })
    expect(await reason(update(owner, { vatRate: null }))).toBe('SETTINGS_INCOMPLETE')
    expect(row).toMatchObject({ autoIssue: true, vatRate: 6 })
  })

  it('turns automatic issuing off without asking the account', async () => {
    row = complete({ autoIssue: true })
    jest.mocked(listTaxes).mockRejectedValue(new InvoiceXpressError('temporary', 'x'))
    expect(await update(owner, { autoIssue: false })).toMatchObject({ ok: true })
    expect(listTaxes).not.toHaveBeenCalled()
    expect(row).toMatchObject({ autoIssue: false })
  })

  it.each([
    ['not_configured', 'NOT_CONFIGURED'],
    ['unauthorized', 'UNAUTHORIZED'],
    ['temporary', 'UNREACHABLE'],
  ] as const)('saves nothing when the account answers %s', async (kind, code) => {
    jest.mocked(listTaxes).mockRejectedValue(new InvoiceXpressError(kind, 'x'))
    expect(await reason(update(owner, { vatRate: 6 }))).toBe(code)
    expect(written()).toBe(0)
  })

  it('lets an ADMIN set the owner, who must own a property', async () => {
    fake.property.count.mockResolvedValueOnce(0)
    expect(await reason(update(admin, { vatRate: 6 }))).toBe('OWNER_HAS_NO_PROPERTY')
    fake.property.count.mockImplementation(async ({ where }: { where: { ownerId: string } }) => (where.ownerId === 'o2' ? 1 : 0))
    expect(await reason(update(admin, { vatRate: 6 }))).toBe('OWNER_HAS_NO_PROPERTY')
    expect(written()).toBe(0)
    expect(await update(admin, { vatRate: 6, ownerId: 'o2' })).toMatchObject({ ok: true, view: { settings: { ownerId: 'o2' } } })
    expect(await reason(update(admin, { ownerId: 'o3' }))).toBe('OWNER_HAS_NO_PROPERTY')
    expect(row).toMatchObject({ ownerId: 'o2' })
    // Editing without naming an owner keeps it
    expect(await update(admin, { autoIssue: true })).toMatchObject({ ok: true })
    expect(row).toMatchObject({ ownerId: 'o2', autoIssue: true })
  })
})

describe('connection check', () => {
  it('saves the time and a success', async () => {
    row = complete()
    const result = await checkInvoicingConnection(owner)
    expect(result).toEqual({ ok: true, check: { connected: true, reason: null, checkedAt: expect.any(String) } })
    expect(row).toMatchObject({ lastConnectionCheckOk: true, lastConnectionCheckAt: expect.any(Date) })
  })

  it.each([
    ['not_configured', 'NOT_CONFIGURED'],
    ['unauthorized', 'UNAUTHORIZED'],
    ['temporary', 'UNREACHABLE'],
    ['rejected', 'UNREACHABLE'],
  ] as const)('reports and saves a %s failure', async (kind, code) => {
    row = complete()
    jest.mocked(checkConnection).mockRejectedValue(new InvoiceXpressError(kind, 'x'))
    expect(await checkInvoicingConnection(owner)).toMatchObject({ ok: true, check: { connected: false, reason: code } })
    expect(row).toMatchObject({ lastConnectionCheckOk: false })
  })

  it('creates no row when there is none', async () => {
    expect(await checkInvoicingConnection(owner)).toMatchObject({ ok: true, check: { connected: true } })
    expect(written()).toBe(0)
  })

  it('refuses another owner without calling the account', async () => {
    row = complete()
    expect(await checkInvoicingConnection(other)).toEqual({ ok: false, reason: 'OTHER_OWNER' })
    expect(checkConnection).not.toHaveBeenCalled()
  })
})

describe('reading for the settings page (S8, S11)', () => {
  it('gives the saved values without calling InvoiceXpress', async () => {
    row = complete()
    const result = await getSavedInvoicingSettings(owner)
    expect(result).toMatchObject({ ok: true, saved: { apiKeyConfigured: true, settings: { vatRate: 6 } } })
    expect(listTaxes).not.toHaveBeenCalled()
    expect(listSequences).not.toHaveBeenCalled()
    expect(JSON.stringify(result)).not.toContain(KEY)
  })

  it('refuses the settings of another owner', async () => {
    row = complete()
    expect(await getSavedInvoicingSettings(other)).toEqual({ ok: false, reason: 'OTHER_OWNER' })
  })

  it('lists the owners with a property to an ADMIN only', async () => {
    const users = (db as unknown as { user: { findMany: jest.Mock } }).user.findMany
    users.mockResolvedValue([{ id: 'o1', name: 'G', email: 'g@x.test' }])
    expect(await listInvoicingOwners(owner)).toEqual([])
    expect(users).not.toHaveBeenCalled()
    expect(await listInvoicingOwners(admin)).toEqual([{ id: 'o1', name: 'G', email: 'g@x.test' }])
    expect(users.mock.calls[0][0]).toMatchObject({
      where: { properties: { some: {} } },
      select: { id: true, name: true, email: true },
    })
  })
})
