-- ============================================================================
-- AISOLOGY Education OS v4 Schema (K-12, Entrance, TNPSC, UPSC + Daily Spoon-Feed)
-- Additive & idempotent. Zero destructive drops.
-- ============================================================================

ALTER TABLE IF EXISTS public.edu_question_bank
  ADD COLUMN IF NOT EXISTS book_source_ref VARCHAR(180),
  ADD COLUMN IF NOT EXISTS pyq_year INTEGER,
  ADD COLUMN IF NOT EXISTS pyq_exam VARCHAR(48),
  ADD COLUMN IF NOT EXISTS question_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE IF EXISTS public.tuto_student_profiles
  ADD COLUMN IF NOT EXISTS cohort_batch VARCHAR(64),
  ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(8) DEFAULT 'en';

CREATE INDEX IF NOT EXISTS idx_qbank_pyq ON public.edu_question_bank (pyq_exam, pyq_year DESC)
  WHERE pyq_exam IS NOT NULL;

-- 1. Daily 5-Step Guided "Spoon-Feed" Checklist per Learner
CREATE TABLE IF NOT EXISTS public.edu_spoonfeed_daily_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  plan_date DATE NOT NULL,
  track_key VARCHAR(48) NOT NULL,
  school_board VARCHAR(24) NOT NULL DEFAULT 'TNSB',
  day_number INTEGER NOT NULL DEFAULT 1,
  steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  completed_step_keys TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  completion_pct NUMERIC(5,2) NOT NULL DEFAULT 0.0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_phone, plan_date, track_key)
);

CREATE INDEX IF NOT EXISTS idx_spoonfeed_user_date
  ON public.edu_spoonfeed_daily_plans (user_phone, plan_date DESC);

-- 2. IAS Parliament & K-12 Daily Knowledge / Current Affairs Feed
CREATE TABLE IF NOT EXISTS public.edu_current_affairs_feed (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  feed_date DATE NOT NULL,
  scope VARCHAR(24) NOT NULL DEFAULT 'upsc',
  category_tag VARCHAR(64) NOT NULL,
  title_en TEXT NOT NULL,
  title_ta TEXT,
  prelim_bits_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  mains_insights_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  book_ref VARCHAR(180),
  source_label VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(feed_date, scope, category_tag, title_en)
);

CREATE INDEX IF NOT EXISTS idx_ca_feed_date_scope
  ON public.edu_current_affairs_feed (feed_date DESC, scope);

-- 3. Calendar-Locked Test Series (Prefit, Prestorming, I'M TOP, NTA Entrance, School Blueprints)
CREATE TABLE IF NOT EXISTS public.edu_test_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_code VARCHAR(64) UNIQUE NOT NULL,
  track_key VARCHAR(48) NOT NULL,
  series_type VARCHAR(32) NOT NULL,
  title_en VARCHAR(180) NOT NULL,
  title_ta VARCHAR(180),
  description TEXT,
  total_tests INTEGER NOT NULL DEFAULT 10,
  schedule_start DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.edu_test_series_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID REFERENCES public.edu_test_series(id) ON DELETE CASCADE,
  test_number INTEGER NOT NULL,
  title_en VARCHAR(200) NOT NULL,
  title_ta VARCHAR(200),
  syllabus_scope TEXT,
  book_references TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  unlock_date DATE NOT NULL DEFAULT CURRENT_DATE,
  duration_minutes INTEGER NOT NULL DEFAULT 20,
  question_count INTEGER NOT NULL DEFAULT 10,
  positive_mark NUMERIC(5,2) NOT NULL DEFAULT 2.0,
  negative_mark NUMERIC(5,2) NOT NULL DEFAULT 0.66,
  subject_filter VARCHAR(64),
  question_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(series_id, test_number)
);

CREATE INDEX IF NOT EXISTS idx_test_series_track
  ON public.edu_test_series (track_key, series_type);

-- 4. Per-Question Psychometric CBT Telemetry Logs
CREATE TABLE IF NOT EXISTS public.edu_test_question_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_result_id UUID,
  user_phone VARCHAR(20) NOT NULL,
  question_id VARCHAR(128) NOT NULL,
  subject VARCHAR(80) NOT NULL DEFAULT 'General',
  picked_option VARCHAR(16),
  correct_option VARCHAR(16),
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  time_spent_ms INTEGER NOT NULL DEFAULT 0,
  changed_answer BOOLEAN NOT NULL DEFAULT FALSE,
  marks_delta NUMERIC(5,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qlogs_phone_created
  ON public.edu_test_question_logs (user_phone, created_at DESC);

-- 5. Descriptive & Handwritten Mains Copy Evaluation Submissions
CREATE TABLE IF NOT EXISTS public.edu_mains_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  track_key VARCHAR(48) NOT NULL,
  paper_code VARCHAR(48) NOT NULL DEFAULT 'GS-1',
  question_text TEXT NOT NULL,
  max_marks INTEGER NOT NULL DEFAULT 10,
  answer_text TEXT,
  has_image BOOLEAN NOT NULL DEFAULT FALSE,
  score_awarded NUMERIC(5,2) NOT NULL DEFAULT 0,
  rubric_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_feedback TEXT,
  model_answer TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'ai_graded',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mains_sub_phone
  ON public.edu_mains_submissions (user_phone, created_at DESC);

-- 6. Nightly Spaced-Repetition & Mistake Replay Queue (SM-2 Intervals)
CREATE TABLE IF NOT EXISTS public.edu_revision_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  item_kind VARCHAR(32) NOT NULL DEFAULT 'wrong_mcq',
  ref_id VARCHAR(128) NOT NULL,
  subject VARCHAR(80) NOT NULL DEFAULT 'General',
  front_text TEXT NOT NULL,
  back_text TEXT NOT NULL,
  source_ref VARCHAR(180),
  interval_days INTEGER NOT NULL DEFAULT 1,
  ease_factor NUMERIC(4,2) NOT NULL DEFAULT 2.50,
  next_due_date DATE NOT NULL DEFAULT CURRENT_DATE,
  repetitions INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_phone, item_kind, ref_id)
);

CREATE INDEX IF NOT EXISTS idx_revision_due
  ON public.edu_revision_queue (user_phone, next_due_date ASC);
