import { requestInvoiceAction } from '../requestInvoiceAction'

const answering = (status: number) => jest.fn().mockResolvedValue({ ok: status < 300, status })

describe('dashboard actions call the existing routes (S14)', () => {
  it.each([
    ['issue', 'issue', 'feedback.issueQueued'],
    ['retry', 'issue', 'feedback.issueQueued'],
    ['resend', 'resend', 'feedback.resendQueued'],
  ] as const)('%s posts to /%s', async (action, route, messageKey) => {
    const send = answering(202)
    await expect(requestInvoiceAction(action, 'i 1', send)).resolves.toEqual({ ok: true, messageKey })
    expect(send).toHaveBeenCalledWith(`/api/dashboard/invoices/i%201/${route}`, { method: 'POST' })
  })

  it.each([
    [401, 'feedback.unauthorized'],
    [403, 'feedback.forbidden'],
    [404, 'feedback.notFound'],
    [409, 'feedback.conflict'],
    [500, 'feedback.server'],
  ])('explains a %i', async (status, messageKey) => {
    await expect(requestInvoiceAction('issue', 'i1', answering(status))).resolves.toEqual({ ok: false, messageKey })
  })

  it('explains a network failure', async () => {
    const send = jest.fn().mockRejectedValue(new TypeError('fetch failed'))
    await expect(requestInvoiceAction('issue', 'i1', send)).resolves.toEqual({ ok: false, messageKey: 'feedback.network' })
  })
})
