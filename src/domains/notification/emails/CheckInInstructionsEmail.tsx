import * as React from 'react'
import { Html, Head, Body, Container, Section, Text, Heading, Hr, Button } from 'react-email'
import type { Locale } from '@/i18n/config'
import type { EmailTranslator } from '@/domains/notification/services/emailService'

export interface CheckInInstructionsData {
  guestName: string
  propertyTitle: string
  unitName: string
  /** Already formatted for the email locale */
  checkIn: string
  checkOut: string
  accessCode: string | null
  wifiName: string | null
  wifiPassword: string | null
  floor: string | null
  accessInstructions: string | null
  contactPhone: string | null
}

const styles = {
  body: { backgroundColor: '#f5f5f0', fontFamily: 'Arial, sans-serif' },
  container: {
    maxWidth: '560px',
    margin: '0 auto',
    backgroundColor: '#ffffff',
    borderRadius: '8px',
    overflow: 'hidden' as const,
  },
  header: { backgroundColor: '#d0703a', padding: '32px', textAlign: 'center' as const },
  headerTitle: { color: '#131209', fontSize: '22px', fontWeight: 'bold', margin: 0 },
  headerSub: { color: '#131209', fontSize: '14px', margin: '8px 0 0' },
  content: { padding: '28px 32px' },
  text: { color: '#444444', fontSize: '15px', lineHeight: '24px', margin: '0 0 12px' },
  sectionTitle: {
    color: '#131209',
    fontSize: '14px',
    fontWeight: 'bold',
    textTransform: 'uppercase' as const,
    letterSpacing: '1px',
    margin: '16px 0 8px',
  },
  label: {
    color: '#888888',
    fontSize: '11px',
    textTransform: 'uppercase' as const,
    letterSpacing: '1px',
    margin: '0 0 2px',
  },
  value: { color: '#131209', fontSize: '15px', fontWeight: 'bold', margin: '0 0 12px' },
  instructions: {
    backgroundColor: '#f5f5f0',
    border: '1px solid #e0e0e0',
    borderRadius: '8px',
    padding: '16px',
    color: '#131209',
    fontSize: '14px',
    lineHeight: '22px',
    whiteSpace: 'pre-wrap' as const,
    margin: 0,
  },
  button: {
    backgroundColor: '#d0703a',
    borderRadius: '6px',
    color: '#131209',
    fontSize: '15px',
    fontWeight: 'bold',
    padding: '12px 24px',
    textDecoration: 'none',
  },
  hr: { borderColor: '#eeeeee', margin: '24px 0' },
  footer: { padding: '16px 32px', backgroundColor: '#f5f5f0' },
  footerText: { color: '#999999', fontSize: '12px', textAlign: 'center' as const, margin: 0 },
}

/** Check-in details (access code, wifi, instructions) sent by the owner from the dashboard. */
export function CheckInInstructionsEmail({
  data,
  link,
  t,
  locale,
}: {
  data: CheckInInstructionsData
  /** The guest's signed link to the booking page */
  link: string
  t: EmailTranslator
  locale: Locale
}) {
  const wifi = data.wifiName
    ? `${data.wifiName}${data.wifiPassword ? ` / ${data.wifiPassword}` : ''}`
    : null
  const rows: Array<[string, string | null]> = [
    [t('checkin.rowCode'), data.accessCode],
    [t('checkin.rowWifi'), wifi],
    [t('checkin.rowLocation'), data.floor],
    [t('checkin.rowContact'), data.contactPhone],
  ]

  return (
    <Html lang={locale}>
      <Head />
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Section style={styles.header}>
            <Heading style={styles.headerTitle}>
              {t('checkin.heading', { property: data.propertyTitle })}
            </Heading>
            <Text style={styles.headerSub}>
              {data.unitName} · {data.checkIn} → {data.checkOut}
            </Text>
          </Section>

          <Section style={styles.content}>
            <Text style={styles.text}>
              {t.rich('checkin.greeting', {
                name: data.guestName,
                strong: (chunks: React.ReactNode) => <strong>{chunks}</strong>,
              })}
            </Text>
            <Text style={styles.text}>{t('checkin.intro')}</Text>

            <Text style={styles.sectionTitle}>{t('checkin.accessTitle')}</Text>
            {rows.map(([label, value]) =>
              value ? (
                <React.Fragment key={label}>
                  <Text style={styles.label}>{label}</Text>
                  <Text style={styles.value}>{value}</Text>
                </React.Fragment>
              ) : null,
            )}

            {data.accessInstructions && (
              <>
                <Text style={styles.sectionTitle}>{t('checkin.instructionsTitle')}</Text>
                <Text style={styles.instructions}>{data.accessInstructions}</Text>
              </>
            )}

            <Hr style={styles.hr} />
            <Text style={{ ...styles.text, textAlign: 'center' }}>{t('checkin.currentNote')}</Text>
            <Section style={{ textAlign: 'center', margin: '0 0 16px' }}>
              <Button href={link} style={styles.button}>
                {t('checkin.cta')}
              </Button>
            </Section>
            <Text style={{ ...styles.text, textAlign: 'center' }}>{t('checkin.footerStay')}</Text>
          </Section>

          <Section style={styles.footer}>
            <Text style={styles.footerText}>ReservationGonzalo — Lisboa, Portugal</Text>
          </Section>
        </Container>
      </Body>
    </Html>
  )
}
