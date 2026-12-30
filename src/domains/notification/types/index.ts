import { NotificationType } from '@/generated/prisma/client'
import type { SendFailureReason } from '@/domains/notification/lib/sendFailure'

// ─── notificationService types ────────────────────────────────────────────────

export interface CreateNotificationInput {
  type: NotificationType
  title: string
  message: string
  data?: Record<string, unknown>
  /**
   * Property whose owner receives the notification. When omitted the owner is
   * resolved from `data.bookingId`.
   */
  propertyId?: string
}

// ─── emailService types ───────────────────────────────────────────────────────

export type BookingWithProperty = {
  id: string
  confirmationCode: string
  guestName: string
  guestEmail: string
  guestPhone?: string | null
  /** Language chosen at booking (pt/es/en); absent on bookings made before it was stored */
  guestLocale?: string | null
  /** Total guests (adults + children); legacy bookings may not carry a breakdown. */
  guestCount?: number
  adults?: number | null
  children?: number | null
  checkIn: Date
  checkOut: Date
  nights: number
  pricePerNight: number
  cleaningFee: number
  securityDeposit: number
  totalPrice: number
  /** Coupon discount; the amount the guest pays is totalPrice − discountAmount (S4). */
  discountAmount?: number | null
  currency: string
  property: {
    title: string
    address: string
    city: string
    country: string
    checkInTime: string
    checkOutTime: string
  } | null
}

/** `skipped` is set when the recipient opted out of this email via notificationPrefs. */
export type EmailResult = { success: boolean; error?: string; skipped?: boolean; reason?: SendFailureReason }
