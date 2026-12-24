-- Mon intervenant marketplace schema.
-- All application writes are performed by the trusted server using service_role.
-- Never put a service_role key in browser code.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

-- Core tables
CREATE TABLE public.admin_audit (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  admin_id uuid,
  action text NOT NULL,
  target_id text NOT NULL,
  reason text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT admin_audit_pkey PRIMARY KEY (id)
);

CREATE TABLE public.admin_members (
  member_id uuid NOT NULL,
  granted_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT admin_members_pkey PRIMARY KEY (member_id)
);

CREATE TABLE public.admin_sessions (
  token_hash text NOT NULL,
  member_id uuid NOT NULL,
  expires bigint NOT NULL,
  CONSTRAINT admin_sessions_pkey PRIMARY KEY (token_hash)
);

CREATE TABLE public.availability (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  provider_id uuid NOT NULL,
  starts bigint NOT NULL,
  ends bigint NOT NULL,
  active smallint DEFAULT 1 NOT NULL,
  CONSTRAINT availability_active_check CHECK (active = ANY (ARRAY[0, 1])),
  CONSTRAINT availability_check CHECK (ends > starts),
  CONSTRAINT availability_pkey PRIMARY KEY (id)
);

CREATE TABLE public.billing_documents (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  issuer_id uuid NOT NULL,
  client_id uuid NOT NULL,
  kind text NOT NULL,
  number text NOT NULL,
  reference text NOT NULL,
  data text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  pdf bytea,
  CONSTRAINT billing_documents_issuer_id_number_key UNIQUE (issuer_id, number),
  CONSTRAINT billing_documents_job_id_kind_reference_key UNIQUE (job_id, kind, reference),
  CONSTRAINT billing_documents_pkey PRIMARY KEY (id)
);

CREATE TABLE public.billing_issuer_sequences (
  issuer_key text NOT NULL,
  year text NOT NULL,
  last_number integer NOT NULL,
  CONSTRAINT billing_issuer_sequences_last_number_check CHECK (last_number >= 0),
  CONSTRAINT billing_issuer_sequences_pkey PRIMARY KEY (issuer_key, year)
);

CREATE TABLE public.billing_profiles (
  member_id uuid NOT NULL,
  details text NOT NULL,
  mandate_at timestamp with time zone,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT billing_profiles_pkey PRIMARY KEY (member_id)
);

CREATE TABLE public.billing_snapshots (
  job_id uuid NOT NULL,
  data text NOT NULL,
  CONSTRAINT billing_snapshots_pkey PRIMARY KEY (job_id)
);

CREATE TABLE public.bookings (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  slot_id uuid NOT NULL,
  provider_id uuid NOT NULL,
  client_id uuid NOT NULL,
  starts bigint NOT NULL,
  ends bigint NOT NULL,
  status text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT bookings_check CHECK (ends > starts),
  CONSTRAINT bookings_pkey PRIMARY KEY (id)
);

CREATE TABLE public.discovery_counts (
  day date NOT NULL,
  event text NOT NULL,
  count bigint DEFAULT 0 NOT NULL,
  CONSTRAINT discovery_counts_count_check CHECK (count >= 0),
  CONSTRAINT discovery_counts_event_check CHECK (event = ANY (ARRAY['search'::text, 'profile_view'::text, 'favorite_add'::text])),
  CONSTRAINT discovery_counts_pkey PRIMARY KEY (day, event)
);

CREATE TABLE public.discovery_seed (
  id integer NOT NULL,
  CONSTRAINT discovery_seed_pkey PRIMARY KEY (id)
);

