import * as React from 'react'
import { createHash } from 'node:crypto'
import { Resend } from 'resend'
import { createTranslator } from 'next-intl'
import { cookies } from 'next/headers'
import { DEFAULT_LOCALE, LOCALE_COOKIE, normalizeLocale, resolveLocale, type Locale } from '@/i18n/config'
import { guestAccessUrl, type GuestLinkBooking } from '@/domains/booking/services/guestLink'
import { NotificationType } from '@/generated/prisma/client'
import {
  findBookingOwnerEmail,
  shouldEmailBookingOwner,
} from '@/domains/notification/services/notificationService'
import { sendFailureReason } from '@/domains/notification/lib/sendFailure'
import { getFinalPrice, getNightsTotal } from '@/domains/pricing/services/finalPrice'
import { createReviewInviteToken } from '@/domains/review/services/guestReviewService'
import { logError } from '@/shared/lib/logger'
import {
  CheckInInstructionsEmail,
  type CheckInInstructionsData,
} from '@/domains/notification/emails/CheckInInstructionsEmail'
import {
  Html,
  Head,
  Body,
  Container,
  Section,
  Text,
  Button,
  Hr,
  Heading,
} from 'react-email'

// ─── Resend singleton ─────────────────────────────────────────────────────────

function getResend(): Resend {
  if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set')
  return new Resend(process.env.RESEND_API_KEY)
}

function getFrom(): string {
  if (!process.env.RESEND_FROM_EMAIL) throw new Error('RESEND_FROM_EMAIL is not set')
  return process.env.RESEND_FROM_EMAIL
}

/** A send that does not answer in this time counts as failed; its idempotency key makes a retry safe. */
export const EMAIL_TIMEOUT_MS = 10_000

/** The cheap half of a configuration fault, known before anything is built or sent. */
export const isEmailConfigured = () => !!(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL)

interface Delivery {
  to: string
  subject: string
  react: React.ReactElement
  attachments?: { filename: string; content: Buffer; contentType: string }[]
}

/**
 * `hashContent: false` keeps the key as given, for a message that must go out once whatever its text:
 * Resend then refuses a changed payload, which is read as already accepted.
 */
async function deliver(
  scope: string,
  message: Delivery,
  idempotencyKey?: string,
  { hashContent = true } = {},
): Promise<EmailResult> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    if (!isEmailConfigured()) {
      const error = new Error(`${process.env.RESEND_API_KEY ? 'RESEND_FROM_EMAIL' : 'RESEND_API_KEY'} is not set`)
      logError(`emailService ${scope}`, error)
      return { success: false, error: error.message, reason: 'NOT_CONFIGURED' }
    }
    const payload = { from: getFrom(), ...message }
    let request
    if (idempotencyKey && hashContent) {
      // Changed content (new codes) must be a new key, or Resend would refuse or swallow it
      const props = message.react.props as { data?: unknown; booking?: unknown }
      const content = createHash('sha256')
        .update(JSON.stringify([message.to, message.subject, props.data ?? props.booking]))
        .digest('hex')
        .slice(0, 32)
      request = getResend().emails.send(payload, { idempotencyKey: `${idempotencyKey}/${content}` })
    } else if (idempotencyKey) {
      request = getResend().emails.send(payload, { idempotencyKey })
    } else {
      request = getResend().emails.send(payload)
    }
    const response = await Promise.race([
      request,
      new Promise<'timeout'>((resolve) => {
        timer = setTimeout(resolve, EMAIL_TIMEOUT_MS, 'timeout')
      }),
    ])
    if (response === 'timeout') {
      logError(`emailService ${scope}`, new Error('Resend did not answer in time'))
      return { success: false, error: 'Timed out', reason: 'TIMEOUT' }
    }
    const { error } = response
    if (!error) return { success: true }
    // The key was already used for this very message: an earlier attempt was accepted
    if (error.name === 'invalid_idempotent_request') return { success: true }
    logError(`emailService ${scope}`, error)
    return { success: false, error: error.message, reason: sendFailureReason(error) }
  } catch (err) {
    logError(`emailService ${scope}`, err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error', reason: 'UNKNOWN' }
  } finally {
    clearTimeout(timer)
  }
}

/** A failure while building an email (translations, tokens) is reported like a failed send. */
function failed(scope: string, err: unknown): EmailResult {
  logError(`emailService ${scope}`, err)
  return { success: false, error: err instanceof Error ? err.message : 'Unknown error', reason: 'UNKNOWN' }
}

