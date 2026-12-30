-- schema_360_ecosystem.sql
-- 360-Degree Family Budget, Business Khata/Udhaar & Automated WhatsApp/App Reminders

CREATE TABLE IF NOT EXISTS public.family_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  family_id UUID,
  hub_scope TEXT NOT NULL DEFAULT 'family', -- family | student | agriculture | entrepreneur
  entry_type TEXT NOT NULL DEFAULT 'expense', -- expense | income | udhaar_give | udhaar_paid | shg_saving
  category TEXT NOT NULL DEFAULT 'general',
  party_name TEXT,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_ledger_phone ON public.family_ledger(phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_family_ledger_scope ON public.family_ledger(phone, hub_scope);

CREATE TABLE IF NOT EXISTS public.family_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  family_id UUID,
  hub_scope TEXT NOT NULL DEFAULT 'family',
  title TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  repeat_rule TEXT DEFAULT 'once', -- once | daily | monthly
  sent BOOLEAN NOT NULL DEFAULT FALSE,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_reminders_due ON public.family_reminders(sent, completed, due_at);
CREATE INDEX IF NOT EXISTS idx_family_reminders_phone ON public.family_reminders(phone, created_at DESC);

-- 12-Hour Interactive WhatsApp Session-Active Pulse tracking (keeps 24h Customer Service Window alive via high-utility 1-tap user inputs)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_pulse_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_pulse_interval_hours INTEGER NOT NULL DEFAULT 12;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_wa_checkin_sent_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_checkin_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.wa_session_pulses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  active_hub TEXT NOT NULL DEFAULT 'family',
  slot_label TEXT NOT NULL DEFAULT '12h_checkin',
  question_text TEXT NOT NULL,
  responded BOOLEAN NOT NULL DEFAULT FALSE,
  response_action TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_wa_session_pulses_phone ON public.wa_session_pulses(phone, sent_at DESC);

-- Hourly Registered Family Event Engine (06:00 - 22:00 IST personalized per household & custom events)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_hourly_mode TEXT NOT NULL DEFAULT 'smart_4slots';

CREATE TABLE IF NOT EXISTS public.family_hourly_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  family_id UUID,
  ist_hour INTEGER NOT NULL CHECK (ist_hour >= 0 AND ist_hour <= 23),
  hub_scope TEXT NOT NULL DEFAULT 'family',
  event_code TEXT NOT NULL,
  title TEXT NOT NULL,
  title_ta TEXT,
  prompt_text TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  is_custom BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (phone, ist_hour, event_code)
);

CREATE INDEX IF NOT EXISTS idx_family_hourly_events_lookup ON public.family_hourly_events(phone, ist_hour, enabled);

CREATE TABLE IF NOT EXISTS public.wa_hourly_event_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  event_date_ist DATE NOT NULL,
  ist_hour INTEGER NOT NULL,
  hub_scope TEXT NOT NULL DEFAULT 'family',
  title TEXT NOT NULL,
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  response_action TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at TIMESTAMPTZ,
  UNIQUE (phone, event_date_ist, ist_hour)
);

CREATE INDEX IF NOT EXISTS idx_wa_hourly_logs_phone ON public.wa_hourly_event_logs(phone, sent_at DESC);

-- Direct Shop / Service UPI + QR Order & Payment Facilitation
ALTER TABLE public.rento_machinery ADD COLUMN IF NOT EXISTS upi_id TEXT;

