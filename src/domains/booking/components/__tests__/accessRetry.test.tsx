import { AccessDelivery } from '../AccessDelivery'
import { requestResend, type AccessSendResult } from '@/domains/booking/lib/accessApi'
import type { BookingRow } from '@/app/dashboard/reservations/page'
import { reset, settle, textOf, type Node } from '@/domains/pricing/components/__tests__/hookRenderer'

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  ...jest.requireActual('@/domains/pricing/components/__tests__/hookRenderer').hooks,
}))
jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))
jest.mock('@/domains/booking/lib/accessApi')

const AT = '2027-06-09T14:00:00.000Z'
const booking = {
  id: 'b1', guestName: 'Ana', guestEmail: 'ana@a.com', guestPhone: null, property: { id: 'p1' },
  access: {
    sent: null, failure: null, sending: false, scheduledFor: null, hostSends: false, missing: [], refusal: 'PAST',
    unpaid: false, confirmation: null, shareLink: false,
    otherFailures: [
      { kind: 'CHECK_IN_REMINDER', reason: 'TIMEOUT', at: AT, resendable: true },
      { kind: 'REVIEW_INVITATION', reason: 'TIMEOUT', at: AT, resendable: true },
    ],
  },
} as unknown as BookingRow

const render = () => settle((<AccessDelivery booking={booking} />) as Node)
const button = (tree: Node[], label: string) => tree.find((n) => n.type === 'button' && textOf(n).includes(label))
const reasons = (tree: Node[]) => tree.map(textOf).filter((text, i) => tree[i].type === 'p' && text.startsWith('reasons.'))

async function retry(label: string, result: AccessSendResult) {
  let finish!: (value: AccessSendResult) => void
  jest.mocked(requestResend).mockReturnValueOnce(new Promise((done) => (finish = done)))
  ;(button(await render(), label)!.props.onClick as () => void)()
  expect(button(await render(), label)!.props.disabled).toBe(true)
  finish(result)
  return render()
}

beforeEach(reset)

describe('retrying a failed reminder or review invitation', () => {
  it('drops the failure and its button after the first successful retry', async () => {
    const tree = await retry('retryReminder', { ok: true, sentAt: AT })
    expect(requestResend).toHaveBeenLastCalledWith('b1', 'CHECK_IN_REMINDER')
    expect(button(tree, 'retryReminder')).toBeUndefined()
    expect(button(tree, 'retryReview')?.props.disabled).toBe(false)
  })

  it('shows the new reason when the retry fails again', async () => {
    const tree = await retry('retryReminder', { ok: false, code: 'SEND_FAILED', reason: 'SENDER_NOT_VERIFIED' })
    expect(reasons(tree)).toEqual(['reasons.SENDER_NOT_VERIFIED', 'reasons.TIMEOUT'])
    expect(button(tree, 'retryReminder')?.props.disabled).toBe(false)
  })

  it('changes only the second entry when the second one is retried after the first', async () => {
    await retry('retryReminder', { ok: false, code: 'SEND_FAILED', reason: 'SENDER_NOT_VERIFIED' })
    const tree = await retry('retryReview', { ok: true, sentAt: AT })
    expect(button(tree, 'retryReview')).toBeUndefined()
    expect(reasons(tree)).toEqual(['reasons.SENDER_NOT_VERIFIED'])
  })
})