async function ownerRecipient(bookingId: string): Promise<string | null> {
  const to = await findBookingOwnerEmail(bookingId)
  if (!to) logError('emailService', new Error('The property owner has no email and OWNER_EMAIL is not set'))
  return to
}

const NO_OWNER_EMAIL: EmailResult = { success: false, error: 'No owner email', reason: 'NOT_CONFIGURED' }

import type { BookingWithProperty, EmailResult } from '@/domains/notification/types'

export type { BookingWithProperty, EmailResult }

/** Prisma select shape that satisfies BookingWithProperty */
export const EMAIL_BOOKING_SELECT = {
  id: true,
  confirmationCode: true,
  guestName: true,
  guestEmail: true,
  guestPhone: true,
  guestLocale: true,
  guestCount: true,
  adults: true,
  children: true,
  checkIn: true,
  checkOut: true,
  nights: true,
  pricePerNight: true,
  cleaningFee: true,
  securityDeposit: true,
  totalPrice: true,
  discountAmount: true,
  currency: true,
  property: {
    select: {
      title: true,
      address: true,
      city: true,
      country: true,
      checkInTime: true,
      checkOutTime: true,
    },
  },
} as const

// ─── Translations ─────────────────────────────────────────────────────────────

const EMAIL_MESSAGES = {
  pt: () => import('../../../../messages/pt.json'),
  en: () => import('../../../../messages/en.json'),
  es: () => import('../../../../messages/es.json'),
} as const

type EmailMessages = typeof import('../../../../messages/pt.json')

export type EmailTranslator = ReturnType<typeof createTranslator<EmailMessages, 'Emails'>>

/**
 * Resolves the locale used for email copy: an explicit override wins, otherwise the
 * `rg-locale` cookie from the request context when there is one, falling back to pt.
 */
export async function resolveEmailLocale(locale?: Locale): Promise<Locale> {
  if (locale) return resolveLocale(locale)
  try {
    const store = await cookies()
    return resolveLocale(store.get(LOCALE_COOKIE)?.value)
  } catch {
    return DEFAULT_LOCALE
  }
}

/** Builds a next-intl translator for the `Emails` namespace plus its resolved locale. */
export async function getEmailsTranslator(
  locale?: Locale,
): Promise<{ locale: Locale; t: EmailTranslator }> {
  const resolved = await resolveEmailLocale(locale)
  const messages = (await EMAIL_MESSAGES[resolved]()).default
  return {
    locale: resolved,
    t: createTranslator({ locale: resolved, messages, namespace: 'Emails' }),
  }
}

/** Guest emails: explicit language, else the one chosen at booking, else the request's. */
function getGuestTranslator(booking: { guestLocale?: string | null }, locale?: Locale) {
  return getEmailsTranslator(locale ?? normalizeLocale(booking.guestLocale ?? undefined) ?? undefined)
}

// ─── Formatters ───────────────────────────────────────────────────────────────

export const INTL_LOCALES: Record<Locale, string> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
}

