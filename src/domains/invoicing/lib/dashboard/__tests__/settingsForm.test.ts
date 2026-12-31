import en from '../../../../../../messages/en.json'
import es from '../../../../../../messages/es.json'
import pt from '../../../../../../messages/pt.json'
import type { InvoicingSettingsData } from '@/domains/invoicing/types/dashboard'
import { buildPatch, missingForAutoIssue, rebase, toDraft, vatChoices } from '../settingsForm'
import { fetchSettingsOptions, refusalKey, saveSettings, testConnection } from '../settingsApi'

const saved: InvoicingSettingsData = {
  autoIssue: false, vatRate: 6, exemptionCode: null, seriesId: '7', seriesName: 'WEB',
  lastConnectionCheckAt: null, lastConnectionCheckOk: null,
}
const draft = toDraft(saved)
const ready = { apiKeyConfigured: true, needsOwner: false }

describe('what is missing to issue automatically (S11)', () => {
  it('is off and empty with nothing saved', () => {
    expect(toDraft(null)).toEqual({ autoIssue: false, vatRate: '', exemptionCode: '', seriesId: '', ownerId: '' })
  })

  it('names each missing thing', () => {
    expect(missingForAutoIssue(draft, ready)).toEqual([])
    expect(missingForAutoIssue(toDraft(null), { apiKeyConfigured: false, needsOwner: true })).toEqual([
      'apiKey', 'vatRate', 'owner',
    ])
    expect(missingForAutoIssue({ ...draft, vatRate: '0' }, ready)).toEqual(['exemptionCode'])
    expect(missingForAutoIssue({ ...draft, vatRate: '0', exemptionCode: 'M1' }, ready)).toEqual(['exemptionCode'])
    expect(missingForAutoIssue({ ...draft, vatRate: '0', exemptionCode: 'M10' }, ready)).toEqual([])
  })
})

describe('what a save sends (S11)', () => {
  it('sends nothing when nothing changed', () => {
    expect(buildPatch(saved, draft)).toEqual({})
    expect(buildPatch(null, toDraft(null))).toEqual({})
  })

  it('sends only what changed', () => {
    expect(buildPatch(saved, { ...draft, autoIssue: true })).toEqual({ autoIssue: true })
    expect(buildPatch(saved, { ...draft, seriesId: '' })).toEqual({ seriesId: null })
  })

  it('sends an exemption code only with a rate of 0', () => {
    expect(buildPatch(saved, { ...draft, vatRate: '0', exemptionCode: 'M10' })).toEqual({
      vatRate: 0, exemptionCode: 'M10',
    })
    const exempt = { ...saved, vatRate: 0, exemptionCode: 'M10' }
    expect(buildPatch(exempt, { ...toDraft(exempt), vatRate: '23' })).toEqual({ vatRate: 23 })
    expect(buildPatch(exempt, { ...toDraft(exempt), exemptionCode: 'M99' })).toEqual({ exemptionCode: 'M99' })
  })

  it('creates with the chosen owner', () => {
    expect(buildPatch(null, { ...toDraft(null), ownerId: 'o1', vatRate: '6' })).toEqual({
      autoIssue: false, vatRate: 6, seriesId: null, ownerId: 'o1',
    })
  })

  it('keeps the unsaved edits over reloaded values', () => {
    const fresh = toDraft({ ...saved, vatRate: 23, autoIssue: true })
    expect(rebase(draft, { ...draft, seriesId: '9' }, fresh)).toEqual({ ...fresh, seriesId: '9' })
  })

  it('offers each rate of the account once, whatever its regions', () => {
    expect(
      vatChoices([
        { value: 23, name: 'IVA23', region: 'PT' },
        { value: 6, name: 'IVA6', region: 'PT' },
        { value: 23, name: 'IVA23', region: 'ES' },
      ]),
    ).toEqual([
      { value: '6', detail: 'IVA6 (PT)' },
      { value: '23', detail: 'IVA23 (PT), IVA23 (ES)' },
    ])
  })
})

const answering = (status: number, body: unknown = {}) =>
  jest.fn().mockResolvedValue({ ok: status < 300, status, json: async () => body })
const lookup = (catalog: typeof en, key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog.Dashboard.invoicing)

describe('refusals of the settings routes (S11)', () => {
  const codes = [
    'OTHER_OWNER', 'SETTINGS_CHANGED', 'SETTINGS_INCOMPLETE', 'NOT_CONFIGURED', 'UNAUTHORIZED', 'UNREACHABLE',
    'VAT_RATE_NOT_FOUND', 'SERIES_NOT_FOUND', 'EXEMPTION_REQUIRED', 'EXEMPTION_NOT_APPLICABLE',
    'OWNER_HAS_NO_PROPERTY', 'FORBIDDEN_OWNER',
  ]

  it('has its own text for each, and for 429, in the three languages', () => {
    const keys = [...codes.map((code) => refusalKey(409, code)), refusalKey(429, undefined)]
    expect(new Set(keys).size).toBe(codes.length + 1)
    for (const catalog of [en, es, pt]) {
      const texts = keys.map((key) => lookup(catalog, key))
      expect(texts.every((value) => typeof value === 'string')).toBe(true)
      expect(new Set(texts).size).toBe(texts.length)
    }
  })

  it('explains the other answers', () => {
    expect(refusalKey(401, undefined)).toBe('feedback.unauthorized')
    expect(refusalKey(403, undefined)).toBe('feedback.forbidden')
    expect(refusalKey(400, undefined)).toBe('settings.refusals.invalid')
    expect(refusalKey(500, 'toString')).toBe('feedback.server')
  })

  it('saves with PATCH and returns what was stored', async () => {
    const send = answering(200, { data: { apiKeyConfigured: true, settings: saved } })
    await expect(saveSettings({ autoIssue: true }, send)).resolves.toEqual({
      ok: true, data: { apiKeyConfigured: true, settings: saved },
    })
    expect(send).toHaveBeenCalledWith('/api/settings/invoicing', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"autoIssue":true}',
    })
  })

  it('names the refusal, and a network failure', async () => {
    await expect(saveSettings({}, answering(409, { code: 'SETTINGS_CHANGED' }))).resolves.toEqual({
      ok: false, messageKey: 'settings.refusals.SETTINGS_CHANGED', code: 'SETTINGS_CHANGED',
    })
    const down = jest.fn().mockRejectedValue(new TypeError('x'))
    for (const call of [saveSettings({}, down), testConnection(down), fetchSettingsOptions(down)]) {
      await expect(call).resolves.toMatchObject({ ok: false, messageKey: 'settings.refusals.network' })
    }
  })

  it('tests the connection with POST and loads the options with GET', async () => {
    const check = { connected: false, reason: 'UNAUTHORIZED', checkedAt: '2026-01-01T00:00:00.000Z' }
    const post = answering(200, { data: check })
    await expect(testConnection(post)).resolves.toEqual({ ok: true, data: check })
    expect(post).toHaveBeenCalledWith('/api/settings/invoicing/connection', { method: 'POST' })
    const get = answering(429)
    await expect(fetchSettingsOptions(get)).resolves.toMatchObject({ messageKey: 'settings.refusals.RATE_LIMIT' })
    expect(get).toHaveBeenCalledWith('/api/settings/invoicing', undefined)
  })
})
