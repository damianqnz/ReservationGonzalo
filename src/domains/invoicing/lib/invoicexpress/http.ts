import { z } from 'zod'
import { InvoiceXpressError, type InvoiceXpressErrorKind } from './errors'

const BASE_URL = 'https://api-v3.app.invoicexpress.com'
export const REQUEST_TIMEOUT_MS = 15_000
const MAX_MESSAGES = 5
const MAX_MESSAGE_LENGTH = 200
/** With a scheme, `www.`, a host with a path, or a path with a query: an echoed link can carry tokens. */
const URL_LIKE = /(?:\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b[\w-]+(?:\.[a-z][\w-]*)+\/|(?<![\w.])\/[\w./-]+\?)\S*/gi

const MAX_INVALID_FIELDS = 10

const errorBodySchema = z.object({ errors: z.array(z.object({ error: z.string() })) })

// Only listed codes are kept: a native error can carry the URL anywhere else
const causeSchema = z.object({
  cause: z.object({
    code: z.enum([
      'ENOTFOUND',
      'EAI_AGAIN',
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'EPIPE',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'UND_ERR_SOCKET',
      'UND_ERR_CONNECT_TIMEOUT',
      'CERT_HAS_EXPIRED',
      'DEPTH_ZERO_SELF_SIGNED_CERT',
      'SELF_SIGNED_CERT_IN_CHAIN',
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'ERR_TLS_CERT_ALTNAME_INVALID',
    ]),
  }),
})

export interface ApiRequest<T> {
  /** Short fixed label used in error messages. */
  operation: string
  method: 'GET' | 'POST' | 'PUT'
  path: string
  query?: Record<string, string>
  body?: unknown
  schema: z.ZodType<T>
  /** Ends the request before its own timeout does. */
  signal?: AbortSignal
  /** Returned on a 202, whose body is ignored. */
  accepted?: T
}

/** A failure without an HTTP answer. */
export function networkError(
  kind: InvoiceXpressErrorKind,
  label: string,
  timedOut: boolean,
  error: unknown,
): InvoiceXpressError {
  const causeCode = causeSchema.safeParse(error).data?.cause.code ?? null
  const reason = timedOut ? 'timed out' : `got no answer${causeCode ? ` (${causeCode})` : ''}`
  return new InvoiceXpressError(kind, `${label} ${reason}`, null, { causeCode })
}

/** Sends one authenticated request. Never retries. */
export async function apiRequest<T>(request: ApiRequest<T>): Promise<T> {
  const { operation, method, path, query, body, schema } = request
  const apiKey = process.env.INVOICEXPRESS_API_KEY?.trim()
  if (!apiKey) throw new InvoiceXpressError('not_configured', 'INVOICEXPRESS_API_KEY is not set')

  const url = new URL(path, BASE_URL)
  url.search = new URLSearchParams({ ...query, api_key: apiKey }).toString()
  const isWrite = method !== 'GET'
  // Without an answer, only a read is known to have changed nothing
  const unanswered: InvoiceXpressErrorKind = isWrite ? 'unknown_outcome' : 'temporary'

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const signal = request.signal ? AbortSignal.any([controller.signal, request.signal]) : controller.signal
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
      signal,
      redirect: 'error',
      cache: 'no-store',
    })
    status = response.status
    ok = response.ok
    text = await response.text()
  } catch (error) {
    throw networkError(unanswered, `InvoiceXpress ${operation}`, signal.aborted, error)
  } finally {
    clearTimeout(timer)
  }

  if (!ok) {
    throw new InvoiceXpressError(
      kindOfStatus(status, isWrite),
      `InvoiceXpress ${operation} failed with HTTP ${status}`,
      status,
      { providerMessages: providerMessages(text, apiKey) },
    )
  }

  if (status === 202 && request.accepted !== undefined) return request.accepted

  const parsed = schema.safeParse(parseJson(text))
  if (!parsed.success) {
    const paths = parsed.error.issues.map((issue) => issue.path.join('.')).filter(Boolean)
    const invalidFields = [...new Set(paths)].slice(0, MAX_INVALID_FIELDS)
    const fields = invalidFields.length ? ` (${invalidFields.join(', ')})` : ''
    throw new InvoiceXpressError(unanswered, `InvoiceXpress ${operation} returned an unexpected body${fields}`, status, {
      invalidFields,
    })
  }
  return parsed.data
}

function kindOfStatus(status: number, isWrite: boolean): InvoiceXpressErrorKind {
  if (status === 401 || status === 403) return 'unauthorized'
  if (status === 429) return 'temporary'
  // The provider may have applied a write before answering any of these
  if (isWrite && (status === 408 || status === 409 || status >= 500)) return 'unknown_outcome'
  if (status === 408 || status >= 500) return 'temporary'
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
  const key = keyPattern(apiKey)
  // Redact before truncating, so a cut can never leave part of the key behind
  return parsed.data.errors
    .slice(0, MAX_MESSAGES)
    .map(({ error }) => error.replace(key, '[redacted]').replace(URL_LIKE, '[url]').slice(0, MAX_MESSAGE_LENGTH))
}

/** The key as typed, as sent in the URL and percent-encoded, in any letter case. */
function keyPattern(apiKey: string): RegExp {
  const sentInUrl = new URLSearchParams({ k: apiKey }).toString().slice(2)
  const forms = [apiKey, sentInUrl, encodeURIComponent(apiKey)].sort((a, b) => b.length - a.length)
  return new RegExp(forms.map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi')
}
