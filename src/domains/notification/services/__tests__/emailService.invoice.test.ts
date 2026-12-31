/** @jest-environment node */
import { createHash } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { sendInvoiceToGuest } from '../emailService'

const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send } })) }))
jest.mock('react-email', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react')
  const Pass = ({ children }: { children?: React.ReactNode }) => createElement('div', null, children)
  const Button = ({ href, children }: { href: string; children?: React.ReactNode }) => createElement('a', { href }, children)
  return { Html: Pass, Head: Pass, Body: Pass, Container: Pass, Section: Pass, Text: Pass, Hr: Pass, Heading: Pass, Button }
})
// The real messages, with plain placeholder filling
jest.mock('next-intl', () => ({
  createTranslator: ({ messages, namespace }: { messages: Record<string, unknown>; namespace: string }) =>
    (key: string, values: Record<string, string> = {}) => {
      const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages[namespace])
      return String(text).replace(/\{(\w+)\}/g, (_, name: string) => values[name])
    },
}))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }))
jest.mock('../notificationService', () => ({}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const invoice = {
  guestEmail: 'ana@a.test',
  guestName: 'Ana <script>alert(1)</script>',
  guestLocale: null as string | null,
  confirmationCode: 'RG-ABC123',
  invoiceNumber: '12/T',
  fileName: 'fatura-12-T.pdf',
  pdf: new TextEncoder().encode('%PDF-1.7 secret'),
}
type Payload = {
  from: string
  to: string
  subject: string
  react: React.ReactElement
  attachments: { filename: string; content: Buffer; contentType: string }[]
}
const sent = () => send.mock.calls[0] as [Payload, { idempotencyKey: string }]

beforeEach(() => {
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'from@x.pt'
  send.mockReset().mockResolvedValue({ error: null })
})

describe('invoice email', () => {
  it.each([
    [null, 'Fatura 12/T - reserva RG-ABC123', 'A sua fatura', 'Enviamos em anexo a fatura 12/T da sua reserva RG-ABC123.'],
    ['en', 'Invoice 12/T - booking RG-ABC123', 'Your invoice', 'Please find attached invoice 12/T for your booking RG-ABC123.'],
    ['es', 'Factura 12/T - reserva RG-ABC123', 'Su factura', 'Le enviamos adjunta la factura 12/T de su reserva RG-ABC123.'],
  ])('is written in the language of the booking (%s), pt by default', async (guestLocale, subject, heading, body) => {
    expect(await sendInvoiceToGuest({ ...invoice, guestLocale }, 'invoice-email/i1')).toEqual({ success: true })
    const [payload] = sent()
    const html = renderToStaticMarkup(payload.react)
    expect(payload).toMatchObject({ from: 'from@x.pt', to: 'ana@a.test', subject })
    expect(html).toContain(heading)
    expect(html).toContain(body)
    expect(html).toContain('ReservationGonzalo')
  })

  it('attaches the PDF under the given name, with no link and the guest name escaped', async () => {
    await sendInvoiceToGuest(invoice, 'invoice-email/i1')
    const [payload] = sent()
    expect(payload.attachments).toEqual([
      { filename: 'fatura-12-T.pdf', content: Buffer.from(invoice.pdf), contentType: 'application/pdf' },
    ])
    const html = renderToStaticMarkup(payload.react)
    expect(html).not.toContain('<script>')
    expect(html).toContain('Ana &lt;script&gt;')
    expect(html).not.toMatch(/https?:|href=|re_test/)
  })

  it('uses a content hashed idempotency key, the same whatever the PDF bytes are', async () => {
    await sendInvoiceToGuest(invoice, 'invoice-email/i1')
    await sendInvoiceToGuest({ ...invoice, pdf: new TextEncoder().encode('%PDF-other') }, 'invoice-email/i1')
    const keys = send.mock.calls.map(([, options]) => options.idempotencyKey)
    expect(keys[0]).toMatch(/^invoice-email\/i1\/[0-9a-f]{32}$/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[0]).not.toContain(createHash('sha256').update('').digest('hex').slice(0, 32))
  })
})
