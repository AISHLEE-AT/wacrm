-- schema_education_os_v3.sql — AISOLOGY Education OS Post-Onboarding DB Schema

CREATE TABLE IF NOT EXISTS public.tuto_student_profiles (
  user_phone VARCHAR(20) PRIMARY KEY,
  full_name VARCHAR(128) DEFAULT 'Student',
  academic_class VARCHAR(32) DEFAULT 'class_10',
  school_board VARCHAR(16) DEFAULT 'TNSB',
  futuristic_ambition VARCHAR(64) DEFAULT 'jr-ias',
  active_course_id VARCHAR(64) DEFAULT 'school-std-10',
  gemini_api_key TEXT,
  pincode VARCHAR(10),
  total_xp INTEGER DEFAULT 0,
  current_streak INTEGER DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.tuto_student_profiles
  ADD COLUMN IF NOT EXISTS exam_goal VARCHAR(32) DEFAULT 'class_10',
  ADD COLUMN IF NOT EXISTS daily_target_minutes INTEGER DEFAULT 45,
  ADD COLUMN IF NOT EXISTS current_streak INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS longest_streak INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_study_date DATE,
  ADD COLUMN IF NOT EXISTS preferred_lang VARCHAR(8) DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS onboarding_synced BOOLEAN DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS public.tuto_student_test_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  user_name VARCHAR(128) DEFAULT 'Student',
  test_title VARCHAR(255) NOT NULL,
  category VARCHAR(64) DEFAULT 'General',
  subject VARCHAR(64) DEFAULT 'ALL',
  total_questions INTEGER DEFAULT 0,
  correct_count INTEGER DEFAULT 0,
  wrong_count INTEGER DEFAULT 0,
  skipped_count INTEGER DEFAULT 0,
  score NUMERIC(8, 2) DEFAULT 0,
  accuracy_percentage NUMERIC(5, 2) DEFAULT 0,
  time_spent_seconds INTEGER DEFAULT 0,
  answers_summary JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.edu_study_activity_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  activity_date DATE NOT NULL DEFAULT CURRENT_DATE,
  minutes_spent INTEGER NOT NULL DEFAULT 0,
  lessons_done INTEGER NOT NULL DEFAULT 0,
  tests_done INTEGER NOT NULL DEFAULT 0,
  doubts_asked INTEGER NOT NULL DEFAULT 0,
  xp_earned INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_phone, activity_date)
);

CREATE INDEX IF NOT EXISTS idx_edu_activity_phone_date
  ON public.edu_study_activity_log (user_phone, activity_date DESC);

CREATE TABLE IF NOT EXISTS public.edu_subject_mastery (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  track_key VARCHAR(32) NOT NULL DEFAULT 'class_10',
  subject_name VARCHAR(64) NOT NULL,
  attempted_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  accuracy_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  last_practiced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_phone, track_key, subject_name)
);

CREATE INDEX IF NOT EXISTS idx_edu_mastery_phone_track
  ON public.edu_subject_mastery (user_phone, track_key);

CREATE TABLE IF NOT EXISTS public.edu_saved_bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  item_type VARCHAR(24) NOT NULL DEFAULT 'question',
  item_ref_id TEXT NOT NULL,
  subject VARCHAR(64) DEFAULT 'General',
  title TEXT NOT NULL,
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_phone, item_type, item_ref_id)
);

CREATE INDEX IF NOT EXISTS idx_edu_bookmarks_phone
  ON public.edu_saved_bookmarks (user_phone, created_at DESC);

CREATE TABLE IF NOT EXISTS public.edu_doubt_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_phone VARCHAR(20) NOT NULL,
  track_key VARCHAR(32) DEFAULT 'class_10',
  subject VARCHAR(64) DEFAULT 'General',
  question_text TEXT NOT NULL,
  has_image BOOLEAN NOT NULL DEFAULT FALSE,
  ai_answer TEXT NOT NULL,
  provider VARCHAR(48) DEFAULT 'ai',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_edu_doubts_phone
  ON public.edu_doubt_threads (user_phone, created_at DESC);

CREATE TABLE IF NOT EXISTS public.edu_scholarships_saved (
  user_phone VARCHAR(20) NOT NULL,
  scholarship_code VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'saved',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_phone, scholarship_code)
);
