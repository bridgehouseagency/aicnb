'use strict';
// Declarative resource definitions + a generic, permission-aware CRUD router.
const express = require('express');
const { all, get, run, tx } = require('./db');
const { notify, logActivity, notifyRole } = require('./events');

const STAFF = ['ceo', 'admin', 'finance', 'pm', 'intern'];
const EVERYONE = [...STAFF, 'board'];
const MANAGERS = ['ceo', 'admin', 'pm'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/*
 * Field types: text | int | real | money | date | bool | enum:[..] | fk:<table>
 * Each resource:
 *   table, label, fields, required
 *   read / write: roles allowed
 *   scope(user): optional row filter {sql, params} applied for some roles
 *   ownerEdit: { roles, field, fields } -> those roles may PATCH only `fields`
 *              on rows where row[field] === user.id
 *   select: SELECT ... FROM <table> t ... (main table aliased `t`)
 *   moneyOut: computed money columns to convert from cents
 *   before(data, ctx) / after(row, ctx): hooks
 */
const R = {};
// Other modules can react to deletions (e.g. remove attached documents).
const hooks = { deleted: [] };

R.funders = {
  table: 'funders', label: 'funder', titleField: 'name',
  fields: { name: 'text', type: 'text', contact_name: 'text', contact_email: 'text', contact_phone: 'text', website: 'text', notes: 'text' },
  required: ['name'],
  read: EVERYONE, write: MANAGERS,
  select: `SELECT t.*,
      (SELECT COUNT(*) FROM applications a WHERE a.funder_id = t.id) AS application_count,
      (SELECT COUNT(*) FROM applications a WHERE a.funder_id = t.id AND a.status NOT IN ('approved','declined','withdrawn')) AS open_applications,
      (SELECT COALESCE(SUM(amount_requested),0) FROM applications a WHERE a.funder_id = t.id) AS total_requested,
      (SELECT COALESCE(SUM(amount_awarded),0) FROM applications a WHERE a.funder_id = t.id AND a.status = 'approved') AS total_awarded,
      (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.funder_id = t.id AND x.kind = 'income' AND x.status = 'received') AS total_received
    FROM funders t`,
  moneyOut: ['total_requested', 'total_awarded', 'total_received'],
  order: 't.name COLLATE NOCASE'
};

R.applications = {
  table: 'applications', label: 'application', titleField: 'title',
  fields: {
    title: 'text', funder_id: 'fk:funders', program_name: 'text', assigned_to: 'fk:users',
    amount_requested: 'money', amount_awarded: 'money', deadline: 'date', submitted_date: 'date', decision_date: 'date',
    status: 'enum:prospect,drafting,internal_review,submitted,under_review,approved,declined,withdrawn',
    priority: 'enum:low,normal,high', project_id: 'fk:projects', notes: 'text', follow_up_date: 'date'
  },
  required: ['title'],
  read: EVERYONE, write: MANAGERS,
  scope: u => (u.role === 'intern' ? { sql: 't.assigned_to = ?', params: [u.id] } : null),
  ownerEdit: { roles: ['intern', 'finance'], field: 'assigned_to', fields: ['status', 'notes', 'submitted_date', 'program_name', 'follow_up_date'] },
  select: `SELECT t.*, f.name AS funder_name, u.name AS assigned_name, p.name AS project_name, rv.name AS reviewed_by_name,
      (SELECT COUNT(DISTINCT d.doc_key) FROM documents d WHERE d.entity = 'applications' AND d.entity_id = t.id) AS document_count,
      (SELECT COUNT(*) FROM application_checklist c WHERE c.application_id = t.id) AS checklist_total,
      (SELECT COUNT(*) FROM application_checklist c WHERE c.application_id = t.id AND c.done = 1) AS checklist_done
    FROM applications t LEFT JOIN funders f ON f.id = t.funder_id LEFT JOIN users u ON u.id = t.assigned_to
    LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN users rv ON rv.id = t.reviewed_by`,
  order: "CASE WHEN t.deadline IS NULL THEN 1 ELSE 0 END, t.deadline",
  before(data, ctx) {
    if (data.status === 'submitted' && !data.submitted_date && !(ctx.old && ctx.old.submitted_date)) {
      data.submitted_date = today();
    }
    // Owner-editors (interns) may move an application up to "submitted", not decide it.
    if (ctx.ownerOnly && data.status && ['approved', 'declined', 'withdrawn', 'under_review'].includes(data.status)) {
      throw httpError(403, 'Only a manager can record the funder decision.');
    }
  },
  after(row, ctx) {
    assignNotice(row, ctx, 'assigned_to', { key: 'You were assigned the funding application “{title}”', params: { title: row.title } }, `#/applications/${row.id}`);
    if (ctx.old && ctx.old.status !== row.status && row.status === 'internal_review') {
      // A new review round: clear the previous decision.
      run('UPDATE applications SET review_decision = NULL, review_note = NULL, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?', row.id);
      notifyRole(['ceo', 'pm'], { key: 'Application “{title}” is ready for internal review', params: { title: row.title } }, `#/applications/${row.id}`, ctx.user.id);
    }
  }
};

R.checklist = {
  table: 'application_checklist', label: 'checklist item', titleField: 'label',
  fields: { application_id: 'fk:applications', label: 'text', done: 'bool', position: 'int' },
  required: ['application_id', 'label'],
  read: EVERYONE, write: [...MANAGERS, 'intern', 'finance'],
  // Interns may only touch checklists of applications assigned to them.
  scope: u => (['intern', 'finance'].includes(u.role)
    ? { sql: 't.application_id IN (SELECT id FROM applications WHERE assigned_to = ?)', params: [u.id] } : null),
  parentCheck: { field: 'application_id', resource: 'applications' },
  select: 'SELECT t.* FROM application_checklist t', order: 't.position, t.id'
};

R.projects = {
  table: 'projects', label: 'project', titleField: 'name',
  fields: {
    name: 'text', code: 'text', funder_id: 'fk:funders', manager_id: 'fk:users',
    status: 'enum:upcoming,current,on_hold,completed', start_date: 'date', end_date: 'date', budget: 'money',
    description: 'text', objectives: 'text'
  },
  required: ['name'],
  read: EVERYONE, write: MANAGERS,
  select: `SELECT t.*, f.name AS funder_name, u.name AS manager_name,
      (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.project_id = t.id AND x.kind='expense' AND x.status IN ('approved','paid')) AS spent,
      (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.project_id = t.id AND x.kind='expense' AND x.status = 'pending') AS pending_spend,
      (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.project_id = t.id AND x.kind='income' AND x.status='received') AS received,
      (SELECT COUNT(*) FROM tasks k WHERE k.project_id = t.id AND k.status <> 'done') AS open_tasks,
      (SELECT MIN(due_date) FROM funder_reports r WHERE r.project_id = t.id AND r.status IN ('pending','in_progress')) AS next_report_due
    FROM projects t LEFT JOIN funders f ON f.id = t.funder_id LEFT JOIN users u ON u.id = t.manager_id`,
  moneyOut: ['spent', 'pending_spend', 'received'],
  order: "CASE t.status WHEN 'current' THEN 0 WHEN 'upcoming' THEN 1 WHEN 'on_hold' THEN 2 ELSE 3 END, t.start_date",
  after(row, ctx) { assignNotice(row, ctx, 'manager_id', { key: 'You are now managing the project “{title}”', params: { title: row.name } }, `#/projects/${row.id}`); }
};

R.budget_lines = {
  table: 'budget_lines', label: 'budget line', titleField: 'category',
  fields: { project_id: 'fk:projects', category: 'text', amount: 'money', notes: 'text' },
  required: ['project_id', 'category'],
  read: ['ceo', 'admin', 'finance', 'pm', 'board'], write: ['ceo', 'admin', 'finance', 'pm'],
  select: `SELECT t.*,
      (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.project_id = t.project_id AND x.kind='expense'
         AND x.status IN ('approved','paid') AND x.category = t.category) AS spent
    FROM budget_lines t`,
  moneyOut: ['spent'], order: 't.category'
};

R.funder_reports = {
  table: 'funder_reports', label: 'funder report', titleField: 'title',
  fields: {
    project_id: 'fk:projects', title: 'text', due_date: 'date', status: 'enum:pending,in_progress,submitted,accepted',
    submitted_date: 'date', assigned_to: 'fk:users', notes: 'text'
  },
  required: ['project_id', 'title'],
  read: EVERYONE, write: MANAGERS,
  scope: u => (u.role === 'intern' ? { sql: 't.assigned_to = ?', params: [u.id] } : null),
  ownerEdit: { roles: ['intern', 'finance'], field: 'assigned_to', fields: ['status', 'notes', 'submitted_date'] },
  select: `SELECT t.*, p.name AS project_name, f.name AS funder_name, u.name AS assigned_name
    FROM funder_reports t JOIN projects p ON p.id = t.project_id LEFT JOIN funders f ON f.id = p.funder_id
    LEFT JOIN users u ON u.id = t.assigned_to`,
  order: 't.due_date',
  before(data, ctx) {
    if (data.status === 'submitted' && !data.submitted_date && !(ctx.old && ctx.old.submitted_date)) data.submitted_date = today();
    if (ctx.ownerOnly && data.status === 'accepted') throw httpError(403, 'Only a manager can mark a report accepted.');
  },
  after(row, ctx) { assignNotice(row, ctx, 'assigned_to', { key: 'You were assigned the funder report “{title}”', params: { title: row.title } }, `#/projects/${row.project_id}`); }
};

R.vendors = {
  table: 'vendors', label: 'vendor', titleField: 'name',
  fields: { name: 'text', type: 'enum:vendor,contractor', contact_name: 'text', email: 'text', phone: 'text', address: 'text', hst_number: 'text', notes: 'text' },
  required: ['name'],
  read: ['ceo', 'admin', 'finance', 'pm'], write: ['ceo', 'admin', 'finance'],
  select: `SELECT t.*,
      (SELECT COALESCE(SUM(total),0) FROM transactions x WHERE x.vendor_id = t.id AND x.kind='expense' AND x.status IN ('approved','paid')) AS total_paid
    FROM vendors t`,
  moneyOut: ['total_paid'], order: 't.name COLLATE NOCASE'
};

R.transactions = {
  table: 'transactions', label: 'transaction', titleField: 'description',
  fields: {
    kind: 'enum:expense,income', date: 'date', project_id: 'fk:projects', funder_id: 'fk:funders', vendor_id: 'fk:vendors',
    category: 'text', description: 'text', reference: 'text', subtotal: 'money', tax: 'money', total: 'money',
    payment_method: 'text', status: 'enum:pending,approved,paid,rejected,expected,received', due_date: 'date'
  },
  required: ['kind', 'date'],
  read: ['ceo', 'admin', 'finance'], write: ['ceo', 'admin', 'finance'],
  select: `SELECT t.*, p.name AS project_name, f.name AS funder_name, v.name AS vendor_name, v.type AS vendor_type,
      cu.name AS created_name, au.name AS approved_name
    FROM transactions t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN funders f ON f.id = t.funder_id
    LEFT JOIN vendors v ON v.id = t.vendor_id LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users au ON au.id = t.approved_by`,
  order: 't.date DESC, t.id DESC',
  before(data, ctx) {
    const merged = { ...(ctx.old || {}), ...data };
    if (!merged.kind) throw httpError(400, 'Kind is required.');
    if ('subtotal' in data || 'tax' in data) {
      if (!('total' in data) || data.total == null) data.total = (merged.subtotal || 0) + (merged.tax || 0);
    }
    const okStatus = merged.kind === 'expense' ? ['pending', 'approved', 'paid', 'rejected'] : ['expected', 'received'];
    if (!ctx.old && !data.status) data.status = merged.kind === 'expense' ? 'pending' : 'expected';
    const status = data.status || merged.status;
    if (!okStatus.includes(status)) throw httpError(400, `Status “${status}” is not valid for ${merged.kind}.`);
    // Internal control: only the CEO approves or rejects expenses, and nothing is paid before approval.
    if (merged.kind === 'expense' && data.status && data.status !== (ctx.old && ctx.old.status)) {
      const isCeo = ctx.user.role === 'ceo';
      if (['approved', 'rejected'].includes(data.status) && !isCeo) throw httpError(403, 'Only the CEO can approve or reject expenses.');
      if (data.status === 'paid' && !isCeo && !(ctx.old && ctx.old.status === 'approved')) throw httpError(403, 'An expense must be approved before it is marked paid.');
      if (['approved', 'rejected'].includes(data.status)) { data.approved_by = ctx.user.id; data.approved_at = new Date().toISOString(); }
    }
    // Approved/paid records are locked for non-CEO users (audit trail).
    if (ctx.old && ctx.old.kind === 'expense' && ['approved', 'paid'].includes(ctx.old.status) && ctx.user.role !== 'ceo') {
      const allowed = new Set(['status', 'payment_method', 'reference']);
      for (const k of Object.keys(data)) if (!allowed.has(k)) throw httpError(403, 'Approved expenses are locked. Ask the CEO to make changes.');
    }
  },
  beforeDelete(row, ctx) {
    if (ctx.user.role !== 'ceo' && ['approved', 'paid', 'received'].includes(row.status)) {
      throw httpError(403, 'Only the CEO can delete approved, paid or received records.');
    }
  },
  after(row, ctx) {
    if (!ctx.old && row.kind === 'expense' && row.status === 'pending' && ctx.user.role !== 'ceo') {
      notifyRole(['ceo'], { key: 'Expense awaiting approval: {title} ({amount})', params: { title: row.description || '', amount: row.total / 100 } }, `#/finance?status=pending`, ctx.user.id);
    }
    if (ctx.old && ctx.old.status !== row.status && ['approved', 'rejected'].includes(row.status) && row.created_by && row.created_by !== ctx.user.id) {
      notify(row.created_by, { key: row.status === 'approved' ? 'Your expense “{title}” was approved' : 'Your expense “{title}” was rejected', params: { title: row.description || String(row.id) } }, `#/finance`);
    }
  }
};

R.programs = {
  table: 'programs', label: 'program', titleField: 'name',
  fields: {
    name: 'text', project_id: 'fk:projects', coordinator_id: 'fk:users', status: 'enum:upcoming,current,completed',
    start_date: 'date', end_date: 'date', location: 'text', target_participants: 'int', description: 'text'
  },
  required: ['name'],
  read: EVERYONE, write: MANAGERS,
  select: `SELECT t.*, p.name AS project_name, u.name AS coordinator_name,
      (SELECT COUNT(*) FROM program_sessions s WHERE s.program_id = t.id) AS session_count,
      (SELECT COALESCE(SUM(attendance),0) FROM program_sessions s WHERE s.program_id = t.id) AS total_attendance,
      (SELECT COALESCE(SUM(new_participants),0) FROM program_sessions s WHERE s.program_id = t.id) AS unique_participants,
      (SELECT COALESCE(SUM(volunteer_hours),0) FROM program_sessions s WHERE s.program_id = t.id) AS volunteer_hours
    FROM programs t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.coordinator_id`,
  order: "CASE t.status WHEN 'current' THEN 0 WHEN 'upcoming' THEN 1 ELSE 2 END, t.start_date"
};

R.program_sessions = {
  table: 'program_sessions', label: 'program session', titleField: 'title',
  fields: {
    program_id: 'fk:programs', date: 'date', title: 'text', attendance: 'int', new_participants: 'int',
    volunteers: 'int', volunteer_hours: 'real', notes: 'text'
  },
  required: ['program_id', 'date'],
  read: EVERYONE, write: STAFF,
  select: `SELECT t.*, p.name AS program_name, u.name AS created_name FROM program_sessions t
    JOIN programs p ON p.id = t.program_id LEFT JOIN users u ON u.id = t.created_by`,
  order: 't.date DESC'
};

R.tasks = {
  table: 'tasks', label: 'task', titleField: 'title',
  fields: {
    title: 'text', description: 'text', project_id: 'fk:projects', application_id: 'fk:applications', assigned_to: 'fk:users',
    due_date: 'date', priority: 'enum:low,normal,high', status: 'enum:todo,in_progress,submitted,done,blocked'
  },
  required: ['title'],
  read: STAFF, write: MANAGERS,
  scope: u => (['intern', 'finance'].includes(u.role)
    ? { sql: '(t.assigned_to = ? OR t.created_by = ?)', params: [u.id, u.id] } : null),
  ownerEdit: { roles: ['intern', 'finance'], field: 'assigned_to', fields: ['status'] },
  select: `SELECT t.*, p.name AS project_name, a.title AS application_title, u.name AS assigned_name, c.name AS created_name,
      (SELECT COUNT(*) FROM comments m WHERE m.entity = 'tasks' AND m.entity_id = t.id) AS comment_count
    FROM tasks t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN applications a ON a.id = t.application_id
    LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN users c ON c.id = t.created_by`,
  order: "CASE t.status WHEN 'done' THEN 1 ELSE 0 END, CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date",
  before(data, ctx) {
    if (data.status === 'done' && (!ctx.old || ctx.old.status !== 'done')) data.completed_at = new Date().toISOString();
    if (data.status && data.status !== 'done' && ctx.old && ctx.old.status === 'done') data.completed_at = null;
    // Assignees submit their work; the manager who assigned it marks it done.
    if (ctx.ownerOnly && data.status === 'done') throw httpError(403, 'Submit the task for review; your manager will mark it done.');
  },
  after(row, ctx) {
    assignNotice(row, ctx, 'assigned_to', { key: 'New task assigned to you: “{title}”', params: { title: row.title } }, `#/tasks/${row.id}`);
    if (ctx.old && ctx.old.status !== row.status && row.status === 'submitted' && row.created_by && row.created_by !== ctx.user.id) {
      notify(row.created_by, { key: '{name} submitted “{title}” for review', params: { name: ctx.user.name, title: row.title } }, `#/tasks/${row.id}`);
    }
    if (ctx.old && ctx.old.status !== row.status && row.status === 'blocked' && row.created_by && row.created_by !== ctx.user.id) {
      notify(row.created_by, { key: '{name} marked “{title}” as blocked', params: { name: ctx.user.name, title: row.title } }, `#/tasks/${row.id}`);
    }
    if (ctx.old && ctx.old.status !== row.status && row.status === 'done' && row.assigned_to && row.assigned_to !== ctx.user.id) {
      notify(row.assigned_to, { key: '“{title}” was marked done — thank you!', params: { title: row.title } }, `#/tasks/${row.id}`);
    }
  }
};

// ---------- helpers ----------
function today() { return new Date().toISOString().slice(0, 10); }
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

function assignNotice(row, ctx, field, message, link) {
  const target = row[field];
  if (!target || target === ctx.user.id) return;
  if (ctx.old && ctx.old[field] === target) return;
  notify(target, message, link);
}

function coerce(type, value, key) {
  if (value === '' || value === undefined) value = null;
  if (value === null) return null;
  if (type === 'text') return String(value).trim().slice(0, 10000) || null;
  if (type === 'int') { const n = parseInt(value, 10); if (Number.isNaN(n)) throw httpError(400, `${key} must be a whole number.`); return n; }
  if (type === 'real') { const n = Number(value); if (Number.isNaN(n)) throw httpError(400, `${key} must be a number.`); return n; }
  if (type === 'money') {
    const n = Number(String(value).replace(/[$,\s]/g, ''));
    if (Number.isNaN(n)) throw httpError(400, `${key} must be an amount.`);
    return Math.round(n * 100);
  }
  if (type === 'bool') return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0;
  if (type === 'date') { if (!DATE_RE.test(String(value))) throw httpError(400, `${key} must be a date (YYYY-MM-DD).`); return String(value); }
  if (type.startsWith('enum:')) {
    const opts = type.slice(5).split(',');
    if (!opts.includes(value)) throw httpError(400, `${key} must be one of: ${opts.join(', ')}.`);
    return value;
  }
  if (type.startsWith('fk:')) {
    const n = parseInt(value, 10);
    if (Number.isNaN(n)) throw httpError(400, `${key} is invalid.`);
    const table = type.slice(3);
    if (!get(`SELECT 1 AS ok FROM ${table} WHERE id = ?`, n)) throw httpError(400, `${key} refers to a record that does not exist.`);
    return n;
  }
  return value;
}

function moneyFields(def) {
  return [...Object.entries(def.fields).filter(([, t]) => t === 'money').map(([k]) => k), ...(def.moneyOut || [])];
}

function present(def, row) {
  if (!row) return row;
  const out = { ...row };
  for (const k of moneyFields(def)) if (out[k] != null) out[k] = out[k] / 100;
  return out;
}

function scopeFor(def, user) { return def.scope ? def.scope(user) : null; }

function fetchOne(def, user, id) {
  const sc = scopeFor(def, user);
  const where = ['t.id = ?'];
  const params = [id];
  if (sc) { where.push(sc.sql); params.push(...sc.params); }
  return get(`${def.select} WHERE ${where.join(' AND ')}`, ...params);
}

function canRead(def, user) { return def.read.includes(user.role); }

function parseBody(def, body, allowedKeys) {
  const data = {};
  for (const [k, t] of Object.entries(def.fields)) {
    if (!(k in body)) continue;
    if (allowedKeys && !allowedKeys.includes(k)) continue;
    data[k] = coerce(t, body[k], k);
  }
  return data;
}

// Returns true when the user may read the parent record (used for child tables).
function parentReadable(def, user, data, old) {
  if (!def.parentCheck) return true;
  const pid = data[def.parentCheck.field] ?? (old && old[def.parentCheck.field]);
  return !!fetchOne(R[def.parentCheck.resource], user, pid);
}

function router() {
  const r = express.Router();

  r.param('resource', (req, res, next, name) => {
    const def = Object.prototype.hasOwnProperty.call(R, name) ? R[name] : null;
    if (!def) return res.status(404).json({ error: 'Unknown section.' });
    if (!canRead(def, req.user)) return res.status(403).json({ error: 'You do not have access to this section.' });
    req.def = def;
    next();
  });

  r.get('/:resource', (req, res) => {
    const def = req.def;
    const where = [];
    const params = [];
    const sc = scopeFor(def, req.user);
    if (sc) { where.push(sc.sql); params.push(...sc.params); }
    for (const [k, v] of Object.entries(req.query)) {
      if (k === 'q' || v === '' || v == null) continue;
      if (k === 'mine') { where.push(`t.${def.ownerEdit ? def.ownerEdit.field : 'created_by'} = ?`); params.push(req.user.id); continue; }
      const t = def.fields[k];
      if (!t) continue;
      const vals = String(v).split(',');
      where.push(`t.${k} IN (${vals.map(() => '?').join(',')})`);
      params.push(...vals.map(x => (t.startsWith('fk:') || t === 'int' ? parseInt(x, 10) : x)));
    }
    if (req.query.q) {
      where.push(`t.${def.titleField} LIKE ?`);
      params.push(`%${req.query.q}%`);
    }
    const sql = `${def.select}${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY ${def.order || 't.id DESC'} LIMIT 2000`;
    res.json(all(sql, ...params).map(row => present(def, row)));
  });

  r.get('/:resource/:id', (req, res) => {
    const row = fetchOne(req.def, req.user, parseInt(req.params.id, 10));
    if (!row) return res.status(404).json({ error: 'Not found.' });
    res.json(present(req.def, row));
  });

  r.post('/:resource', (req, res) => {
    const def = req.def;
    if (!def.write.includes(req.user.role)) return res.status(403).json({ error: 'You cannot add records here.' });
    const data = parseBody(def, req.body || {});
    for (const k of def.required) if (data[k] == null) throw httpError(400, `${k.replace(/_id$/, '').replace(/_/g, ' ')} is required.`);
    if (!parentReadable(def, req.user, data, null)) throw httpError(403, 'You cannot add to that record.');
    const ctx = { user: req.user, old: null, ownerOnly: false };
    if (def.before) def.before(data, ctx);
    data.created_by = req.user.id;
    const cols = Object.keys(data).filter(k => k !== 'created_by' || hasColumn(def.table, 'created_by'));
    const id = tx(() => {
      const info = run(`INSERT INTO ${def.table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map(k => data[k]));
      return Number(info.lastInsertRowid);
    });
    const row = get(`SELECT * FROM ${def.table} WHERE id = ?`, id);
    if (def.after) def.after(row, ctx);
    logActivity(req.user.id, 'created', def.table, id, { key: 'Created {entity} “{title}”', params: { entity: def.label, title: row[def.titleField] || String(id) } });
    res.status(201).json(present(def, fetchOne(def, req.user, id) || row));
  });

  r.patch('/:resource/:id', (req, res) => {
    const def = req.def;
    const id = parseInt(req.params.id, 10);
    const visible = fetchOne(def, req.user, id);
    if (!visible) return res.status(404).json({ error: 'Not found.' });
    const old = get(`SELECT * FROM ${def.table} WHERE id = ?`, id);
    let ownerOnly = false;
    let allowedKeys = null;
    if (!def.write.includes(req.user.role)) {
      const oe = def.ownerEdit;
      if (oe && oe.roles.includes(req.user.role) && old[oe.field] === req.user.id) {
        ownerOnly = true; allowedKeys = oe.fields;
      } else return res.status(403).json({ error: 'You cannot edit this record.' });
    }
    const body = req.body || {};
    if (ownerOnly) {
      const blocked = Object.keys(body).filter(k => def.fields[k] && !allowedKeys.includes(k));
      if (blocked.length) throw httpError(403, `You can only update: ${allowedKeys.join(', ')}.`);
    }
    const data = parseBody(def, body, allowedKeys);
    for (const k of def.required) if (k in data && data[k] == null) throw httpError(400, `${k} is required.`);
    if (!parentReadable(def, req.user, data, old)) throw httpError(403, 'You cannot move this to that record.');
    const ctx = { user: req.user, old, ownerOnly };
    if (def.before) def.before(data, ctx);
    if (hasColumn(def.table, 'updated_at')) data.updated_at = new Date().toISOString();
    const cols = Object.keys(data);
    if (cols.length) run(`UPDATE ${def.table} SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`, ...cols.map(k => data[k]), id);
    const row = get(`SELECT * FROM ${def.table} WHERE id = ?`, id);
    if (def.after) def.after(row, ctx);
    const changed = cols.filter(c => c !== 'updated_at' && old[c] !== row[c]);
    if (changed.length) {
      const params = { entity: def.label, title: row[def.titleField] || String(id), table: def.table };
      logActivity(req.user.id, 'updated', def.table, id, changed.includes('status')
        ? { key: 'Updated {entity} “{title}” (status: {from} → {to})', params: { ...params, from: old.status, to: row.status } }
        : { key: 'Updated {entity} “{title}”', params });
    }
    res.json(present(def, fetchOne(def, req.user, id) || row));
  });

  r.delete('/:resource/:id', (req, res) => {
    const def = req.def;
    const id = parseInt(req.params.id, 10);
    if (!def.write.includes(req.user.role)) return res.status(403).json({ error: 'You cannot delete records here.' });
    const visible = fetchOne(def, req.user, id);
    if (!visible) return res.status(404).json({ error: 'Not found.' });
    const old = get(`SELECT * FROM ${def.table} WHERE id = ?`, id);
    if (def.beforeDelete) def.beforeDelete(old, { user: req.user });
    run(`DELETE FROM ${def.table} WHERE id = ?`, id);
    if (def.table === 'tasks' || def.table === 'applications') run('DELETE FROM comments WHERE entity = ? AND entity_id = ?', def.table, id);
    for (const fn of hooks.deleted) fn(def.table, id);
    logActivity(req.user.id, 'deleted', def.table, id, { key: 'Deleted {entity} “{title}”', params: { entity: def.label, title: old[def.titleField] || String(id) } });
    res.json({ ok: true });
  });

  return r;
}

const columnCache = {};
function hasColumn(table, col) {
  if (!columnCache[table]) columnCache[table] = new Set(all(`PRAGMA table_info(${table})`).map(c => c.name));
  return columnCache[table].has(col);
}

module.exports = { R, hooks, router, fetchOne, present, httpError, today, STAFF, EVERYONE, MANAGERS };
