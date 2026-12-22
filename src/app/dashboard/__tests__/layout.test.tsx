import type { ReactElement } from 'react'

const mockAuth = jest.fn()
jest.mock('@/shared/lib/auth', () => ({ auth: () => mockAuth() }))
jest.mock('@/shared/lib/db', () => ({
  db: {
    notification: { count: jest.fn().mockResolvedValue(0) },
    review: { count: jest.fn().mockResolvedValue(0) },
  },
}))
jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`)
  },
}))
jest.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => `translated:${key}`,
}))
jest.mock('@/shared/components/layout/DashboardLayout', () => ({ __esModule: true, default: () => null }))

import RootDashboardLayout from '../layout'

async function userNameFor(name: string | null): Promise<string | undefined> {
  mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'OWNER', name } })
  const element = (await RootDashboardLayout({ children: null })) as ReactElement<{ userName?: string }>
  return element.props.userName
}

describe('dashboard layout user name', () => {
  it('shortens a real name to two words', async () => {
    expect(await userNameFor('Ana Maria Silva')).toBe('Ana Maria')
  })

  it('falls back to the translated generic label, never a hardcoded person', async () => {
    expect(await userNameFor(null)).toBe('translated:userFallback')
  })

  it('redirects anonymous visitors to login', async () => {
    mockAuth.mockResolvedValue(null)
    await expect(RootDashboardLayout({ children: null })).rejects.toThrow('redirect:/login')
  })
})