CREATE TABLE public.jobs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  owner_id uuid NOT NULL,
  recipient_id uuid,
  category text NOT NULL,
  city text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  status text DEFAULT 'open'::text NOT NULL,
  selected_offer uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  budget_min_cents integer,
  budget_max_cents integer,
  share_budget smallint DEFAULT 0 NOT NULL,
  urgency text DEFAULT 'flexible'::text NOT NULL,
  materials text DEFAULT 'a_preciser'::text NOT NULL,
  selected_option_id text,
  selected_extras text DEFAULT '[]'::text NOT NULL,
  selected_price_cents integer,
  CONSTRAINT jobs_budget_max_cents_check CHECK (budget_max_cents IS NULL OR budget_max_cents >= 50),
  CONSTRAINT jobs_budget_min_cents_check CHECK (budget_min_cents IS NULL OR budget_min_cents >= 50),
  CONSTRAINT jobs_check CHECK (budget_min_cents IS NULL OR budget_max_cents IS NULL OR budget_min_cents <= budget_max_cents),
  CONSTRAINT jobs_pkey PRIMARY KEY (id),
  CONSTRAINT jobs_selected_price_cents_check CHECK (selected_price_cents IS NULL OR selected_price_cents >= 0),
  CONSTRAINT jobs_share_budget_check CHECK (share_budget = ANY (ARRAY[0, 1]))
);

CREATE TABLE public.members (
  id uuid NOT NULL,
  email text NOT NULL,
  name text DEFAULT ''::text NOT NULL,
  city text DEFAULT ''::text NOT NULL,
  trades text DEFAULT '[]'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  verified_at timestamp with time zone,
  kind text DEFAULT 'particulier'::text NOT NULL,
  business_name text DEFAULT ''::text NOT NULL,
  business_address text DEFAULT ''::text NOT NULL,
  siret text DEFAULT ''::text NOT NULL,
  professional_status text DEFAULT 'pending'::text NOT NULL,
  terms_hash text DEFAULT ''::text NOT NULL,
  terms_at timestamp with time zone,
  suspended_at timestamp with time zone,
  CONSTRAINT members_kind_check CHECK (kind = ANY (ARRAY['professionnel'::text, 'particulier'::text])),
  CONSTRAINT members_pkey PRIMARY KEY (id)
);

CREATE TABLE public.messages (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  offer_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT messages_pkey PRIMARY KEY (id)
);

CREATE TABLE public.notification_outbox (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  notification_id uuid NOT NULL,
  member_id uuid NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  next_at bigint NOT NULL,
  lease_until bigint DEFAULT 0 NOT NULL,
  delivered_at timestamp with time zone,
  failed smallint DEFAULT 0 NOT NULL,
  CONSTRAINT notification_outbox_attempts_check CHECK (attempts >= 0),
  CONSTRAINT notification_outbox_failed_check CHECK (failed = ANY (ARRAY[0, 1])),
  CONSTRAINT notification_outbox_notification_id_key UNIQUE (notification_id),
  CONSTRAINT notification_outbox_pkey PRIMARY KEY (id)
);

CREATE TABLE public.notifications (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  member_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  read_at timestamp with time zone,
  CONSTRAINT notifications_pkey PRIMARY KEY (id)
);

CREATE TABLE public.offers (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  member_id uuid NOT NULL,
  price integer NOT NULL,
  message text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  price_cents integer,
  quote_data text,
  CONSTRAINT offers_job_id_member_id_key UNIQUE (job_id, member_id),
  CONSTRAINT offers_pkey PRIMARY KEY (id),
  CONSTRAINT offers_price_cents_check CHECK (price_cents IS NULL OR price_cents >= 0),
  CONSTRAINT offers_price_check CHECK (price >= 0)
);

CREATE TABLE public.payment_accounts (
  member_id uuid NOT NULL,
  stripe_account text NOT NULL,
  CONSTRAINT payment_accounts_pkey PRIMARY KEY (member_id),
  CONSTRAINT payment_accounts_stripe_account_key UNIQUE (stripe_account)
);

CREATE TABLE public.payment_events (
  id text NOT NULL,
  received_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT payment_events_pkey PRIMARY KEY (id)
);

CREATE TABLE public.payment_orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  provider_id uuid NOT NULL,
  stripe_account text NOT NULL,
  amount integer NOT NULL,
  fee integer NOT NULL,
  status text NOT NULL,
  session_id text,
  payment_intent text,
  generation integer DEFAULT 0 NOT NULL,
  paid_at timestamp with time zone,
  CONSTRAINT payment_orders_amount_check CHECK (amount >= 50),
  CONSTRAINT payment_orders_check CHECK (fee >= 0 AND fee <= amount),
  CONSTRAINT payment_orders_generation_check CHECK (generation >= 0),
  CONSTRAINT payment_orders_job_id_key UNIQUE (job_id),
  CONSTRAINT payment_orders_pkey PRIMARY KEY (id)
);

