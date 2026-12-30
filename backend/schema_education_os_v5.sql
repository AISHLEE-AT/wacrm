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
  target_app VARCHAR(16) NOT NULL DEFAULT 'tuto',
  track_key VARCHAR(40) NOT NULL DEFAULT 'class_10',
  school_board VARCHAR(24) NOT NULL DEFAULT 'TNSB',
  course_id VARCHAR(64) NOT NULL DEFAULT 'tnsb-ta-10',
  day_number INTEGER NOT NULL DEFAULT 1,
  hour_index INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE IF EXISTS public.tuto_admin_tg_sessions
  ADD COLUMN IF NOT EXISTS target_app VARCHAR(16) NOT NULL DEFAULT 'tuto';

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

CREATE TABLE IF NOT EXISTS public.testo_course_day_exams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id VARCHAR(64) NOT NULL,
  track_key VARCHAR(40) NOT NULL DEFAULT 'class_10',
  school_board VARCHAR(24) NOT NULL DEFAULT 'ALL',
  day_number INTEGER NOT NULL,
  hour_number INTEGER NOT NULL DEFAULT 1,
  exam_title VARCHAR(180) NOT NULL DEFAULT 'Day CBT Practice',
  exam_title_ta VARCHAR(180) DEFAULT '',
  subject VARCHAR(64) NOT NULL DEFAULT 'General',
  syllabus_scope TEXT DEFAULT '',
  exam_pattern VARCHAR(48) NOT NULL DEFAULT 'Standard CBT',
  duration_minutes INTEGER NOT NULL DEFAULT 20,
  positive_mark NUMERIC(5, 2) NOT NULL DEFAULT 1.0,
  negative_mark NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
  passing_pct INTEGER NOT NULL DEFAULT 40,
  strict_cbt BOOLEAN NOT NULL DEFAULT TRUE,
  max_violations INTEGER NOT NULL DEFAULT 3,
  shuffle_questions BOOLEAN NOT NULL DEFAULT TRUE,
  shuffle_options BOOLEAN NOT NULL DEFAULT TRUE,
  allow_calculator BOOLEAN NOT NULL DEFAULT FALSE,
  security_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  youtube_url TEXT DEFAULT '',
  notes_url TEXT DEFAULT '',
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by VARCHAR(64) DEFAULT 'admin',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (course_id, day_number, hour_number)
);

CREATE INDEX IF NOT EXISTS idx_testo_day_exams_lookup
  ON public.testo_course_day_exams (course_id, day_number, hour_number);

CREATE TABLE IF NOT EXISTS public.testo_cbt_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token VARCHAR(96) UNIQUE NOT NULL,
  user_phone VARCHAR(20) NOT NULL DEFAULT 'guest',
  learner_key VARCHAR(32) NOT NULL DEFAULT 'primary',
  user_name VARCHAR(120) NOT NULL DEFAULT 'AISOLOGY Scholar',
  course_id VARCHAR(64) NOT NULL DEFAULT 'school-std-10',
  track_key VARCHAR(40) NOT NULL DEFAULT 'class_10',
  school_board VARCHAR(24) NOT NULL DEFAULT 'TNSB',
  day_number INTEGER NOT NULL DEFAULT 1,
  hour_number INTEGER NOT NULL DEFAULT 1,
  exam_title VARCHAR(180) NOT NULL DEFAULT 'AISOLOGY CBT Assessment',
  strict_cbt BOOLEAN NOT NULL DEFAULT TRUE,
  max_violations INTEGER NOT NULL DEFAULT 3,
  duration_seconds INTEGER NOT NULL DEFAULT 1200,
  positive_mark NUMERIC(5, 2) NOT NULL DEFAULT 1.0,
  negative_mark NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
  passing_pct INTEGER NOT NULL DEFAULT 40,
  allow_calculator BOOLEAN NOT NULL DEFAULT FALSE,
  security_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  youtube_url TEXT DEFAULT '',
  question_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  responses JSONB NOT NULL DEFAULT '{}'::jsonb,
  violation_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  violation_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'in_progress',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '20 minutes',
  submitted_at TIMESTAMPTZ,
  score_summary JSONB NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE IF EXISTS public.testo_course_day_exams
  ADD COLUMN IF NOT EXISTS security_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE IF EXISTS public.testo_cbt_sessions
  ADD COLUMN IF NOT EXISTS security_config JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_testo_cbt_sessions_phone
  ON public.testo_cbt_sessions (user_phone, started_at DESC);


