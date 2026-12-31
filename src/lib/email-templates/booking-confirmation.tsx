import React from 'react'
import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from '@react-email/components'
import type { TemplateEntry } from './registry'

export interface BookingConfirmationProps {
  guestName?: string
  bookingTitle?: string
  /** "Thursday, December 31 at 2:30 PM (CST)" — already in the guest's time zone. */
  whenLabel?: string
  durationMin?: number
  /** Service-call bookings only. */
  businessName?: string
  serviceAddress?: string
  policyText?: string
}

const Email = ({ guestName, bookingTitle, whenLabel, durationMin, businessName, serviceAddress, policyText }: BookingConfirmationProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{`Booked: ${bookingTitle ?? 'your booking'}${whenLabel ? ` — ${whenLabel}` : ''}`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>Chronos-V</Text>
        <Heading style={heading}>Your booking is confirmed</Heading>
        <Text style={body}>
          {guestName ? `Hi ${guestName},` : 'Hi,'} your time is booked. Here are the details.
        </Text>
        <Section style={card}>
          {businessName ? <Text style={body}>{businessName}</Text> : null}
          <Text style={title}>{bookingTitle ?? 'Your booking'}</Text>
          {whenLabel ? <Text style={body}>{whenLabel}</Text> : null}
          {durationMin ? <Text style={body}>{`${durationMin} minutes`}</Text> : null}
          {serviceAddress ? <Text style={body}>{`At: ${serviceAddress}`}</Text> : null}
        </Section>
        <Text style={body}>
          The time above is shown in the time zone you chose when you booked. You will get a
          reminder before it starts. If you can no longer make it, please let the person you booked
          with know.
        </Text>
        {policyText ? <Text style={body}>{policyText}</Text> : null}
        <Hr style={rule} />
        <Text style={footer}>Sent by Chronos-V on behalf of the person you booked with.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: (data: Record<string, any>) => `Booked: ${data['bookingTitle'] ?? 'your booking'}`,
  displayName: 'Booking confirmation (guest)',
  previewData: {
    guestName: 'Sam',
    bookingTitle: 'Book a call with Jeff',
    whenLabel: 'Thursday, December 31 at 2:30 PM (CST)',
    durationMin: 30,
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: 'Georgia, "Times New Roman", serif' }
const container = { padding: '28px 26px', maxWidth: '560px' }
const brand = {
  margin: '0 0 6px',
  fontSize: '12px',
  letterSpacing: '0.14em',
  textTransform: 'uppercase' as const,
  color: '#0F7A69',
}
const heading = { margin: '0 0 16px', fontSize: '24px', color: '#002E28' }
const card = {
  backgroundColor: '#F8F7F4',
  borderRadius: '14px',
  padding: '16px 18px',
  margin: '0 0 16px',
}
const title = { margin: '0 0 6px', fontSize: '16px', color: '#002E28', fontWeight: 600 }
const body = { margin: '0 0 8px', fontSize: '14px', lineHeight: '22px', color: '#3F4B48' }
const rule = { borderColor: '#E4E2DC', margin: '22px 0 12px' }
const footer = { margin: 0, fontSize: '12px', color: '#8A918E' }
