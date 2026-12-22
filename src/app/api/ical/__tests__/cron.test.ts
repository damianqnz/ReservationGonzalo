import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()

describe('iCal sync cron schedule', () => {
  const schedule = (
    JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as { crons: { path: string; schedule: string }[] }
  ).crons.find((c) => c.path === '/api/ical/sync')?.schedule

  it('runs at 06:00 UTC once a day, exactly as vercel.json configures (R3-003/R3-004)', () => {
    expect(schedule).toBe('0 6 * * *')
  })

  it('has a route comment that matches the schedule instead of claiming 6 hours', () => {
    const src = readFileSync(join(root, 'src/app/api/ical/sync/route.ts'), 'utf8')
    expect(src).not.toMatch(/6 hours/i)
    expect(src).toMatch(/once a day|daily/i)
  })
})
