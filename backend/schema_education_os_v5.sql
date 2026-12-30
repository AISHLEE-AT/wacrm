-- ============================================================================
-- AISOLOGY Education OS v5 Schema
-- 365-Day Holiday/Festival Calendar, Day-Unlock Progression &
-- Class-Wise Hourly/Daily Telegram Alerts
-- Additive & idempotent. Zero destructive drops.
-- ============================================================================

ALTER TABLE IF EXISTS public.tuto_student_profiles
  ADD COLUMN IF NOT EXISTS unlocked_day INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS tg_alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS tg_hourly_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS tg_daily_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS tg_alert_start_hour INTEGER NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS tg_alert_end_hour INTEGER NOT NULL DEFAULT 22,
  ADD COLUMN IF NOT EXISTS tg_paused_date DATE;

CREATE TABLE IF NOT EXISTS public.edu_telegram_alert_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  chat_id VARCHAR(64) NOT NULL,
  alert_date DATE NOT NULL,
  alert_kind VARCHAR(32) NOT NULL,
  hour_slot INTEGER NOT NULL DEFAULT 0,
  course_id VARCHAR(64) NOT NULL DEFAULT 'school-std-10',
  track_key VARCHAR(48),
  day_number INTEGER NOT NULL DEFAULT 1,
  missing_hours INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  delivered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_phone, alert_date, alert_kind, hour_slot)
);

CREATE INDEX IF NOT EXISTS idx_edu_tg_alerts_phone_date
  ON public.edu_telegram_alert_logs (user_phone, alert_date DESC);

CREATE TABLE IF NOT EXISTS public.edu_family_learners (
  id SERIAL PRIMARY KEY,
  family_phone VARCHAR(20) NOT NULL,
  learner_key VARCHAR(64) NOT NULL,
  learner_name VARCHAR(120) NOT NULL,
  track_key VARCHAR(48) NOT NULL DEFAULT 'class_10',
  school_board VARCHAR(24) NOT NULL DEFAULT 'TNSB',
  course_id VARCHAR(64) NOT NULL DEFAULT 'tnsb-ta-10',
  exam_term VARCHAR(32) NOT NULL DEFAULT 'annual',
  unlocked_day INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(family_phone, learner_key)
);

CREATE INDEX IF NOT EXISTS idx_edu_family_learners_phone
  ON public.edu_family_learners (family_phone, is_active DESC, updated_at DESC);

ALTER TABLE IF EXISTS public.tuto_course_day_plans
  ADD COLUMN IF NOT EXISTS hourly_slots JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS updated_by VARCHAR(64),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.tuto_admin_tg_sessions (
  chat_id VARCHAR(64) PRIMARY KEY,
  admin_phone VARCHAR(20),
  track_key VARCHAR(40) NOT NULL DEFAULT 'class_10',
  school_board VARCHAR(24) NOT NULL DEFAULT 'TNSB',
  course_id VARCHAR(64) NOT NULL DEFAULT 'tnsb-ta-10',
  day_number INTEGER NOT NULL DEFAULT 1,
  hour_index INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tuto_admin_telegram_alerts (
  id SERIAL PRIMARY KEY,
  admin_chat_id VARCHAR(64) NOT NULL,
  alert_date DATE NOT NULL DEFAULT CURRENT_DATE,
  course_id VARCHAR(64) NOT NULL,
  track_key VARCHAR(40) NOT NULL,
  school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
  day_number INTEGER NOT NULL,
  missing_hours JSONB NOT NULL DEFAULT '[]'::jsonb,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (admin_chat_id, alert_date, course_id, day_number)
);