CREATE TABLE public.platform_billing_documents (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  kind text NOT NULL,
  number text NOT NULL,
  reference text NOT NULL,
  data text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  pdf bytea,
  CONSTRAINT platform_billing_documents_job_id_kind_reference_key UNIQUE (job_id, kind, reference),
  CONSTRAINT platform_billing_documents_number_key UNIQUE (number),
  CONSTRAINT platform_billing_documents_pkey PRIMARY KEY (id)
);

CREATE TABLE public.platform_billing_sequences (
  year text NOT NULL,
  last_number integer NOT NULL,
  CONSTRAINT platform_billing_sequences_last_number_check CHECK (last_number >= 0),
  CONSTRAINT platform_billing_sequences_pkey PRIMARY KEY (year)
);

CREATE TABLE public.provider_favorites (
  member_id uuid NOT NULL,
  provider_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT provider_favorites_check CHECK (member_id <> provider_id),
  CONSTRAINT provider_favorites_pkey PRIMARY KEY (member_id, provider_id)
);

CREATE TABLE public.reports (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  member_id uuid NOT NULL,
  reason text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  resolved_at timestamp with time zone,
  CONSTRAINT reports_job_id_member_id_key UNIQUE (job_id, member_id),
  CONSTRAINT reports_pkey PRIMARY KEY (id)
);

CREATE TABLE public.reviews (
  job_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  provider_id uuid NOT NULL,
  rating smallint NOT NULL,
  comment text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  hidden smallint DEFAULT 0 NOT NULL,
  public_id uuid DEFAULT gen_random_uuid() NOT NULL,
  CONSTRAINT reviews_hidden_check CHECK (hidden = ANY (ARRAY[0, 1])),
  CONSTRAINT reviews_pkey PRIMARY KEY (job_id),
  CONSTRAINT reviews_public_id_key UNIQUE (public_id),
  CONSTRAINT reviews_rating_check CHECK (rating >= 1 AND rating <= 5)
);

CREATE TABLE public.service_disputes (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  job_id uuid NOT NULL,
  order_id uuid NOT NULL,
  opened_by uuid NOT NULL,
  reason text NOT NULL,
  status text NOT NULL,
  refund_amount integer,
  stripe_refund text,
  decision text,
  decided_by uuid,
  decision_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT service_disputes_job_id_key UNIQUE (job_id),
  CONSTRAINT service_disputes_pkey PRIMARY KEY (id),
  CONSTRAINT service_disputes_refund_amount_check CHECK (refund_amount IS NULL OR refund_amount >= 0),
  CONSTRAINT service_disputes_stripe_refund_key UNIQUE (stripe_refund)
);

CREATE TABLE public.support_tickets (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  email text NOT NULL,
  category text NOT NULL,
  reference text DEFAULT ''::text NOT NULL,
  body text NOT NULL,
  status text DEFAULT 'open'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT support_tickets_pkey PRIMARY KEY (id)
);

CREATE TABLE public.trade_catalog (
  name text NOT NULL,
  normalized text NOT NULL,
  active smallint DEFAULT 1 NOT NULL,
  CONSTRAINT trade_catalog_active_check CHECK (active = ANY (ARRAY[0, 1])),
  CONSTRAINT trade_catalog_normalized_key UNIQUE (normalized),
  CONSTRAINT trade_catalog_pkey PRIMARY KEY (name)
);

