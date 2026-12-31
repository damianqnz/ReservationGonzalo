/**
 * Read side of the invoice dashboard. Every function is scoped to the invoices of the caller's
 * properties (ADMIN: all), and none returns the permalink, which may carry a public token.
 */
import { InvoiceAttemptOutcome, InvoiceStatus, type Prisma } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { isAdmin, type AuthUser } from '@/shared/lib/authz'
import { addDays, todayIn, toDay } from '@/domains/calendar/lib/calendarDays'
import { pageCount, type PageParams } from '@/app/api/dashboard/_lib/pagination'
import { netCents } from '@/domains/invoicing/lib/netAmount'
import { isBookingPayable, LOCK_MS } from '@/domains/invoicing/services/invoiceWorker'
import type { InvoiceListFilters } from '@/domains/invoicing/validations/dashboardSchema'
import type {
  InvoiceActions,
  InvoiceDetail,
  InvoiceErrorList,
  InvoiceList,
  InvoiceListItem,
} from '@/domains/invoicing/types/dashboard'

const { PENDING, RETRYING, ISSUED, FAILED, CREDIT_NOTE_REQUIRED } = InvoiceStatus

const scope = (user: AuthUser): Prisma.InvoiceWhereInput =>
  isAdmin(user) ? {} : { booking: { property: { ownerId: user.id } } }

const LIST_SELECT = {
  id: true,
  status: true,
  documentNumber: true,
  providerDocumentId: true,
  pdfStatus: true,
  emailStatus: true,
  customerName: true,
  totalCents: true,
  accommodationCents: true,
  cleaningFeeCents: true,
  vatRate: true,
  currency: true,
  issuedAt: true,
  createdAt: true,
  releasedAt: true,
  finalizeRequestedAt: true,
  seriesId: true,
  seriesName: true,
  lastErrorCode: true,
  lastErrorMessage: true,
  permalink: true,
  booking: {
    select: {
      id: true,
      confirmationCode: true,
      status: true,
      paymentStatus: true,
      checkIn: true,
      checkOut: true,
      property: { select: { title: true } },
    },
  },
} satisfies Prisma.InvoiceSelect

const ATTEMPT_SELECT = {
  id: true,
  createdAt: true,
  step: true,
  outcome: true,
  httpStatus: true,
  errorCode: true,
  message: true,
} satisfies Prisma.InvoiceAttemptSelect

type ListRow = Prisma.InvoiceGetPayload<{ select: typeof LIST_SELECT }>

/** Rows the services log to remember something, not because it failed. */
const MARKERS = ['PDF_GENERATING', 'SETTINGS_REFRESH', 'DELIVERY_REQUESTED']
/** Written before a send: an error only once nothing is sending any more. */
const UNCONFIRMED = 'SEND_UNCONFIRMED'

function errorLogWhere(user: AuthUser): Prisma.InvoiceAttemptWhereInput {
  const lockExpired = new Date(Date.now() - LOCK_MS)
  return {
    outcome: { not: InvoiceAttemptOutcome.SUCCESS },
    invoice: scope(user),
    // `errorCode: null` is named: SQL would otherwise drop those rows with the excluded codes
    OR: [
      { errorCode: null },
      { errorCode: { notIn: [...MARKERS, UNCONFIRMED] } },
      { errorCode: UNCONFIRMED, invoice: { OR: [{ lockedAt: null }, { lockedAt: { lt: lockExpired } }] } },
    ],
  }
}

/** The stored permalink, only when it is an https address of InvoiceXpress. */
export function invoiceXpressLink(permalink: string | null): string | null {
  const url = permalink ? URL.parse(permalink) : null
  // `port` is empty for the default one
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return null
  const ours = url.hostname === 'invoicexpress.com' || url.hostname.endsWith('.invoicexpress.com')
  return ours ? url.href : null
}

