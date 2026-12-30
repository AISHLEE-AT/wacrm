-- schema_family_pincode.sql
-- Apple-Simple Unified Family, Pincode Geo & 4-Hub Management Schema

-- 1. Extend profiles with normalized Tamil Nadu geography & family linkage
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS district TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS taluk TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS village TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS family_id UUID;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS family_role TEXT DEFAULT 'head';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS active_hub TEXT DEFAULT 'family';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_lang TEXT DEFAULT 'ta';

-- 2. Add pincode & district to rento_machinery for pincode-level farm rentals
ALTER TABLE rento_machinery ADD COLUMN IF NOT EXISTS pincode VARCHAR(10);
ALTER TABLE rento_machinery ADD COLUMN IF NOT EXISTS district TEXT;

-- 3. Tamil Nadu Pincodes cache & lookup table
CREATE TABLE IF NOT EXISTS tn_pincodes (
  pincode VARCHAR(10) PRIMARY KEY,
  district TEXT NOT NULL,
  taluk TEXT,
  block TEXT,
  village TEXT,
  state TEXT DEFAULT 'Tamil Nadu',
  country TEXT DEFAULT 'India',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  assembly_constituency TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Unified Families table (Cell == WhatsApp normalized to 10 digits)
CREATE TABLE IF NOT EXISTS families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  head_phone VARCHAR(20) UNIQUE NOT NULL,
  family_name TEXT NOT NULL,
  pincode VARCHAR(10),
  district TEXT,
  taluk TEXT,
  village TEXT,
  city TEXT,
  state TEXT DEFAULT 'Tamil Nadu',
  country TEXT DEFAULT 'India',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  active_hub TEXT DEFAULT 'family',
  ration_card_no TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Family Members across 4 Unified Hubs: family | student | agriculture | entrepreneur
CREATE TABLE IF NOT EXISTS family_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  member_name TEXT NOT NULL,
  phone VARCHAR(20),
  whatsapp VARCHAR(20),
  hub_category TEXT NOT NULL DEFAULT 'family',
  relation TEXT DEFAULT 'head',
  academic_class TEXT,
  crop_or_trade TEXT,
  is_primary BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Lightweight persistent WhatsApp conversational state
CREATE TABLE IF NOT EXISTS whatsapp_sessions (
  phone VARCHAR(20) PRIMARY KEY,
  step TEXT NOT NULL DEFAULT 'idle',
  active_hub TEXT DEFAULT 'family',
  context JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Pincode & phone lookup indexes for fast local queries
CREATE INDEX IF NOT EXISTS idx_profiles_pincode ON profiles(pincode);
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON profiles(phone);
CREATE INDEX IF NOT EXISTS idx_families_pincode ON families(pincode);
CREATE INDEX IF NOT EXISTS idx_family_members_family_id ON family_members(family_id);
CREATE INDEX IF NOT EXISTS idx_family_members_phone ON family_members(phone);
CREATE INDEX IF NOT EXISTS idx_drivers_pincode ON drivers(pincode);
CREATE INDEX IF NOT EXISTS idx_rento_pincode ON rento_machinery(pincode);
CREATE INDEX IF NOT EXISTS idx_market_listings_pincode ON market_listings(pincode);
CREATE INDEX IF NOT EXISTS idx_groupo_pincode ON groupo_groups(pincode);

-- 8. Persistent WhatsApp Magic Login & Polling Handoff Tokens (1-Tap Web/Mobile Login)
CREATE TABLE IF NOT EXISTS magic_login_tokens (
  token VARCHAR(64) PRIMARY KEY,
  phone VARCHAR(20) NOT NULL,
  otp_code VARCHAR(10),
  status TEXT NOT NULL DEFAULT 'PENDING',
  source TEXT DEFAULT 'whatsapp',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  activated_at TIMESTAMPTZ,
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_magic_login_phone ON magic_login_tokens(phone, status, expires_at DESC);

-- 9. Citizen Petitions & Statutory Grievances (Patta, RDO, SP, TANGEDCO, MLA, CM Cell, Crop Loss, RTI)
CREATE TABLE IF NOT EXISTS citizen_petitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20),
  pincode VARCHAR(10),
  district TEXT,
  constituency TEXT,
  tier_id TEXT NOT NULL,
  authority_name TEXT,
  authority_email TEXT,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT DEFAULT 'DRAFTED',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_citizen_petitions_phone ON citizen_petitions(phone, created_at DESC);

-- 10. Unified Multimodal AI & WhatsApp Query History (Text, Photo, PDF, Voiceover)
CREATE TABLE IF NOT EXISTS sia_query_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone VARCHAR(20),
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  active_hub TEXT DEFAULT 'family',
  input_type TEXT DEFAULT 'text',
  prompt TEXT,
  ai_reply TEXT,
  provider TEXT,
  model TEXT,
  media_url TEXT,
  voice_url TEXT,
  pincode VARCHAR(10),
  district TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sia_query_logs_phone ON sia_query_logs(phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_whatsapp ON profiles(whatsapp);
CREATE INDEX IF NOT EXISTS idx_users_phone_number ON users(phone_number);
CREATE INDEX IF NOT EXISTS idx_citizen_petitions_created ON citizen_petitions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sia_query_logs_created ON sia_query_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_sessions_updated ON whatsapp_sessions(updated_at DESC);
