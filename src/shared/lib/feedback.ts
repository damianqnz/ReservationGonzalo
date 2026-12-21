// Client-side helpers so dashboard mutations and fetches never fail silently:
// check the response, surface the server message, and let the caller toast it.

interface ApiEnvelope {
  error?: unknown
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json()
  } catch {
    return null
  }
}

/**
 * Resolves with the parsed `{ data, error }` body of a successful response and
 * throws an Error (server message when it is a string, otherwise `fallback`)
 * for a non-2xx status or a body that carries an `error` string.
 */
export async function assertOk(res: Response, fallback: string): Promise<unknown> {
  const json = await readJson(res)
  const error = (json as ApiEnvelope | null)?.error
  if (!res.ok || (typeof error === 'string' && error)) {
    throw new Error(typeof error === 'string' && error ? error : fallback)
  }
  return json
}

/** Message to show for a caught value: `Error.message`, else `fallback`. */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/** Copies text to the clipboard; false when the browser refuses or has no clipboard API. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