function actionsOf(row: ListRow): InvoiceActions {
  const issued = row.status === ISSUED || row.status === CREDIT_NOTE_REQUIRED
  const mayIssue = row.finalizeRequestedAt !== null || isBookingPayable(row.booking)
  return {
    issue: mayIssue && row.status === PENDING && row.releasedAt === null,
    retry: mayIssue && (row.status === FAILED || row.status === RETRYING),
    resend:
      row.status === ISSUED &&
      row.emailStatus !== 'SENT' &&
      (row.pdfStatus === 'FAILED' || row.emailStatus === 'FAILED'),
    pdf: issued && row.providerDocumentId !== null && row.documentNumber !== null,
    open: invoiceXpressLink(row.permalink) !== null,
  }
}

function toListItem(row: ListRow): InvoiceListItem {
  return {
    id: row.id,
    status: row.status,
    documentNumber: row.documentNumber,
    pdfStatus: row.pdfStatus,
    emailStatus: row.emailStatus,
    customerName: row.customerName,
    bookingId: row.booking.id,
    bookingCode: row.booking.confirmationCode,
    checkIn: toDay(row.booking.checkIn),
    checkOut: toDay(row.booking.checkOut),
    propertyTitle: row.booking.property.title,
    totalCents: row.totalCents,
    netCents: netCents([row.accommodationCents, row.cleaningFeeCents], row.vatRate === null ? null : Number(row.vatRate)),
    currency: row.currency,
    issuedAt: row.issuedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    series: row.seriesId ? { id: row.seriesId, name: row.seriesName } : null,
    lastError: row.lastErrorCode ? { code: row.lastErrorCode, message: row.lastErrorMessage } : null,
    actions: actionsOf(row),
  }
}

/** The instant a Europe/Lisbon day starts: Lisbon is at UTC or one hour ahead of it. */
function lisbonStart(day: string): Date {
  const utc = new Date(`${day}T00:00:00Z`)
  const summer = new Date(utc.getTime() - 60 * 60 * 1000)
  return todayIn('Europe/Lisbon', summer) === day ? summer : utc
}

/** Prisma passes `%` and `_` on to ILIKE, so they are escaped to be searched as written. */
const contains = (value: string) => ({ contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const })

function filtersWhere({ status, from, to, customer, booking, series }: InvoiceListFilters): Prisma.InvoiceWhereInput[] {
  const where: Prisma.InvoiceWhereInput[] = []
  if (status) where.push({ status })
  if (from || to) {
    const range = {
      ...(from && { gte: lisbonStart(from) }),
      ...(to && { lt: lisbonStart(addDays(to, 1)) }),
    }
    // Dated by the issue date, or by the creation date while there is none
    where.push({ OR: [{ issuedAt: range }, { issuedAt: null, createdAt: range }] })
  }
  if (customer) {
    where.push({
      OR: [
        { customerName: contains(customer) },
        { customerEmail: contains(customer) },
        { customerTaxNumber: contains(customer) },
      ],
    })
  }
  if (booking) where.push({ booking: { confirmationCode: contains(booking) } })
  if (series) where.push({ seriesId: series })
  return where
}

/** Newest first. Usable from a server component as well as from the route. */
export async function listInvoices(
  user: AuthUser,
  filters: InvoiceListFilters,
  { page, pageSize, skip }: PageParams,
): Promise<InvoiceList> {
  const own = scope(user)
  const where: Prisma.InvoiceWhereInput = { AND: [own, ...filtersWhere(filters)] }
  const [rows, total, counts, series] = await Promise.all([
    db.invoice.findMany({
      where,
      select: LIST_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: pageSize,
    }),
    db.invoice.count({ where }),
    db.invoice.groupBy({ by: ['status'], where: own, _count: { _all: true } }),
    db.invoice.groupBy({
      by: ['seriesId', 'seriesName'],
      where: { AND: [own, { seriesId: { not: null } }] },
      orderBy: [{ seriesId: 'asc' }, { seriesName: 'asc' }],
    }),
  ])

  const statusCounts = Object.fromEntries(Object.values(InvoiceStatus).map((status) => [status, 0])) as Record<
    InvoiceStatus,
    number
  >
  for (const { status, _count } of counts) statusCounts[status] = _count._all

  // One entry per series: a row issued in it may lack the name
  const names = new Map<string, string | null>()
  for (const { seriesId, seriesName } of series) {
    if (seriesId) names.set(seriesId, names.get(seriesId) ?? seriesName)
  }

  return {
    invoices: rows.map(toListItem),
    total,
    page,
    pageSize,
    totalPages: pageCount(total, pageSize),
    statusCounts,
    series: [...names].map(([id, name]) => ({ id, name })),
  }
}