function fmtDate(date: Date, locale: Locale): string {
  return new Date(date).toLocaleDateString(INTL_LOCALES[locale], {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
}

function fmtCurrency(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(INTL_LOCALES[locale], { style: 'currency', currency: 'EUR' }).format(amount)
}

/** Guest summary for emails: adults/children breakdown, or the plain total for legacy bookings. */
function guestsSummary(booking: BookingWithProperty, t: EmailTranslator): string | null {
  if (booking.adults !== undefined && booking.adults !== null) {
    return t('common.guestsBreakdown', {
      adults: booking.adults,
      children: booking.children ?? 0,
    })
  }
  if (booking.guestCount !== undefined) {
    return t('common.guestsCount', { count: booking.guestCount })
  }
  return null
}

// ─── Shared styles ────────────────────────────────────────────────────────────

const styles = {
  body: { backgroundColor: '#f5f5f0', fontFamily: 'Arial, sans-serif' },
  container: {
    maxWidth: '560px',
    margin: '0 auto',
    backgroundColor: '#ffffff',
    borderRadius: '8px',
    overflow: 'hidden' as const,
  },
  header: {
    backgroundColor: '#131209',
    padding: '24px 32px',
  },
  headerText: {
    color: '#f3eadb',
    fontSize: '20px',
    fontWeight: 'bold',
    margin: 0,
  },
  body_section: { padding: '32px' },
  heading: { color: '#131209', fontSize: '22px', fontWeight: 'bold', marginBottom: '8px' },
  text: { color: '#444444', fontSize: '15px', lineHeight: '24px', margin: '0 0 12px' },
  textSmall: { color: '#666666', fontSize: '13px', lineHeight: '20px', margin: '0 0 8px' },
  codeBox: {
    backgroundColor: '#f5f5f0',
    border: '1px solid #e0e0e0',
    borderRadius: '8px',
    padding: '16px 24px',
    textAlign: 'center' as const,
    marginBottom: '24px',
  },
  codeText: {
    color: '#131209',
    fontSize: '28px',
    fontWeight: 'bold',
    letterSpacing: '4px',
    margin: 0,
  },
  label: { color: '#888888', fontSize: '11px', textTransform: 'uppercase' as const, letterSpacing: '1px', margin: '0 0 2px' },
  value: { color: '#131209', fontSize: '15px', fontWeight: 'bold', margin: '0 0 12px' },
  button: {
    backgroundColor: '#d0703a',
    borderRadius: '6px',
    color: '#131209',
    fontSize: '15px',
    fontWeight: 'bold',
    padding: '12px 24px',
    textDecoration: 'none',
    display: 'inline-block',
  },
  hr: { borderColor: '#eeeeee', margin: '24px 0' },
  footer: { padding: '16px 32px', backgroundColor: '#f5f5f0' },
  footerText: { color: '#999999', fontSize: '12px', textAlign: 'center' as const, margin: 0 },
}

// ─── Email templates ──────────────────────────────────────────────────────────

function EmailHeader() {
  return (
    <Section style={styles.header}>
      <Text style={styles.headerText}>ReservationGonzalo</Text>
    </Section>
  )
}

function EmailFooter({ note }: { note: string }) {
  return (
    <Section style={styles.footer}>
      <Text style={styles.footerText}>ReservationGonzalo — {note}</Text>
    </Section>
  )
}

// ── 1. Booking confirmation to guest ─────────────────────────────────────────

interface EmailTemplateProps {
  booking: BookingWithProperty
  t: EmailTranslator
  locale: Locale
}

function BookingConfirmationEmail({ booking, t, locale }: EmailTemplateProps) {
  const guests = guestsSummary(booking, t)
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Text style={{ fontSize: '36px', textAlign: 'center', margin: '0 0 8px' }}>✅</Text>
            <Heading style={{ ...styles.heading, textAlign: 'center' }}>
              {t('bookingConfirmation.heading')}
            </Heading>
            <Text style={{ ...styles.text, textAlign: 'center', marginBottom: '24px' }}>
              {t('bookingConfirmation.intro')}
            </Text>

            <div style={styles.codeBox}>
              <Text style={styles.label}>{t('labels.confirmationCode')}</Text>
              <Text style={styles.codeText}>{booking.confirmationCode}</Text>
            </div>

            <Text style={{ ...styles.text, color: '#666666', textAlign: 'center', marginBottom: '24px' }}>
              {t('bookingConfirmation.keepCode')}
            </Text>

            <Hr style={styles.hr} />

            {booking.property && (
              <>
                <Text style={styles.label}>{t('labels.property')}</Text>
                <Text style={styles.value}>{booking.property.title}</Text>
                <Text style={styles.label}>{t('labels.address')}</Text>
                <Text style={styles.value}>
                  {booking.property.address}, {booking.property.city}
                </Text>
              </>
            )}

            <Text style={styles.label}>{t('labels.checkIn')}</Text>
            <Text style={styles.value}>
              {fmtDate(booking.checkIn, locale)}
              {booking.property ? ` ${t('common.atTime', { time: booking.property.checkInTime })}` : ''}
            </Text>

            <Text style={styles.label}>{t('labels.checkOut')}</Text>
            <Text style={styles.value}>
              {fmtDate(booking.checkOut, locale)}
              {booking.property ? ` ${t('common.atTime', { time: booking.property.checkOutTime })}` : ''}
            </Text>

            <Text style={styles.label}>{t('labels.nights')}</Text>
            <Text style={styles.value}>{t('common.nightsCount', { count: booking.nights })}</Text>

            {guests && (
              <>
                <Text style={styles.label}>{t('labels.guests')}</Text>
                <Text style={styles.value}>{guests}</Text>
              </>
            )}

            <Hr style={styles.hr} />

            <Text style={{ ...styles.text, fontWeight: 'bold', marginBottom: '8px' }}>
              {t('bookingConfirmation.priceTitle')}
            </Text>
            <Text style={styles.textSmall}>
              {t('bookingConfirmation.priceNights', {
                price: fmtCurrency(booking.pricePerNight, locale),
                nights: booking.nights,
                total: fmtCurrency(getNightsTotal(booking), locale),
              })}
            </Text>
            {booking.cleaningFee > 0 && (
              <Text style={styles.textSmall}>
                {t('bookingConfirmation.cleaning', { amount: fmtCurrency(booking.cleaningFee, locale) })}
              </Text>
            )}
            {booking.securityDeposit > 0 && (
              <Text style={styles.textSmall}>
                {t('bookingConfirmation.securityDeposit', { amount: fmtCurrency(booking.securityDeposit, locale) })}
              </Text>
            )}
            {(booking.discountAmount ?? 0) > 0 && (
              <Text style={styles.textSmall}>
                {t('bookingConfirmation.discount', { amount: fmtCurrency(booking.discountAmount ?? 0, locale) })}
              </Text>
            )}
            <Text style={{ ...styles.textSmall, fontWeight: 'bold', borderTop: '1px solid #eee', paddingTop: '8px', marginTop: '4px' }}>
              {t('bookingConfirmation.total', { total: fmtCurrency(getFinalPrice(booking), locale) })}
            </Text>

            <Hr style={styles.hr} />

            <Section style={{ textAlign: 'center' }}>
              <Button href={guestAccessUrl(booking)} style={styles.button}>
                {t('bookingConfirmation.cta')}
              </Button>
            </Section>
          </Section>
          <EmailFooter note={t('common.footerDefault')} />
        </Container>
      </Body>
    </Html>
  )
}

// ── 2. New booking notification to owner ─────────────────────────────────────

function NewBookingNotificationEmail({ booking, t, locale }: EmailTemplateProps) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
  const guests = guestsSummary(booking, t)
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Heading style={styles.heading}>{t('newBooking.heading')}</Heading>
            <Text style={styles.text}>
              {t.rich('newBooking.intro', {
                code: booking.confirmationCode,
                strong: (chunks: React.ReactNode) => <strong>{chunks}</strong>,
              })}
            </Text>

            <Hr style={styles.hr} />

            <Text style={styles.label}>{t('labels.guest')}</Text>
            <Text style={styles.value}>{booking.guestName}</Text>
            <Text style={styles.label}>{t('labels.email')}</Text>
            <Text style={styles.value}>{booking.guestEmail}</Text>
            {booking.guestPhone && (
              <>
                <Text style={styles.label}>{t('labels.phone')}</Text>
                <Text style={styles.value}>{booking.guestPhone}</Text>
              </>
            )}

            <Hr style={styles.hr} />

            {booking.property && (
              <>
                <Text style={styles.label}>{t('labels.property')}</Text>
                <Text style={styles.value}>{booking.property.title}</Text>
              </>
            )}
            <Text style={styles.label}>{t('labels.checkIn')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkIn, locale)}</Text>
            <Text style={styles.label}>{t('labels.checkOut')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkOut, locale)}</Text>
            <Text style={styles.label}>{t('labels.nights')}</Text>
            <Text style={styles.value}>{booking.nights}</Text>
            {guests && (
              <>
                <Text style={styles.label}>{t('labels.guests')}</Text>
                <Text style={styles.value}>{guests}</Text>
              </>
            )}
            <Text style={styles.label}>{t('labels.total')}</Text>
            <Text style={styles.value}>{fmtCurrency(getFinalPrice(booking), locale)}</Text>

            <Hr style={styles.hr} />

            <Section style={{ textAlign: 'center' }}>
              <Button href={`${appUrl}/dashboard/reservations/${booking.id}`} style={styles.button}>
                {t('newBooking.cta')}
              </Button>
            </Section>
          </Section>
          <EmailFooter note={t('common.footerOwner')} />
        </Container>
      </Body>
    </Html>
  )
}

