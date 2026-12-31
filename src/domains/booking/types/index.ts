import {
  BookingStatus,
  PaymentStatus,
  BookingSource,
  CancellationPolicy,
  RoomType,
} from '@/generated/prisma/client'
import type { Locale } from '@/i18n/config'
import type { FiscalData } from '@/domains/invoicing/validations/fiscalSchema'

// ─── GuestBooking ─────────────────────────────────────────────────────────────

export type GuestBooking = {
  id: string
  confirmationCode: string
  guestName: string
  guestEmail: string
  guestCount: number
  adults: number | null
  children: number
  checkIn: Date
  checkOut: Date
  nights: number
  pricePerNight: number
  cleaningFee: number
  securityDeposit: number
  totalPrice: number
  discountAmount: number | null
  currency: string
  status: BookingStatus
  paymentStatus: PaymentStatus
  source: BookingSource
  guestMessage: string | null
  property: {
    title: string
    address: string
    city: string
    country: string
    checkInTime: string
    checkOutTime: string
    cancellationPolicy: CancellationPolicy
    images: Array<{ url: string; publicId: string; alt: string | null }>
  }
  room: { name: string; type: RoomType } | null
}

/** The property's current access data, only ever loaded for a released booking. */
export type GuestAccessDetails = {
  accessCode: string | null
  wifiName: string | null
  wifiPassword: string | null
  floor: string | null
  accessInstructions: string | null
  contactPhone: string | null
}

// ─── Reservation input types ──────────────────────────────────────────────────

export interface CreateReservationInput {
  propertyId: string
  roomId?: string
  checkIn: Date
  checkOut: Date
  guestName: string
  guestEmail: string
  guestPhone?: string
  guestCount: number
  adults?: number
  children?: number
  guestMessage?: string
  guestCountry?: string
  /** Language the guest booked in; used for every guest email */
  guestLocale?: Locale
  acceptedTerms?: boolean
  acceptedPrivacy?: boolean
  acceptedMarketing?: boolean
  sessionId?: string
  /** Already parsed by `fiscalDataSchema`; absent when the guest asked for no NIF on the invoice */
  fiscal?: FiscalData
}

export interface CreateManualBookingInput {
  propertyId:      string
  roomId?:         string
  guestName:       string
  guestEmail:      string
  guestPhone?:     string
  guestCountry?:   string
  guestCount:      number
  adults?:         number
  children?:       number
  checkIn:         Date
  checkOut:        Date
  pricePerNight:   number
  cleaningFee:     number
  securityDeposit: number
  paymentStatus:   'PAID' | 'UNPAID'
  guestMessage?:   string
  ownerNotes?:     string
}
