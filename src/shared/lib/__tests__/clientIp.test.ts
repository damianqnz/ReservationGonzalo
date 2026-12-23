import { NextRequest } from 'next/server'
import { getClientIp } from '@/shared/lib/clientIp'

jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const req = (headers: Record<string, string>) =>
  new NextRequest('http://localhost/api/x', { headers })

const originalVercel = process.env.VERCEL

afterEach(() => {
  if (originalVercel === undefined) delete process.env.VERCEL
  else process.env.VERCEL = originalVercel
})

describe('getClientIp', () => {
  describe('on Vercel', () => {
    beforeEach(() => {
      process.env.VERCEL = '1'
    })

    it('trusts x-real-ip over a spoofed x-forwarded-for', () => {
      expect(
        getClientIp(req({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1, 2.2.2.2' })),
      ).toBe('203.0.113.7')
    })

    it('falls back to the last x-forwarded-for entry when x-real-ip is missing', () => {
      expect(getClientIp(req({ 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }))).toBe('203.0.113.7')
    })
  })

  describe('off Vercel', () => {
    beforeEach(() => {
      delete process.env.VERCEL
    })

    it('uses the last x-forwarded-for entry, never the client-supplied first one', () => {
      expect(getClientIp(req({ 'x-forwarded-for': '6.6.6.6, 10.0.0.1, 203.0.113.7' }))).toBe(
        '203.0.113.7',
      )
    })

    it('trims whitespace and ignores a trailing empty entry', () => {
      expect(getClientIp(req({ 'x-forwarded-for': '6.6.6.6 ,  203.0.113.7 , ' }))).toBe('203.0.113.7')
    })

    it('does not trust a client-settable x-real-ip', () => {
      expect(getClientIp(req({ 'x-real-ip': '6.6.6.6', 'x-forwarded-for': '203.0.113.7' }))).toBe(
        '203.0.113.7',
      )
    })

    it('returns "unknown" when no header is present', () => {
      expect(getClientIp(req({}))).toBe('unknown')
    })

    it('returns "unknown" for an empty x-forwarded-for', () => {
      expect(getClientIp(req({ 'x-forwarded-for': ' , ' }))).toBe('unknown')
    })

    it('falls back to "unknown" and logs the misconfiguration once per process', async () => {
      jest.resetModules()
      const { getClientIp: freshGetClientIp } = await import('@/shared/lib/clientIp')
      const { logError: freshLogError } = (await import(
        '@/shared/lib/logger'
      )) as unknown as { logError: jest.Mock }

      expect(freshGetClientIp(req({}))).toBe('unknown')
      expect(freshGetClientIp(req({ 'x-forwarded-for': ' , ' }))).toBe('unknown')

      expect(freshLogError).toHaveBeenCalledTimes(1)
      expect(freshLogError.mock.calls[0][0]).toBe('clientIp')
      expect(freshLogError.mock.calls[0][1]).toMatch(/unknown/i)
    })
  })
})
