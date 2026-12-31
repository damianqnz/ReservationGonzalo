/**
 * What the caller should do about a failure:
 * - `not_configured`: there is no API key; nothing was sent
 * - `unauthorized`: the key was refused (401/403)
 * - `rejected`: the request will keep failing as it is (other 4xx)
 * - `temporary`: safe to try again later (5xx, 429, network, failed read)
 * - `unknown_outcome`: a write got no usable answer, so the document may exist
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
export class InvoiceXpressError extends Error {
  readonly kind: InvoiceXpressErrorKind
  readonly status: number | null
  /** Already redacted and truncated. */
  readonly providerMessages: string[]

  constructor(
    kind: InvoiceXpressErrorKind,
    message: string,
    status: number | null = null,
    providerMessages: string[] = [],
  ) {
    super(message)
    this.name = 'InvoiceXpressError'
    this.kind = kind
    this.status = status
    this.providerMessages = providerMessages
  }
}
