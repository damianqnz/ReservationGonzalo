import { z } from 'zod'
import { BookingStatus, PaymentStatus } from '@/generated/prisma/client'
import { guestBreakdownIssue } from '@/domains/booking/lib/guestBreakdown'
import { MAX_STAY_NIGHTS } from '@/domains/pricing/validations/pricingSchema'
import { fiscalDataSchema } from '@/domains/invoicing/validations/fiscalSchema'

/** guestCount must stay the total (adults + children) with at least one adult; legacy payloads without a breakdown pass. */
function refineGuestBreakdown(
  data: { guestCount: number; adults?: number; children?: number },
  ctx: z.RefinementCtx,
) {
  const issue = guestBreakdownIssue(data)
  if (issue) {
    ctx.addIssue({
      code: 'custom',
      path: [issue.field],
      message: issue.message,
    })
  }
}

/** A real calendar day, plain or with a time: `new Date` alone would turn 30 February into 2 March. */
export const calendarDay = (message: string) =>
  z.union([z.iso.date(), z.iso.datetime({ offset: true })], { error: message })

function refineStayLength(data: { checkIn: string; checkOut: string }, ctx: z.RefinementCtx) {
  const nights = (Date.parse(data.checkOut) - Date.parse(data.checkIn)) / (1000 * 60 * 60 * 24)
  if (nights > MAX_STAY_NIGHTS) {
    ctx.addIssue({
      code: 'custom',
      path: ['checkOut'],
      message: `Stay cannot be longer than ${MAX_STAY_NIGHTS} nights`,
    })
  }
}

// ─── Availability ─────────────────────────────────────────────────────────────

export const availabilityRangeSchema = z.object({
  propertyId: z.string().optional(),
  roomId: z.string().optional(),
  startDate: calendarDay('Invalid start date').pipe(z.coerce.date()),
  endDate: calendarDay('Invalid end date').pipe(z.coerce.date()),
  guests: z.coerce.number().int().min(1).optional(),
})

export const unavailableDatesSchema = z.object({
  propertyId: z.string().optional(),
  roomId: z.string().optional(),
})

// ─── Reservations ─────────────────────────────────────────────────────────────

export const createReservationSchema = z.object({
  propertyId: z.string().min(1, 'Property ID is required'),
  roomId: z.string().optional(),
  checkIn: calendarDay('Invalid check-in date'),
  checkOut: calendarDay('Invalid check-out date'),
  guestName: z.string().min(2, 'Guest name is required'),
  guestEmail: z.string().email('Invalid guest email'),
  guestPhone: z.string().optional(),
  guestCount: z.number().int().min(1, 'At least 1 guest required'),
  adults: z.number().int().min(1, 'At least 1 adult required').optional(),
  children: z.number().int().min(0, 'Children cannot be negative').optional(),
  guestMessage: z.string().max(500, 'Message is too long').optional(),
  guestCountry: z.string().min(2).max(2),
  acceptedTerms: z.boolean().refine((v) => v === true, { message: 'Terms must be accepted' }),
  acceptedPrivacy: z.boolean().refine((v) => v === true, { message: 'Privacy policy must be accepted' }),
  acceptedMarketing: z.boolean().default(false),
  fiscal: fiscalDataSchema.optional(),
}).superRefine(refineGuestBreakdown).superRefine(refineStayLength)

export const listReservationsQuerySchema = z.object({
  propertyId: z.string().optional(),
  guestEmail: z.string().optional(),
  status: z.nativeEnum(BookingStatus).optional(),
})

export const updateReservationSchema = z
  .object({
    status:        z.nativeEnum(BookingStatus).optional(),
    ownerNotes:    z.string().max(1000).optional(),
    paymentStatus: z.nativeEnum(PaymentStatus).optional(),
    action:        z.enum(['checkin', 'checkout']).optional(),
  })
  .refine(
    (d) =>
      d.status !== undefined ||
      d.ownerNotes !== undefined ||
      d.paymentStatus !== undefined ||
      d.action !== undefined,
    { message: 'At least one field (status, ownerNotes, paymentStatus, action) must be provided.' },
  )

export const createManualBookingSchema = z
  .object({
    propertyId:      z.string().min(1),
    roomId:          z.string().optional(),
    guestName:       z.string().min(2).max(200),
    guestEmail:      z.string().email(),
    guestPhone:      z.string().max(30).optional(),
    guestCountry:    z.string().max(2).optional(),
    guestCount:      z.number().int().min(1),
    adults:          z.number().int().min(1).optional(),
    children:        z.number().int().min(0).optional(),
    checkIn:         calendarDay('Invalid date'),
    checkOut:        calendarDay('Invalid date'),
    pricePerNight:   z.number().min(0),
    cleaningFee:     z.number().min(0).default(0),
    securityDeposit: z.number().min(0).default(0),
    paymentStatus:   z.enum(['PAID', 'UNPAID']),
    guestMessage:    z.string().max(1000).optional(),
    ownerNotes:      z.string().max(1000).optional(),
  })
  .superRefine(refineGuestBreakdown)
  .superRefine(refineStayLength)

// ─── Checkout ─────────────────────────────────────────────────────────────────

export const createCheckoutSchema = z.object({
  bookingId: z.string().cuid({ message: 'Invalid booking ID' }),
  successUrl: z.string().url({ message: 'successUrl must be a valid URL' }),
  cancelUrl: z.string().url({ message: 'cancelUrl must be a valid URL' }),
  /** The guest accepted the terms; required by the server to confirm a free (100% coupon) booking. */
  termsAccepted: z.boolean().optional(),
})

// ─── Guest portal ─────────────────────────────────────────────────────────────

export const guestLookupSchema = z
  .object({
    email: z.string().email().optional(),
    code: z.string().min(1).max(32).optional(),
  })
  .refine((d) => d.email || d.code, {
    message: 'email or code is required',
  })

export const guestBookingByIdSchema = z.object({
  code: z.string().min(1).max(32),
})

export const guestBookingPdfSchema = z.object({
  code: z.string().min(1).max(32),
})
