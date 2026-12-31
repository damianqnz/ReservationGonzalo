import type { InvoicingSettingsData } from '@/domains/invoicing/types/dashboard'
import { createSettingsStore, pendingPatch } from '../settingsStore'

const saved: InvoicingSettingsData = {
  autoIssue: false, vatRate: 6, exemptionCode: null, seriesId: '7', seriesName: 'WEB',
  lastConnectionCheckAt: null, lastConnectionCheckOk: null,
}
const stored = (changes: Partial<InvoicingSettingsData> = {}) => ({
  ok: true as const,
  data: { apiKeyConfigured: true, settings: { ...saved, ...changes } },
})
const reloaded = (changes: Partial<InvoicingSettingsData> = {}) => ({
  ok: true as const,
  data: { ...stored(changes).data, options: { series: [], vatRates: [], error: null } },
})
const refused = (code: string) => ({ ok: false as const, messageKey: `settings.refusals.${code}`, code })
const lost = { ok: false as const, messageKey: 'settings.refusals.network' }

/** A request that answers when the test says so. */
function slow<T>() {
  let answer!: (value: T) => void
  const promise = new Promise<T>((resolve) => {
    answer = resolve
  })
  return { send: jest.fn(() => promise), answer }
}
const yes = () => true

describe('turning automatic issuing on (S11)', () => {
  it('asks first, and cancelling changes and sends nothing', async () => {
    const store = createSettingsStore(saved)
    store.edit({ autoIssue: true })
    const before = store.getState()
    const confirm = jest.fn(() => false)
    const send = jest.fn()
    await expect(store.save({ confirm, send })).resolves.toBe(false)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(send).not.toHaveBeenCalled()
    expect(store.getState()).toBe(before)
  })

  it('does not ask to turn it off or to change anything else', async () => {
    const store = createSettingsStore({ ...saved, autoIssue: true })
    const confirm = jest.fn(yes)
    store.edit({ autoIssue: false, seriesId: '' })
    const send = jest.fn().mockResolvedValue(stored({ seriesId: null }))
    await expect(store.save({ confirm, send })).resolves.toBe(true)
    expect(confirm).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith({ autoIssue: false, seriesId: null })
  })
})

describe('what a save sends and keeps (S11)', () => {
  it('sends the changed fields and takes what was stored', async () => {
    const store = createSettingsStore(saved)
    store.edit({ vatRate: '0', exemptionCode: 'M10', autoIssue: true })
    const send = jest.fn().mockResolvedValue(stored({ vatRate: 0, exemptionCode: 'M10', autoIssue: true }))
    await store.save({ confirm: yes, send })
    expect(send).toHaveBeenCalledWith({ autoIssue: true, vatRate: 0, exemptionCode: 'M10' })
    expect(store.getState()).toMatchObject({ busy: null, result: { ok: true, messageKey: 'settings.saved' } })
    expect(pendingPatch(store.getState())).toEqual({})
  })

  it('stops a rate of 0 without a code before sending', async () => {
    const store = createSettingsStore(saved)
    store.edit({ vatRate: '0' })
    const send = jest.fn()
    await store.save({ confirm: yes, send })
    expect(send).not.toHaveBeenCalled()
    expect(store.getState()).toMatchObject({
      draft: { vatRate: '0' },
      result: { ok: false, messageKey: 'settings.refusals.EXEMPTION_REQUIRED' },
    })
  })

  it.each([
    ['a refusal', refused('UNREACHABLE')],
    ['a network error', lost],
  ])('keeps the draft after %s', async (_name, answer) => {
    const store = createSettingsStore(saved)
    store.edit({ vatRate: '23', seriesId: '9' })
    await expect(store.save({ confirm: yes, send: jest.fn().mockResolvedValue(answer) })).resolves.toBe(false)
    expect(store.getState()).toMatchObject({ saved, busy: null, result: answer, draft: { vatRate: '23', seriesId: '9' } })
  })

  it('takes no edit, discard or second save while one is in flight', async () => {
    const store = createSettingsStore(saved)
    store.edit({ autoIssue: true })
    const { send, answer } = slow<ReturnType<typeof stored>>()
    const confirm = jest.fn(yes)
    const first = store.save({ confirm, send })
    expect(store.getState().busy).toBe('saving')

    store.edit({ autoIssue: false, vatRate: '23' })
    store.discard()
    await expect(store.save({ confirm, send })).resolves.toBe(false)
    expect(store.getState().draft).toMatchObject({ autoIssue: true, vatRate: '6' })
    expect([send.mock.calls.length, confirm.mock.calls.length]).toEqual([1, 1])

    answer(stored({ autoIssue: true }))
    await first
    store.edit({ autoIssue: false })
    expect(pendingPatch(store.getState())).toEqual({ autoIssue: false })
  })

  it('still switches it off after an answer that never arrived', async () => {
    const store = createSettingsStore(saved)
    store.edit({ autoIssue: true })
    await store.save({ confirm: yes, send: jest.fn().mockResolvedValue(lost) })
    // The server may have turned it on: going back to the known value must be sent
    store.edit({ autoIssue: false })
    expect(pendingPatch(store.getState())).toEqual({ autoIssue: false })
    const send = jest.fn().mockResolvedValue(stored())
    await store.save({ confirm: yes, send })
    expect(send).toHaveBeenCalledWith({ autoIssue: false })
    expect(pendingPatch(store.getState())).toEqual({})
  })

  it('has nothing to send after a refusal that wrote nothing', async () => {
    const store = createSettingsStore(saved)
    store.edit({ autoIssue: true })
    await store.save({ confirm: yes, send: jest.fn().mockResolvedValue(refused('SETTINGS_INCOMPLETE')) })
    store.edit({ autoIssue: false })
    expect(pendingPatch(store.getState())).toEqual({})
  })
})