CREATE TABLE IF NOT EXISTS public.shop_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no TEXT UNIQUE NOT NULL,
  order_type TEXT NOT NULL DEFAULT 'product', -- product | service | rento | ride | invoice
  buyer_phone VARCHAR(20) NOT NULL,
  buyer_name TEXT,
  seller_phone VARCHAR(20) NOT NULL,
  seller_whatsapp VARCHAR(20),
  seller_name TEXT NOT NULL,
  seller_upi TEXT,
  has_verified_upi BOOLEAN NOT NULL DEFAULT FALSE,
  item_id TEXT,
  item_title TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gst_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  upi_link TEXT,
  qr_url TEXT,
  pay_page_url TEXT,
  payment_method TEXT DEFAULT 'pending', -- pending | upi_qr | upi_cell | upi_intent | wa_pay | cod
  payment_status TEXT NOT NULL DEFAULT 'pending', -- pending | submitted | paid | cod | cancelled
  utr_ref TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_orders_buyer ON public.shop_orders(buyer_phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_shop_orders_seller ON public.shop_orders(seller_phone, created_at DESC);

-- Registered Family Business & Entrepreneur Directory (Discoverable & Usable by ALL Registered Families)
CREATE TABLE IF NOT EXISTS public.business_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_phone VARCHAR(20) UNIQUE NOT NULL,
  family_id UUID,
  owner_name TEXT,
  shop_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'kirana_grocery',
  services_offered TEXT,
  upi_id TEXT,
  udyam_no TEXT,
  gst_no TEXT,
  pincode VARCHAR(10),
  district TEXT,
  taluk TEXT,
  village TEXT,
  address_landmark TEXT,
  open_hours TEXT DEFAULT '07:00 AM - 09:00 PM',
  home_delivery BOOLEAN NOT NULL DEFAULT TRUE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  rating_avg NUMERIC(3, 2) NOT NULL DEFAULT 5.00,
  rating_count INTEGER NOT NULL DEFAULT 0,
  total_orders INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_profiles_geo ON public.business_profiles(pincode, district, active);

CREATE TABLE IF NOT EXISTS public.business_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_phone VARCHAR(20) NOT NULL,
  reviewer_phone VARCHAR(20) NOT NULL,
  reviewer_name TEXT,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  review_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_reviews_biz ON public.business_reviews(business_phone, created_at DESC);

-- Universal Location Pincode Classification & Indexes across operational tables
ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS pincode VARCHAR(10);
ALTER TABLE public.family_ledger ADD COLUMN IF NOT EXISTS pincode VARCHAR(10);
ALTER TABLE public.family_reminders ADD COLUMN IF NOT EXISTS pincode VARCHAR(10);
ALTER TABLE public.family_hourly_events ADD COLUMN IF NOT EXISTS pincode VARCHAR(10);
ALTER TABLE public.tuto_student_profiles ADD COLUMN IF NOT EXISTS pincode VARCHAR(10);

CREATE INDEX IF NOT EXISTS idx_shop_orders_pincode ON public.shop_orders(pincode);
CREATE INDEX IF NOT EXISTS idx_family_ledger_pincode ON public.family_ledger(pincode);
CREATE INDEX IF NOT EXISTS idx_market_listings_pincode ON public.market_listings(pincode);
CREATE INDEX IF NOT EXISTS idx_rento_machinery_pincode ON public.rento_machinery(pincode);
CREATE INDEX IF NOT EXISTS idx_citizen_petitions_pincode ON public.citizen_petitions(pincode);
CREATE INDEX IF NOT EXISTS idx_tuto_student_profiles_pincode ON public.tuto_student_profiles(pincode);

-- Safe Pincode Backfill from registered Families / Profiles
UPDATE public.shop_orders o SET pincode = COALESCE(
  (SELECT b.pincode FROM public.business_profiles b WHERE b.owner_phone = o.seller_phone LIMIT 1),
  (SELECT f.pincode FROM public.families f WHERE f.head_phone = o.buyer_phone LIMIT 1),
  (SELECT p.pincode FROM public.profiles p WHERE p.phone = o.buyer_phone LIMIT 1)
) WHERE o.pincode IS NULL;

UPDATE public.family_ledger l SET pincode = COALESCE(
  (SELECT f.pincode FROM public.families f WHERE f.head_phone = l.phone LIMIT 1),
  (SELECT p.pincode FROM public.profiles p WHERE p.phone = l.phone LIMIT 1)
) WHERE l.pincode IS NULL;

UPDATE public.tuto_student_profiles sp SET pincode = COALESCE(
  (SELECT f.pincode FROM public.families f WHERE f.head_phone = sp.user_phone LIMIT 1),
  (SELECT p.pincode FROM public.profiles p WHERE p.phone = sp.user_phone LIMIT 1)
) WHERE sp.pincode IS NULL;

-- 3-Tier Pincode Admin & Manager Governance (Cell Number + 6-Digit Pincode)
CREATE TABLE IF NOT EXISTS public.pincode_staff_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('app_admin', 'pincode_admin', 'pincode_manager')),
  pincode VARCHAR(10) NOT NULL DEFAULT 'ALL',
  sector TEXT NOT NULL DEFAULT 'all', -- all | family | business | student | agriculture | civic
  display_name TEXT,
  assigned_by_phone VARCHAR(20),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (phone, pincode, role)
);

CREATE INDEX IF NOT EXISTS idx_pincode_staff_lookup ON public.pincode_staff_roles(phone, active, pincode);

CREATE TABLE IF NOT EXISTS public.pincode_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_phone VARCHAR(20) NOT NULL,
  actor_role TEXT NOT NULL,
  pincode VARCHAR(10) NOT NULL,
  action TEXT NOT NULL,
  target_phone VARCHAR(20),
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pincode_audit_pin ON public.pincode_audit_logs(pincode, created_at DESC);

