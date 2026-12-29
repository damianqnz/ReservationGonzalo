/** Reads `{ error }` from an API response, falling back to a translated message. */
export async function readPhotoError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown }
    return typeof data.error === 'string' && data.error.trim() ? data.error : fallback
  } catch {
    return fallback
  }
}
