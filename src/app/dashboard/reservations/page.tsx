import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { BookingStatus, PropertyStatus, RoomStatus } from '@/generated/prisma/client'
import { Suspense } from 'react'
import SearchFilters from '@/domains/booking/components/SearchFilters'
import ReservationsTable from '@/domains/booking/components/ReservationsTable'
import AddBookingButton from '@/domains/booking/components/AddBookingButton'
import { getTranslations } from 'next-intl/server'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { summariseAccess, type AccessSummary } from '@/domains/booking/lib/accessStatus'
import { stayDay } from '@/domains/booking/lib/accessRelease'
import { missingAccessData } from '@/domains/property/lib/accessData'

const PAGE_SIZE = 20

// ─── Types ────────────────────────────────────────────────────────────────────

export interface BookingRow {
  id:               string
  confirmationCode: string
  guestName:        string
  guestEmail:       string
  guestPhone:       string | null
  guestCountry:     string | null
  guestCount:       number
  adults:           number | null
  children:         number
  checkIn:          string
  checkOut:         string
  nights:           number
  status:           string
  source:           string
  totalPrice:       number
  discountAmount:   number | null
  paymentStatus:    string
  guestMessage:     string | null
  couponCode:       string | null
  checkedInAt:      string | null
  checkedOutAt:     string | null
  access:           AccessSummary
  property: {
    id:                 string
    title:              string
    type:               string
    accessCode:         string | null
    wifiName:           string | null
    wifiPassword:       string | null
    floor:              string | null
    accessInstructions: string | null
    contactPhone:       string | null
  }
  room: {
    id:   string
    name: string
    type: string
  } | null
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{
    status?:     string
    page?:       string
    search?:     string
    propertyId?: string
    dateRange?:  string
  }>
}