-- Seed Primary App Super Admin & All-Pincode Admin (9486335870) + WABA Admin (6381029380)
INSERT INTO public.pincode_staff_roles (phone, role, pincode, sector, display_name, assigned_by_phone, active)
VALUES
  ('9486335870', 'app_admin', 'ALL', 'all', 'AdmRAJA (App & All-Pincode Admin)', '9486335870', TRUE),
  ('9486335870', 'pincode_admin', 'ALL', 'all', 'AdmRAJA (All-Pincode Admin)', '9486335870', TRUE),
  ('6381029380', 'app_admin', 'ALL', 'all', 'Admin-RAJA (Root WABA Admin)', '9486335870', TRUE)
ON CONFLICT (phone, pincode, role) DO UPDATE SET active = TRUE, updated_at = NOW();

UPDATE public.users SET role = 'admin' WHERE phone_number = '9486335870';
UPDATE public.profiles SET role = 'admin' WHERE phone = '9486335870' OR whatsapp = '9486335870';

-- User-Base Daily Execution Controls, Quiet Hours & Template Wakeup Ledger
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_quiet_start INTEGER NOT NULL DEFAULT 22;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_quiet_end INTEGER NOT NULL DEFAULT 6;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_preferred_lang TEXT NOT NULL DEFAULT 'bi';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_template_wakeup_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_last_template_wakeup_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_last_daily_exec_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.wa_daily_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exec_date_ist DATE NOT NULL,
  ist_hour INTEGER NOT NULL,
  slot_key TEXT NOT NULL,
  phone VARCHAR(20) NOT NULL,
  pincode VARCHAR(10),
  hub_scope TEXT NOT NULL DEFAULT 'family',
  plan_mode TEXT NOT NULL DEFAULT 'smart_4slots',
  channel TEXT NOT NULL DEFAULT 'interactive_24h', -- interactive_24h | template_utility | skipped_outside_24h | skipped_quiet_hours
  template_name TEXT,
  meta_message_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'queued', -- queued | sent | delivered | read | replied | failed | skipped_outside_24h
  error_code TEXT,
  error_detail TEXT,
  replied_action TEXT,
  dispatched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  replied_at TIMESTAMPTZ,
  UNIQUE (phone, exec_date_ist, slot_key)
);

CREATE INDEX IF NOT EXISTS idx_wa_daily_exec_date_pin ON public.wa_daily_executions(exec_date_ist DESC, pincode, delivery_status);
CREATE INDEX IF NOT EXISTS idx_wa_daily_exec_msgid ON public.wa_daily_executions(meta_message_id) WHERE meta_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.wa_daily_campaign_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exec_date_ist DATE NOT NULL,
  ist_hour INTEGER NOT NULL,
  trigger_source TEXT NOT NULL DEFAULT 'cron_tick', -- cron_tick | manual_admin | api_tick
  actor_phone VARCHAR(20),
  pincode_scope VARCHAR(10) NOT NULL DEFAULT 'ALL',
  total_users_scanned INTEGER NOT NULL DEFAULT 0,
  eligible_24h_count INTEGER NOT NULL DEFAULT 0,
  dispatched_interactive INTEGER NOT NULL DEFAULT 0,
  dispatched_template INTEGER NOT NULL DEFAULT 0,
  skipped_outside_24h INTEGER NOT NULL DEFAULT 0,
  skipped_paused INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  summary_json JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_daily_campaigns_recent ON public.wa_daily_campaign_runs(created_at DESC, pincode_scope);

-- Facebook / Instagram Click-to-WhatsApp & Lead Form Attribution -> Pincode & Role Registration Funnel
CREATE TABLE IF NOT EXISTS public.fb_ad_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) UNIQUE NOT NULL,
  whatsapp VARCHAR(20),
  full_name TEXT,
  pincode VARCHAR(10),
  district TEXT,
  village TEXT,
  lead_source TEXT NOT NULL DEFAULT 'ctwa_ad', -- ctwa_ad | fb_lead_form | wa_deeplink | organic
  ad_id TEXT,
  campaign_name TEXT,
  ad_headline TEXT,
  ad_body TEXT,
  ctwa_clid TEXT,
  source_url TEXT,
  meta_leadgen_id TEXT,
  intended_role TEXT NOT NULL DEFAULT 'unknown', -- business | farmer | student | family | unknown
  registered_role TEXT NOT NULL DEFAULT 'pending', -- business | farmer | student | family | pending
  funnel_stage TEXT NOT NULL DEFAULT 'clicked_ad', -- clicked_ad | pincode_pinned | role_selected | completed_registration
  role_details JSONB DEFAULT '{}'::jsonb,
  assigned_pincode_admin VARCHAR(20) DEFAULT '9486335870',
  registered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fb_ad_leads_pin ON public.fb_ad_leads(pincode, funnel_stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fb_ad_leads_role ON public.fb_ad_leads(intended_role, registered_role, created_at DESC);