// ── 3. Check-in reminder to guest ────────────────────────────────────────────

function CheckInReminderGuestEmail({ booking, t, locale }: EmailTemplateProps) {
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Text style={{ fontSize: '36px', textAlign: 'center', margin: '0 0 8px' }}>🔑</Text>
            <Heading style={{ ...styles.heading, textAlign: 'center' }}>
              {t('checkInReminderGuest.heading')}
            </Heading>
            <Text style={{ ...styles.text, textAlign: 'center' }}>
              {t('checkInReminderGuest.intro')}
            </Text>

            <Hr style={styles.hr} />

            {booking.property && (
              <>
                <Text style={styles.label}>{t('labels.property')}</Text>
                <Text style={styles.value}>{booking.property.title}</Text>
                <Text style={styles.label}>{t('labels.address')}</Text>
                <Text style={styles.value}>
                  {booking.property.address}, {booking.property.city}
                </Text>
                <Text style={styles.label}>{t('labels.checkInTime')}</Text>
                <Text style={styles.value}>{booking.property.checkInTime}</Text>
              </>
            )}

            <Text style={styles.label}>{t('labels.checkInDate')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkIn, locale)}</Text>

            <Hr style={styles.hr} />

            <div style={styles.codeBox}>
              <Text style={styles.label}>{t('checkInReminderGuest.codeLabel')}</Text>
              <Text style={styles.codeText}>{booking.confirmationCode}</Text>
            </div>

            <Text style={{ ...styles.textSmall, textAlign: 'center' }}>
              {t('checkInReminderGuest.footnote')}
            </Text>

            <Section style={{ textAlign: 'center', marginTop: '16px' }}>
              <Button href={guestAccessUrl(booking)} style={styles.button}>
                {t('bookingConfirmation.cta')}
              </Button>
            </Section>
          </Section>
          <EmailFooter note={t('common.footerStay')} />
        </Container>
      </Body>
    </Html>
  )
}

