/**
 * @jest-environment node
 *
 * Invoicing settings routes against a real Postgres, with InvoiceXpress faked at `fetch`.
 * Runs only against the throwaway database on localhost:55432; skipped elsewhere.
 */
import { NextRequest } from 'next/server'

const mockRun = `set${Date.now().toString(36)}`
const mockAuth = jest.fn()

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('@/shared/lib/auth', () => ({ auth: () => mockAuth() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const ROLLBACK = new Error('rollback')

const describeDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '') ? describe : describe.skip

const KEY = 'ix-SECRET-KEY-123'
let providerStatus = 200
/** Runs once, while InvoiceXpress is being asked for the series */
let duringSeries: (() => Promise<unknown>) | undefined

async function fakeFetch(input: string | URL): Promise<Response> {
  const { pathname } = new URL(String(input))
  if (providerStatus !== 200) return new Response('{}', { status: providerStatus })
  if (pathname.endsWith('/sequences')) {
    const happens = duringSeries
    duringSeries = undefined
    await happens?.()
  }
  const body = pathname.endsWith('/taxes')
    ? { taxes: [{ id: 1, name: 'IVA6', value: 6 }] }
    : pathname.endsWith('/sequences')
      ? { sequences: [{ id: 7, serie_name: 'WEB' }], totals: { pages: 1 } }
      : { account: { organization_name: 'Org' } }
  return new Response(JSON.stringify(body))
}

describeDb('invoicing settings routes', () => {
  let db: typeof import('@/shared/lib/db').db
  let settings: typeof import('../invoicing/route')
  let connection: typeof import('../invoicing/connection/route')
  let owner: { user: { id: string; role: string } }
  let other: { user: { id: string; role: string } }
  /** Owns no property */
  let lone: { user: { id: string; role: string } }
  const admin = { user: { id: `${mockRun}-admin`, role: 'ADMIN' } }
  const realFetch = global.fetch

  beforeAll(async () => {
    global.fetch = fakeFetch as typeof fetch
    ;({ db } = await import('@/shared/lib/db'))
    settings = await import('../invoicing/route')
    connection = await import('../invoicing/connection/route')
    for (const name of ['a', 'b', 'c']) {
      const user = await db.user.create({ data: { email: `${mockRun}-${name}@a.test`, role: 'OWNER' } })
      if (name === 'a') owner = { user: { id: user.id, role: 'OWNER' } }
      else if (name === 'b') other = { user: { id: user.id, role: 'OWNER' } }
      else lone = { user: { id: user.id, role: 'OWNER' } }
    }
    for (const [index, { user }] of [owner, other].entries()) {
      await db.property.create({
        data: {
          ownerId: user.id, title: 'Casa', slug: `${mockRun}-${index}`, description: 'x', address: 'x',
          city: 'Lisboa', pricePerNight: 100,
        },
      })
    }
  })

  afterAll(async () => {
    global.fetch = realFetch
    if (!owner || !other) return
    await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'invoicing-check:' } } })
    await db.property.deleteMany({ where: { slug: { startsWith: mockRun } } })
    await db.user.deleteMany({ where: { id: { in: [owner.user.id, other.user.id, lone.user.id] } } })
    await db.$disconnect()
  })

  /**
   * The settings are one row shared with the suites running beside this one. Each test works on it in
   * a transaction that locks the table against their writes and is rolled back: they never see it.
   */
  const isolated = (body: () => Promise<void>) => async () => {
    await db
      .$transaction(async (tx) => {
        await tx.$executeRaw`LOCK TABLE "invoicing_settings" IN EXCLUSIVE MODE`
        await tx.invoicingSettings.deleteMany({})
        const model = db.invoicingSettings
        const create = tx.invoicingSettings.create.bind(tx.invoicingSettings)
        const spies = [
          ...(['findUnique', 'updateMany', 'count'] as const).map((method) =>
            jest.spyOn(model, method).mockImplementation(tx.invoicingSettings[method] as never),
          ),
          // A refused create would abort the whole transaction without a savepoint
          jest.spyOn(model, 'create').mockImplementation((async (args: Parameters<typeof create>[0]) => {
            await tx.$executeRaw`SAVEPOINT created`
            try {
              return await create(args)
            } catch (error) {
              await tx.$executeRaw`ROLLBACK TO SAVEPOINT created`
              throw error
            }
          }) as never),
        ]
        try {
          await body()
        } finally {
          spies.forEach((spy) => spy.mockRestore())
        }
        throw ROLLBACK
      }, { timeout: 15_000 })
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error
      })
  }

  beforeEach(async () => {
    duringSeries = undefined
    process.env.INVOICEXPRESS_API_KEY = KEY
    providerStatus = 200
    mockAuth.mockResolvedValue(owner)
    await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: 'invoicing-check:' } } })
  })

  const request = (method: string, body?: unknown, raw?: string) =>
    new NextRequest('http://localhost/api/settings/invoicing', {
      method,
      headers: { 'content-type': 'application/json' },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    })
  const read = () => settings.GET()
  const patch = (body: unknown) => settings.PATCH(request('PATCH', body))
  const check = () => connection.POST()
  const row = () => db.invoicingSettings.findUnique({ where: { id: 1 } })

  const every: [string, () => Promise<Response>][] = [
    ['GET', read], ['PATCH', () => patch({ vatRate: 6 })], ['check', check],
  ]

  it.each(every)('%s: 401 without a session and 403 for a guest, saving nothing', (_name, call) => isolated(async () => {
    mockAuth.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
    mockAuth.mockResolvedValue({ user: { id: 'g', role: 'GUEST' } })
    expect((await call()).status).toBe(403)
    expect(await row()).toBeNull()
  })())

  it('saves and reads the settings, saying only that the key is set', () => isolated(async () => {
    const saved = await patch({ vatRate: 6, seriesId: '7', autoIssue: true })
    expect(saved.status).toBe(200)
    expect(await row()).toMatchObject({ ownerId: owner.user.id, autoIssue: true, seriesId: '7', seriesName: 'WEB' })

    const res = await read()
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(JSON.parse(text).data).toMatchObject({
      apiKeyConfigured: true,
      settings: { autoIssue: true, vatRate: 6, exemptionCode: null, seriesId: '7', seriesName: 'WEB' },
      options: { series: [{ id: '7', name: 'WEB' }], vatRates: [{ value: 6 }], error: null },
    })
    expect(text + (await saved.text())).not.toMatch(/SECRET|invoicexpress\.com/)
    expect(text).not.toContain(owner.user.id)
  })())

  it.each([
    ['invalid JSON', () => settings.PATCH(request('PATCH', undefined, '{'))],
    ['an empty body', () => patch({})],
    ['a bad exemption code', () => patch({ exemptionCode: 'X10' })],
    ['an unknown series', () => patch({ seriesId: '8' })],
    ['an unknown rate', () => patch({ vatRate: 23 })],
    ['rate 0 without a code', () => patch({ vatRate: 0 })],
  ])('PATCH rejects %s with 400', (_name, call) => isolated(async () => {
    const res = await call()
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
    expect(await row()).toBeNull()
  })())

  it('PATCH answers 400 to a code that the rate does not take, and stores nothing', () => isolated(async () => {
    const res = await patch({ vatRate: 6, exemptionCode: 'M10' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ data: null, code: 'EXEMPTION_NOT_APPLICABLE' })
    expect(await row()).toBeNull()
  })())

  it('gives a second owner 409 everywhere, naming nobody and changing nothing', () => isolated(async () => {
    await patch({ vatRate: 6 })
    const before = await row()
    mockAuth.mockResolvedValue(other)
    for (const [, call] of every) {
      const res = await call()
      const text = await res.text()
      expect(res.status).toBe(409)
      expect(JSON.parse(text)).toMatchObject({ data: null, code: 'OTHER_OWNER' })
      expect(text).not.toContain(owner.user.id)
      expect(text).not.toContain(mockRun)
    }
    expect(await row()).toEqual(before)
  })())

  it('answers 409 when the one row is created between the read and the save', () => isolated(async () => {
    await patch({ vatRate: 6 })
    mockAuth.mockResolvedValue(other)
    jest.spyOn(db.invoicingSettings, 'findUnique').mockResolvedValueOnce(null as never)
    const res = await patch({ vatRate: 6 })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('OTHER_OWNER')
  })())

  it('keeps autoIssue off when it is turned off while a series save waits', () => isolated(async () => {
    await patch({ vatRate: 6, autoIssue: true })
    duringSeries = async () => expect((await patch({ autoIssue: false })).status).toBe(200)
    expect((await patch({ seriesId: '7' })).status).toBe(200)
    expect(await row()).toMatchObject({ autoIssue: false, seriesId: '7' })
  })())

  it('answers 409 and keeps the new owner when the row changes hands during a slow save', () => isolated(async () => {
    await patch({ vatRate: 6 })
    duringSeries = () => db.invoicingSettings.updateMany({ where: { id: 1 }, data: { ownerId: other.user.id } })
    const res = await patch({ seriesId: '7' })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('OTHER_OWNER')
    expect(await row()).toMatchObject({ ownerId: other.user.id, seriesId: null })
  })())

  it('accepts the first save of the same owner sent twice', () => isolated(async () => {
    duringSeries = async () => expect((await patch({ vatRate: 6 })).status).toBe(200)
    expect((await patch({ vatRate: 6, seriesId: '7' })).status).toBe(200)
    expect(await row()).toMatchObject({ ownerId: owner.user.id, seriesId: '7' })
  })())

  it('does not let an OWNER without a property claim the row', () => isolated(async () => {
    mockAuth.mockResolvedValue(lone)
    const res = await patch({ vatRate: 6 })
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('OWNER_HAS_NO_PROPERTY')
    expect(await row()).toBeNull()
  })())

  it.each([
    ['NUL in the owner', { ownerId: 'a\u0000b' }],
    ['an owner that is not an id', { ownerId: 'a b' }],
  ])('PATCH answers 400 to %s', (_name, body) => isolated(async () => {
    mockAuth.mockResolvedValue(admin)
    expect((await patch(body)).status).toBe(400)
  })())

  it('lets an ADMIN set an owner with a property, and only such a one', () => isolated(async () => {
    mockAuth.mockResolvedValue(admin)
    expect((await patch({ vatRate: 6, ownerId: lone.user.id })).status).toBe(400)
    expect(await row()).toBeNull()
    const res = await patch({ vatRate: 6, ownerId: other.user.id })
    expect(res.status).toBe(200)
    expect((await res.json()).data.settings.ownerId).toBe(other.user.id)
  })())

  it('refuses an OWNER naming another owner with 403', () => isolated(async () => {
    expect((await patch({ ownerId: other.user.id })).status).toBe(403)
    expect(await row()).toBeNull()
  })())

  it('refuses automatic issuing without a key with 409', () => isolated(async () => {
    delete process.env.INVOICEXPRESS_API_KEY
    const res = await patch({ autoIssue: true })
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('NOT_CONFIGURED')
    expect(await row()).toBeNull()
  })())

  it('answers 502 when the account cannot verify a value', () => isolated(async () => {
    providerStatus = 401
    const res = await patch({ vatRate: 6 })
    expect(res.status).toBe(502)
    expect((await res.json()).code).toBe('UNAUTHORIZED')
    expect(await row()).toBeNull()
  })())

  it.each([
    [200, null, true],
    [401, 'UNAUTHORIZED', false],
    [500, 'UNREACHABLE', false],
  ])('check: provider %i is saved and answered', (status, reason, connected) => isolated(async () => {
    await patch({ vatRate: 6 })
    providerStatus = status
    const res = await check()
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(JSON.parse(text).data).toMatchObject({ connected, reason })
    expect(text).not.toContain('SECRET')
    expect(await row()).toMatchObject({ lastConnectionCheckOk: connected, lastConnectionCheckAt: expect.any(Date) })
  })())

  it('allows each function the time its InvoiceXpress calls can take', () => {
    // 15 s per call: up to 10 pages of series and then the rates; one call for the check
    expect(settings.maxDuration).toBeGreaterThan(11 * 15)
    expect(connection.maxDuration).toBeGreaterThan(15)
  })

  it('check is limited to five per ten minutes', () => isolated(async () => {
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) statuses.push((await check()).status)
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429])
  })())
})
