const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  user: process.env.DB_USER || 'postgres',
  host: process.env.DB_HOST || 'db',
  database: process.env.DB_NAME || 'supro',
  password: process.env.DB_PASSWORD || 'supro_secret',
  port: process.env.DB_PORT || 5432,
  max: parseInt(process.env.DB_POOL_MAX || '20', 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
  keepAlive: true,
});

const initDB = async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        phone_number VARCHAR(50) UNIQUE NOT NULL,
        full_name VARCHAR(255),
        role VARCHAR(50) DEFAULT 'agent',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS otp_sessions (
        id SERIAL PRIMARY KEY,
        phone_number VARCHAR(50) NOT NULL,
        otp_hash VARCHAR(255) NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        is_used BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS customers (
        id SERIAL PRIMARY KEY,
        phone_number VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(255),
        status VARCHAR(50) DEFAULT 'Lead',
        assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS contacts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID,
        name TEXT,
        phone TEXT UNIQUE NOT NULL,
        email TEXT,
        pincode TEXT,
        tags TEXT[],
        account_id UUID,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID,
        contact_id UUID,
        status TEXT DEFAULT 'open',
        assigned_agent_id UUID,
        last_message_text TEXT,
        last_message_at TIMESTAMP,
        unread_count INTEGER DEFAULT 0,
        account_id UUID,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id UUID,
        customer_id INTEGER,
        sender VARCHAR(50),
        sender_type TEXT,
        content TEXT,
        content_type TEXT DEFAULT 'text',
        content_text TEXT,
        media_url TEXT,
        template_name TEXT,
        message_id TEXT,
        status VARCHAR(50) DEFAULT 'delivered',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('Supro CRM Database Schema Verified Safely (No Drops).');

    // Rideo/Driver Schema Initialization
    const fs = require('fs');
    const path = require('path');
    try {
      const rideoSql = fs.readFileSync(path.join(__dirname, 'schema_rideo.sql'), 'utf8');
      await pool.query(rideoSql);
      console.log('Supro Rideo Schema Initialized.');
    } catch (err) {
      console.error('Failed to init Rideo schema:', err.message);
    }

    // DealO Schema Initialization
    try {
      const dealoSql = fs.readFileSync(path.join(__dirname, 'schema_dealo.sql'), 'utf8');
      await pool.query(dealoSql);
      console.log('Supro DealO Schema Initialized.');
    } catch (err) {
      console.error('Failed to init DealO schema:', err.message);
    }

    // RentO Schema Initialization
    try {
      const rentoSql = fs.readFileSync(path.join(__dirname, 'schema_rento.sql'), 'utf8');
      await pool.query(rentoSql);
      console.log('Supro RentO Schema Initialized.');
    } catch (err) {
      console.error('Failed to init RentO schema:', err.message);
    }

    // GroupO Schema Initialization
    try {
      const groupoSql = fs.readFileSync(path.join(__dirname, 'schema_groupo.sql'), 'utf8');
      await pool.query(groupoSql);
      console.log('Supro GroupO Schema Initialized.');
    } catch (err) {
      console.error('Failed to init GroupO schema:', err.message);
    }

    // Tuto LMS Schema Initialization
    try {
      const tutoSql = fs.readFileSync(path.join(__dirname, 'schema_tuto_lms.sql'), 'utf8');
      await pool.query(tutoSql);
      console.log('Supro Tuto LMS Schema Initialized.');
    } catch (err) {
      console.error('Failed to init Tuto LMS schema:', err.message);
    }

    // Unified Family, Pincode Geo & WhatsApp Sessions Schema Initialization
    try {
      const familySql = fs.readFileSync(path.join(__dirname, 'schema_family_pincode.sql'), 'utf8');
      await pool.query(familySql);
      console.log('Supro Family & Pincode Geo Schema Initialized.');
    } catch (err) {
      console.error('Failed to init Family & Pincode schema:', err.message);
    }

    // 360-Degree Ledger & Automated Reminders Schema Initialization
    try {
      const ecoSql = fs.readFileSync(path.join(__dirname, 'schema_360_ecosystem.sql'), 'utf8');
      await pool.query(ecoSql);
      console.log('Supro 360 Ecosystem Schema Initialized.');
    } catch (err) {
      console.error('Failed to init 360 Ecosystem schema:', err.message);
    }

    // SuprO v2 Unified Upgrade Schema (Subscriptions, Missed Queue, 1:100 PAM Slots, Diet, 300x8)
    try {
      const v2Sql = fs.readFileSync(path.join(__dirname, 'schema_supro_v2_upgrade.sql'), 'utf8');
      await pool.query(v2Sql);
      console.log('Supro v2 Upgrade Schema Initialized.');
    } catch (err) {
      console.error('Failed to init Supro v2 Upgrade schema:', err.message);
    }

    // AISOLOGY Education OS v3 Schema (Study Streak Activity, Subject Mastery, Bookmarks, Doubt Threads, Scholarships)
    try {
      const eduSql = fs.readFileSync(path.join(__dirname, 'schema_education_os_v3.sql'), 'utf8');
      await pool.query(eduSql);
      console.log('AISOLOGY Education OS v3 Schema Initialized.');
    } catch (err) {
      console.error('Failed to init Education OS v3 schema:', err.message);
    }

    // AISOLOGY Education OS v4 Schema (Shankar IAS–Grade Spoon-Feed, Current Affairs, Calendar Series, Psychometrics, Mains Evaluator, SM-2 Revision)
    try {
      const eduV4Sql = fs.readFileSync(path.join(__dirname, 'schema_education_os_v4.sql'), 'utf8');
      await pool.query(eduV4Sql);
      console.log('AISOLOGY Education OS v4 Schema Initialized.');
    } catch (err) {
      console.error('Failed to init Education OS v4 schema:', err.message);
    }

    // AISOLOGY Education OS v5 Schema (365-Day Progression, Festivals/Holidays & Class-Wise Telegram Alerts)
    try {
      const eduV5Sql = fs.readFileSync(path.join(__dirname, 'schema_education_os_v5.sql'), 'utf8');
      await pool.query(eduV5Sql);
      console.log('AISOLOGY Education OS v5 Schema Initialized.');
    } catch (err) {
      console.error('Failed to init Education OS v5 schema:', err.message);
    }

    // High-Scale WhatsApp & Web Query Indexes (10k-20k+ MAU safe, idempotent)
    const scaleIndexes = [
      `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT`,
      `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS telegram_username TEXT`,
      `CREATE TABLE IF NOT EXISTS web_push_subscriptions (
         id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
         phone VARCHAR(20),
         endpoint TEXT UNIQUE NOT NULL,
         p256dh TEXT NOT NULL,
         auth TEXT NOT NULL,
         user_agent TEXT,
         active BOOLEAN NOT NULL DEFAULT TRUE,
         created_at TIMESTAMPTZ DEFAULT NOW(),
         updated_at TIMESTAMPTZ DEFAULT NOW()
       )`,
      `CREATE INDEX IF NOT EXISTS idx_profiles_telegram_chat_id ON profiles(telegram_chat_id) WHERE telegram_chat_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS idx_web_push_phone ON web_push_subscriptions(phone) WHERE active = TRUE`,
      `CREATE INDEX IF NOT EXISTS idx_messages_message_id ON messages(message_id) WHERE message_id IS NOT NULL`,
      `CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_conversations_contact_id ON conversations(contact_id)`,
      `CREATE INDEX IF NOT EXISTS idx_conversations_last_msg ON conversations(last_message_at DESC NULLS LAST)`,
      `CREATE INDEX IF NOT EXISTS idx_customers_phone_number ON customers(phone_number)`,
      `CREATE INDEX IF NOT EXISTS idx_contacts_phone ON contacts(phone)`,
      `CREATE INDEX IF NOT EXISTS idx_profiles_last_wa_inbound ON profiles(last_whatsapp_inbound_at DESC NULLS LAST)`,
      `CREATE INDEX IF NOT EXISTS idx_wa_daily_exec_date_phone ON public.wa_daily_executions(exec_date_ist, phone)`,
      `CREATE INDEX IF NOT EXISTS idx_family_reminders_due ON family_reminders(due_at) WHERE sent = FALSE AND completed = FALSE`,
    ];
    for (const idxSql of scaleIndexes) {
      await pool.query(idxSql).catch(() => {});
    }

  } catch (error) {
    console.error('Error initializing CRM database tables:', error);
  }
};

module.exports = { pool, initDB };