// ── 4. Check-in reminder to owner ────────────────────────────────────────────

function CheckInReminderOwnerEmail({ booking, t, locale }: EmailTemplateProps) {
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Heading style={styles.heading}>{t('checkInReminderOwner.heading')}</Heading>
            <Text style={styles.text}>
              {t.rich('checkInReminderOwner.intro', {
                guest: booking.guestName,
                strong: (chunks: React.ReactNode) => <strong>{chunks}</strong>,
              })}
            </Text>

            <Hr style={styles.hr} />

            <Text style={styles.label}>{t('labels.guest')}</Text>
            <Text style={styles.value}>{booking.guestName}</Text>
            <Text style={styles.label}>{t('labels.email')}</Text>
            <Text style={styles.value}>{booking.guestEmail}</Text>
            {booking.guestPhone && (
              <>
                <Text style={styles.label}>{t('labels.phone')}</Text>
                <Text style={styles.value}>{booking.guestPhone}</Text>
              </>
            )}

            <Hr style={styles.hr} />

            {booking.property && (
              <>
                <Text style={styles.label}>{t('labels.property')}</Text>
                <Text style={styles.value}>{booking.property.title}</Text>
                <Text style={styles.label}>{t('labels.checkInTime')}</Text>
                <Text style={styles.value}>{booking.property.checkInTime}</Text>
              </>
            )}
            <Text style={styles.label}>{t('labels.checkInDate')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkIn, locale)}</Text>
            <Text style={styles.label}>{t('labels.nights')}</Text>
            <Text style={styles.value}>{booking.nights}</Text>
            <Text style={styles.label}>{t('labels.totalPaid')}</Text>
            <Text style={styles.value}>{fmtCurrency(getFinalPrice(booking), locale)}</Text>
          </Section>
          <EmailFooter note={t('common.footerOwner')} />
        </Container>
      </Body>
    </Html>
  )
}

// ── 5. Check-out reminder to owner ───────────────────────────────────────────

function CheckOutReminderOwnerEmail({ booking, t, locale }: EmailTemplateProps) {
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Heading style={styles.heading}>{t('checkOutReminderOwner.heading')}</Heading>
            <Text style={styles.text}>
              {t.rich('checkOutReminderOwner.intro', {
                guest: booking.guestName,
                strong: (chunks: React.ReactNode) => <strong>{chunks}</strong>,
              })}
            </Text>

            <Hr style={styles.hr} />

            <Text style={styles.label}>{t('labels.guest')}</Text>
            <Text style={styles.value}>{booking.guestName}</Text>
            {booking.property && (
              <>
                <Text style={styles.label}>{t('labels.property')}</Text>
                <Text style={styles.value}>{booking.property.title}</Text>
                <Text style={styles.label}>{t('labels.checkOutTime')}</Text>
                <Text style={styles.value}>{booking.property.checkOutTime}</Text>
              </>
            )}
            <Text style={styles.label}>{t('labels.checkOutDate')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkOut, locale)}</Text>
          </Section>
          <EmailFooter note={t('common.footerOwner')} />
        </Container>
      </Body>
    </Html>
  )
}

// ── 7. Review invitation to guest ────────────────────────────────────────────

interface ReviewInvitationEmailProps extends EmailTemplateProps {
  reviewUrl: string
}