describe('reloading after the settings changed elsewhere (S11)', () => {
  const changed = async () => {
    const store = createSettingsStore(saved)
    store.edit({ seriesId: '9' })
    await store.save({ confirm: yes, send: jest.fn().mockResolvedValue(refused('SETTINGS_CHANGED')) })
    return store
  }

  it('keeps the edits over the fresh values', async () => {
    const store = await changed()
    const answer = reloaded({ vatRate: 23 })
    await expect(store.reload(jest.fn().mockResolvedValue(answer))).resolves.toBe(answer)
    expect(store.getState()).toMatchObject({ busy: null, result: null, draft: { vatRate: '23', seriesId: '9' } })
    expect(pendingPatch(store.getState())).toEqual({ seriesId: '9' })
  })

  it('takes no edit, save or second reload while loading', async () => {
    const store = await changed()
    const { send: load, answer } = slow<ReturnType<typeof reloaded>>()
    const first = store.reload(load)
    expect(store.getState().busy).toBe('reloading')
    store.edit({ seriesId: '1' })
    const send = jest.fn()
    await store.save({ confirm: yes, send })
    await expect(store.reload(load)).resolves.toBeNull()
    expect([send.mock.calls.length, load.mock.calls.length, store.getState().draft.seriesId]).toEqual([0, 1, '9'])
    answer(reloaded())
    await first
  })

  it('keeps everything when the reload fails', async () => {
    const store = await changed()
    await store.reload(jest.fn().mockResolvedValue(lost))
    expect(store.getState()).toMatchObject({ saved, busy: null, result: lost, draft: { seriesId: '9' } })
  })

  it('does not leave it on when the host last switched it off', async () => {
    const store = await changed()
    store.edit({ autoIssue: true })
    store.edit({ autoIssue: false })
    await store.reload(jest.fn().mockResolvedValue(reloaded({ autoIssue: true })))
    expect(store.getState().draft.autoIssue).toBe(false)
    expect(pendingPatch(store.getState())).toEqual({ autoIssue: false, seriesId: '9' })
  })

  it('shows what is stored when the host never touched the switch', async () => {
    const store = await changed()
    await store.reload(jest.fn().mockResolvedValue(reloaded({ autoIssue: true })))
    expect(store.getState().draft.autoIssue).toBe(true)
  })
})
