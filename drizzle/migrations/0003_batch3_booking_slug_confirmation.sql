CREATE TABLE public.booking_link_slugs (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,30}$'),
  link_id uuid NOT NULL REFERENCES public.booking_links(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX booking_link_slugs_link_id_key ON public.booking_link_slugs (link_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.booking_link_slugs TO service_role;
ALTER TABLE public.booking_link_slugs ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.bookings
  ADD COLUMN confirmation_email_state text,
  ADD COLUMN confirmation_email_at timestamptz;