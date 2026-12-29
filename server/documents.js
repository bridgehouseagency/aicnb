'use strict';
// Word documents (and other files) attached to applications and projects, with versions.
// Workflow: download → edit in Word → upload the new version. A person can mark a
// document "I'm editing" so others don't work on an old copy at the same time.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { all, get, run, tx, getSettings } = require('./db');
const { R, fetchOne, httpError, hooks } = require('./resources');
const { notify, notifyRole, logActivity } = require('./events');
const { buildDocx } = require('./docx');
const { proposalBlocks, TEMPLATE_NAME } = require('./proposal-template');

const UPLOAD_DIR = process.env.AICNB_UPLOADS || path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ENTITIES = ['applications', 'projects'];
const ALLOWED_EXT = new Set(['.docx', '.doc', '.docm', '.dotx', '.odt', '.rtf', '.pdf', '.xlsx', '.xls', '.ods', '.csv',
  '.pptx', '.ppt', '.odp', '.txt', '.png', '.jpg', '.jpeg']);
const MAX_MB = 25;

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, 'doc-' + crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, ''))
  }),
  limits: { fileSize: MAX_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ALLOWED_EXT.has(path.extname(file.originalname).toLowerCase());
    cb(ok ? null : httpError(400, 'This type of file cannot be attached. Use Word, PDF, Excel, PowerPoint or an image.'), ok);
  }
});

function access(user, entity, entityId) {
  if (!ENTITIES.includes(entity)) throw httpError(400, 'Documents are not available here.');
  const def = R[entity];
  if (!def.read.includes(user.role)) throw httpError(403, 'No access.');
  const row = fetchOne(def, user, entityId);
  if (!row) throw httpError(404, 'Not found.');
  const manage = def.write.includes(user.role);
  const write = manage || (def.ownerEdit && def.ownerEdit.roles.includes(user.role) && row[def.ownerEdit.field] === user.id)
    || (entity === 'projects' && row.manager_id === user.id);
  return { row, write, manage, title: row.title || row.name || `#${entityId}` };
}

function list(entity, entityId) {
  const rows = all(`SELECT d.*, u.name AS uploaded_name FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by
    WHERE d.entity = ? AND d.entity_id = ? ORDER BY d.doc_key, d.version DESC`, entity, entityId);
  const locks = new Map(all(`SELECT l.*, u.name AS user_name FROM document_locks l LEFT JOIN users u ON u.id = l.user_id
    WHERE l.doc_key IN (SELECT doc_key FROM documents WHERE entity = ? AND entity_id = ?)`, entity, entityId).map(l => [l.doc_key, l]));
  const docs = new Map();
  for (const r of rows) {
    const v = { id: r.id, version: r.version, original_name: r.original_name, size: r.size, url: r.url, note: r.note,
      uploaded_by: r.uploaded_by, uploaded_name: r.uploaded_name, created_at: r.created_at, has_file: !!r.file };
    if (!docs.has(r.doc_key)) docs.set(r.doc_key, { doc_key: r.doc_key, name: r.name, kind: r.url ? 'link' : 'file', latest: v, versions: [], lock: null });
    docs.get(r.doc_key).versions.push(v);
  }
  for (const d of docs.values()) {
    const l = locks.get(d.doc_key);
    if (l) d.lock = { user_id: l.user_id, user_name: l.user_name, since: l.since };
  }
  return [...docs.values()].sort((a, b) => String(b.latest.created_at).localeCompare(String(a.latest.created_at)));
}

function removeFile(file) { if (file) fs.rmSync(path.join(UPLOAD_DIR, path.basename(file)), { force: true }); }

function purge(entity, entityId) {
  for (const d of all('SELECT file, doc_key FROM documents WHERE entity = ? AND entity_id = ?', entity, entityId)) {
    removeFile(d.file);
    run('DELETE FROM document_locks WHERE doc_key = ?', d.doc_key);
  }
  run('DELETE FROM documents WHERE entity = ? AND entity_id = ?', entity, entityId);
}
hooks.deleted.push((table, id) => { if (ENTITIES.includes(table)) purge(table, id); });

