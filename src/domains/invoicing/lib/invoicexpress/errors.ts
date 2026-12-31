/**
 * What the caller should do about a failure:
 * - `not_configured`: there is no API key; nothing was sent
 * - `unauthorized`: the key was refused (401/403)
 * - `rejected`: the request will keep failing as it is (other 4xx, a result over a client limit)
 * - `temporary`: safe to try again later (429; on a read also 408, 5xx, network)
 * - `unknown_outcome`: the provider may have applied a write (408, 409, 5xx, no usable answer)
 */
export type InvoiceXpressErrorKind =
  | 'not_configured'
  | 'unauthorized'
  | 'rejected'
  | 'temporary'
  | 'unknown_outcome'

/**
 * Safe to log and to store: it never carries a `cause`, a URL or a raw body,
 * because native fetch errors can contain the URL and therefore the API key.
 */
export interface InvoiceXpressErrorDetails {
  providerMessages?: string[]
  causeCode?: string | null
  invalidFields?: string[]
}

export class InvoiceXpressError extends Error {
  readonly kind: InvoiceXpressErrorKind
  readonly status: number | null
  /** Already redacted and truncated. */
  readonly providerMessages: string[]
  /** Allow-listed network error code, e.g. ENOTFOUND. */
  readonly causeCode: string | null
  /** Paths of the response fields that failed validation, without their values. */
  readonly invalidFields: string[]

  constructor(
    kind: InvoiceXpressErrorKind,
    message: string,
    status: number | null = null,
    { providerMessages = [], causeCode = null, invalidFields = [] }: InvoiceXpressErrorDetails = {},
  ) {
    super(message)
    this.name = 'InvoiceXpressError'
    this.kind = kind
    this.status = status
    this.providerMessages = providerMessages
    this.causeCode = causeCode
    this.invalidFields = invalidFields
  }
}
