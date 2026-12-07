'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/jenan-data' : path.join(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'jenan.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'employee',
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  approval_status TEXT NOT NULL DEFAULT 'approved', -- pending | approved | rejected
  onboarded INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS password_reset_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | resolved | dismissed
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  check_in_at TEXT, check_in_lat REAL, check_in_lng REAL, check_in_accuracy REAL, check_in_distance REAL, check_in_office TEXT,
  check_out_at TEXT, check_out_lat REAL, check_out_lng REAL, check_out_accuracy REAL, check_out_distance REAL, check_out_office TEXT,
  UNIQUE(user_id, date)
);
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,              -- client | broker | company | other
  name TEXT NOT NULL,
  phone TEXT,
  company TEXT,
  city TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  broker_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  notes TEXT,
  next_followup TEXT,              -- YYYY-MM-DD
  last_contact_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_contacts_owner ON contacts(owner_id, type, archived);
CREATE TABLE IF NOT EXISTS interactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,              -- call | whatsapp | meeting | offer | docs | other
  outcome TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_inter_user ON interactions(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_inter_contact ON interactions(contact_id, created_at);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  title TEXT NOT NULL,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  done INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  source TEXT DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id, date);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  done_text TEXT, plan_text TEXT, challenges TEXT,
  stats_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT,
  UNIQUE(user_id, date)
);
CREATE TABLE IF NOT EXISTS recommendations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  establishment TEXT,
  input_json TEXT NOT NULL,
  summary TEXT,
  eligible_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_activity ON activity(created_at);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal', -- normal | urgent
  target_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, -- NULL = للجميع
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (announcement_id, user_id)
);
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_name TEXT,
  phone TEXT NOT NULL,
  company TEXT,
  city TEXT,
  financing_type TEXT,
  requested_amount REAL,
  admin_notes TEXT,
  employee_notes TEXT,
  details_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending_accept', -- pending_accept | in_progress | completed | cancelled
  assigned_to INTEGER NOT NULL REFERENCES users(id),
  previous_owner_id INTEGER REFERENCES users(id),
  previous_owner_name TEXT,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  accepted_at TEXT,
  deadline_at TEXT,
  sla_days INTEGER NOT NULL DEFAULT 10,
  warning_sent INTEGER NOT NULL DEFAULT 0,
  reassigned_count INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_deals_owner ON deals(assigned_to, status);
CREATE TABLE IF NOT EXISTS deal_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  uploaded_by INTEGER REFERENCES users(id),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS deal_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS financing_products (
  id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  product TEXT NOT NULL,
  rate_text TEXT NOT NULL DEFAULT '',
  annual_rate REAL,
  monthly_rate REAL,
  admin_fee REAL NOT NULL DEFAULT 0,
  term_months INTEGER,
  max_amount REAL,
  age_text TEXT NOT NULL DEFAULT '',
  docs_json TEXT NOT NULL DEFAULT '[]',
  conditions_json TEXT NOT NULL DEFAULT '[]',
  rules_json TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS establishments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  owner_name TEXT,
  phone TEXT,
  city TEXT,
  source TEXT NOT NULL DEFAULT 'contact', -- contact | deal | recommend
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  deal_id INTEGER REFERENCES deals(id) ON DELETE SET NULL,
  registered_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_est_created ON establishments(created_at DESC);
`);

// ترقية آمنة لقاعدة البيانات الحالية إن وُجدت
try { db.exec("ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'"); } catch { /* exists */ }
try { db.exec('ALTER TABLE attendance ADD COLUMN late_minutes INTEGER NOT NULL DEFAULT 0'); } catch { /* exists */ }
try { db.exec('ALTER TABLE attendance ADD COLUMN early_leave_minutes INTEGER NOT NULL DEFAULT 0'); } catch { /* exists */ }
try { db.exec('ALTER TABLE contacts ADD COLUMN funded_at TEXT'); } catch { /* exists */ }
try { db.exec('ALTER TABLE contacts ADD COLUMN funded_90_notified INTEGER NOT NULL DEFAULT 0'); } catch { /* exists */ }
try { db.exec('ALTER TABLE contacts ADD COLUMN incomplete_reason TEXT'); } catch { /* exists */ }
try { db.exec('ALTER TABLE contacts ADD COLUMN reengage_notified_at TEXT'); } catch { /* exists */ }
try { db.exec('ALTER TABLE establishments ADD COLUMN incomplete_reason TEXT'); } catch { /* exists */ }

/** node:sqlite لا يقبل undefined أو boolean */
function clean(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}
const stmts = new Map();
function prep(sql) { if (!stmts.has(sql)) stmts.set(sql, db.prepare(sql)); return stmts.get(sql); }
const q = {
  all: (sql, ...p) => prep(sql).all(...p.map(clean)),
  get: (sql, ...p) => prep(sql).get(...p.map(clean)),
  run: (sql, ...p) => prep(sql).run(...p.map(clean)),
};

// ---------- كلمات المرور ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(pw), salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// ---------- الإعدادات ----------
const DEFAULT_SETTINGS = {
  company_name: 'جنان برو',
  timezone: 'Asia/Riyadh',
  offices: [],                    // [{name, lat, lng, radius}]
  require_checkin: true,
  allow_local_wifi_checkin: true,
  broker_followup_days: 3,
  client_followup_days: 2,
  offer_followup_days: 2,
  partner_followup_days: 7,
  repeat_financing_days: 90,
  reengage_unfunded_days: 60,
  daily_call_target: 15,
  daily_new_contacts_target: 3,
  work_start: '08:30',
  work_end: '16:30',
  grace_minutes: 0,
};
function getSettings() {
  const rows = q.all('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) { try { s[r.key] = JSON.parse(r.value); } catch { s[r.key] = r.value; } }
  return s;
}
function saveSettings(patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    q.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v));
  }
  return getSettings();
}

// ---------- مدير النظام الافتراضي ----------
if (!q.get("SELECT id FROM users WHERE role = 'admin' LIMIT 1")) {
  const pw = process.env.ADMIN_PASSWORD || 'admin123';
  q.run("INSERT INTO users(username, password_hash, full_name, role, onboarded, must_change_password) VALUES(?, ?, ?, 'admin', 1, ?)",
    process.env.ADMIN_USERNAME || 'admin', hashPassword(pw), 'مدير النظام', process.env.ADMIN_PASSWORD ? 0 : 1);
  console.log(`\n✔ تم إنشاء حساب المدير: ${process.env.ADMIN_USERNAME || 'admin'} / ${pw}  (غيّر كلمة المرور فوراً)\n`);
}

function logActivity(userId, action, details) {
  q.run('INSERT INTO activity(user_id, action, details) VALUES(?, ?, ?)', userId, action, details || null);
}

module.exports = { db, q, hashPassword, verifyPassword, getSettings, saveSettings, logActivity, DEFAULT_SETTINGS };
