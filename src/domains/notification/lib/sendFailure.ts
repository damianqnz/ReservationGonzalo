/** Why an email did not go out. Stored and shown to the host; never the provider's own message. */
export type SendFailureReason =
  | 'SENDER_NOT_VERIFIED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'UNREACHABLE'
  | 'REJECTED'
  | 'PROVIDER_ERROR'
  | 'NOT_CONFIGURED'
  | 'INTERRUPTED'
  | 'UNKNOWN'

const NOT_CONFIGURED_NAMES = ['missing_api_key', 'invalid_api_key', 'restricted_api_key']

/** Category of a Resend error response; `statusCode` is null when Resend was never reached. */
export function sendFailureReason(error: { statusCode?: number | null; name?: string }): SendFailureReason {
  const { statusCode, name = '' } = error
  if (NOT_CONFIGURED_NAMES.includes(name)) return 'NOT_CONFIGURED'
  // 403 is Resend's answer for an unverified sending domain or a recipient it will not deliver to
  if (statusCode === 403 || name === 'invalid_from_address') return 'SENDER_NOT_VERIFIED'
  if (statusCode === 429) return 'RATE_LIMITED'
  if (statusCode === null) return 'UNREACHABLE'
  if (statusCode === undefined) return 'UNKNOWN'
  return statusCode >= 500 ? 'PROVIDER_ERROR' : 'REJECTED'
}

/** The sender itself is wrong (domain, key): nothing about this message, so it costs no attempt. */
export function isSenderConfigFailure(reason: string | null | undefined): boolean {
  return reason === 'SENDER_NOT_VERIFIED' || reason === 'NOT_CONFIGURED'
}