function ReviewInvitationEmail({ booking, t, locale, reviewUrl }: ReviewInvitationEmailProps) {
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Text style={{ fontSize: '36px', textAlign: 'center', margin: '0 0 8px' }}>⭐</Text>
            <Heading style={{ ...styles.heading, textAlign: 'center' }}>
              {t('reviewInvitation.heading')}
            </Heading>
            <Text style={{ ...styles.text, textAlign: 'center' }}>
              {booking.property
                ? t('reviewInvitation.introWithProperty', { property: booking.property.title })
                : t('reviewInvitation.intro')}
            </Text>

            <Hr style={styles.hr} />

            {booking.property && (
              <>
                <Text style={styles.label}>{t('labels.property')}</Text>
                <Text style={styles.value}>{booking.property.title}</Text>
              </>
            )}
            <Text style={styles.label}>{t('labels.checkIn')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkIn, locale)}</Text>
            <Text style={styles.label}>{t('labels.checkOut')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkOut, locale)}</Text>

            <Hr style={styles.hr} />

            <Text style={{ ...styles.text, textAlign: 'center' }}>{t('reviewInvitation.body')}</Text>

            <Section style={{ textAlign: 'center', marginTop: '16px' }}>
              <Button href={reviewUrl} style={styles.button}>
                {t('reviewInvitation.cta')}
              </Button>
            </Section>
          </Section>
          <EmailFooter note={t('common.footerThanks')} />
        </Container>
      </Body>
    </Html>
  )
}

// ── 8. Invoice to guest ──────────────────────────────────────────────────────

interface InvoiceEmailData {
  guestName: string
  confirmationCode: string
  invoiceNumber: string
}

function InvoiceEmail({ data, t, locale }: { data: InvoiceEmailData; t: EmailTranslator; locale: Locale }) {
  const values = { name: data.guestName, number: data.invoiceNumber, code: data.confirmationCode }
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Heading style={styles.heading}>{t('invoice.heading')}</Heading>
            <Text style={styles.text}>{t('invoice.greeting', values)}</Text>
            <Text style={styles.text}>{t('invoice.body', values)}</Text>
            <Text style={styles.textSmall}>{t('invoice.footnote')}</Text>
          </Section>
          <EmailFooter note={t('common.footerDefault')} />
        </Container>
      </Body>
    </Html>
  )
}

// ─── Service functions ────────────────────────────────────────────────────────

/** The guest's invoice, with its PDF attached. Only invoiceDeliveryService decides when it goes. */
export async function sendInvoiceToGuest(
  invoice: InvoiceEmailData & { guestEmail: string; guestLocale?: string | null; fileName: string; pdf: Uint8Array },
  idempotencyKey: string,
): Promise<EmailResult> {
  try {
    const { locale, t } = await getGuestTranslator(invoice)
    const { guestName, confirmationCode, invoiceNumber } = invoice
    return await deliver('sendInvoiceToGuest', {
      to: invoice.guestEmail,
      subject: t('invoice.subject', { number: invoiceNumber, code: confirmationCode }),
      react: <InvoiceEmail data={{ guestName, confirmationCode, invoiceNumber }} t={t} locale={locale} />,
      attachments: [{ filename: invoice.fileName, content: Buffer.from(invoice.pdf), contentType: 'application/pdf' }],
    }, idempotencyKey, { hashContent: false })
  } catch (err) {
    return failed('sendInvoiceToGuest', err)
  }
}

/**
 * Sends booking confirmation email to the guest after successful payment.
 * Contains confirmation code, property details, dates, and price breakdown.
 */
export async function sendBookingConfirmationToGuest(
  booking: BookingWithProperty,
  locale?: Locale,
  idempotencyKey?: string,
): Promise<EmailResult> {
  try {
    const { locale: resolvedLocale, t } = await getGuestTranslator(booking, locale)
    return await deliver('sendBookingConfirmationToGuest', {
      to: booking.guestEmail,
      subject: t('bookingConfirmation.subject', { code: booking.confirmationCode }),
      react: <BookingConfirmationEmail booking={booking} t={t} locale={resolvedLocale} />,
    }, idempotencyKey)
  } catch (err) {
    return failed('sendBookingConfirmationToGuest', err)
  }
}

/**
 * Notifies the owner when a new booking is created.
 * Contains guest details, dates, total and a link to the dashboard.
 */