/** Null both for a missing invoice and for someone else's. */
export async function findInvoice(user: AuthUser, id: string): Promise<{ id: string; bookingId: string } | null> {
  return db.invoice.findFirst({ where: { AND: [{ id }, scope(user)] }, select: { id: true, bookingId: true } })
}

/** `url` is null when there is no link that may be followed. It must only be used in a redirect. */
export async function getInvoiceDocumentLink(user: AuthUser, id: string): Promise<{ url: string | null } | null> {
  const invoice = await db.invoice.findFirst({
    where: { AND: [{ id }, scope(user)] },
    select: { permalink: true },
  })
  return invoice ? { url: invoiceXpressLink(invoice.permalink) } : null
}

/** One invoice with its fiscal data and a page of its attempt log, newest first. */
export async function getInvoice(user: AuthUser, id: string, log: PageParams): Promise<InvoiceDetail | null> {
  const row = await db.invoice.findFirst({
    where: { AND: [{ id }, scope(user)] },
    select: {
      ...LIST_SELECT,
      customerEmail: true,
      customerTaxNumber: true,
      customerAddress: true,
      customerPostalCode: true,
      customerCity: true,
      customerCountry: true,
      exemptionCode: true,
      atcud: true,
    },
  })
  if (!row) return null

  const [items, total] = await Promise.all([
    db.invoiceAttempt.findMany({
      where: { invoiceId: row.id },
      select: ATTEMPT_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: log.skip,
      take: log.pageSize,
    }),
    db.invoiceAttempt.count({ where: { invoiceId: row.id } }),
  ])

  return {
    ...toListItem(row),
    customer: {
      name: row.customerName,
      email: row.customerEmail,
      taxNumber: row.customerTaxNumber,
      address: row.customerAddress,
      postalCode: row.customerPostalCode,
      city: row.customerCity,
      country: row.customerCountry,
    },
    amounts: {
      accommodationCents: row.accommodationCents,
      cleaningFeeCents: row.cleaningFeeCents,
      totalCents: row.totalCents,
      currency: row.currency,
      vatRate: row.vatRate === null ? null : Number(row.vatRate),
      exemptionCode: row.exemptionCode,
    },
    atcud: row.atcud,
    attempts: {
      items: items.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })),
      total,
      page: log.page,
      pageSize: log.pageSize,
      totalPages: pageCount(total, log.pageSize),
    },
  }
}

/** Failed attempts across the caller's invoices, newest first. */
export async function listInvoiceErrors(user: AuthUser, { page, pageSize, skip }: PageParams): Promise<InvoiceErrorList> {
  const where = errorLogWhere(user)
  const [rows, total] = await Promise.all([
    db.invoiceAttempt.findMany({
      where,
      select: {
        ...ATTEMPT_SELECT,
        invoice: {
          select: {
            id: true,
            documentNumber: true,
            customerName: true,
            booking: { select: { id: true, confirmationCode: true } },
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: pageSize,
    }),
    db.invoiceAttempt.count({ where }),
  ])

  return {
    errors: rows.map(({ invoice, createdAt, ...attempt }) => ({
      ...attempt,
      createdAt: createdAt.toISOString(),
      invoiceId: invoice.id,
      documentNumber: invoice.documentNumber,
      customerName: invoice.customerName,
      bookingId: invoice.booking.id,
      bookingCode: invoice.booking.confirmationCode,
    })),
    total,
    page,
    pageSize,
    totalPages: pageCount(total, pageSize),
  }
}
