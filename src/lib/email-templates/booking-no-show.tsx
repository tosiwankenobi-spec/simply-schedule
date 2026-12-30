import React from 'react'
import {
  Body,
  Button,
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

export interface BookingNoShowProps {
  guestName?: string
  bookingTitle?: string
  /** Already in the guest's time zone. */
  whenLabel?: string
  rebookUrl?: string
}

const Email = ({ guestName, bookingTitle, whenLabel, rebookUrl }: BookingNoShowProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Sorry we missed you — pick a new time whenever it suits</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>Chronos-V</Text>
        <Heading style={heading}>Sorry we missed you</Heading>
        <Text style={body}>
          {guestName ? `Hi ${guestName},` : 'Hi,'} it looks like we didn't manage to connect for
          your booking. No problem at all — these things happen.
        </Text>
        <Section style={card}>
          <Text style={title}>{bookingTitle ?? 'Your booking'}</Text>
          {whenLabel ? <Text style={body}>{whenLabel}</Text> : null}
        </Section>
        {rebookUrl ? (
          <>
            <Text style={body}>If you'd still like to meet, you can choose a new time here:</Text>
            <Button href={rebookUrl} style={button}>
              Pick a new time
            </Button>
          </>
        ) : null}
        <Hr style={rule} />
        <Text style={footer}>Sent by Chronos-V on behalf of the person you booked with.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: (data: Record<string, any>) =>
    `Sorry we missed you: ${data['bookingTitle'] ?? 'your booking'}`,
  displayName: 'Booking no-show follow-up (guest)',
  previewData: {
    guestName: 'Sam',
    bookingTitle: 'Book a call with me',
    whenLabel: 'Thursday, December 31 at 2:30 PM (CST)',
    rebookUrl: 'https://verolane.online/book/example',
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
const button = {
  backgroundColor: '#002E28',
  color: '#F8F7F4',
  borderRadius: '12px',
  padding: '12px 20px',
  fontSize: '14px',
  textDecoration: 'none',
  display: 'inline-block',
  margin: '6px 0 0',
}
const rule = { borderColor: '#E4E2DC', margin: '22px 0 12px' }
const footer = { margin: 0, fontSize: '12px', color: '#8A918E' }
