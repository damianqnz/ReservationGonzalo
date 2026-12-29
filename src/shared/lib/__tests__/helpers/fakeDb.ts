/**
 * Tiny in-memory stand-in for the Prisma client, used by the authz and API route
 * tests. It evaluates `where` clauses (equality, in/notIn/gte, contains, OR and
 * one-level relation filters) against fixture rows, so tests can assert what a
 * caller can observe instead of the shape of the query.
 */

type Row = Record<string, unknown>
type Where = Record<string, unknown>

type Model =
  | 'property'
  | 'room'
  | 'booking'
  | 'blockedDate'
  | 'roomBlockedDate'
  | 'propertyImage'
  | 'roomImage'
  | 'user'

/** model → relation field → [target model, foreign key on this model] */
const RELATIONS: Partial<Record<Model, Record<string, [Model, string]>>> = {
  room: { property: ['property', 'propertyId'] },
  booking: { property: ['property', 'propertyId'], room: ['room', 'roomId'] },
  blockedDate: { property: ['property', 'propertyId'] },
  roomBlockedDate: { room: ['room', 'roomId'] },
  propertyImage: { property: ['property', 'propertyId'] },
  roomImage: { room: ['room', 'roomId'] },
}

export const tables: Record<Model, Row[]> = {
  property: [],
  room: [],
  booking: [],
  blockedDate: [],
  roomBlockedDate: [],
  propertyImage: [],
  roomImage: [],
  user: [],
}

export function resetTables(seed: Partial<Record<Model, Row[]>> = {}): void {
  for (const model of Object.keys(tables) as Model[]) {
    tables[model] = (seed[model] ?? []).map((r) => ({ ...r }))
  }
}

function isPlainObject(v: unknown): v is Where {
  return typeof v === 'object' && v !== null && !(v instanceof Date) && !Array.isArray(v)
}

function matchValue(actual: unknown, cond: unknown): boolean {
  if (!isPlainObject(cond)) return actual === cond
  if ('in' in cond) return (cond.in as unknown[]).includes(actual)
  if ('notIn' in cond) return !(cond.notIn as unknown[]).includes(actual)
  if ('gte' in cond) return (actual as Date) >= (cond.gte as Date)
  if ('lte' in cond) return (actual as Date) <= (cond.lte as Date)
  if ('gt' in cond) return (actual as Date) > (cond.gt as Date)
  if ('lt' in cond) return (actual as Date) < (cond.lt as Date)
  // Like Prisma on PostgreSQL: strings are case-sensitive unless the query says `mode: 'insensitive'`
  const fold = (v: unknown) => (cond.mode === 'insensitive' ? String(v).toLowerCase() : String(v))
  if ('contains' in cond) return fold(actual).includes(fold(cond.contains))
  if ('equals' in cond) return fold(actual) === fold(cond.equals)
  return false
}

function matches(model: Model, row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true
    if (key === 'OR') return (cond as Where[]).some((w) => matches(model, row, w))
    const relation = RELATIONS[model]?.[key]
    if (relation && isPlainObject(cond)) {
      const [target, fk] = relation
      const related = tables[target].find((r) => r.id === row[fk])
      return related ? matches(target, related, cond) : false
    }
    return matchValue(row[key], cond)
  })
}

/** Attaches related rows for every relation named in `select` (nested selects are ignored). */
function shape(model: Model, row: Row | undefined, select?: Where): Row | null {
  if (!row) return null
  if (!select) return row
  const out: Row = { ...row }
  for (const key of Object.keys(select)) {
    const relation = RELATIONS[model]?.[key]
    if (relation) out[key] = tables[relation[0]].find((r) => r.id === row[relation[1]]) ?? null
  }
  return out
}

type Query = { where?: Where; select?: Where }

function delegate(model: Model) {
  const find = (where?: Where) => tables[model].filter((r) => matches(model, r, where))
  return {
    findFirst: jest.fn(async ({ where, select }: Query = {}) => shape(model, find(where)[0], select)),
    findUnique: jest.fn(async ({ where, select }: Query) => shape(model, find(where)[0], select)),
    findMany: jest.fn(async ({ where, select }: Query = {}) =>
      find(where).map((r) => shape(model, r, select) as Row)),
    update: jest.fn(async ({ where, data, select }: Query & { data: Row }) => {
      const row = find(where)[0]
      if (!row) throw new Error('Record not found')
      Object.assign(row, data)
      return shape(model, row, select)
    }),
    create: jest.fn(async ({ data, select }: { data: Row; select?: Where }) => {
      const row = { id: `${model}-new-${tables[model].length + 1}`, ...data }
      tables[model].push(row)
      return shape(model, row, select)
    }),
    createMany: jest.fn(async ({ data }: { data: Row[] }) => {
      data.forEach((d, i) => tables[model].push({ id: `${model}-new-${tables[model].length + i}`, ...d }))
      return { count: data.length }
    }),
    delete: jest.fn(async ({ where }: { where: Where }) => {
      const row = find(where)[0]
      if (!row) throw new Error('Record not found')
      tables[model] = tables[model].filter((r) => r !== row)
      return row
    }),
  }
}

const models: Model[] = [
  'property', 'room', 'booking', 'blockedDate', 'roomBlockedDate', 'propertyImage', 'roomImage', 'user',
]

type Delegate = ReturnType<typeof delegate>

const fake = Object.fromEntries(models.map((m) => [m, delegate(m)])) as Record<Model, Delegate>

export const db = {
  ...fake,
  guestAccess: { create: jest.fn(async () => ({})) },
  $executeRaw: jest.fn(async () => 1),
  $transaction: jest.fn(async (fn: (tx: unknown) => unknown): Promise<unknown> => fn(db)),
}
