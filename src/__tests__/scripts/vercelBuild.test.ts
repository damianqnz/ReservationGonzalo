import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import vercel from '../../../vercel.json'

const POOLED = 'postgresql://user:pooled-secret@pooled.invalid/db'
const DIRECT = 'postgresql://user:direct-secret@direct.invalid/db'

const MIGRATE = 'exec prisma migrate deploy'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vercel-build-'))
  writeFileSync(
    join(dir, 'pnpm'),
    `#!/bin/sh
echo "$*|$DATABASE_URL" >> "$STUB_LOG"
case "$*" in *migrate*) exit "$STUB_MIGRATE_EXIT" ;; esac
`,
  )
  chmodSync(join(dir, 'pnpm'), 0o755)
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

function build(env: Record<string, string>, migrateExit = 0) {
  const log = join(dir, 'calls.log')
  const result = spawnSync('sh', ['-c', vercel.buildCommand], {
    encoding: 'utf8',
    env: {
      NODE_ENV: 'test',
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      STUB_LOG: log,
      STUB_MIGRATE_EXIT: String(migrateExit),
      ...env,
    },
  })
  const output = result.stdout + result.stderr
  expect(output).not.toContain('postgresql://')
  expect(output).not.toContain('secret')
  return {
    status: result.status,
    output,
    calls: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [],
  }
}

const production = { VERCEL_ENV: 'production', DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: DIRECT }

describe('Vercel build command', () => {
  it('migrates over the direct connection before a production build, which keeps the pooled one', () => {
    const { status, calls } = build(production)

    expect(status).toBe(0)
    expect(calls).toEqual([`${MIGRATE}|${DIRECT}`, `build|${POOLED}`])
  })

  it.each<Record<string, string>>([{}, { DATABASE_URL_UNPOOLED: '' }])('falls back to DATABASE_URL (%o)', (unpooled) => {
    const { status, calls } = build({ VERCEL_ENV: 'production', DATABASE_URL: POOLED, ...unpooled })

    expect(status).toBe(0)
    expect(calls).toEqual([`${MIGRATE}|${POOLED}`, `build|${POOLED}`])
  })

  it('fails without building when the migration fails', () => {
    const { status, output, calls } = build(production, 1)

    expect(status).not.toBe(0)
    expect(output).toContain('Database migration failed, so this build is stopped')
    expect(output).toContain('README.md, "Failed migration"')
    expect(calls).toEqual([`${MIGRATE}|${DIRECT}`])
  })

  it.each([undefined, '', 'preview', 'development', 'Production'])(
    'only builds when VERCEL_ENV is %p',
    (vercelEnv) => {
      const { status, calls } = build({
        DATABASE_URL: POOLED,
        DATABASE_URL_UNPOOLED: DIRECT,
        ...(vercelEnv === undefined ? {} : { VERCEL_ENV: vercelEnv }),
      })

      expect(status).toBe(0)
      expect(calls).toEqual([`build|${POOLED}`])
    },
  )
})