// Tell the people working on the record (and the CEO for brand-new documents) about a new version.
function announce(req, entity, entityId, a, docName, version) {
  const link = `#/${entity}/${entityId}`;
  const people = new Set([a.row.assigned_to, a.row.created_by, a.row.manager_id].filter(x => x && x !== req.user.id));
  const msg = version === 1
    ? { key: '{name} added the document “{doc}” to “{title}”', params: { name: req.user.name, doc: docName, title: a.title } }
    : { key: '{name} uploaded version {version} of “{doc}” ({title})', params: { name: req.user.name, version, doc: docName, title: a.title } };
  for (const p of people) notify(p, msg, link);
  if (version === 1) notifyRole(['ceo'], msg, link, [req.user.id, ...people]);
  logActivity(req.user.id, 'uploaded', entity, entityId,
    { key: 'Uploaded “{doc}” version {version} for “{title}”', params: { doc: docName, version, title: a.title } });
}

function insertVersion({ docKey, entity, entityId, name, file, originalName, size, url, note, userId }) {
  return tx(() => {
    const max = get('SELECT MAX(version) AS v FROM documents WHERE doc_key = ?', docKey).v || 0;
    const info = run(`INSERT INTO documents (doc_key, entity, entity_id, name, version, file, original_name, size, url, note, uploaded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, docKey, entity, entityId, name, max + 1, file || null, originalName || null,
    size || null, url || null, note || null, userId);
    run('DELETE FROM document_locks WHERE doc_key = ?', docKey);
    return { id: Number(info.lastInsertRowid), version: max + 1 };
  });
}

function langOf(req) {
  const l = req.get('X-Lang') || req.user.lang || getSettings().default_lang;
  return l === 'en' ? 'en' : 'fr';
}

function router() {
  const r = express.Router();

  r.get('/documents', (req, res) => {
    const entityId = parseInt(req.query.entity_id, 10);
    const a = access(req.user, req.query.entity, entityId);
    res.json({ can_edit: !!a.write, can_manage: !!a.manage, documents: list(req.query.entity, entityId) });
  });

  // New document, or new version of an existing one (doc_key). File upload or a web link (e.g. OneDrive / SharePoint).
  r.post('/documents', upload.single('file'), (req, res) => {
    const b = req.body || {};
    const cleanup = () => { if (req.file) removeFile(req.file.filename); };
    try {
      const entityId = parseInt(b.entity_id, 10);
      const a = access(req.user, b.entity, entityId);
      if (!a.write) throw httpError(403, 'You cannot add documents here.');
      const url = b.url ? String(b.url).trim() : null;
      if (!req.file && !url) throw httpError(400, 'Choose a file to upload.');
      if (url && (!/^https:\/\/[^\s<>"]+$/i.test(url) || url.length > 2000)) throw httpError(400, 'The link must be a full web address starting with https://');
      let name = String(b.name || '').trim().slice(0, 200);
      let docKey = b.doc_key ? String(b.doc_key) : null;
      if (docKey) {
        const existing = get('SELECT name, entity, entity_id, MAX(version) AS v FROM documents WHERE doc_key = ?', docKey);
        if (!existing || !existing.name || existing.entity !== b.entity || existing.entity_id !== entityId) throw httpError(404, 'Document not found.');
        name = existing.name;
        const lock = get('SELECT l.user_id, u.name FROM document_locks l LEFT JOIN users u ON u.id = l.user_id WHERE l.doc_key = ?', docKey);
        const force = b.force === '1' || b.force === true;
        if (lock && lock.user_id !== req.user.id && !force) {
          throw Object.assign(httpError(409, `${lock.name || 'Someone'} is editing this document. Upload anyway?`), { extra: { conflict: 'locked', by: lock.name } });
        }
        const base = parseInt(b.base_version, 10);
        if (!force && !Number.isNaN(base) && base < existing.v && !(lock && lock.user_id === req.user.id)) {
          throw Object.assign(httpError(409, `Version ${existing.v} was uploaded after the copy you edited (version ${base}). Upload yours anyway as a new version?`), { extra: { conflict: 'newer', latest: existing.v } });
        }
      } else {
        if (!name) name = req.file ? path.basename(req.file.originalname, path.extname(req.file.originalname)).slice(0, 200) : 'Link';
        docKey = crypto.randomUUID();
      }
      const note = b.note ? String(b.note).trim().slice(0, 1000) : null;
      const out = insertVersion({ docKey, entity: b.entity, entityId, name, file: req.file && req.file.filename,
        originalName: req.file && req.file.originalname, size: req.file && req.file.size, url, note, userId: req.user.id });
      announce(req, b.entity, entityId, a, name, out.version);
      res.status(201).json({ doc_key: docKey, ...out });
    } catch (e) { cleanup(); throw e; }
  });

  // Start an application's narrative from the standard Word template.
  r.post('/documents/template', (req, res) => {
    const appId = parseInt((req.body || {}).application_id, 10);
    const a = access(req.user, 'applications', appId);
    if (!a.write) throw httpError(403, 'You cannot add documents here.');
    const lang = langOf(req);
    const settings = getSettings();
    const raw = get('SELECT * FROM applications WHERE id = ?', appId);
    const { blocks, footerText } = proposalBlocks({ ...raw, funder_name: a.row.funder_name },
      { lang, orgName: settings.org_name || 'AIAC-NB', preparedBy: a.row.assigned_name || req.user.name });
    const buf = buildDocx({ title: raw.title, blocks, footerText, lang, author: req.user.name });
    const file = 'doc-' + crypto.randomBytes(16).toString('hex') + '.docx';
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
    const name = TEMPLATE_NAME[lang];
    const docKey = crypto.randomUUID();
    const out = insertVersion({ docKey, entity: 'applications', entityId: appId, name, file, originalName: `${name}.docx`,
      size: buf.length, note: lang === 'en' ? 'Created from the standard template' : 'Créé à partir du modèle standard', userId: req.user.id });
    announce(req, 'applications', appId, a, name, out.version);
    res.status(201).json({ doc_key: docKey, ...out });
  });

  r.get('/documents/:id/download', (req, res) => {
    const d = get('SELECT * FROM documents WHERE id = ?', parseInt(req.params.id, 10));
    if (!d || !d.file) throw httpError(404, 'Document not found.');
    access(req.user, d.entity, d.entity_id);
    const ext = path.extname(d.file);
    const safe = d.name.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || 'document';
    res.download(path.join(UPLOAD_DIR, path.basename(d.file)), `${safe} v${d.version}${ext}`);
  });

  // "I'm editing" marker. Body: { editing: true|false, force }
  r.post('/documents/:key/lock', (req, res) => {
    const key = String(req.params.key);
    const d = get('SELECT entity, entity_id, name FROM documents WHERE doc_key = ? LIMIT 1', key);
    if (!d) throw httpError(404, 'Document not found.');
    const a = access(req.user, d.entity, d.entity_id);
    if (!a.write) throw httpError(403, 'You cannot edit this document.');
    const lock = get('SELECT l.user_id, u.name FROM document_locks l LEFT JOIN users u ON u.id = l.user_id WHERE l.doc_key = ?', key);
    const { editing, force } = req.body || {};
    if (lock && lock.user_id !== req.user.id && !force) {
      throw Object.assign(httpError(409, `${lock.name || 'Someone'} is editing this document.`), { extra: { conflict: 'locked', by: lock.name } });
    }
    if (editing) {
      run('INSERT INTO document_locks (doc_key, user_id, since) VALUES (?, ?, ?) ON CONFLICT(doc_key) DO UPDATE SET user_id = excluded.user_id, since = excluded.since',
        key, req.user.id, new Date().toISOString());
      if (lock && lock.user_id !== req.user.id) {
        notify(lock.user_id, { key: '{name} took over editing “{doc}” ({title})', params: { name: req.user.name, doc: d.name, title: a.title } }, `#/${d.entity}/${d.entity_id}`);
      }
    } else {
      run('DELETE FROM document_locks WHERE doc_key = ?', key);
    }
    res.json({ ok: true });
  });

  r.delete('/documents/:key', (req, res) => {
    const key = String(req.params.key);
    const d = get('SELECT entity, entity_id, name FROM documents WHERE doc_key = ? LIMIT 1', key);
    if (!d) throw httpError(404, 'Document not found.');
    const a = access(req.user, d.entity, d.entity_id);
    if (!a.manage) throw httpError(403, 'Only a manager can delete documents.');
    for (const f of all('SELECT file FROM documents WHERE doc_key = ?', key)) removeFile(f.file);
    run('DELETE FROM documents WHERE doc_key = ?', key);
    run('DELETE FROM document_locks WHERE doc_key = ?', key);
    logActivity(req.user.id, 'deleted', d.entity, d.entity_id, { key: 'Deleted the document “{doc}” from “{title}”', params: { doc: d.name, title: a.title } });
    res.json({ ok: true });
  });

  return r;
}

module.exports = { router, purge, UPLOAD_DIR };
