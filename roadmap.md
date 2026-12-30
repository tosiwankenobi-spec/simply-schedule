# Chronos-V roadmap

Work one milestone at a time. Wait for the user to say "next" before starting each
milestone after Feature 1. Audit and preserve existing implementations before
rebuilding anything.

## Now

- [x] Replace the value of the stored Stripe secret key. New value saved through the
      secure form; preview checkout opened successfully. No payment was submitted.
- [x] Free owner Plus (grant list checked on the server) and Smart Scheduling
      (conflicts, next-free-slot suggestions, one-tap move with Undo). Built and
      checked in preview; not published. A move on a real Google Calendar or
      Outlook event has not been tried against the live provider yet.

- [x] Batch 2 (built and checked in preview, not published): public landing page at /,
      sync status + automatic retry with backoff + reconnect, booking polish (guest
      time zone, guest reminder emails, no-show follow-up), getting-started checklist.
      Not yet done against live services: a real reminder or no-show email send, and
      a real Outlook reconnect. Reminder emails start only after publishing.
- [x] Shared Google link limited to the owner accounts; the 407 copies in 17 other
      accounts were deleted with Jeff's approval.
- [x] Batch 3: Plus benefits enforced on the server with upgrade prompts and the
      pricing claims trimmed to match; per-person Google Calendar connection built
      and gated; booking link /book/jeff with guest confirmation email; SEO files;
      Outlook sync request fixed (real sync on the owner account succeeded).
- [ ] Waiting on Jeff: link a Google sign-in client (Google Cloud Console steps) so
      other people can connect their own Google Calendar. Until then it shows as
      "not available yet" for them.
- [ ] Not built: connecting Google Calendar from inside the Android app (works from
      the website); a Free account that already has two calendars keeps syncing both.

## 1. Per-user Microsoft Outlook sync — DONE

### Current validation request

- [ ] Verify workspace linkage, desktop sign-in/consent start and Android return handling.
- [ ] Repair confirmed account-routing and reconnect blockers; add synthetic integration coverage.
- [ ] Run automated checks; report genuine Microsoft consent limitations without publishing.
- [ ] Validate and repair Android Google return-to-app with secure session handoff; preserve web Google and Outlook flows, test, and document rebuild/configuration requirements without publishing.

Connect / status / reconnect / disconnect, calendar selection, calendarView delta
sync with pagination + resync fallback, two-way create/update/delete, provider-isolated
dedupe and deletion queue, encrypted service-role-only connection key storage,
tests + migration + advisors verified.

## 2. Replan Preview + Undo — DONE

Preview proposed schedule changes before applying, explain why each item moves,
protect fixed commitments, selective approval per change, dependable undo and audit trail.

## 3. Deadline and capacity forecasting — DONE

Workload vs available time, early warning of likely misses/overload, realistic scope
or scheduling recommendations.

## 4. Learning from user decisions — DONE

Learn from accepted / rejected / moved / shortened / deferred / completed plans.
Explainable, reversible, private, user-controllable.

## 5. Mobile capture and notification actions — DONE

Fast natural-language capture; actionable notifications (done, snooze, reschedule,
accept plan, open navigation); safe sync and offline handling.

## 6. Native device calendars — DONE

Explicit read-only mobile permission, per-calendar selection, local preview before
upload, dependable refresh/deduplication, and deletion limited to Chronos-V copies.

## 7. Outlook Smart Inbox — DONE

User-initiated read-only Outlook email scans, approval before adding, provider-isolated
deduplication, independently pausable access, and deletion limited to Chronos-V copies.

## 8. Google Calendar read-only push fix — DONE

Never push to calendars Google marks read-only; stop reporting those 403s as a
broken Google connection.

## 9. Email infrastructure for notify.verolane.ca — OPEN

Set up sender domain and email delivery for notification emails.

## 10. "Why this plan?" explanations — DONE

Tap any scheduled block to see why that time was chosen and what would change if
it moved. Builds on the existing placement reasons and replan preview.

## 11. Low-energy / emergency day mode — DONE

One tap for sick, overwhelmed, travelling, family emergency. Keep essentials,
postpone everything safe to move, with preview and undo.

Onboarding to first plan (3-minute /welcome with progress, calendar connect-or-skip,
inline first-task capture, sample day, clear next action on /today) shipped with 10–11.

## 12. Automatic task splitting — QUEUED

Break long tasks into realistic sessions that respect deadlines and dependencies.

## 13. Preparation assistant — QUEUED

Before an appointment: travel, documents, prep tasks, contacts, leave-by time.

## 14. Focus execution mode — QUEUED

One task at a time with timer and complete / extend / skip / replan actions.

## 15. Private availability sharing — QUEUED

Let someone book free time without seeing event names or private details.

## 16. Schedule reliability dashboard — QUEUED

Completion patterns, overloaded days, chronically delayed tasks, protected personal
time, planning-accuracy trend.

## 17. Recovery and synchronization centre — QUEUED

Per-calendar connection state, last sync, errors needing attention, pending uploads.

## Capability list to preserve and complete over time

- Universal schedule hub: Google Calendar, Outlook, device calendars, Gmail/Outlook
  email detection, manual events, tasks, appointments, reminders, birthdays, recurring
  commitments in one timeline.
- AI Daily Planner from appointments, deadlines, priorities, travel time, working
  hours, energy preferences, available gaps.
- Automatic replanning of flexible work after misses/surprises, never disturbing
  fixed commitments.
- "What should I do now?" based on time available, priority, location, energy, deadlines.
- Smart Inbox detecting appointments, reservations, meetings, deliveries, school
  events, renewals, deadlines from email — always ask before adding.
- Natural-language capture ("Dentist Thursday at 2", "find 90 minutes this week for taxes").
- Task + calendar fusion: tasks get real time blocks.
- Conflict prevention with least-disruptive alternatives.
- Travel intelligence: routes, buffers, leave-by times.
- Personal routines: medication, exercise, school pickup, meals, chores, bills, pet
  care, birthdays, anniversaries.
- Shared/family scheduling without exposing private details.
- Adaptive reminders tuned to importance, travel, modality, next-day commitments.
- Weekly Reset: what happened, what slipped, capacity risks, proposed next week.
- Privacy controls: what is read, why, what is stored, independent disconnect/delete
  per connection or imported copy.

## Standing constraints

Verolane visual system on desktop and mobile; accessible interactions; consent plus
preview/undo for consequential actions; strong RLS / service-role boundaries;
provider-safe data isolation; no secret leakage; focused tests; migration + advisor
verification on schema changes; no deployment without explicit approval; never
rewrite published history.
