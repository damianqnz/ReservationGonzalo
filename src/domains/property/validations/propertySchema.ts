import { z } from 'zod'
import { ACCESS_HOURS_MAX, ACCESS_HOURS_MIN } from '@/domains/property/lib/accessData'
import { calendarDay } from '@/domains/booking/validations/bookingSchema'
import { PropertyStatus, PropertyType, ImageCategory, RoomType, RoomStatus } from '@/generated/prisma/client'
import { MAX_STAY_NIGHTS } from '@/domains/pricing/validations/pricingSchema'

// ─── Property CRUD ────────────────────────────────────────────────────────────

// Public listing profiles: https only, on the platform's own domain or a subdomain.
const AIRBNB_HOST = /^(?:[a-z0-9-]+\.)*airbnb\.(?:[a-z]{2,}|co\.[a-z]{2,})$/
const BOOKING_HOST = /^(?:[a-z0-9-]+\.)*booking\.com$/

/** Optional listing URL. Empty / whitespace clears it to null; absent stays undefined. */
function listingUrlSchema(host: RegExp, message: string) {
  return z
    .string()
    .trim()
    .max(500)
    .nullish()
    .superRefine((value, ctx) => {
      if (!value) return
      let url: URL
      try {
        url = new URL(value)
      } catch {
        ctx.addIssue({ code: 'custom', message })
        return
      }
      if (url.protocol !== 'https:' || !host.test(url.hostname.toLowerCase())) {
        ctx.addIssue({ code: 'custom', message })
      }
    })
    .transform((value) => (value === undefined ? undefined : value ? value : null))
}

const STAY_LIMITS_MESSAGE = 'Minimum nights cannot exceed maximum nights.'
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM.')

export const createPropertySchema = z.object({
  title: z.string().min(3).max(200),
  slug: z.string().min(3).max(200).regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
  description: z.string().min(10).max(5000),
  type: z.nativeEnum(PropertyType).optional(),
  status: z.nativeEnum(PropertyStatus).optional(),
  address: z.string().min(5).max(300),
  city: z.string().min(2).max(100),
  country: z.string().length(2).optional(),
  zipCode: z.string().max(20).optional(),
  maxGuests: z.number().int().min(1).max(50),
  bedrooms: z.number().int().min(0).max(50),
  bathrooms: z.number().int().min(0).max(50),
  beds: z.number().int().min(1).max(50),
  area: z.number().positive().optional(),
  pricePerNight: z.number().positive(),
  cleaningFee: z.number().min(0).optional(),
  securityDeposit: z.number().min(0).optional(),
  checkInTime: z.string().optional(),
  checkOutTime: z.string().optional(),
  minNights: z.number().int().min(1).optional(),
  maxNights: z.number().int().min(1).optional(),
  cancellationPolicy: z.enum(['FLEXIBLE', 'MODERATE', 'STRICT']).optional(),
  hasRooms:     z.boolean().optional(),
  bedsConfig:   z.string().optional(),
  bathroomType: z.string().optional(),
  services:     z.string().optional(),
  latitude:     z.number().optional(),
  longitude:    z.number().optional(),
  arrivalType: z.enum(['autonomous', 'guided']).optional(),
  floors: z.number().int().min(1).max(20).optional(),
  hasElevator: z.boolean().optional(),
  towelsIncluded: z.boolean().optional(),
  petsAllowed: z.boolean().optional(),
  childrenAllowed: z.boolean().optional(),
  smokingAllowed: z.boolean().optional(),
  spaceDescription: z.string().max(5000).optional(),
  accessInfo: z.string().max(5000).optional(),
  interactionInfo: z.string().max(5000).optional(),
  additionalInfo: z.string().max(5000).optional(),
  parkingInfo: z.string().max(2000).optional(),
  extraServices: z.string().max(2000).optional(),
  houseRules: z.string().max(5000).optional(),
  cancellationDays: z.number().int().min(0).optional(),
  licenseNumber: z.string().max(100).optional(),
  hostDescription: z.string().max(5000).optional(),
})
  .refine((d) => (d.minNights ?? 1) <= (d.maxNights ?? 365), {
    message: STAY_LIMITS_MESSAGE,
    path: ['minNights'],
  })

