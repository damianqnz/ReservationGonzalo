import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// __tests__ → lib → shared → src → repo root
const root = join(__dirname, '..', '..', '..', '..')
const CALL = /(^|[^\w.])checkRateLimit\(/g

/**
 * Line indexes (0-based) of `checkRateLimit(` calls that are not awaited on the
 * same line. The definition itself (`export async function checkRateLimit(`) and
 * awaited calls — including `!(await checkRateLimit(...))` — are not reported.
 */
function unawaitedCheckRateLimitCalls(source: string): number[] {
  const lines: number[] = []
  source.split('\n').forEach((line, i) => {
    const re = new RegExp(CALL)
    let match: RegExpExecArray | null
    while ((match = re.exec(line))) {
      const before = line.slice(0, match.index).trimEnd()
      if (/\bfunction$/.test(before)) continue // the definition
      if (/await$/.test(before)) continue
      lines.push(i)
    }
  })
  return lines
}

/** Production files that may call checkRateLimit: every API route plus src/shared/lib. */
function targets(): string[] {
  const collect = (dir: string, out: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '__tests__' || entry.name.includes('.test.')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) collect(full, out)
      else out.push(full)
    }
    return out
  }
  const routes = collect(join(root, 'src', 'app', 'api')).filter((f) => f.endsWith('route.ts'))
  return [...routes, ...collect(join(root, 'src', 'shared', 'lib'))]
}

describe('checkRateLimit callers are always awaited (R3-002)', () => {
  const unawaited = (source: string) => unawaitedCheckRateLimitCalls(source)

  it('flags a floating call so a missing await can never return silently', () => {
    expect(unawaited("void checkRateLimit('k', 1, 1000)")).toEqual([0])
    expect(unawaited("checkRateLimit('k', 1, 1000).then(() => {})")).toEqual([0])
    expect(unawaited("if (checkRateLimit('k', 1, 1000)) {}")).toEqual([0])
  })

  it('accepts awaited calls and the definition', () => {
    expect(unawaited("if (!(await checkRateLimit('k', 1, 1000))) {}")).toEqual([])
    expect(unawaited('export async function checkRateLimit(')).toEqual([])
    expect(unawaited('if (await checkRateLimit(x, y, z)) {')).toEqual([])
  })

  it('every caller in src/app/api/**/route.ts and src/shared/lib is awaited', () => {
    const offenders: string[] = []
    for (const file of targets()) {
      for (const line of unawaitedCheckRateLimitCalls(readFileSync(file, 'utf8'))) {
        offenders.push(`${file}:${line + 1}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