export default async function ReservationsPage({ searchParams }: PageProps) {
  const t = await getTranslations('Dashboard.reservations')
  const tBanner = await getTranslations('Dashboard.booking.banner')
  const session = await auth()
  if (!session?.user) redirect('/login')

  const isAdmin = session.user.role === 'ADMIN'
  const ownerId = session.user.id

  const params       = await searchParams
  const statusFilter = params.status as BookingStatus | undefined
  const search       = params.search?.trim() ?? ''
  const propertyId   = params.propertyId ?? ''
  const dateRange    = params.dateRange ?? ''
  const { page, skip } = parsePagination(
    { page: params.page },
    { defaultSize: PAGE_SIZE, maxSize: PAGE_SIZE },
  )

  // ── Date range filter ─────────────────────────────────────────────────────
  const now = new Date()
  let dateFilter: { checkIn?: { gte?: Date; lte?: Date } } = {}
  if (dateRange === 'week') {
    const weekStart = new Date(now)
    weekStart.setHours(0, 0, 0, 0)
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekStart.getDate() + 6)
    weekEnd.setHours(23, 59, 59, 999)
    dateFilter = { checkIn: { gte: weekStart, lte: weekEnd } }
  } else if (dateRange === 'month') {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const monthEnd   = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)
    dateFilter = { checkIn: { gte: monthStart, lte: monthEnd } }
  }

  // ── Owner filter ──────────────────────────────────────────────────────────
  const ownerFilter = isAdmin ? {} : { property: { ownerId } }

  // ── Build where clause ────────────────────────────────────────────────────
  const where = {
    ...ownerFilter,
    ...(statusFilter && Object.values(BookingStatus).includes(statusFilter)
      ? { status: statusFilter }
      : {}),
    ...(propertyId ? { propertyId } : {}),
    ...dateFilter,
    ...(search
      ? {
          OR: [
            { guestName:        { contains: search, mode: 'insensitive' as const } },
            { guestEmail:       { contains: search, mode: 'insensitive' as const } },
            { confirmationCode: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  }

  const [rawBookings, total, properties, modalProperties, upcomingProperties] = await Promise.all([
    db.booking.findMany({
      where,
      select: {
        id:               true,
        confirmationCode: true,
        guestName:        true,
        guestEmail:       true,
        guestPhone:       true,
        guestCountry:     true,
        guestCount:       true,
        adults:           true,
        children:         true,
        checkIn:          true,
        checkOut:         true,
        nights:           true,
        status:           true,
        source:           true,
        totalPrice:       true,
        discountAmount:   true,
        paymentStatus:    true,
        guestMessage:     true,
        checkedInAt:      true,
        checkedOutAt:     true,
        couponUsage: {
          select: { coupon: { select: { code: true } } },
        },
        property: {
          select: {
            id:                 true,
            title:              true,
            type:               true,
            accessCode:         true,
            wifiName:           true,
            wifiPassword:       true,
            floor:              true,
            accessInstructions: true,
            contactPhone:       true,
            checkInTime:           true,
            checkOutTime:          true,
            accessAutoSend:        true,
            accessSendHoursBefore: true,
          },
        },
        messages: {
          where: {
            kind: { in: ['ACCESS_DETAILS', 'CHECK_IN_REMINDER', 'REVIEW_INVITATION', 'BOOKING_CONFIRMATION'] },
          },
          select: { kind: true, trigger: true, status: true, failureReason: true, sentAt: true, updatedAt: true },
        },
        room: {
          select: {
            id:   true,
            name: true,
            type: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: PAGE_SIZE,
    }),
    db.booking.count({ where }),
    db.property.findMany({
      where:   isAdmin ? {} : { ownerId },
      select:  { id: true, title: true },
      orderBy: { title: 'asc' },
    }),
    db.property.findMany({
      where: {
        ...(isAdmin ? {} : { ownerId }),
        status: PropertyStatus.ACTIVE,
      },
      select: {
        id:              true,
        title:           true,
        hasRooms:        true,
        pricePerNight:   true,
        cleaningFee:     true,
        securityDeposit: true,
        rooms: {
          where:   { status: RoomStatus.ACTIVE },
          select:  { id: true, name: true, type: true, pricePerNight: true },
          orderBy: { order: 'asc' },
        },
      },
      orderBy: { title: 'asc' },
    }),
    // Properties with a stay from today on, to point out the ones that cannot send access details
    db.property.findMany({
      where: {
        ...(isAdmin ? {} : { ownerId }),
        bookings: {
          some: {
            status:   { in: [BookingStatus.CONFIRMED, BookingStatus.PENDING] },
            checkOut: { gte: stayDay(now) },
          },
        },
      },
      select: {
        id:                 true,
        title:              true,
        accessCode:         true,
        wifiName:           true,
        wifiPassword:       true,
        accessInstructions: true,
      },
      orderBy: { title: 'asc' },
    }),
  ])
  const withoutAccess = upcomingProperties.filter((property) => missingAccessData(property).length > 0)

  // Serialize Dates → ISO strings for client component
  const bookings: BookingRow[] = rawBookings.map(({ messages, ...b }) => ({
    ...b,
    access:        summariseAccess({ ...b, messages }, now),
    status:        b.status        as string,
    source:        b.source        as string,
    paymentStatus: b.paymentStatus as string,
    checkIn:       b.checkIn.toISOString(),
    checkOut:      b.checkOut.toISOString(),
    checkedInAt:   b.checkedInAt  ? b.checkedInAt.toISOString()  : null,
    checkedOutAt:  b.checkedOutAt ? b.checkedOutAt.toISOString() : null,
    couponCode:    b.couponUsage?.coupon.code ?? null,
    property: {
      id:                 b.property.id,
      title:              b.property.title,
      type:               b.property.type as string,
      accessCode:         b.property.accessCode,
      wifiName:           b.property.wifiName,
      wifiPassword:       b.property.wifiPassword,
      floor:              b.property.floor,
      accessInstructions: b.property.accessInstructions,
      contactPhone:       b.property.contactPhone,
    },
    room: b.room ? { ...b.room, type: b.room.type as string } : null,
  }))

  const totalPages = Math.ceil(total / PAGE_SIZE)

  // Serialize for client component (rooms type cast to string)
  const propertiesForModal = modalProperties.map((p) => ({
    ...p,
    rooms: p.rooms.map((r) => ({ ...r, type: r.type as string })),
  }))

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-8">
      <div className="flex justify-between items-end">
        <div>
          <h2 className="text-3xl font-extrabold text-text-main tracking-tight">{t('title')}</h2>
          <p className="text-text-muted mt-1">
            {t('count', { count: total })}
          </p>
        </div>
        <AddBookingButton properties={propertiesForModal} />
      </div>

      {withoutAccess.length > 0 && (
        <section className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
          <h3 className="flex items-center gap-2 text-sm font-medium text-text-main">
            <AlertTriangle size={16} aria-hidden className="shrink-0 text-amber-300" />
            {tBanner('title')}
          </h3>
          <p className="mt-1 text-sm text-text-muted">{tBanner('body')}</p>
          <ul className="mt-2 flex flex-wrap gap-x-4">
            {withoutAccess.map((property) => (
              <li key={property.id}>
                <Link
                  href={`/dashboard/properties/${property.id}/access`}
                  className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
                >
                  {property.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="bg-surface rounded-lg shadow-sm border border-line overflow-hidden">
        <Suspense fallback={null}>
          {/* key: re-mount when the topbar search changes ?search= while on this page */}
          <SearchFilters
            key={search}
            currentStatus={statusFilter ?? ''}
            currentSearch={search}
            currentPropertyId={propertyId}
            currentDateRange={dateRange}
            properties={properties}
          />
        </Suspense>

        <ReservationsTable
          bookings={bookings}
          total={total}
          page={page}
          totalPages={totalPages}
          statusFilter={statusFilter ?? ''}
          search={search}
          propertyId={propertyId}
          dateRange={dateRange}
        />
      </div>
    </div>
  )
}
