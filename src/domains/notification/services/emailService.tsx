import * as React from 'react'
import { Resend } from 'resend'
import { createTranslator } from 'next-intl'
import { cookies } from 'next/headers'
import { DEFAULT_LOCALE, LOCALE_COOKIE, resolveLocale, type Locale } from '@/i18n/config'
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

import type { BookingWithProperty, EmailResult } from '@/domains/notification/types'

export type { BookingWithProperty, EmailResult }

/** Prisma select shape that satisfies BookingWithProperty */
export const EMAIL_BOOKING_SELECT = {
  id: true,
  confirmationCode: true,
  guestName: true,
  guestEmail: true,
  guestPhone: true,
  checkIn: true,
  checkOut: true,
  nights: true,
  pricePerNight: true,
  cleaningFee: true,
  securityDeposit: true,
  totalPrice: true,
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
    backgroundColor: '#1a1a2e',
    padding: '24px 32px',
  },
  headerText: {
    color: '#ffffff',
    fontSize: '20px',
    fontWeight: 'bold',
    margin: 0,
  },
  body_section: { padding: '32px' },
  heading: { color: '#1a1a2e', fontSize: '22px', fontWeight: 'bold', marginBottom: '8px' },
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
    color: '#1a1a2e',
    fontSize: '28px',
    fontWeight: 'bold',
    letterSpacing: '4px',
    margin: 0,
  },
  label: { color: '#888888', fontSize: '11px', textTransform: 'uppercase' as const, letterSpacing: '1px', margin: '0 0 2px' },
  value: { color: '#1a1a2e', fontSize: '15px', fontWeight: 'bold', margin: '0 0 12px' },
  button: {
    backgroundColor: '#8b1a1a',
    borderRadius: '6px',
    color: '#ffffff',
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
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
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

            <Hr style={styles.hr} />

            <Text style={{ ...styles.text, fontWeight: 'bold', marginBottom: '8px' }}>
              {t('bookingConfirmation.priceTitle')}
            </Text>
            <Text style={styles.textSmall}>
              {t('bookingConfirmation.priceNights', {
                price: fmtCurrency(booking.pricePerNight, locale),
                nights: booking.nights,
                total: fmtCurrency(booking.pricePerNight * booking.nights, locale),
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
            <Text style={{ ...styles.textSmall, fontWeight: 'bold', borderTop: '1px solid #eee', paddingTop: '8px', marginTop: '4px' }}>
              {t('bookingConfirmation.total', { total: fmtCurrency(booking.totalPrice, locale) })}
            </Text>

            <Hr style={styles.hr} />

            <Section style={{ textAlign: 'center' }}>
              <Button href={`${appUrl}/confirmacion?bookingId=${booking.id}`} style={styles.button}>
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
            <Text style={styles.label}>{t('labels.total')}</Text>
            <Text style={styles.value}>{fmtCurrency(booking.totalPrice, locale)}</Text>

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
            <Text style={styles.value}>{fmtCurrency(booking.totalPrice, locale)}</Text>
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

// ── 6. Cancellation to guest ──────────────────────────────────────────────────

function CancellationEmail({
  booking,
  reason,
  t,
  locale,
}: EmailTemplateProps & {
  reason?: string
}) {
  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <EmailHeader />
          <Section style={styles.body_section}>
            <Text style={{ fontSize: '36px', textAlign: 'center', margin: '0 0 8px' }}>❌</Text>
            <Heading style={{ ...styles.heading, textAlign: 'center' }}>
              {t('cancellation.heading')}
            </Heading>
            <Text style={{ ...styles.text, textAlign: 'center' }}>
              {t('cancellation.intro')}
            </Text>

            <Hr style={styles.hr} />

            <div style={styles.codeBox}>
              <Text style={styles.label}>{t('labels.confirmationCode')}</Text>
              <Text style={{ ...styles.codeText, fontSize: '22px' }}>{booking.confirmationCode}</Text>
            </div>

            {booking.property && (
              <>
                <Text style={styles.label}>{t('labels.property')}</Text>
                <Text style={styles.value}>{booking.property.title}</Text>
              </>
            )}
            <Text style={styles.label}>{t('labels.originalCheckIn')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkIn, locale)}</Text>
            <Text style={styles.label}>{t('labels.originalCheckOut')}</Text>
            <Text style={styles.value}>{fmtDate(booking.checkOut, locale)}</Text>

            {reason && (
              <>
                <Hr style={styles.hr} />
                <Text style={styles.label}>{t('labels.reason')}</Text>
                <Text style={styles.value}>{reason}</Text>
              </>
            )}

            <Hr style={styles.hr} />

            <Text style={styles.textSmall}>{t('cancellation.policyNote')}</Text>
          </Section>
          <EmailFooter note={t('common.footerApology')} />
        </Container>
      </Body>
    </Html>
  )
}

// ── 7. Review invitation to guest ────────────────────────────────────────────

function ReviewInvitationEmail({ booking, t, locale }: EmailTemplateProps) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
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
              <Button href={`${appUrl}/review/${booking.id}`} style={styles.button}>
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

// ─── Service functions ────────────────────────────────────────────────────────

/**
 * Sends booking confirmation email to the guest after successful payment.
 * Contains confirmation code, property details, dates, and price breakdown.
 */
export async function sendBookingConfirmationToGuest(
  booking: BookingWithProperty,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    const resend = getResend()
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const { error } = await resend.emails.send({
      from: getFrom(),
      to: booking.guestEmail,
      subject: t('bookingConfirmation.subject', { code: booking.confirmationCode }),
      react: <BookingConfirmationEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
    if (error) {
      console.error('[emailService] sendBookingConfirmationToGuest', error)
      return { success: false, error: error.message }
    }
    return { success: true }
  } catch (err) {
    console.error('[emailService] sendBookingConfirmationToGuest', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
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
    const ownerEmail = process.env.OWNER_EMAIL
    if (!ownerEmail) {
      console.error('[emailService] OWNER_EMAIL is not set')
      return { success: false, error: 'OWNER_EMAIL is not set' }
    }
    const resend = getResend()
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const { error } = await resend.emails.send({
      from: getFrom(),
      to: ownerEmail,
      subject: t('newBooking.subject', { code: booking.confirmationCode }),
      react: <NewBookingNotificationEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
    if (error) {
      console.error('[emailService] sendNewBookingNotificationToOwner', error)
      return { success: false, error: error.message }
    }
    return { success: true }
  } catch (err) {
    console.error('[emailService] sendNewBookingNotificationToOwner', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

/**
 * Sends a check-in reminder to the guest the day before their arrival.
 */
export async function sendCheckInReminderToGuest(
  booking: BookingWithProperty,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    const resend = getResend()
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const propertyTitle = booking.property?.title ?? t('common.guestFallbackProperty')
    const { error } = await resend.emails.send({
      from: getFrom(),
      to: booking.guestEmail,
      subject: t('checkInReminderGuest.subject', { property: propertyTitle }),
      react: <CheckInReminderGuestEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
    if (error) {
      console.error('[emailService] sendCheckInReminderToGuest', error)
      return { success: false, error: error.message }
    }
    return { success: true }
  } catch (err) {
    console.error('[emailService] sendCheckInReminderToGuest', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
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
    const ownerEmail = process.env.OWNER_EMAIL
    if (!ownerEmail) {
      console.error('[emailService] OWNER_EMAIL is not set')
      return { success: false, error: 'OWNER_EMAIL is not set' }
    }
    const resend = getResend()
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const propertyTitle = booking.property?.title ?? ''
    const { error } = await resend.emails.send({
      from: getFrom(),
      to: ownerEmail,
      subject: t('checkInReminderOwner.subject', {
        guest: booking.guestName,
        property: propertyTitle,
      }),
      react: <CheckInReminderOwnerEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
    if (error) {
      console.error('[emailService] sendCheckInReminderToOwner', error)
      return { success: false, error: error.message }
    }
    return { success: true }
  } catch (err) {
    console.error('[emailService] sendCheckInReminderToOwner', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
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
    const ownerEmail = process.env.OWNER_EMAIL
    if (!ownerEmail) {
      console.error('[emailService] OWNER_EMAIL is not set')
      return { success: false, error: 'OWNER_EMAIL is not set' }
    }
    const resend = getResend()
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const propertyTitle = booking.property?.title ?? ''
    const { error } = await resend.emails.send({
      from: getFrom(),
      to: ownerEmail,
      subject: t('checkOutReminderOwner.subject', {
        guest: booking.guestName,
        property: propertyTitle,
      }),
      react: <CheckOutReminderOwnerEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
    if (error) {
      console.error('[emailService] sendCheckOutReminderToOwner', error)
      return { success: false, error: error.message }
    }
    return { success: true }
  } catch (err) {
    console.error('[emailService] sendCheckOutReminderToOwner', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

/**
 * Sends a cancellation confirmation email to the guest.
 * Includes original dates, confirmation code, and reason if provided.
 */
export async function sendCancellationToGuest(
  booking: BookingWithProperty,
  reason?: string,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    const resend = getResend()
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const { error } = await resend.emails.send({
      from: getFrom(),
      to: booking.guestEmail,
      subject: t('cancellation.subject', { code: booking.confirmationCode }),
      react: (
        <CancellationEmail booking={booking} reason={reason} t={t} locale={resolvedLocale} />
      ),
    })
    if (error) {
      console.error('[emailService] sendCancellationToGuest', error)
      return { success: false, error: error.message }
    }
    return { success: true }
  } catch (err) {
    console.error('[emailService] sendCancellationToGuest', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

/**
 * Sends a review invitation to the guest 24h after check-out.
 * Includes a link to /review/{bookingId}.
 */
export async function sendReviewInvitationToGuest(
  booking: BookingWithProperty,
  locale?: Locale,
): Promise<EmailResult> {
  try {
    const resend = getResend()
    const { locale: resolvedLocale, t } = await getEmailsTranslator(locale)
    const { error } = await resend.emails.send({
      from: getFrom(),
      to: booking.guestEmail,
      subject: t('reviewInvitation.subject'),
      react: <ReviewInvitationEmail booking={booking} t={t} locale={resolvedLocale} />,
    })
    if (error) {
      console.error('[emailService] sendReviewInvitationToGuest', error)
      return { success: false, error: error.message }
    }
    return { success: true }
  } catch (err) {
    console.error('[emailService] sendReviewInvitationToGuest', err)
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}
