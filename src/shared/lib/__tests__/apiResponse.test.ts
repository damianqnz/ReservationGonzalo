import { z } from 'zod'
import { fail, invalid, ok } from '@/shared/lib/apiResponse'

describe('apiResponse helpers (S29)', () => {
  it('ok() answers { data, error: null } with the given status', async () => {
    const res = ok({ id: 'a' }, 201)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ data: { id: 'a' }, error: null })
  })

  it('ok() defaults to 200', () => {
    expect(ok([]).status).toBe(200)
  })

  it('fail() answers { data: null, error } and keeps an optional code', async () => {
    const res = fail('Nope.', 409, { code: 'COUPON_CONFLICT' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ data: null, error: 'Nope.', code: 'COUPON_CONFLICT' })
  })

  it('fail() without extras has exactly data and error', async () => {
    expect(await fail('Forbidden.', 403).json()).toEqual({ data: null, error: 'Forbidden.' })
  })

  it('invalid() turns a ZodError into a string error plus field details', async () => {
    const parsed = z.object({ email: z.email('Bad email'), n: z.number() }).safeParse({ email: 'x', n: 'y' })
    if (parsed.success) throw new Error('expected a validation failure')
    const res = invalid(parsed.error)
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.data).toBeNull()
    expect(typeof body.error).toBe('string')
    expect(body.error).toBe('Bad email')
    expect(body.details.email).toEqual(['Bad email'])
    expect(Array.isArray(body.details.n)).toBe(true)
  })
})