-- Foreign keys are added after all tables to keep creation order independent.
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES members(id);
ALTER TABLE public.admin_members ADD CONSTRAINT admin_members_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id);
ALTER TABLE public.admin_sessions ADD CONSTRAINT admin_sessions_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE public.availability ADD CONSTRAINT availability_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES members(id);
ALTER TABLE public.billing_documents ADD CONSTRAINT billing_documents_client_id_fkey FOREIGN KEY (client_id) REFERENCES members(id);
ALTER TABLE public.billing_documents ADD CONSTRAINT billing_documents_issuer_id_fkey FOREIGN KEY (issuer_id) REFERENCES members(id);
ALTER TABLE public.billing_documents ADD CONSTRAINT billing_documents_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.billing_profiles ADD CONSTRAINT billing_profiles_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE public.billing_snapshots ADD CONSTRAINT billing_snapshots_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.bookings ADD CONSTRAINT bookings_client_id_fkey FOREIGN KEY (client_id) REFERENCES members(id);
ALTER TABLE public.bookings ADD CONSTRAINT bookings_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.bookings ADD CONSTRAINT bookings_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES members(id);
ALTER TABLE public.bookings ADD CONSTRAINT bookings_slot_id_fkey FOREIGN KEY (slot_id) REFERENCES availability(id);
ALTER TABLE public.jobs ADD CONSTRAINT jobs_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES members(id);
ALTER TABLE public.jobs ADD CONSTRAINT jobs_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES members(id);
ALTER TABLE public.members ADD CONSTRAINT members_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.messages ADD CONSTRAINT messages_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE;
ALTER TABLE public.messages ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES members(id);
ALTER TABLE public.notification_outbox ADD CONSTRAINT notification_outbox_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE public.notification_outbox ADD CONSTRAINT notification_outbox_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE public.offers ADD CONSTRAINT offers_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE;
ALTER TABLE public.offers ADD CONSTRAINT offers_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id);
ALTER TABLE public.payment_accounts ADD CONSTRAINT payment_accounts_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE public.payment_orders ADD CONSTRAINT payment_orders_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.payment_orders ADD CONSTRAINT payment_orders_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES members(id);
ALTER TABLE public.payment_orders ADD CONSTRAINT payment_orders_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES members(id);
ALTER TABLE public.platform_billing_documents ADD CONSTRAINT platform_billing_documents_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.platform_billing_documents ADD CONSTRAINT platform_billing_documents_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES members(id);
ALTER TABLE public.provider_favorites ADD CONSTRAINT provider_favorites_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE public.provider_favorites ADD CONSTRAINT provider_favorites_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE public.reports ADD CONSTRAINT reports_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.reports ADD CONSTRAINT reports_member_id_fkey FOREIGN KEY (member_id) REFERENCES members(id);
ALTER TABLE public.reviews ADD CONSTRAINT reviews_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.reviews ADD CONSTRAINT reviews_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES members(id);
ALTER TABLE public.reviews ADD CONSTRAINT reviews_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES members(id);
ALTER TABLE public.service_disputes ADD CONSTRAINT service_disputes_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES members(id);
ALTER TABLE public.service_disputes ADD CONSTRAINT service_disputes_job_id_fkey FOREIGN KEY (job_id) REFERENCES jobs(id);
ALTER TABLE public.service_disputes ADD CONSTRAINT service_disputes_opened_by_fkey FOREIGN KEY (opened_by) REFERENCES members(id);
ALTER TABLE public.service_disputes ADD CONSTRAINT service_disputes_order_id_fkey FOREIGN KEY (order_id) REFERENCES payment_orders(id);

-- Supporting indexes
CREATE INDEX admin_audit_created ON public.admin_audit USING btree (created_at DESC);
CREATE INDEX admin_sessions_member_expires ON public.admin_sessions USING btree (member_id, expires);
CREATE INDEX availability_provider_starts ON public.availability USING btree (provider_id, starts) WHERE (active = 1);
CREATE INDEX billing_documents_client_created ON public.billing_documents USING btree (client_id, created_at DESC);
CREATE INDEX billing_documents_issuer_created ON public.billing_documents USING btree (issuer_id, created_at DESC);
CREATE UNIQUE INDEX bookings_active_job ON public.bookings USING btree (job_id) WHERE (status = 'booked'::text);
CREATE INDEX bookings_client_time ON public.bookings USING btree (client_id, starts, ends);
CREATE INDEX bookings_provider_time ON public.bookings USING btree (provider_id, starts, ends);
CREATE INDEX jobs_owner_created ON public.jobs USING btree (owner_id, created_at DESC);
CREATE INDEX jobs_recipient ON public.jobs USING btree (recipient_id) WHERE (recipient_id IS NOT NULL);
CREATE INDEX jobs_status_created ON public.jobs USING btree (status, created_at DESC);
CREATE UNIQUE INDEX members_email_lower_unique ON public.members USING btree (lower(email));
CREATE INDEX messages_offer_created ON public.messages USING btree (offer_id, created_at);
CREATE INDEX notification_outbox_due ON public.notification_outbox USING btree (failed, delivered_at, next_at, lease_until);
CREATE INDEX notifications_member_created ON public.notifications USING btree (member_id, created_at DESC);
CREATE INDEX offers_job_created ON public.offers USING btree (job_id, created_at);
CREATE INDEX payment_orders_status ON public.payment_orders USING btree (status);
CREATE INDEX provider_favorites_provider ON public.provider_favorites USING btree (provider_id);
CREATE INDEX reviews_provider_visible ON public.reviews USING btree (provider_id, created_at DESC) WHERE (hidden = 0);
CREATE INDEX service_disputes_status_created ON public.service_disputes USING btree (status, created_at DESC);
CREATE INDEX support_tickets_status_created ON public.support_tickets USING btree (status, created_at DESC);