export async function sendNewBookingNotificationToOwner(
  booking: BookingWithProperty,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    if (!(await shouldEmailBookingOwner(booking.id, NotificationType.NEW_BOOKING))) {
      return { success: true, skipped: true }
    }
    const ownerEmail = await ownerRecipient(booking.id)
    if (!ownerEmail) return NO_OWNER_EMAIL
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    return await deliver('sendNewBookingNotificationToOwner', {
      to: ownerEmail,
      subject: t('newBooking.subject', { code: booking.confirmationCode }),
      react: <NewBookingNotificationEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
  } catch (err) {
    return failed('sendNewBookingNotificationToOwner', err)
  }
}

/** Tells the owner that money arrived for a booking that was not awaiting it. */
export async function sendUnexpectedPaymentToOwner(
  booking: BookingWithProperty,
  amountInCents: number,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    const ownerEmail = await ownerRecipient(booking.id)
    if (!ownerEmail) return NO_OWNER_EMAIL
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    return await deliver('sendUnexpectedPaymentToOwner', {
      to: ownerEmail,
      subject: t('unexpectedPayment.subject', { code: booking.confirmationCode }),
      react: (
        <Html lang={resolvedLocale}>
          <Head />
          <Body style={styles.body}>
            <Container style={styles.container}>
              <EmailHeader />
              <Section style={styles.body_section}>
                <Heading style={styles.heading}>{t('unexpectedPayment.heading')}</Heading>
                <Text style={styles.text}>
                  {t('unexpectedPayment.body', {
                    amount: fmtCurrency(amountInCents / 100, resolvedLocale),
                    code: booking.confirmationCode,
                  })}
                </Text>
                <Text style={styles.label}>{t('labels.guest')}</Text>
                <Text style={styles.value}>{booking.guestName}</Text>
                <Text style={styles.label}>{t('labels.email')}</Text>
                <Text style={styles.value}>{booking.guestEmail}</Text>
                <Text style={styles.label}>{t('labels.checkIn')}</Text>
                <Text style={styles.value}>{fmtDate(booking.checkIn, resolvedLocale)}</Text>
                <Text style={styles.label}>{t('labels.checkOut')}</Text>
                <Text style={styles.value}>{fmtDate(booking.checkOut, resolvedLocale)}</Text>
              </Section>
              <EmailFooter note={t('common.footerOwner')} />
            </Container>
          </Body>
        </Html>
      ),
    })
  } catch (err) {
    return failed('sendUnexpectedPaymentToOwner', err)
  }
}

/**
 * Sends a check-in reminder to the guest the day before their arrival.
 */
export async function sendCheckInReminderToGuest(
  booking: BookingWithProperty,
  locale?: Locale,
  idempotencyKey?: string,
): Promise<EmailResult> {
  try {
    const { locale: resolvedLocale, t } = await getGuestTranslator(booking, locale)
    const propertyTitle = booking.property?.title ?? t('common.guestFallbackProperty')
    return await deliver('sendCheckInReminderToGuest', {
      to: booking.guestEmail,
      subject: t('checkInReminderGuest.subject', { property: propertyTitle }),
      react: <CheckInReminderGuestEmail booking={booking} t={t} locale={resolvedLocale} />,
    }, idempotencyKey)
  } catch (err) {
    return failed('sendCheckInReminderToGuest', err)
  }
}

/**
 * Notifies the owner of an upcoming check-in the following day.
 */
