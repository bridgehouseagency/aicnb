'use strict';
// Backups: a consistent copy of the SQLite database (VACUUM INTO) taken
// automatically every day, plus an on-demand archive (database + receipts)
// the CEO can download from Settings and keep somewhere safe.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tar = require('tar');
const { db, DB_PATH } = require('./db');

const BACKUP_DIR = process.env.AICNB_BACKUPS || path.join(path.dirname(DB_PATH === ':memory:' ? path.join(__dirname, '..', 'data', 'x') : DB_PATH), 'backups');
const KEEP = Math.max(1, parseInt(process.env.AICNB_BACKUP_KEEP, 10) || 30);
const PATTERN = /^aicnb-\d{4}-\d{2}-\d{2}-\d{4}\.db$/;

function stamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

// Writes a consistent snapshot of the live database to `file`.
function snapshotTo(file) {
  if (fs.existsSync(file)) fs.unlinkSync(file);
  db.prepare('VACUUM INTO ?').run(file);
  return file;
}

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter(f => PATTERN.test(f)).sort().map(f => {
    const st = fs.statSync(path.join(BACKUP_DIR, f));
    return { file: f, size: st.size, created_at: st.mtime.toISOString() };
  });
}

function dailySnapshot() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = snapshotTo(path.join(BACKUP_DIR, `aicnb-${stamp()}.db`));
  // Keep only the newest KEEP snapshots (only files this module created).
  const all = listBackups();
  for (const b of all.slice(0, Math.max(0, all.length - KEEP))) fs.unlinkSync(path.join(BACKUP_DIR, b.file));
  return file;
}

// Take a snapshot at start-up if the newest one is older than 20 hours, then check hourly.
function scheduleBackups() {
  if (DB_PATH === ':memory:') return;
  const check = () => {
    try {
      const last = listBackups().pop();
      if (!last || Date.now() - Date.parse(last.created_at) > 20 * 3600e3) {
        const f = dailySnapshot();
        console.log(`Backup written: ${f}`);
      }
    } catch (e) { console.error('Backup failed:', e.message); }
  };
  check();
  setInterval(check, 3600e3).unref();
}

// Streams a .tar.gz with a fresh database snapshot and all receipt files.
async function streamArchive(res, uploadDir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aicnb-backup-'));
  try {
    snapshotTo(path.join(tmp, 'aicnb.db'));
    if (fs.existsSync(uploadDir)) fs.cpSync(uploadDir, path.join(tmp, 'uploads'), { recursive: true });
    else fs.mkdirSync(path.join(tmp, 'uploads'));
    fs.writeFileSync(path.join(tmp, 'README.txt'),
      'AIAC-NB platform backup\n\n' +
      'aicnb.db  - the full database (all records, users, settings)\n' +
      'uploads/  - receipt files referenced by the database\n\n' +
      'To restore: stop the app, put aicnb.db in the data folder and the uploads folder\n' +
      'in place, then start the app again. See DEPLOY.md, section "Restoring a backup".\n');
    res.set('Content-Type', 'application/gzip');
    res.set('Content-Disposition', `attachment; filename="aiacnb-backup-${stamp()}.tar.gz"`);
    await new Promise((resolve, reject) => {
      const s = tar.c({ gzip: true, cwd: tmp, portable: true }, ['aicnb.db', 'uploads', 'README.txt']);
      s.on('error', reject);
      res.on('finish', resolve);
      res.on('close', resolve);
      s.pipe(res);
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { scheduleBackups, dailySnapshot, listBackups, streamArchive, BACKUP_DIR };