-- Row Level Security is enabled for every public table.
ALTER TABLE public.admin_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_issuer_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discovery_seed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_billing_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_billing_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_catalog ENABLE ROW LEVEL SECURITY;

-- The client can read and update only its own profile.
CREATE POLICY members_select_self ON public.members AS PERMISSIVE FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = id));
CREATE POLICY members_update_self ON public.members AS PERMISSIVE FOR UPDATE TO authenticated USING ((( SELECT auth.uid() AS uid) = id)) WITH CHECK ((( SELECT auth.uid() AS uid) = id));

-- Initial trade catalog
INSERT INTO public.trade_catalog(name, normalized, active) VALUES
  ('Autres services','autres services',1),
  ('Carrelage','carrelage',1),
  ('Climatisation et chauffage','climatisation et chauffage',1),
  ('Déménagement','demenagement',1),
  ('Électricité','electricite',1),
  ('Informatique','informatique',1),
  ('Installation de cuisine','installation de cuisine',1),
  ('Jardinage','jardinage',1),
  ('Maçonnerie','maconnerie',1),
  ('Ménage','menage',1),
  ('Menuiserie','menuiserie',1),
  ('Montage de meubles','montage de meubles',1),
  ('Peinture','peinture',1),
  ('Plomberie','plomberie',1),
  ('Rénovation','renovation',1),
  ('Services à la personne','services a la personne',1)
ON CONFLICT (normalized) DO NOTHING;

INSERT INTO public.discovery_seed(id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Profile synchronization with Supabase Auth
CREATE OR REPLACE FUNCTION private.handle_auth_user_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.members
     set email = lower(coalesce(new.email,'')),
         verified_at = new.email_confirmed_at
   where id = new.id
     and (email is distinct from lower(coalesce(new.email,'')) or verified_at is distinct from new.email_confirmed_at);
  return new;
end;
$function$


CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.members(id,email,name,city,trades,created_at,verified_at,kind,terms_hash,terms_at)
  values (
    new.id,
    lower(coalesce(new.email,'')),
    left(coalesce(new.raw_user_meta_data ->> 'name',''),60),
    left(coalesce(new.raw_user_meta_data ->> 'city',''),80),
    case when jsonb_typeof(new.raw_user_meta_data -> 'trades')='array'
      then (new.raw_user_meta_data -> 'trades')::text else '[]' end,
    coalesce(new.created_at,now()),
    new.email_confirmed_at,
    case when new.raw_user_meta_data ->> 'kind'='professionnel'
      then 'professionnel' else 'particulier' end,
    left(coalesce(new.raw_user_meta_data ->> 'termsHash',''),128),
    nullif(new.raw_user_meta_data ->> 'termsAt','')::timestamptz
  );
  return new;
end;
$function$


REVOKE EXECUTE ON FUNCTION private.handle_auth_user_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION private.handle_new_auth_user() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION private.handle_new_auth_user();
CREATE TRIGGER on_auth_user_updated AFTER UPDATE OF email, email_confirmed_at ON auth.users FOR EACH ROW EXECUTE FUNCTION private.handle_auth_user_update();

-- API access: no direct anonymous access to business tables.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT ON public.members TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;
