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