export async function sendCheckInReminderToOwner(
  booking: BookingWithProperty,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    if (!(await shouldEmailBookingOwner(booking.id, NotificationType.CHECK_IN_REMINDER))) {
      return { success: true, skipped: true }
    }
    const ownerEmail = await ownerRecipient(booking.id)
    if (!ownerEmail) return NO_OWNER_EMAIL
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const propertyTitle = booking.property?.title ?? ''
    return await deliver('sendCheckInReminderToOwner', {
      to: ownerEmail,
      subject: t('checkInReminderOwner.subject', {
        guest: booking.guestName,
        property: propertyTitle,
      }),
      react: <CheckInReminderOwnerEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
  } catch (err) {
    return failed('sendCheckInReminderToOwner', err)
  }
}

/**
 * Notifies the owner of a check-out happening today.
 */
export async function sendCheckOutReminderToOwner(
  booking: BookingWithProperty,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    if (!(await shouldEmailBookingOwner(booking.id, NotificationType.CHECK_OUT_REMINDER))) {
      return { success: true, skipped: true }
    }
    const ownerEmail = await ownerRecipient(booking.id)
    if (!ownerEmail) return NO_OWNER_EMAIL
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const propertyTitle = booking.property?.title ?? ''
    return await deliver('sendCheckOutReminderToOwner', {
      to: ownerEmail,
      subject: t('checkOutReminderOwner.subject', {
        guest: booking.guestName,
        property: propertyTitle,
      }),
      react: <CheckOutReminderOwnerEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
  } catch (err) {
    return failed('sendCheckOutReminderToOwner', err)
  }
}

/**
 * Sends a review invitation to the guest 24h after check-out.
 * Includes a link to /review/{bookingId}.
 */
export async function sendReviewInvitationToGuest(
  booking: BookingWithProperty,
  locale?: Locale,
  idempotencyKey?: string,
): Promise<EmailResult> {
  try {
    const { locale: resolvedLocale, t } = await getGuestTranslator(booking, locale)
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
    const token = createReviewInviteToken(booking.id)
    const reviewUrl = `${appUrl}/review/${booking.id}?token=${encodeURIComponent(token)}`
    return await deliver('sendReviewInvitationToGuest', {
      to: booking.guestEmail,
      subject: t('reviewInvitation.subject'),
      react: (
        <ReviewInvitationEmail
          booking={booking}
          t={t}
          locale={resolvedLocale}
          reviewUrl={reviewUrl}
        />
      ),
    }, idempotencyKey)
  } catch (err) {
    return failed('sendReviewInvitationToGuest', err)
  }
}

/**
 * The access details, with the guest's personal link. Only guestMessageService decides who gets it.
 */
export async function sendCheckInInstructionsToGuest(
  booking: GuestLinkBooking & { guestEmail: string; guestLocale?: string | null; checkIn: Date },
  data: Omit<CheckInInstructionsData, 'checkIn' | 'checkOut'>,
  idempotencyKey?: string,
): Promise<EmailResult> {
  try {
    const { locale, t } = await getGuestTranslator(booking)
    const formatted: CheckInInstructionsData = {
      ...data,
      checkIn: fmtDate(booking.checkIn, locale),
      checkOut: fmtDate(booking.checkOut, locale),
    }
    return await deliver('sendCheckInInstructionsToGuest', {
      to: booking.guestEmail,
      subject: t('checkin.subject', { property: formatted.propertyTitle }),
      react: <CheckInInstructionsEmail data={formatted} link={guestAccessUrl(booking)} t={t} locale={locale} />,
    }, idempotencyKey)
  } catch (err) {
    return failed('sendCheckInInstructionsToGuest', err)
  }
}

/** Tells the owner that a guest is waiting for access details the property does not have yet. */
export async function sendAccessMissingToOwner(
  booking: BookingWithProperty,
  propertyId: string,
  idempotencyKey?: string,
): Promise<EmailResult> {
  try {
    if (!(await shouldEmailBookingOwner(booking.id, NotificationType.CHECK_IN_REMINDER))) {
      return { success: true, skipped: true }
    }
    const to = await ownerRecipient(booking.id)
    if (!to) return NO_OWNER_EMAIL
    const { locale, t } = await getEmailsTranslator()
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
    const property = booking.property?.title ?? ''
    return await deliver('sendAccessMissingToOwner', {
      to,
      subject: t('accessMissing.subject', { property }),
      react: (
        <Html lang={locale}>
          <Head />
          <Body style={styles.body}>
            <Container style={styles.container}>
              <EmailHeader />
              <Section style={styles.body_section}>
                <Heading style={styles.heading}>{t('accessMissing.heading')}</Heading>
                <Text style={styles.text}>
                  {t('accessMissing.body', {
                    guest: booking.guestName,
                    property,
                    date: fmtDate(booking.checkIn, locale),
                  })}
                </Text>
                <Section style={{ textAlign: 'center' }}>
                  <Button href={`${appUrl}/dashboard/properties/${propertyId}/access`} style={styles.button}>
                    {t('accessMissing.cta')}
                  </Button>
                </Section>
              </Section>
              <EmailFooter note={t('common.footerOwner')} />
            </Container>
          </Body>
        </Html>
      ),
    }, idempotencyKey)
  } catch (err) {
    return failed('sendAccessMissingToOwner', err)
  }
}

/** What the host sends by WhatsApp, in the guest's language, when the email did not arrive. */
export async function bookingLinkMessage(
  booking: GuestLinkBooking & { guestName: string; guestLocale?: string | null; property: { title: string } },
): Promise<string> {
  const { t } = await getGuestTranslator(booking)
  return t('whatsapp.bookingLink', {
    name: booking.guestName,
    property: booking.property.title,
    link: guestAccessUrl(booking),
  })
}
