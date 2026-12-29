'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { all, get, run, getSettings } = require('./db');
const auth = require('./auth');
const { R, router: resourceRouter, fetchOne, present, httpError, today } = require('./resources');
const { logActivity, notify } = require('./events');
const backup = require('./backup');
const documents = require('./documents');

const UPLOAD_DIR = documents.UPLOAD_DIR;

const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/gif']);
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, ''))
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(ALLOWED_MIME.has(file.mimetype) ? null : httpError(400, 'Receipts must be a PDF or image.'), ALLOWED_MIME.has(file.mimetype))
});

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, role_label: auth.ROLES[u.role], title: u.title, phone: u.phone,
    active: !!u.active, lang: u.lang || null, last_login: u.last_login, created_at: u.created_at, must_change_password: !!u.must_change_password };
}

function cents(v) { return Math.round((v || 0)) / 100; }

function fiscalYear(settings, ref = new Date()) {
  const startMonth = parseInt(settings.fiscal_year_start || '04', 10);
  const y = ref.getMonth() + 1 >= startMonth ? ref.getFullYear() : ref.getFullYear() - 1;
  const from = `${y}-${String(startMonth).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(y + 1, startMonth - 1, 1) - 864e5);
  return { from, to: end.toISOString().slice(0, 10) };
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Behind a reverse proxy (Caddy, a host's load balancer) set TRUST_PROXY=1 so client IPs and HTTPS are detected.
  app.set('trust proxy', process.env.TRUST_PROXY ? (/^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY) : 'loopback');
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    if (_req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
    res.set('Referrer-Policy', 'same-origin');
    res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
    next();
  });
  // Health check for the host / uptime monitor (no login, no data).
  app.get('/healthz', (_req, res) => { get('SELECT 1 AS ok'); res.json({ ok: true }); });

  app.use(express.json({ limit: '1mb' }));
  app.use(auth.loadUser);

  const api = express.Router();
  api.use(auth.csrfGuard);

  // ---------- auth ----------
  api.post('/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    const key = auth.throttleKey(req, email);
    if (auth.isThrottled(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
    const u = email ? get('SELECT * FROM users WHERE email = ?', String(email).trim()) : null;
    if (!u || !u.active || !auth.checkPassword(String(password || ''), u.password_hash)) {
      auth.recordFailure(key);
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }
    auth.clearFailures(key);
    const token = auth.createSession(u.id);
    run("UPDATE users SET last_login = datetime('now') WHERE id = ?", u.id);
    logActivity(u.id, 'login', 'users', u.id, { key: '{name} signed in', params: { name: u.name } });
    res.set('Set-Cookie', auth.sessionCookie(token, req)).json({ user: publicUser(u) });
  });

  api.post('/auth/logout', (req, res) => {
    if (req.sessionToken) run('DELETE FROM sessions WHERE token = ?', req.sessionToken);
    res.set('Set-Cookie', auth.sessionCookie(null, req)).json({ ok: true });
  });

  api.use(auth.requireAuth);

  api.get('/auth/me', (req, res) => {
    const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
    const caps = Object.fromEntries(Object.keys(auth.CAPS).map(c => [c, auth.can(req.user, c)]));
    const resources = Object.fromEntries(Object.entries(R).map(([k, d]) => [k, {
      read: d.read.includes(req.user.role), write: d.write.includes(req.user.role),
      ownerEdit: d.ownerEdit && d.ownerEdit.roles.includes(req.user.role) ? d.ownerEdit.fields : null
    }]));
    const s = getSettings();
    res.json({ user: publicUser(u), caps, resources, roles: auth.ROLES,
      settings: { default_lang: s.default_lang || 'fr', org_name: s.org_name, org_short: s.org_short, tax_rate: s.tax_rate, fiscal_year_start: s.fiscal_year_start,
        expense_categories: s.expense_categories.split(',').map(x => x.trim()).filter(Boolean),
        income_categories: s.income_categories.split(',').map(x => x.trim()).filter(Boolean) } });
  });

  api.patch('/auth/lang', (req, res) => {
    const lang = (req.body || {}).lang === 'en' ? 'en' : 'fr';
    run('UPDATE users SET lang = ? WHERE id = ?', lang, req.user.id);
    res.json({ ok: true, lang });
  });

  api.post('/auth/password', (req, res) => {
    const { current, next: nextPw } = req.body || {};
    const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
    if (!auth.checkPassword(String(current || ''), u.password_hash)) throw httpError(400, 'Current password is incorrect.');
    const err = auth.validatePassword(nextPw);
    if (err) throw httpError(400, err);
    run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', auth.hashPassword(nextPw), u.id);
    run('DELETE FROM sessions WHERE user_id = ? AND token <> ?', u.id, req.sessionToken);
    logActivity(u.id, 'updated', 'users', u.id, { key: 'Changed own password', params: {  } });
    res.json({ ok: true });
  });

  // ---------- people ----------
  // Minimal directory so everyone can pick assignees.
  api.get('/directory', (_req, res) => {
    res.json(all("SELECT id, name, role, title FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE")
      .map(u => ({ ...u, role_label: auth.ROLES[u.role] })));
  });

  api.get('/users', auth.requireCap('users'), (_req, res) => {
    res.json(all('SELECT * FROM users ORDER BY active DESC, name COLLATE NOCASE').map(publicUser));
  });

  api.post('/users', auth.requireCap('users'), (req, res) => {
    const { name, email, role, title, phone, password } = req.body || {};
    if (!name || !email) throw httpError(400, 'Name and email are required.');
    if (!auth.ROLES[role]) throw httpError(400, 'Choose a valid role.');
    const err = auth.validatePassword(password);
    if (err) throw httpError(400, err);
    if (get('SELECT 1 AS x FROM users WHERE email = ?', email.trim())) throw httpError(400, 'That email is already in use.');
    const info = run('INSERT INTO users (name, email, role, title, phone, password_hash, must_change_password) VALUES (?, ?, ?, ?, ?, ?, 1)',
      name.trim(), email.trim(), role, title || null, phone || null, auth.hashPassword(password));
    logActivity(req.user.id, 'created', 'users', Number(info.lastInsertRowid), { key: 'Created account for {name} ({role})', params: { name, role } });
    res.status(201).json(publicUser(get('SELECT * FROM users WHERE id = ?', info.lastInsertRowid)));
  });

  api.patch('/users/:id', auth.requireCap('users'), (req, res) => {
    const id = parseInt(req.params.id, 10);
    const u = get('SELECT * FROM users WHERE id = ?', id);
    if (!u) throw httpError(404, 'Not found.');
    const b = req.body || {};
    const upd = {};
    for (const k of ['name', 'email', 'title', 'phone']) if (k in b) upd[k] = b[k] ? String(b[k]).trim() : null;
    if ('role' in b) { if (!auth.ROLES[b.role]) throw httpError(400, 'Invalid role.'); upd.role = b.role; }
    if ('active' in b) upd.active = b.active ? 1 : 0;
    if (id === req.user.id && (upd.active === 0 || (upd.role && upd.role !== 'ceo'))) throw httpError(400, 'You cannot deactivate or demote your own account.');
    if (b.password) {
      const err = auth.validatePassword(b.password);
      if (err) throw httpError(400, err);
      upd.password_hash = auth.hashPassword(b.password);
      upd.must_change_password = 1;
    }
    if (!upd.name && 'name' in upd) throw httpError(400, 'Name is required.');
    const cols = Object.keys(upd);
    if (cols.length) run(`UPDATE users SET ${cols.map(c => c + ' = ?').join(', ')} WHERE id = ?`, ...cols.map(c => upd[c]), id);
    if (upd.active === 0 || upd.password_hash) run('DELETE FROM sessions WHERE user_id = ?', id);
    logActivity(req.user.id, 'updated', 'users', id, { key: upd.active === 0 ? 'Deactivated account for {name}' : upd.password_hash ? 'Reset password for {name}' : 'Updated account for {name}', params: { name: u.name } });
    res.json(publicUser(get('SELECT * FROM users WHERE id = ?', id)));
  });

  // ---------- backups (CEO) ----------
  api.get('/backup/status', auth.requireCap('settings'), (_req, res) => {
    const list = backup.listBackups();
    res.json({ count: list.length, last: list.length ? list[list.length - 1].created_at : null });
  });
  api.get('/backup/download', auth.requireCap('settings'), async (req, res) => {
    logActivity(req.user.id, 'downloaded', 'settings', null, { key: 'Downloaded a full backup', params: {} });
    await backup.streamArchive(res, UPLOAD_DIR);
  });

  // ---------- settings ----------
  api.get('/settings', auth.requireCap('settings'), (_req, res) => res.json(getSettings()));
  api.patch('/settings', auth.requireCap('settings'), (req, res) => {
    const allowed = ['default_lang', 'org_name', 'org_short', 'tax_rate', 'tax_rebate_rate', 'fiscal_year_start', 'expense_categories', 'income_categories'];
    for (const k of allowed) if (k in (req.body || {})) run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', k, String(req.body[k]));
    logActivity(req.user.id, 'updated', 'settings', null, { key: 'Updated organization settings', params: {  } });
    res.json(getSettings());
  });

  // ---------- notifications ----------
  api.get('/notifications', (req, res) => {
    res.json(all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', req.user.id));
  });
  api.post('/notifications/read', (req, res) => {
    const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number) : null;
    if (ids && ids.length) run(`UPDATE notifications SET read = 1 WHERE user_id = ? AND id IN (${ids.map(() => '?').join(',')})`, req.user.id, ...ids);
    else run('UPDATE notifications SET read = 1 WHERE user_id = ?', req.user.id);
    res.json({ ok: true });
  });

  // ---------- comments (on tasks, applications, projects) ----------
  const COMMENTABLE = { tasks: 'tasks', applications: 'applications', projects: 'projects', funder_reports: 'funder_reports' };
  function commentTarget(req, entity, entityId) {
    const res = COMMENTABLE[entity];
    if (!res) throw httpError(400, 'Comments are not available here.');
    const def = R[res];
    if (!def.read.includes(req.user.role)) throw httpError(403, 'No access.');
    const row = fetchOne(def, req.user, entityId);
    if (!row) throw httpError(404, 'Not found.');
    return row;
  }
  api.get('/comments', (req, res) => {
    const entityId = parseInt(req.query.entity_id, 10);
    commentTarget(req, req.query.entity, entityId);
    res.json(all(`SELECT c.*, u.name AS user_name FROM comments c LEFT JOIN users u ON u.id = c.user_id
      WHERE c.entity = ? AND c.entity_id = ? ORDER BY c.id`, req.query.entity, entityId));
  });
  api.post('/comments', (req, res) => {
    const { entity, entity_id, body } = req.body || {};
    const id = parseInt(entity_id, 10);
    const row = commentTarget(req, entity, id);
    if (!body || !String(body).trim()) throw httpError(400, 'Write a comment first.');
    const info = run('INSERT INTO comments (entity, entity_id, user_id, body) VALUES (?, ?, ?, ?)', entity, id, req.user.id, String(body).trim().slice(0, 5000));
    const title = row.title || row.name || `#${id}`;
    const link = entity === 'funder_reports' ? `#/projects/${row.project_id}` : `#/${entity}/${id}`;
    const people = new Set([row.assigned_to, row.created_by, row.manager_id].filter(x => x && x !== req.user.id));
    for (const p of people) notify(p, { key: '{name} commented on “{title}”', params: { name: req.user.name, title } }, link);
    logActivity(req.user.id, 'commented', entity, id, { key: 'Commented on “{title}”', params: { title } });
    res.status(201).json(get('SELECT c.*, u.name AS user_name FROM comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?', info.lastInsertRowid));
  });

  // ---------- application → project ----------
  api.post('/applications/:id/convert', (req, res) => {
    if (!R.applications.write.includes(req.user.role)) throw httpError(403, 'Only managers can create projects.');
    const a = get('SELECT * FROM applications WHERE id = ?', parseInt(req.params.id, 10));
    if (!a) throw httpError(404, 'Not found.');
    if (a.status !== 'approved') throw httpError(400, 'Only approved applications can become projects.');
    if (a.project_id) throw httpError(400, 'A project already exists for this application.');
    const info = run(`INSERT INTO projects (name, funder_id, manager_id, status, budget, description, created_by)
      VALUES (?, ?, ?, 'upcoming', ?, ?, ?)`, a.title, a.funder_id, req.user.role === 'pm' ? req.user.id : null,
      a.amount_awarded || a.amount_requested || 0, a.notes, req.user.id);
    const pid = Number(info.lastInsertRowid);
    run('UPDATE applications SET project_id = ?, updated_at = ? WHERE id = ?', pid, new Date().toISOString(), a.id);
    run("INSERT INTO funder_reports (project_id, title, status, created_by) VALUES (?, 'Final report to funder', 'pending', ?)", pid, req.user.id);
    logActivity(req.user.id, 'created', 'projects', pid, { key: 'Created project “{title}” from approved application', params: { title: a.title } });
    res.status(201).json(present(R.projects, fetchOne(R.projects, req.user, pid)));
  });

  // ---------- Executive Director review of an application ----------
  api.post('/applications/:id/review', auth.requireCap('review_applications'), (req, res) => {
    const id = parseInt(req.params.id, 10);
    const a = get('SELECT * FROM applications WHERE id = ?', id);
    if (!a) throw httpError(404, 'Not found.');
    const { decision, message } = req.body || {};
    if (!['approved', 'changes_requested'].includes(decision)) throw httpError(400, 'Choose approve or request changes.');
    if (!['prospect', 'drafting', 'internal_review'].includes(a.status)) throw httpError(400, 'This application has already been submitted.');
    const note = message ? String(message).trim().slice(0, 5000) : null;
    if (decision === 'changes_requested' && !note) throw httpError(400, 'Explain what needs to change.');
    const now = new Date().toISOString();
    run(`UPDATE applications SET review_decision = ?, review_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?${decision === 'changes_requested' ? ", status = 'drafting'" : ''} WHERE id = ?`,
      decision, note, req.user.id, now, now, id);
    if (note) run('INSERT INTO comments (entity, entity_id, user_id, body) VALUES (?, ?, ?, ?)', 'applications', id, req.user.id, note);
    const msg = decision === 'approved'
      ? { key: '{name} approved “{title}” for submission', params: { name: req.user.name, title: a.title } }
      : { key: '{name} requested changes to “{title}”', params: { name: req.user.name, title: a.title } };
    for (const p of new Set([a.assigned_to, a.created_by].filter(x => x && x !== req.user.id))) notify(p, msg, `#/applications/${id}`);
    logActivity(req.user.id, 'reviewed', 'applications', id, decision === 'approved'
      ? { key: 'Approved “{title}” for submission', params: { title: a.title } }
      : { key: 'Requested changes to “{title}”', params: { title: a.title } });
    res.json(present(R.applications, fetchOne(R.applications, req.user, id)));
  });

  // ---------- receipts ----------
  api.post('/transactions/:id/receipt', auth.requireCap('finance'), upload.single('file'), (req, res) => {
    const id = parseInt(req.params.id, 10);
    const t = get('SELECT * FROM transactions WHERE id = ?', id);
    if (!t) { if (req.file) fs.rmSync(req.file.path, { force: true }); throw httpError(404, 'Not found.'); }
    if (!req.file) throw httpError(400, 'Choose a file to upload.');
    if (t.receipt_file) fs.rmSync(path.join(UPLOAD_DIR, path.basename(t.receipt_file)), { force: true });
    run('UPDATE transactions SET receipt_file = ?, receipt_name = ?, updated_at = ? WHERE id = ?', req.file.filename,
      req.file.originalname.slice(0, 200), new Date().toISOString(), id);
    logActivity(req.user.id, 'uploaded', 'transactions', id, { key: 'Attached receipt “{title}”', params: { title: req.file.originalname } });
    res.json({ ok: true, receipt_name: req.file.originalname });
  });
  api.get('/transactions/:id/receipt', auth.requireCap('finance'), (req, res) => {
    const t = get('SELECT receipt_file, receipt_name FROM transactions WHERE id = ?', parseInt(req.params.id, 10));
    if (!t || !t.receipt_file) throw httpError(404, 'No receipt attached.');
    res.download(path.join(UPLOAD_DIR, path.basename(t.receipt_file)), t.receipt_name || 'receipt');
  });

  // ---------- deadlines (unified) ----------
  function deadlines(user, { days = 3650, includePast = true } = {}) {
    const items = [];
    const limit = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
    const push = (type, title, date, extra) => { if (date && date <= limit) items.push({ type, title, date, days_left: daysBetween(today(), date), ...extra }); };
    if (R.applications.read.includes(user.role)) {
      const sc = user.role === 'intern' ? ' AND t.assigned_to = ' + Number(user.id) : '';
      for (const a of all(`SELECT t.id, t.title, t.deadline, t.status, f.name AS funder_name, u.name AS assigned_name FROM applications t
          LEFT JOIN funders f ON f.id = t.funder_id LEFT JOIN users u ON u.id = t.assigned_to
          WHERE t.deadline IS NOT NULL AND t.status IN ('prospect','drafting','internal_review')${sc}`)) {
        push('application', a.title, a.deadline, { id: a.id, link: `#/applications/${a.id}`, status: a.status, who: a.assigned_name, context: a.funder_name });
      }
      for (const a of all(`SELECT t.id, t.title, t.follow_up_date, t.status, f.name AS funder_name, u.name AS assigned_name FROM applications t
          LEFT JOIN funders f ON f.id = t.funder_id LEFT JOIN users u ON u.id = t.assigned_to
          WHERE t.follow_up_date IS NOT NULL AND t.status IN ('submitted','under_review')${sc}`)) {
        push('follow_up', a.title, a.follow_up_date, { id: a.id, link: `#/applications/${a.id}`, status: a.status, who: a.assigned_name, context: a.funder_name });
      }
    }
    if (R.funder_reports.read.includes(user.role)) {
      const sc = user.role === 'intern' ? ' AND t.assigned_to = ' + Number(user.id) : '';
      for (const r of all(`SELECT t.*, p.name AS project_name, u.name AS assigned_name FROM funder_reports t JOIN projects p ON p.id = t.project_id
          LEFT JOIN users u ON u.id = t.assigned_to WHERE t.due_date IS NOT NULL AND t.status IN ('pending','in_progress')${sc}`)) {
        push('report', r.title, r.due_date, { id: r.id, link: `#/projects/${r.project_id}`, status: r.status, who: r.assigned_name, context: r.project_name });
      }
    }
    if (R.tasks.read.includes(user.role)) {
      const sc = ['intern', 'finance'].includes(user.role) ? ` AND (t.assigned_to = ${Number(user.id)} OR t.created_by = ${Number(user.id)})` : '';
      for (const k of all(`SELECT t.*, u.name AS assigned_name, p.name AS project_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to
          LEFT JOIN projects p ON p.id = t.project_id WHERE t.due_date IS NOT NULL AND t.status NOT IN ('done')${sc}`)) {
        push('task', k.title, k.due_date, { id: k.id, link: `#/tasks/${k.id}`, status: k.status, who: k.assigned_name, context: k.project_name });
      }
    }
    if (user.role !== 'intern') {
      for (const p of all("SELECT id, name, end_date, status FROM projects WHERE end_date IS NOT NULL AND status IN ('current','upcoming','on_hold')")) {
        push('project_end', `${p.name} ends`, p.end_date, { id: p.id, link: `#/projects/${p.id}`, status: p.status });
      }
    }
    if (auth.can(user, 'finance')) {
      for (const t of all("SELECT t.*, v.name AS vendor_name FROM transactions t LEFT JOIN vendors v ON v.id = t.vendor_id WHERE t.due_date IS NOT NULL AND t.kind = 'expense' AND t.status IN ('pending','approved')")) {
        push('bill', `Pay ${t.vendor_name || 'bill'}: ${t.description || ''}`.trim(), t.due_date, { id: t.id, link: '#/finance', status: t.status, vendor: t.vendor_name, desc: t.description, amount: t.total / 100 });
      }
    }
    return items.filter(i => includePast || i.days_left >= 0).sort((a, b) => a.date.localeCompare(b.date));
  }

  api.get('/deadlines', (req, res) => res.json(deadlines(req.user, { days: parseInt(req.query.days, 10) || 3650 })));

  // ---------- dashboard ----------
  api.get('/dashboard', (req, res) => {
    const u = req.user;
    const out = { deadlines: deadlines(u, { days: 45 }).slice(0, 25) };
    if (R.tasks.read.includes(u.role)) {
      out.my_tasks = all(`SELECT t.*, p.name AS project_name, c.name AS created_name FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
        LEFT JOIN users c ON c.id = t.created_by WHERE t.assigned_to = ? AND t.status <> 'done' ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date`, u.id);
      if (['ceo', 'admin', 'pm'].includes(u.role)) {
        out.review_queue = all(`SELECT t.*, a.name AS assigned_name FROM tasks t LEFT JOIN users a ON a.id = t.assigned_to
          WHERE t.status IN ('submitted','blocked') ${u.role === 'pm' ? 'AND t.created_by = ' + Number(u.id) : ''} ORDER BY t.updated_at DESC LIMIT 20`);
      }
    }
    out.my_applications = all(`SELECT t.id, t.title, t.deadline, t.status, f.name AS funder_name,
        (SELECT COUNT(*) FROM application_checklist c WHERE c.application_id = t.id) AS checklist_total,
        (SELECT COUNT(*) FROM application_checklist c WHERE c.application_id = t.id AND c.done = 1) AS checklist_done
      FROM applications t LEFT JOIN funders f ON f.id = t.funder_id
      WHERE t.assigned_to = ? AND t.status IN ('prospect','drafting','internal_review') ORDER BY t.deadline`, u.id);
    const counts = get(`SELECT
        (SELECT COUNT(*) FROM projects WHERE status = 'current') AS current_projects,
        (SELECT COUNT(*) FROM projects WHERE status = 'upcoming') AS upcoming_projects,
        (SELECT COUNT(*) FROM applications WHERE status IN ('prospect','drafting','internal_review')) AS open_applications,
        (SELECT COUNT(*) FROM applications WHERE status IN ('submitted','under_review')) AS awaiting_decision,
        (SELECT COUNT(*) FROM programs WHERE status = 'current') AS active_programs,
        (SELECT COUNT(*) FROM tasks WHERE status <> 'done' AND due_date < date('now')) AS overdue_tasks`);
    if (u.role !== 'intern') out.counts = counts;
    if (auth.can(u, 'approve_expenses')) {
      out.pending_expenses = all(`SELECT t.*, p.name AS project_name, v.name AS vendor_name, c.name AS created_name FROM transactions t
        LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN vendors v ON v.id = t.vendor_id LEFT JOIN users c ON c.id = t.created_by
        WHERE t.kind = 'expense' AND t.status = 'pending' ORDER BY t.date`).map(r => present(R.transactions, r));
    }
    if (auth.can(u, 'reports')) {
      const fy = fiscalYear(getSettings());
      const f = get(`SELECT
          (SELECT COALESCE(SUM(total),0) FROM transactions WHERE kind='income' AND status='received' AND date BETWEEN ? AND ?) AS received,
          (SELECT COALESCE(SUM(total),0) FROM transactions WHERE kind='expense' AND status IN ('approved','paid') AND date BETWEEN ? AND ?) AS spent,
          (SELECT COALESCE(SUM(amount_awarded),0) FROM applications WHERE status='approved' AND COALESCE(decision_date, updated_at, created_at) BETWEEN ? AND ?) AS awarded`,
        fy.from, fy.to, fy.from, fy.to, fy.from, fy.to + ' 23:59:59');
      out.fiscal = { ...fy, received: cents(f.received), spent: cents(f.spent), awarded: cents(f.awarded) };
    }
    if (auth.can(u, 'review_applications')) {
      out.applications_to_review = all(`SELECT t.id, t.title, t.deadline, f.name AS funder_name, us.name AS assigned_name, t.updated_at,
          (SELECT COUNT(DISTINCT d.doc_key) FROM documents d WHERE d.entity = 'applications' AND d.entity_id = t.id) AS document_count
        FROM applications t LEFT JOIN funders f ON f.id = t.funder_id LEFT JOIN users us ON us.id = t.assigned_to
        WHERE t.status = 'internal_review' ORDER BY CASE WHEN t.deadline IS NULL THEN 1 ELSE 0 END, t.deadline`);
    }
    if (u.role === 'ceo') {
      out.recent_activity = all(`SELECT a.*, u.name AS user_name FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.action <> 'login' ORDER BY a.id DESC LIMIT 15`);
    }
    res.json(out);
  });

  // ---------- team overview (CEO) ----------
  api.get('/team', auth.requireCap('team'), (_req, res) => {
    const users = all('SELECT * FROM users WHERE active = 1 ORDER BY name COLLATE NOCASE');
    res.json(users.map(u => ({
      ...publicUser(u),
      stats: get(`SELECT
          (SELECT COUNT(*) FROM tasks WHERE assigned_to = ? AND status <> 'done') AS open_tasks,
          (SELECT COUNT(*) FROM tasks WHERE assigned_to = ? AND status <> 'done' AND due_date < date('now')) AS overdue_tasks,
          (SELECT COUNT(*) FROM tasks WHERE assigned_to = ? AND status = 'done' AND completed_at >= date('now','-30 days')) AS done_30d,
          (SELECT COUNT(*) FROM tasks WHERE assigned_to = ? AND status = 'submitted') AS awaiting_review,
          (SELECT COUNT(*) FROM applications WHERE assigned_to = ? AND status IN ('prospect','drafting','internal_review')) AS open_applications,
          (SELECT COUNT(*) FROM activity_log WHERE user_id = ? AND action <> 'login' AND created_at >= datetime('now','-7 days')) AS entries_7d,
          (SELECT MAX(created_at) FROM activity_log WHERE user_id = ? AND action <> 'login') AS last_activity`,
        u.id, u.id, u.id, u.id, u.id, u.id, u.id)
    })));
  });

  api.get('/activity', auth.requireCap('activity'), (req, res) => {
    const where = [];
    const params = [];
    if (req.query.user_id) { where.push('a.user_id = ?'); params.push(parseInt(req.query.user_id, 10)); }
    if (req.query.entity) { where.push('a.entity = ?'); params.push(String(req.query.entity)); }
    if (req.query.from) { where.push('a.created_at >= ?'); params.push(String(req.query.from)); }
    if (req.query.to) { where.push('a.created_at <= ?'); params.push(String(req.query.to) + ' 23:59:59'); }
    res.json(all(`SELECT a.*, u.name AS user_name, u.role AS user_role FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT 500`, ...params));
  });

  // ---------- reports (CEO & board) ----------
  api.get('/reports', auth.requireCap('reports'), (req, res) => {
    const s = getSettings();
    const fy = fiscalYear(s);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : fy.from;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : fy.to;
    const toTs = to + ' 23:59:59';

    const funders = all(`SELECT f.id, f.name, f.type,
        COUNT(a.id) AS applications,
        SUM(CASE WHEN a.status = 'approved' THEN 1 ELSE 0 END) AS approved,
        SUM(CASE WHEN a.status = 'declined' THEN 1 ELSE 0 END) AS declined,
        SUM(CASE WHEN a.status IN ('submitted','under_review') THEN 1 ELSE 0 END) AS pending,
        COALESCE(SUM(a.amount_requested),0) AS requested,
        COALESCE(SUM(CASE WHEN a.status = 'approved' THEN a.amount_awarded ELSE 0 END),0) AS awarded,
        (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.funder_id = f.id AND x.kind='income' AND x.status='received' AND x.date BETWEEN ? AND ?) AS received_period,
        (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.funder_id = f.id AND x.kind='income' AND x.status='received') AS received_all_time,
        (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.funder_id = f.id AND x.kind='income' AND x.status='expected') AS expected
      FROM funders f LEFT JOIN applications a ON a.funder_id = f.id
      GROUP BY f.id ORDER BY received_all_time DESC, awarded DESC`, from, to)
      .map(r => ({ ...r, requested: cents(r.requested), awarded: cents(r.awarded), received_period: cents(r.received_period),
        received_all_time: cents(r.received_all_time), expected: cents(r.expected),
        success_rate: (r.approved + r.declined) ? Math.round(100 * r.approved / (r.approved + r.declined)) : null }));

    const projects = all(`SELECT p.id, p.name, p.status, p.budget, f.name AS funder_name,
        (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.project_id = p.id AND x.kind='expense' AND x.status IN ('approved','paid')) AS spent,
        (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.project_id = p.id AND x.kind='expense' AND x.status IN ('approved','paid') AND x.date BETWEEN ? AND ?) AS spent_period,
        (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.project_id = p.id AND x.kind='income' AND x.status='received') AS received
      FROM projects p LEFT JOIN funders f ON f.id = p.funder_id ORDER BY p.status, p.name`, from, to)
      .map(r => ({ ...r, budget: cents(r.budget), spent: cents(r.spent), spent_period: cents(r.spent_period), received: cents(r.received),
        remaining: cents(r.budget - r.spent), pct_used: r.budget ? Math.round(100 * r.spent / r.budget) : null }));

    const by_category = all(`SELECT COALESCE(category,'Uncategorized') AS category, COUNT(*) AS count, SUM(subtotal) AS subtotal, SUM(tax) AS tax, SUM(total) AS total
      FROM transactions WHERE kind='expense' AND status IN ('approved','paid') AND date BETWEEN ? AND ? GROUP BY 1 ORDER BY total DESC`, from, to)
      .map(r => ({ ...r, subtotal: cents(r.subtotal), tax: cents(r.tax), total: cents(r.total) }));

    const by_month = all(`SELECT substr(date,1,7) AS month,
        SUM(CASE WHEN kind='expense' AND status IN ('approved','paid') THEN total ELSE 0 END) AS expenses,
        SUM(CASE WHEN kind='income' AND status='received' THEN total ELSE 0 END) AS income,
        SUM(CASE WHEN kind='expense' AND status IN ('approved','paid') THEN tax ELSE 0 END) AS tax_paid
      FROM transactions WHERE date BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`, from, to)
      .map(r => ({ ...r, expenses: cents(r.expenses), income: cents(r.income), tax_paid: cents(r.tax_paid) }));

    const taxRow = get(`SELECT COALESCE(SUM(CASE WHEN kind='expense' AND status IN ('approved','paid') THEN tax END),0) AS paid,
        COALESCE(SUM(CASE WHEN kind='income' AND status='received' THEN tax END),0) AS collected
      FROM transactions WHERE date BETWEEN ? AND ?`, from, to);
    const rebateRate = Number(s.tax_rebate_rate || 0);
    const tax = { paid: cents(taxRow.paid), collected: cents(taxRow.collected), rebate_rate: rebateRate,
      estimated_rebate: cents(taxRow.paid * rebateRate / 100), rate: Number(s.tax_rate || 15) };

    // Contractors paid during the period — T4A slips are generally required for fees over $500 in a calendar year.
    const contractors = all(`SELECT v.id, v.name, v.hst_number, COUNT(x.id) AS payments, SUM(x.total) AS total, SUM(x.tax) AS tax
      FROM transactions x JOIN vendors v ON v.id = x.vendor_id WHERE v.type = 'contractor' AND x.kind='expense'
        AND x.status IN ('approved','paid') AND x.date BETWEEN ? AND ? GROUP BY v.id ORDER BY total DESC`, from, to)
      .map(r => ({ ...r, total: cents(r.total), tax: cents(r.tax), t4a_flag: r.total > 50000 }));

    const programs = all(`SELECT p.id, p.name, p.status, p.target_participants, pr.name AS project_name,
        COUNT(s.id) AS sessions, COALESCE(SUM(s.attendance),0) AS attendance, COALESCE(SUM(s.new_participants),0) AS participants,
        COALESCE(SUM(s.volunteers),0) AS volunteers, COALESCE(SUM(s.volunteer_hours),0) AS volunteer_hours
      FROM programs p LEFT JOIN projects pr ON pr.id = p.project_id
      LEFT JOIN program_sessions s ON s.program_id = p.id AND s.date BETWEEN ? AND ?
      GROUP BY p.id ORDER BY attendance DESC`, from, to);

    const pipeline = all(`SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_requested),0) AS requested, COALESCE(SUM(amount_awarded),0) AS awarded
      FROM applications GROUP BY status`).map(r => ({ ...r, requested: cents(r.requested), awarded: cents(r.awarded) }));

    const team = all(`SELECT u.id, u.name, u.role,
        (SELECT COUNT(*) FROM tasks t WHERE t.assigned_to = u.id AND t.status = 'done' AND t.completed_at BETWEEN ? AND ?) AS tasks_done,
        (SELECT COUNT(*) FROM tasks t WHERE t.assigned_to = u.id AND t.status <> 'done') AS tasks_open,
        (SELECT COUNT(*) FROM tasks t WHERE t.assigned_to = u.id AND t.status <> 'done' AND t.due_date < date('now')) AS tasks_overdue,
        (SELECT COUNT(*) FROM applications a WHERE a.assigned_to = u.id AND a.submitted_date BETWEEN ? AND ?) AS applications_submitted
      FROM users u WHERE u.active = 1 AND u.role <> 'board' ORDER BY u.name`, from, toTs, from, to);

    const totals = {
      income: cents(by_month.reduce((a, r) => a + r.income * 100, 0)),
      expenses: cents(by_month.reduce((a, r) => a + r.expenses * 100, 0))
    };
    res.json({ from, to, fiscal_default: fy, totals, funders, projects, by_category, by_month, tax, contractors, programs, pipeline, team });
  });

  app.use('/api', api);
  api.use(documents.router());
  api.use(resourceRouter());

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));

  // Errors → JSON
  app.use((err, _req, res, _next) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: _req.path.startsWith('/api/documents') ? 'File is too large (25 MB max).' : 'File is too large (10 MB max).' });
    const status = err.status || (err.code === 'ERR_SQLITE_ERROR' && /constraint/i.test(err.message) ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server.' : err.message, ...(status < 500 && err.extra ? err.extra : {}) });
  });
  return app;
}

function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
}

module.exports = { createApp, fiscalYear };
