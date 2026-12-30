-- schema_supro_v2_upgrade.sql
-- Merged SuprO v2 Upgrades inside D:\w:
-- 1. Separate ₹99/mo per-service subscriptions + AISHLEE 1-month trial + 9486335870 UPI QR & AutoPay
-- 2. Ordered Missed Notification Queue + Wait + Call Fallback on expired 24h Meta window
-- 3. Virtual Area Pin Service Roles + 1 PAM per 100 Users capacity scaling
-- 4. Family & Student Tamil Diet Maintenance Logs
-- 5. 300-Day x 8-Session Tuition & Coaching Completion Tracker

-- ─── 1. SEPARATE PER-SERVICE SUBSCRIPTIONS (₹99/mo + AISHLEE + 9486335870 UPI) ───
CREATE TABLE IF NOT EXISTS public.service_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  family_id UUID,
  member_id UUID,
  service_code TEXT NOT NULL,
  service_name TEXT NOT NULL,
  monthly_price_inr INTEGER NOT NULL DEFAULT 99,
  status TEXT NOT NULL DEFAULT 'pending_payment', -- trial_active | pending_payment | active_paid | paused_expired
  promo_code_used TEXT,
  trial_started_at TIMESTAMPTZ,
  trial_ends_at TIMESTAMPTZ,
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  official_upi_mobile VARCHAR(20) NOT NULL DEFAULT '9486335870',
  official_upi_vpa TEXT NOT NULL DEFAULT '9486335870@upi',
  autopay_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  autopay_mandate_ref TEXT,
  autopay_upi_id TEXT,
  last_payment_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_service_sub_phone_service_member
  ON public.service_subscriptions (phone, service_code, COALESCE(member_id::text, 'HOUSEHOLD'));
CREATE INDEX IF NOT EXISTS idx_service_sub_phone ON public.service_subscriptions(phone, status);

CREATE TABLE IF NOT EXISTS public.subscription_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES public.service_subscriptions(id) ON DELETE CASCADE,
  phone VARCHAR(20) NOT NULL,
  amount_inr INTEGER NOT NULL DEFAULT 99,
  payment_mode TEXT NOT NULL, -- PROMO_AISHLEE | UPI_QR_9486335870 | UPI_AUTOPAY_9486335870
  official_upi_target VARCHAR(30) NOT NULL DEFAULT '9486335870',
  upi_link TEXT,
  utr_or_ref TEXT,
  status TEXT NOT NULL DEFAULT 'success',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sub_payments_phone ON public.subscription_payments(phone, created_at DESC);

-- ─── 2. WAIT + CALL OPTION + ORDERED MISSED NOTIFICATION QUEUE ──────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_wait_mode_on_expiry BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_call_fallback_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS wa_last_call_triggered_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.wa_missed_notifications_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  wa_id VARCHAR(24),
  sequence_no INTEGER NOT NULL DEFAULT 1,
  category TEXT NOT NULL DEFAULT 'GENERAL',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  call_fallback_offered BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'queued_waiting_wakeup', -- queued_waiting_wakeup | delivered
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_missed_queue_phone_status
  ON public.wa_missed_notifications_queue(phone, status, sequence_no ASC, created_at ASC);

-- ─── 3. VIRTUAL PIN SERVICE PERSONS & 1 PAM PER 100 USERS CAPACITY SLOTS ────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS assigned_pam_slot_id UUID;
ALTER TABLE public.families ADD COLUMN IF NOT EXISTS assigned_pam_slot_id UUID;

CREATE TABLE IF NOT EXISTS public.pin_area_service_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pincode VARCHAR(10) NOT NULL,
  role_type TEXT NOT NULL, -- PAM | TUTOR_SME | AGRI_COORDINATOR | VENDOR_LIAISON | DIET_ADVISOR | DELIVERY_SUPPORT
  slot_number INTEGER NOT NULL DEFAULT 1,
  capacity_limit INTEGER NOT NULL DEFAULT 100,
  assigned_count INTEGER NOT NULL DEFAULT 0,
  service_person_code TEXT UNIQUE NOT NULL,
  is_virtual BOOLEAN NOT NULL DEFAULT TRUE,
  person_name TEXT NOT NULL,
  phone VARCHAR(20) DEFAULT '',
  kyc_status TEXT NOT NULL DEFAULT 'virtual_seeded', -- virtual_seeded | appointed_verified | suspended
  appointed_by_phone VARCHAR(20),
  appointed_at TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pincode, role_type, slot_number)
);

CREATE INDEX IF NOT EXISTS idx_pin_service_slots_pin_role
  ON public.pin_area_service_slots(pincode, role_type, slot_number ASC);

-- ─── 4. FAMILY & STUDENT TAMIL DIET MAINTENANCE ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.family_diet_profiles (
  phone VARCHAR(20) PRIMARY KEY,
  diet_style TEXT NOT NULL DEFAULT 'Balanced Tamil Home',
  health_goal TEXT NOT NULL DEFAULT 'Student Focus & Family Wellness',
  allergies TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.family_diet_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20) NOT NULL,
  family_id UUID,
  member_id UUID,
  meal_type TEXT NOT NULL DEFAULT 'Lunch',
  food_description TEXT NOT NULL,
  estimated_calories INTEGER NOT NULL DEFAULT 420,
  protein_g NUMERIC(6, 1) NOT NULL DEFAULT 14.0,
  hydration_glasses INTEGER NOT NULL DEFAULT 3,
  ai_feedback TEXT NOT NULL DEFAULT '',
  pincode VARCHAR(10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_diet_logs_phone ON public.family_diet_logs(phone, created_at DESC);

-- ─── 5. 300-DAY x 8-SESSION PROGRESS TRACKING ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tuto_session_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  course_id TEXT NOT NULL,
  day_number INTEGER NOT NULL CHECK (day_number >= 1 AND day_number <= 300),
  session_number INTEGER NOT NULL CHECK (session_number >= 1 AND session_number <= 8),
  score_pct INTEGER,
  notes TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_phone, course_id, day_number, session_number)
);

CREATE INDEX IF NOT EXISTS idx_tuto_session_prog_phone ON public.tuto_session_progress(user_phone, course_id, day_number);
