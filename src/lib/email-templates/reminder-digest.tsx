import React from 'react'
import { Body, Container, Head, Heading, Hr, Html, Preview, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

export interface ReminderDigestProps {
  subject?: string
  /** Plain reminder text, one item per line. */
  text?: string
}

const Email = ({ subject, text }: ReminderDigestProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{subject ?? 'Your Chronos-V reminders'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>Chronos-V</Text>
        <Heading style={heading}>{subject ?? 'Your reminders'}</Heading>
        {(text ?? '')
          .split(/\r?\n/)
          .map((line, index) =>
            line.trim() ? (
              <Text key={index} style={body}>
                {line}
              </Text>
            ) : null,
          )}
        <Hr style={rule} />
        <Text style={footer}>Your schedule, synthesized.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: Email,
  subject: (data: Record<string, any>) => String(data['subject'] ?? 'Your Chronos-V reminders'),
  displayName: 'Reminder digest',
  previewData: {
    subject: 'Coming up: Dentist appointment',
    text: 'Dentist appointment — today at 2:30 PM\nSend the report — due today',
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
const heading = { margin: '0 0 16px', fontSize: '22px', color: '#002E28' }
const body = { margin: '0 0 8px', fontSize: '14px', lineHeight: '22px', color: '#3F4B48' }
const rule = { borderColor: '#E4E2DC', margin: '22px 0 12px' }
const footer = { margin: 0, fontSize: '12px', color: '#8A918E' }
