export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      android_oauth_config: {
        Row: {
          android_client_id: string | null
          created_at: string
          debug_sha1: string | null
          id: string
          notes: string | null
          package_name: string | null
          play_sha1: string | null
          release_sha1: string | null
          updated_at: string
          user_id: string
          web_client_id: string | null
        }
        ComputedFields: never
        Insert: {
          android_client_id?: string | null
          created_at?: string
          debug_sha1?: string | null
          id?: string
          notes?: string | null
          package_name?: string | null
          play_sha1?: string | null
          release_sha1?: string | null
          updated_at?: string
          user_id: string
          web_client_id?: string | null
        }
        Update: {
          android_client_id?: string | null
          created_at?: string
          debug_sha1?: string | null
          id?: string
          notes?: string | null
          package_name?: string | null
          play_sha1?: string | null
          release_sha1?: string | null
          updated_at?: string
          user_id?: string
          web_client_id?: string | null
        }
        Relationships: []
      }
      app_user_connections: {
        Row: {
          account_id: string | null
          account_label: string | null
          connection_key_ciphertext: string
          connector_id: string
          created_at: string
          id: string
          revocation_attempted_at: string | null
          revocation_error: string | null
          revocation_pending: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          account_label?: string | null
          connection_key_ciphertext: string
          connector_id: string
          created_at?: string
          id?: string
          revocation_attempted_at?: string | null
          revocation_error?: string | null
          revocation_pending?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string | null
          account_label?: string | null
          connection_key_ciphertext?: string
          connector_id?: string
          created_at?: string
          id?: string
          revocation_attempted_at?: string | null
          revocation_error?: string | null
          revocation_pending?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      appointments: {
        Row: {
          calendar_etag: string | null
          calendar_event_id: string | null
          calendar_id: string | null
          commitment_type: string
          created_at: string
          ends_at: string | null
          export_to_outlook: boolean
          external_id: string | null
          gmail_from: string | null
          gmail_message_id: string | null
          gmail_replied_at: string | null
          gmail_reply_state: string | null
          gmail_subject: string | null
          gmail_thread_id: string | null
          household_id: string | null
          household_visibility: string
          id: string
          is_all_day: boolean
          last_synced_at: string | null
          location: string | null
          notes: string | null
          preparation_minutes: number | null
          privacy_level: string
          provider: string | null
          provider_account_id: string | null
          recurrence_rule: string | null
          remote_updated_at: string | null
          routine_id: string | null
          routine_occurrence_date: string | null
          source: string
          source_metadata: Json | null
          starts_at: string
          sync_status: string
          timezone: string
          title: string
          travel_minutes: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          calendar_etag?: string | null
          calendar_event_id?: string | null
          calendar_id?: string | null
          commitment_type?: string
          created_at?: string
          ends_at?: string | null
          export_to_outlook?: boolean
          external_id?: string | null
          gmail_from?: string | null
          gmail_message_id?: string | null
          gmail_replied_at?: string | null
          gmail_reply_state?: string | null
          gmail_subject?: string | null
          gmail_thread_id?: string | null
          household_id?: string | null
          household_visibility?: string
          id?: string
          is_all_day?: boolean
          last_synced_at?: string | null
          location?: string | null
          notes?: string | null
          preparation_minutes?: number | null
          privacy_level?: string
          provider?: string | null
          provider_account_id?: string | null
          recurrence_rule?: string | null
          remote_updated_at?: string | null
          routine_id?: string | null
          routine_occurrence_date?: string | null
          source?: string
          source_metadata?: Json | null
          starts_at: string
          sync_status?: string
          timezone?: string
          title: string
          travel_minutes?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          calendar_etag?: string | null
          calendar_event_id?: string | null
          calendar_id?: string | null
          commitment_type?: string
          created_at?: string
          ends_at?: string | null
          export_to_outlook?: boolean
          external_id?: string | null
          gmail_from?: string | null
          gmail_message_id?: string | null
          gmail_replied_at?: string | null
          gmail_reply_state?: string | null
          gmail_subject?: string | null
          gmail_thread_id?: string | null
          household_id?: string | null
          household_visibility?: string
          id?: string
          is_all_day?: boolean
          last_synced_at?: string | null
          location?: string | null
          notes?: string | null
          preparation_minutes?: number | null
          privacy_level?: string
          provider?: string | null
          provider_account_id?: string | null
          recurrence_rule?: string | null
          remote_updated_at?: string | null
          routine_id?: string | null
          routine_occurrence_date?: string | null
          source?: string
          source_metadata?: Json | null
          starts_at?: string
          sync_status?: string
          timezone?: string
          title?: string
          travel_minutes?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_routine_id_fkey"
            columns: ["routine_id"]
            isOneToOne: false
            referencedRelation: "routines"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_link_slugs: {
        Row: {
          created_at: string
          link_id: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          link_id: string
          slug: string
        }
        Update: {
          created_at?: string
          link_id?: string
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_link_slugs_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "booking_links"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_links: {
        Row: {
          buffer_min: number
          created_at: string
          days_ahead: number
          duration_min: number
          enabled: boolean
          expires_at: string | null
          id: string
          title: string
          token_hash: string
          trades: boolean
          tz_offset_min: number
          user_id: string
          work_end_min: number
          work_start_min: number
        }
        ComputedFields: never
        Insert: {
          buffer_min?: number
          created_at?: string
          days_ahead?: number
          duration_min?: number
          enabled?: boolean
          expires_at?: string | null
          id?: string
          title: string
          token_hash: string
          trades?: boolean
          tz_offset_min?: number
          user_id: string
          work_end_min?: number
          work_start_min?: number
        }
        Update: {
          buffer_min?: number
          created_at?: string
          days_ahead?: number
          duration_min?: number
          enabled?: boolean
          expires_at?: string | null
          id?: string
          title?: string
          token_hash?: string
          trades?: boolean
          tz_offset_min?: number
          user_id?: string
          work_end_min?: number
          work_start_min?: number
        }
        Relationships: []
      }
      bookings: {
        Row: {
          appointment_id: string | null
          cancelled_at: string | null
          confirmation_email_at: string | null
          confirmation_email_state: string | null
          created_at: string
          ends_at: string
          guest_email: string
          guest_name: string
          guest_phone: string | null
          guest_timezone: string | null
          id: string
          link_id: string
          no_show_at: string | null
          no_show_email_at: string | null
          no_show_email_state: string | null
          rebook_token_hash: string | null
          reminder_1h_sent_at: string | null
          reminder_24h_sent_at: string | null
          reminder_last_error: string | null
          reminder_morning_sent_at: string | null
          service_address: string | null
          service_duration_min: number | null
          service_name: string | null
          starts_at: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          appointment_id?: string | null
          cancelled_at?: string | null
          confirmation_email_at?: string | null
          confirmation_email_state?: string | null
          created_at?: string
          ends_at: string
          guest_email: string
          guest_name: string
          guest_phone?: string | null
          guest_timezone?: string | null
          id?: string
          link_id: string
          no_show_at?: string | null
          no_show_email_at?: string | null
          no_show_email_state?: string | null
          rebook_token_hash?: string | null
          reminder_1h_sent_at?: string | null
          reminder_24h_sent_at?: string | null
          reminder_last_error?: string | null
          reminder_morning_sent_at?: string | null
          service_address?: string | null
          service_duration_min?: number | null
          service_name?: string | null
          starts_at: string
          status?: string
          user_id: string
        }
        Update: {
          appointment_id?: string | null
          cancelled_at?: string | null
          confirmation_email_at?: string | null
          confirmation_email_state?: string | null
          created_at?: string
          ends_at?: string
          guest_email?: string
          guest_name?: string
          guest_phone?: string | null
          guest_timezone?: string | null
          id?: string
          link_id?: string
          no_show_at?: string | null
          no_show_email_at?: string | null
          no_show_email_state?: string | null
          rebook_token_hash?: string | null
          reminder_1h_sent_at?: string | null
          reminder_24h_sent_at?: string | null
          reminder_last_error?: string | null
          reminder_morning_sent_at?: string | null
          service_address?: string | null
          service_duration_min?: number | null
          service_name?: string | null
          starts_at?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "booking_links"
            referencedColumns: ["id"]
          },
        ]
      }
      chronos_ai_usage: {
        Row: {
          action_count: number
          kind: string
          usage_day: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_count?: number
          kind: string
          usage_day: string
          user_id: string
        }
        Update: {
          action_count?: number
          kind?: string
          usage_day?: string
          user_id?: string
        }
        Relationships: []
      }
      chronos_cron_config: {
        Row: {
          created_at: string
          id: number
          secret: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: number
          secret: string
        }
        Update: {
          created_at?: string
          id?: number
          secret?: string
        }
        Relationships: []
      }
      chronos_plus_grants: {
        Row: {
          created_at: string
          email: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          reason?: string
        }
        Relationships: []
      }
      chronos_shared_google_accounts: {
        Row: {
          created_at: string
          email: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          reason?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          reason?: string | null
        }
        Relationships: []
      }
      chronos_subscriptions: {
        Row: {
          billing_interval: string | null
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string | null
          plan: string
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          billing_interval?: string | null
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          plan?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          billing_interval?: string | null
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          plan?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      household_events: {
        Row: {
          appointment_id: string
          commitment_type: string
          ends_at: string | null
          household_id: string
          is_all_day: boolean
          location: string | null
          notes: string | null
          owner_display_name: string
          owner_user_id: string
          recurrence_rule: string | null
          starts_at: string
          timezone: string
          title: string
          updated_at: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          appointment_id: string
          commitment_type: string
          ends_at?: string | null
          household_id: string
          is_all_day?: boolean
          location?: string | null
          notes?: string | null
          owner_display_name: string
          owner_user_id: string
          recurrence_rule?: string | null
          starts_at: string
          timezone?: string
          title: string
          updated_at?: string
          visibility: string
        }
        Update: {
          appointment_id?: string
          commitment_type?: string
          ends_at?: string | null
          household_id?: string
          is_all_day?: boolean
          location?: string | null
          notes?: string | null
          owner_display_name?: string
          owner_user_id?: string
          recurrence_rule?: string | null
          starts_at?: string
          timezone?: string
          title?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "household_events_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: true
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "household_events_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      household_invites: {
        Row: {
          created_at: string
          created_by: string
          expires_at: string
          household_id: string
          id: string
          max_uses: number
          used_count: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          expires_at?: string
          household_id: string
          id?: string
          max_uses?: number
          used_count?: number
        }
        Update: {
          created_at?: string
          created_by?: string
          expires_at?: string
          household_id?: string
          id?: string
          max_uses?: number
          used_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "household_invites_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
        ]
      }
      household_members: {
        Row: {
          created_at: string
          display_name: string
          household_id: string
          invite_id: string | null
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          household_id: string
          invite_id?: string | null
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string
          household_id?: string
          invite_id?: string | null
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "household_members_household_id_fkey"
            columns: ["household_id"]
            isOneToOne: false
            referencedRelation: "households"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "household_members_invite_id_fkey"
            columns: ["invite_id"]
            isOneToOne: false
            referencedRelation: "household_invites"
            referencedColumns: ["id"]
          },
        ]
      }
      households: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_user_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_user_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_user_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      learning_events: {
        Row: {
          approved_count: number
          conflict_strategy: string | null
          created_at: string
          id: string
          kind: string
          left_alone_count: number
          local_dow: number | null
          local_hour: number | null
          moved_count: number
          offered_count: number
          restored_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_count?: number
          conflict_strategy?: string | null
          created_at?: string
          id?: string
          kind: string
          left_alone_count?: number
          local_dow?: number | null
          local_hour?: number | null
          moved_count?: number
          offered_count?: number
          restored_count?: number
          user_id: string
        }
        Update: {
          approved_count?: number
          conflict_strategy?: string | null
          created_at?: string
          id?: string
          kind?: string
          left_alone_count?: number
          local_dow?: number | null
          local_hour?: number | null
          moved_count?: number
          offered_count?: number
          restored_count?: number
          user_id?: string
        }
        Relationships: []
      }
      learning_settings: {
        Row: {
          accepted_at: string | null
          accepted_conflict_strategy: string | null
          created_at: string
          enabled: boolean
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_conflict_strategy?: string | null
          created_at?: string
          enabled?: boolean
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          accepted_at?: string | null
          accepted_conflict_strategy?: string | null
          created_at?: string
          enabled?: boolean
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_log: {
        Row: {
          acted_at: string | null
          action_taken: string | null
          body: string
          channels: string[]
          created_at: string
          dedupe_key: string
          emailed_at: string | null
          id: string
          kind: string
          seen_at: string | null
          snoozed_until: string | null
          target_id: string | null
          target_type: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acted_at?: string | null
          action_taken?: string | null
          body: string
          channels?: string[]
          created_at?: string
          dedupe_key: string
          emailed_at?: string | null
          id?: string
          kind: string
          seen_at?: string | null
          snoozed_until?: string | null
          target_id?: string | null
          target_type?: string | null
          title: string
          user_id: string
        }
        Update: {
          acted_at?: string | null
          action_taken?: string | null
          body?: string
          channels?: string[]
          created_at?: string
          dedupe_key?: string
          emailed_at?: string | null
          id?: string
          kind?: string
          seen_at?: string | null
          snoozed_until?: string | null
          target_id?: string | null
          target_type?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_prefs: {
        Row: {
          appointment_lead_min: number[]
          created_at: string
          default_prep_min: number
          default_travel_min: number
          email_enabled: boolean
          email_to: string | null
          id: string
          nudge_enabled: boolean
          nudge_interval_min: number
          overdue_grace_min: number
          overdue_tasks_enabled: boolean
          push_enabled: boolean
          quiet_end: string
          quiet_start: string
          timezone: string | null
          travel_buffer_min: number
          travel_mode: string
          travel_reminders_enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          appointment_lead_min?: number[]
          created_at?: string
          default_prep_min?: number
          default_travel_min?: number
          email_enabled?: boolean
          email_to?: string | null
          id?: string
          nudge_enabled?: boolean
          nudge_interval_min?: number
          overdue_grace_min?: number
          overdue_tasks_enabled?: boolean
          push_enabled?: boolean
          quiet_end?: string
          quiet_start?: string
          timezone?: string | null
          travel_buffer_min?: number
          travel_mode?: string
          travel_reminders_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          appointment_lead_min?: number[]
          created_at?: string
          default_prep_min?: number
          default_travel_min?: number
          email_enabled?: boolean
          email_to?: string | null
          id?: string
          nudge_enabled?: boolean
          nudge_interval_min?: number
          overdue_grace_min?: number
          overdue_tasks_enabled?: boolean
          push_enabled?: boolean
          quiet_end?: string
          quiet_start?: string
          timezone?: string | null
          travel_buffer_min?: number
          travel_mode?: string
          travel_reminders_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      onboarding_checklist: {
        Row: {
          completed_at: string | null
          dismissed_at: string | null
          first_seen_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          dismissed_at?: string | null
          first_seen_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_at?: string | null
          dismissed_at?: string | null
          first_seen_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      outlook_calendars: {
        Row: {
          account_id: string
          calendar_id: string
          can_edit: boolean
          color: string | null
          created_at: string
          id: string
          is_default: boolean
          name: string
          selected: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string
          calendar_id: string
          can_edit?: boolean
          color?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          selected?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string
          calendar_id?: string
          can_edit?: boolean
          color?: string | null
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          selected?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pending_calendar_deletions: {
        Row: {
          calendar_event_id: string
          calendar_id: string | null
          created_at: string
          id: string
          provider: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          calendar_event_id: string
          calendar_id?: string | null
          created_at?: string
          id?: string
          provider?: string
          user_id: string
        }
        Update: {
          calendar_event_id?: string
          calendar_id?: string | null
          created_at?: string
          id?: string
          provider?: string
          user_id?: string
        }
        Relationships: []
      }
      plan_runs: {
        Row: {
          applied_at: string
          changes: NonNullable<Json>
          created_at: string
          id: string
          kind: string
          plan_date: string
          preview_id: string | null
          summary: string
          undo_note: string | null
          undone_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          changes?: NonNullable<Json>
          created_at?: string
          id?: string
          kind?: string
          plan_date: string
          preview_id?: string | null
          summary?: string
          undo_note?: string | null
          undone_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          applied_at?: string
          changes?: NonNullable<Json>
          created_at?: string
          id?: string
          kind?: string
          plan_date?: string
          preview_id?: string | null
          summary?: string
          undo_note?: string | null
          undone_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      planner_profile_assignments: {
        Row: {
          created_at: string
          end_date: string
          id: string
          profile_id: string
          start_date: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_date: string
          id?: string
          profile_id: string
          start_date: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          end_date?: string
          id?: string
          profile_id?: string
          start_date?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "planner_profile_assignments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "planner_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      planner_profiles: {
        Row: {
          break_every_min: number
          break_length_min: number
          created_at: string
          default_meeting_min: number
          id: string
          is_default: boolean
          lunch_at: string
          lunch_length_min: number
          name: string
          notes: string | null
          updated_at: string
          user_id: string
          work_end: string
          work_start: string
        }
        ComputedFields: never
        Insert: {
          break_every_min?: number
          break_length_min?: number
          created_at?: string
          default_meeting_min?: number
          id?: string
          is_default?: boolean
          lunch_at?: string
          lunch_length_min?: number
          name: string
          notes?: string | null
          updated_at?: string
          user_id: string
          work_end?: string
          work_start?: string
        }
        Update: {
          break_every_min?: number
          break_length_min?: number
          created_at?: string
          default_meeting_min?: number
          id?: string
          is_default?: boolean
          lunch_at?: string
          lunch_length_min?: number
          name?: string
          notes?: string | null
          updated_at?: string
          user_id?: string
          work_end?: string
          work_start?: string
        }
        Relationships: []
      }
      push_server_config: {
        Row: {
          created_at: string
          id: number
          private_jwk: NonNullable<Json>
          public_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: number
          private_jwk: NonNullable<Json>
          public_key: string
        }
        Update: {
          created_at?: string
          id?: number
          private_jwk?: NonNullable<Json>
          public_key?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          last_seen_at: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          last_seen_at?: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          last_seen_at?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      routines: {
        Row: {
          active: boolean
          annual_day: number | null
          annual_month: number | null
          category: string
          commitment_type: string
          created_at: string
          days_of_week: number[]
          duration_min: number
          end_date: string | null
          frequency: string
          id: string
          is_all_day: boolean
          local_time: string
          location: string | null
          notes: string | null
          start_date: string
          timezone: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          annual_day?: number | null
          annual_month?: number | null
          category?: string
          commitment_type?: string
          created_at?: string
          days_of_week?: number[]
          duration_min?: number
          end_date?: string | null
          frequency?: string
          id?: string
          is_all_day?: boolean
          local_time: string
          location?: string | null
          notes?: string | null
          start_date?: string
          timezone?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          annual_day?: number | null
          annual_month?: number | null
          category?: string
          commitment_type?: string
          created_at?: string
          days_of_week?: number[]
          duration_min?: number
          end_date?: string | null
          frequency?: string
          id?: string
          is_all_day?: boolean
          local_time?: string
          location?: string | null
          notes?: string | null
          start_date?: string
          timezone?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sync_locks: {
        Row: {
          claimed_at: string
          lock_key: string
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string
          lock_key: string
          token: string
          user_id: string
        }
        Update: {
          claimed_at?: string
          lock_key?: string
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      sync_log: {
        Row: {
          calendar_id: string | null
          created_at: string
          detail: Json | null
          id: string
          kind: string
          level: string
          message: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          calendar_id?: string | null
          created_at?: string
          detail?: Json | null
          id?: string
          kind: string
          level?: string
          message: string
          user_id: string
        }
        Update: {
          calendar_id?: string | null
          created_at?: string
          detail?: Json | null
          id?: string
          kind?: string
          level?: string
          message?: string
          user_id?: string
        }
        Relationships: []
      }
      sync_settings: {
        Row: {
          auto_sync_enabled: boolean
          conflict_policy: string
          created_at: string
          gmail_sync_enabled: boolean
          id: string
          outlook_export_enabled: boolean
          outlook_mail_sync_enabled: boolean
          outlook_target_calendar_id: string | null
          selected_calendar_ids: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_sync_enabled?: boolean
          conflict_policy?: string
          created_at?: string
          gmail_sync_enabled?: boolean
          id?: string
          outlook_export_enabled?: boolean
          outlook_mail_sync_enabled?: boolean
          outlook_target_calendar_id?: string | null
          selected_calendar_ids?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_sync_enabled?: boolean
          conflict_policy?: string
          created_at?: string
          gmail_sync_enabled?: boolean
          id?: string
          outlook_export_enabled?: boolean
          outlook_mail_sync_enabled?: boolean
          outlook_target_calendar_id?: string | null
          selected_calendar_ids?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sync_state: {
        Row: {
          calendar_id: string | null
          created_at: string
          cursor: string | null
          events_seen: number
          id: string
          incomplete: boolean
          last_attempt_at: string | null
          last_error: string | null
          last_success_at: string | null
          last_synced_at: string | null
          pages_synced: number
          provider: string
          sync_token: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          calendar_id?: string | null
          created_at?: string
          cursor?: string | null
          events_seen?: number
          id?: string
          incomplete?: boolean
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          last_synced_at?: string | null
          pages_synced?: number
          provider: string
          sync_token?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          calendar_id?: string | null
          created_at?: string
          cursor?: string | null
          events_seen?: number
          id?: string
          incomplete?: boolean
          last_attempt_at?: string | null
          last_error?: string | null
          last_success_at?: string | null
          last_synced_at?: string | null
          pages_synced?: number
          provider?: string
          sync_token?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          created_at: string
          deadline: string | null
          energy: string
          estimated_min: number
          id: string
          notes: string | null
          priority: number
          scheduled_appointment_id: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deadline?: string | null
          energy?: string
          estimated_min?: number
          id?: string
          notes?: string | null
          priority?: number
          scheduled_appointment_id?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          deadline?: string | null
          energy?: string
          estimated_min?: number
          id?: string
          notes?: string | null
          priority?: number
          scheduled_appointment_id?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_scheduled_appointment_id_fkey"
            columns: ["scheduled_appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      trades_settings: {
        Row: {
          business_name: string
          communities: string[]
          created_at: string
          email_confirmation: boolean
          email_day_before: boolean
          email_morning_of: boolean
          intro: string
          logo_url: string | null
          phone: string | null
          policy_text: string
          radius_km: number | null
          service_area: string
          templates: NonNullable<Json>
          timezone: string
          travel_buffer_min: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          business_name?: string
          communities?: string[]
          created_at?: string
          email_confirmation?: boolean
          email_day_before?: boolean
          email_morning_of?: boolean
          intro?: string
          logo_url?: string | null
          phone?: string | null
          policy_text?: string
          radius_km?: number | null
          service_area?: string
          templates?: NonNullable<Json>
          timezone?: string
          travel_buffer_min?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          business_name?: string
          communities?: string[]
          created_at?: string
          email_confirmation?: boolean
          email_day_before?: boolean
          email_morning_of?: boolean
          intro?: string
          logo_url?: string | null
          phone?: string | null
          policy_text?: string
          radius_km?: number | null
          service_area?: string
          templates?: NonNullable<Json>
          timezone?: string
          travel_buffer_min?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      verification_documents: {
        Row: {
          content_type: string
          created_at: string
          filename: string
          id: string
          purpose: string
          size_bytes: number
          storage_path: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content_type: string
          created_at?: string
          filename: string
          id?: string
          purpose?: string
          size_bytes: number
          storage_path: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content_type?: string
          created_at?: string
          filename?: string
          id?: string
          purpose?: string
          size_bytes?: number
          storage_path?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      schedule_hub_events: {
        Row: {
          calendar_event_id: string | null
          calendar_id: string | null
          commitment_type: string | null
          created_at: string | null
          duration_min: number | null
          ends_at: string | null
          household_id: string | null
          household_visibility: string | null
          id: string | null
          is_all_day: boolean | null
          is_household_shared: boolean | null
          location: string | null
          notes: string | null
          privacy_level: string | null
          provider: string | null
          provider_account_id: string | null
          recurrence_rule: string | null
          shared_by_name: string | null
          source: string | null
          source_label: string | null
          starts_at: string | null
          sync_status: string | null
          timezone: string | null
          title: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      act_on_notification: {
        Args: {
          p_action: string
          p_notification_id: string
          p_snooze_minutes?: number
        }
        Returns: Json
      }
      apply_day_replan: {
        Args: { p_moves: Json; p_plan_date: string; p_preview_id: string }
        Returns: Json
      }
      chronos_has_plus: { Args: { p_user: string }; Returns: boolean }
      chronos_record_ai_use: {
        Args: { p_day: string; p_kind: string; p_user_id: string }
        Returns: number
      }
      claim_sync_lock: {
        Args: { p_lock_key: string; p_ttl_seconds: number }
        Returns: string
      }
      create_household: {
        Args: { p_display_name: string; p_name: string }
        Returns: string
      }
      create_household_invite: {
        Args: { p_household_id: string }
        Returns: string
      }
      delete_my_account: { Args: Record<PropertyKey, never>; Returns: Json }
      join_household: {
        Args: { p_display_name: string; p_invite_id: string }
        Returns: string
      }
      record_learning_event: {
        Args: {
          p_approved?: number
          p_conflict_strategy?: string
          p_kind: string
          p_left_alone?: number
          p_local_dow?: number
          p_local_hour?: number
          p_moved?: number
          p_offered?: number
          p_restored?: number
        }
        Returns: boolean
      }
      release_sync_lock: {
        Args: { p_lock_key: string; p_token: string }
        Returns: boolean
      }
      reset_learning_data: { Args: Record<PropertyKey, never>; Returns: Json }
      undo_plan_run: { Args: { p_run_id: string }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
