'use strict';
// Database layer: schema creation and small query helpers.
// Uses Node's built-in SQLite (node:sqlite), so no native build is required.
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.AICNB_DB || path.join(__dirname, '..', 'data', 'aicnb.db');
if (DB_PATH !== ':memory:') fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

// Money is stored as integer cents everywhere to avoid rounding errors.
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ceo','admin','finance','pm','intern','board')),
  title TEXT,
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  last_login TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS funders (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT,
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  website TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT,
  funder_id INTEGER REFERENCES funders(id) ON DELETE SET NULL,
  manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','current','on_hold','completed')),
  start_date TEXT,
  end_date TEXT,
  budget INTEGER DEFAULT 0,
  description TEXT,
  objectives TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  funder_id INTEGER REFERENCES funders(id) ON DELETE SET NULL,
  program_name TEXT,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  amount_requested INTEGER DEFAULT 0,
  amount_awarded INTEGER DEFAULT 0,
  deadline TEXT,
  submitted_date TEXT,
  decision_date TEXT,
  status TEXT NOT NULL DEFAULT 'prospect' CHECK (status IN
    ('prospect','drafting','internal_review','submitted','under_review','approved','declined','withdrawn')),
  priority TEXT DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS application_checklist (
  id INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS budget_lines (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS funder_reports (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','submitted','accepted')),
  submitted_date TEXT,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS vendors (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'vendor' CHECK (type IN ('vendor','contractor')),
  contact_name TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  hst_number TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
  date TEXT NOT NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  funder_id INTEGER REFERENCES funders(id) ON DELETE SET NULL,
  vendor_id INTEGER REFERENCES vendors(id) ON DELETE SET NULL,
  category TEXT,
  description TEXT,
  reference TEXT,
  subtotal INTEGER NOT NULL DEFAULT 0,
  tax INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN
    ('pending','approved','paid','rejected','expected','received')),
  due_date TEXT,
  approved_by INTEGER REFERENCES users(id),
  approved_at TEXT,
  receipt_file TEXT,
  receipt_name TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS programs (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  coordinator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','current','completed')),
  start_date TEXT,
  end_date TEXT,
  location TEXT,
  target_participants INTEGER DEFAULT 0,
  description TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS program_sessions (
  id INTEGER PRIMARY KEY,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  title TEXT,
  attendance INTEGER NOT NULL DEFAULT 0,
  new_participants INTEGER NOT NULL DEFAULT 0,
  volunteers INTEGER NOT NULL DEFAULT 0,
  volunteer_hours REAL NOT NULL DEFAULT 0,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  application_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','submitted','done','blocked')),
  completed_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  entity TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  link TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  summary TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  doc_key TEXT NOT NULL,
  entity TEXT NOT NULL CHECK (entity IN ('applications','projects')),
  entity_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  file TEXT,
  original_name TEXT,
  size INTEGER,
  url TEXT,
  note TEXT,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (doc_key, version)
);

CREATE TABLE IF NOT EXISTS document_locks (
  doc_key TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  since TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents ON documents(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_app_funder ON applications(funder_id);
CREATE INDEX IF NOT EXISTS idx_app_assigned ON applications(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned ON tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tx_project ON transactions(project_id);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_comments ON comments(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_log(user_id, created_at);
`);

// Lightweight migrations for databases created by earlier versions.
function addColumn(table, col, decl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
}
addColumn('users', 'lang', "TEXT CHECK (lang IN ('fr','en'))");
addColumn('notifications', 'msg_key', 'TEXT');
addColumn('notifications', 'msg_params', 'TEXT');
addColumn('activity_log', 'msg_key', 'TEXT');
addColumn('activity_log', 'msg_params', 'TEXT');
addColumn('applications', 'follow_up_date', 'TEXT');
addColumn('applications', 'review_decision', "TEXT CHECK (review_decision IN ('approved','changes_requested'))");
addColumn('applications', 'review_note', 'TEXT');
addColumn('applications', 'reviewed_by', 'INTEGER REFERENCES users(id) ON DELETE SET NULL');
addColumn('applications', 'reviewed_at', 'TEXT');

const DEFAULT_SETTINGS = {
  default_lang: 'fr',        // interface language for users who have not chosen one
  org_name: 'AIAC-NB — Association Initiatives Afro-Canadiennes du Nouveau-Brunswick',
  org_short: 'AIAC-NB',
  tax_rate: '15',            // New Brunswick HST (%)
  tax_rebate_rate: '50',     // Estimated rebate (%) on HST paid — confirm with your accountant
  fiscal_year_start: '04',   // month the fiscal year starts (01-12)
  currency: 'CAD',
  expense_categories: 'Salaries & wages,Contractor fees,Rent & utilities,Program supplies,Food & catering,Travel,Venue rental,Marketing & communications,Equipment,Office supplies,Training,Insurance,Bank fees,Other',
  income_categories: 'Grant installment,Donation,Sponsorship,Membership fees,Event revenue,Other'
};
const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insSetting.run(k, v);

function all(sql, ...params) { return db.prepare(sql).all(...params); }
function get(sql, ...params) { return db.prepare(sql).get(...params); }
function run(sql, ...params) { return db.prepare(sql).run(...params); }

function getSettings() {
  const out = {};
  for (const r of all('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { db, all, get, run, tx, getSettings, DB_PATH };
