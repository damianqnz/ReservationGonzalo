import { z } from 'zod'
import { InvoiceXpressError, type InvoiceXpressErrorKind } from './errors'

const BASE_URL = 'https://api-v3.app.invoicexpress.com'
export const REQUEST_TIMEOUT_MS = 15_000
const MAX_MESSAGES = 5
const MAX_MESSAGE_LENGTH = 200

const errorBodySchema = z.object({ errors: z.array(z.object({ error: z.string() })) })

export interface ApiRequest<T> {
  /** Short fixed label used in error messages. */
  operation: string
  method: 'GET' | 'POST' | 'PUT'
  path: string
  query?: Record<string, string>
  body?: unknown
  schema: z.ZodType<T>
}

/** Sends one authenticated request. Never retries. */
export async function apiRequest<T>(request: ApiRequest<T>): Promise<{ status: number; data: T }> {
  const { operation, method, path, query, body, schema } = request
  const apiKey = process.env.INVOICEXPRESS_API_KEY?.trim()
  if (!apiKey) throw new InvoiceXpressError('not_configured', 'INVOICEXPRESS_API_KEY is not set')

  const url = new URL(path, BASE_URL)
  url.search = new URLSearchParams({ ...query, api_key: apiKey }).toString()
  // Without an answer, only a read is known to have changed nothing
  const unanswered: InvoiceXpressErrorKind = method === 'GET' ? 'temporary' : 'unknown_outcome'

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  let status: number
  let ok: boolean
  let text: string
  try {
    const response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    })
    status = response.status
    ok = response.ok
    text = await response.text()
  } catch {
    const reason = controller.signal.aborted ? 'timed out' : 'got no answer'
    throw new InvoiceXpressError(unanswered, `InvoiceXpress ${operation} ${reason}`)
  } finally {
    clearTimeout(timer)
  }

  if (!ok) {
    throw new InvoiceXpressError(
      kindOfStatus(status),
      `InvoiceXpress ${operation} failed with HTTP ${status}`,
      status,
      providerMessages(text, apiKey),
    )
  }

  const parsed = schema.safeParse(parseJson(text))
  if (!parsed.success) {
    throw new InvoiceXpressError(unanswered, `InvoiceXpress ${operation} returned an unexpected body`, status)
  }
  return { status, data: parsed.data }
}

function kindOfStatus(status: number): InvoiceXpressErrorKind {
  if (status === 401 || status === 403) return 'unauthorized'
  if (status === 429 || status >= 500) return 'temporary'
  return 'rejected'
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function providerMessages(text: string, apiKey: string): string[] {
  const parsed = errorBodySchema.safeParse(parseJson(text))
  if (!parsed.success) return []
  return parsed.data.errors.slice(0, MAX_MESSAGES).map(({ error }) =>
    // Redact before truncating, so a cut can never leave part of the key behind
    error
      .replaceAll(apiKey, '[redacted]')
      .replaceAll(encodeURIComponent(apiKey), '[redacted]')
      .slice(0, MAX_MESSAGE_LENGTH),
  )
}
