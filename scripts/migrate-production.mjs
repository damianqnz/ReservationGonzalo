import { spawnSync } from 'node:child_process'

if (process.env.VERCEL_ENV === 'production') {
  console.log('Applying pending database migrations before the production build.')

  // `migrate deploy` takes an advisory lock, which needs a direct (unpooled) connection.
  const { status } = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
    },
  })

  if (status !== 0) {
    console.error(
      'Database migration failed, so this build is stopped and the live version stays. See the Prisma error above and README.md, "Failed migration".',
    )
    process.exit(1)
  }
}