export const updatePropertySchema = z
  .object({
    title: z.string().min(3).max(200).optional(),
    description: z.string().min(10).max(5000).optional(),
    type: z.nativeEnum(PropertyType).optional(),
    status: z.nativeEnum(PropertyStatus).optional(),
    address: z.string().min(5).max(300).optional(),
    city: z.string().min(2).max(100).optional(),
    zipCode: z.string().max(20).nullish(),
    maxGuests: z.number().int().min(1).max(50).optional(),
    bedrooms: z.number().int().min(0).max(50).optional(),
    bathrooms: z.number().int().min(0).max(50).optional(),
    beds: z.number().int().min(1).max(50).optional(),
    area: z.number().positive().optional(),
    pricePerNight: z.number().positive().optional(),
    cleaningFee: z.number().min(0).optional(),
    securityDeposit: z.number().min(0).optional(),
    checkInTime: timeSchema.optional(),
    checkOutTime: timeSchema.optional(),
    cancellationPolicy: z.enum(['FLEXIBLE', 'MODERATE', 'STRICT']).optional(),
    minNights: z.number().int().min(1).optional(),
    maxNights: z.number().int().min(1).optional(),
    latitude:     z.number().nullish(),
    longitude:    z.number().nullish(),
    bedsConfig:   z.string().optional(),
    bathroomType: z.string().optional(),
    services:     z.string().optional(),
    accessCode:          z.string().max(100).nullish(),
    wifiName:            z.string().max(100).nullish(),
    wifiPassword:        z.string().max(100).nullish(),
    floor:               z.string().max(50).nullish(),
    accessInstructions:  z.string().max(2000).nullish(),
    contactPhone:        z.string().max(30).nullish(),
    accessAutoSend:        z.boolean().optional(),
    accessSendHoursBefore: z.number().int().min(ACCESS_HOURS_MIN).max(ACCESS_HOURS_MAX).optional(),
    arrivalType: z.enum(['autonomous', 'guided']).nullish(),
    floors: z.number().int().min(1).max(20).nullish(),
    hasElevator: z.boolean().optional(),
    towelsIncluded: z.boolean().optional(),
    petsAllowed: z.boolean().optional(),
    childrenAllowed: z.boolean().optional(),
    smokingAllowed: z.boolean().optional(),
    spaceDescription: z.string().max(5000).nullish(),
    accessInfo: z.string().max(5000).nullish(),
    interactionInfo: z.string().max(5000).nullish(),
    additionalInfo: z.string().max(5000).nullish(),
    parkingInfo: z.string().max(2000).nullish(),
    extraServices: z.string().max(2000).nullish(),
    houseRules: z.string().max(5000).nullish(),
    cancellationDays: z.number().int().min(0).optional(),
    licenseNumber: z.string().max(100).nullish(),
    hostDescription: z.string().max(5000).nullish(),
    airbnbUrl: listingUrlSchema(
      AIRBNB_HOST,
      'airbnbUrl must be an https:// link on an airbnb.* domain.'
    ),
    bookingUrl: listingUrlSchema(
      BOOKING_HOST,
      'bookingUrl must be an https:// link on booking.com or one of its subdomains.'
    ),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'At least one field must be provided.' })
  .refine((d) => d.minNights === undefined || d.maxNights === undefined || d.minNights <= d.maxNights, {
    message: STAY_LIMITS_MESSAGE,
    path: ['minNights'],
  })

// ─── Property search ──────────────────────────────────────────────────────────

const MAX_SEARCH_GUESTS = 50

export const searchPropertySchema = z
  .object({
    checkIn: calendarDay('Invalid check-in date').pipe(z.coerce.date()).optional(),
    checkOut: calendarDay('Invalid check-out date').pipe(z.coerce.date()).optional(),
    guests: z.coerce.number().int().min(1).max(MAX_SEARCH_GUESTS).optional(),
    adults: z.coerce.number().int().min(1).max(MAX_SEARCH_GUESTS).optional(),
    children: z.coerce.number().int().min(0).max(MAX_SEARCH_GUESTS).optional(),
  })
  .superRefine((data, ctx) => {
    const { checkIn, checkOut } = data
    if (checkIn && checkOut && (checkOut.getTime() - checkIn.getTime()) / 86_400_000 > MAX_STAY_NIGHTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['checkOut'],
        message: `Stay cannot be longer than ${MAX_STAY_NIGHTS} nights`,
      })
    }
    const children = data.children ?? 0
    if (data.adults === undefined) {
      if (children > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['adults'],
          message: 'adults is required when children is provided',
        })
      }
      return
    }
    const total = data.adults + children
    if (total > MAX_SEARCH_GUESTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['children'],
        message: `Total guests cannot exceed ${MAX_SEARCH_GUESTS}`,
      })
    }
    if (data.guests !== undefined && data.guests !== total) {
      ctx.addIssue({
        code: 'custom',
        path: ['guests'],
        message: 'guests must equal adults + children',
      })
    }
  })

// ─── Property images ──────────────────────────────────────────────────────────

export const createPropertyImageSchema = z.object({
  publicId: z.string().min(1),
  alt: z.string().max(200).optional(),
  order: z.number().int().min(0).optional(),
  isCover: z.boolean().optional(),
  category: z.nativeEnum(ImageCategory).optional(),
})

export const updatePropertyImageSchema = z.object({
  order:    z.number().int().min(0).optional(),
  isCover:  z.boolean().optional(),
  alt:      z.string().max(200).optional(),
  category: z.nativeEnum(ImageCategory).optional(),
})

// ─── Room within property ─────────────────────────────────────────────────────

export const createRoomInPropertySchema = z.object({
  name:          z.string().min(1).max(200),
  description:   z.string().max(2000).optional(),
  type:          z.nativeEnum(RoomType).optional(),
  status:        z.nativeEnum(RoomStatus).optional(),
  maxGuests:     z.number().int().min(1).max(20),
  bedrooms:      z.number().int().min(0).max(20),
  bathrooms:     z.number().int().min(0).max(20),
  bathroomType:  z.string().optional(),
  beds:          z.number().int().min(1).max(20),
  bedsList:      z.string().optional(),
  services:      z.string().optional(),
  pricePerNight: z.number().positive(),
  order:         z.number().int().min(0).optional(),
})
