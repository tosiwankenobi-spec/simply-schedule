import type { ComponentType } from 'react'
import { template as reminderActionTemplate } from './reminder-action'
import { template as bookingReminderTemplate } from './booking-reminder'
import { template as bookingNoShowTemplate } from './booking-no-show'
import { template as bookingConfirmationTemplate } from './booking-confirmation'
import { template as reminderDigestTemplate } from './reminder-digest'

export interface TemplateEntry {
  component: ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  displayName?: string
  previewData?: Record<string, any>
  /** Fixed recipient — overrides caller-provided recipientEmail when set. */
  to?: string
}

/**
 * Template registry — maps template names to their React Email components.
 * Import and register new templates here after creating them in this directory.
 */
export const TEMPLATES: Record<string, TemplateEntry> = {
  'reminder-action': reminderActionTemplate,
  'booking-reminder': bookingReminderTemplate,
  'booking-no-show': bookingNoShowTemplate,
  'booking-confirmation': bookingConfirmationTemplate,
  'reminder-digest': reminderDigestTemplate,
}
