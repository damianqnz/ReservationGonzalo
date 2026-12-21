/**
 * Single integration point for error reporting (S30).
 *
 * Every catch block and fire-and-forget promise reports through `logError` instead
 * of calling `console.error` directly. It writes one structured JSON line today.
 * Sentry is not wired yet (it needs a DSN/account): when it is, call
 * `Sentry.captureException(error, { tags: { scope }, extra: context })` inside
 * `logError` and no caller has to change.
 *
 * Never throws — reporting an error must not create another one.
 */
export function logError(scope: string, error: unknown, context?: Record<string, unknown>): void {
  try {
    const entry: Record<string, unknown> = {
      level: 'error',
      scope,
      message: messageOf(error),
    }
    if (error instanceof Error) {
      entry.name = error.name
      entry.stack = error.stack
    }
    if (context) entry.context = context
    console.error(JSON.stringify(entry))
  } catch {
    // e.g. a circular context; fall back to the minimum that is always serialisable
    console.error(JSON.stringify({ level: 'error', scope, message: messageOf(error) }))
  }
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error) ?? String(error)
  } catch {
    return String(error)
  }
}
