'use strict';
// Application preparation: Word documents with versions, "I'm editing" locks,
// Executive Director review and follow-up dates.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aicnb-docs-'));
process.env.AICNB_DB = path.join(tmp, 'test.db');
process.env.AICNB_UPLOADS = path.join(tmp, 'uploads');
const { get, all } = require('../server/db');
require('../server/seed-demo');
const { createApp } = require('../server/app');

let server, base;
before(async () => {
  server = createApp().listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function login(email) {
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AICNB': '1' }, body: JSON.stringify({ email, password: 'Demo2026' }) });
  assert.equal(res.status, 200, `login ${email}`);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const call = async (method, url, body) => {
    const isForm = body instanceof FormData;
    const r = await fetch(base + url, { method, headers: { Cookie: cookie, 'X-AICNB': '1', 'X-Lang': 'fr', ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
    const type = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
  return call;
}
const uid = email => get('SELECT id FROM users WHERE email = ?', email).id;
function form(fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  if (file) fd.append('file', new Blob([file.content]), file.name);
  return fd;
}
const uploads = () => fs.readdirSync(process.env.AICNB_UPLOADS).filter(f => f.startsWith('doc-'));

let appId, docKey;

test('the lead writer starts a Word document from the template, and the CEO is told', async () => {
  const intern = await login('intern@aiacnb.ca');
  appId = get("SELECT id FROM applications WHERE assigned_to = ? AND status IN ('prospect','drafting') LIMIT 1", uid('intern@aiacnb.ca')).id;
  const r = await intern('POST', '/documents/template', { application_id: appId });
  assert.equal(r.status, 201);
  docKey = r.body.doc_key;
  const list = (await intern('GET', `/documents?entity=applications&entity_id=${appId}`)).body;
  assert.equal(list.can_edit, true);
  assert.equal(list.documents.length, 1);
  const d = list.documents[0];
  assert.equal(d.name, 'Texte de la demande');
  assert.equal(d.latest.version, 1);
  const file = await intern('GET', `/documents/${d.latest.id}/download`);
  assert.equal(file.status, 200);
  assert.equal(file.body.subarray(0, 2).toString(), 'PK');
  assert.ok(file.body.includes(Buffer.from('word/document.xml')));
  assert.match(decodeURIComponent(file.headers.get('content-disposition')), /Texte de la demande v1\.docx/);
  const n = get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND msg_key LIKE '%added the document%'", uid('ceo@aiacnb.ca')).n;
  assert.ok(n >= 1);
});

test('new versions are numbered; the CEO can upload an edited version and the writer is notified', async () => {
  const intern = await login('intern@aiacnb.ca');
  const ceo = await login('ceo@aiacnb.ca');
  let r = await intern('POST', '/documents', form({ entity: 'applications', entity_id: appId, doc_key: docKey, base_version: 1, note: 'Sections 1–3 written' }, { name: 'draft.docx', content: 'v2' }));
  assert.equal(r.status, 201);
  assert.equal(r.body.version, 2);
  r = await ceo('POST', '/documents', form({ entity: 'applications', entity_id: appId, doc_key: docKey, base_version: 2, note: 'My comments in track changes' }, { name: 'draft ED.docx', content: 'v3' }));
  assert.equal(r.body.version, 3);
  const notes = all('SELECT msg_key, msg_params FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 3', uid('intern@aiacnb.ca'));
  assert.ok(notes.some(x => x.msg_key === '{name} uploaded version {version} of “{doc}” ({title})' && JSON.parse(x.msg_params).version === 3));
  const list = (await ceo('GET', `/documents?entity=applications&entity_id=${appId}`)).body.documents[0];
  assert.deepEqual(list.versions.map(v => v.version), [3, 2, 1]);
  assert.equal(list.latest.note, 'My comments in track changes');
});

test('"I\'m editing" blocks others from uploading over it, unless they confirm; an old copy is flagged', async () => {
  const intern = await login('intern@aiacnb.ca');
  const pm = await login('pm@aiacnb.ca');
  assert.equal((await pm('POST', `/documents/${docKey}/lock`, { editing: true })).status, 200);
  let r = await intern('POST', '/documents', form({ entity: 'applications', entity_id: appId, doc_key: docKey, base_version: 3 }, { name: 'x.docx', content: 'x' }));
  assert.equal(r.status, 409);
  assert.equal(r.body.conflict, 'locked');
  assert.equal((await intern('POST', `/documents/${docKey}/lock`, { editing: true })).status, 409);
  r = await intern('POST', '/documents', form({ entity: 'applications', entity_id: appId, doc_key: docKey, base_version: 3, force: 1 }, { name: 'x.docx', content: 'x' }));
  assert.equal(r.status, 201);
  assert.equal(get('SELECT COUNT(*) AS n FROM document_locks WHERE doc_key = ?', docKey).n, 0, 'upload releases the lock');
  r = await pm('POST', '/documents', form({ entity: 'applications', entity_id: appId, doc_key: docKey, base_version: 2 }, { name: 'old.docx', content: 'old' }));
  assert.equal(r.status, 409);
  assert.equal(r.body.conflict, 'newer');
  assert.equal(r.body.latest, 4);
});

test('access: other interns cannot see the documents; the board can read but not upload', async () => {
  const intern2 = await login('intern2@aiacnb.ca');
  const board = await login('board@aiacnb.ca');
  assert.equal((await intern2('GET', `/documents?entity=applications&entity_id=${appId}`)).status, 404);
  const verId = get('SELECT id FROM documents WHERE doc_key = ? ORDER BY version DESC LIMIT 1', docKey).id;
  assert.equal((await intern2('GET', `/documents/${verId}/download`)).status, 404);
  const b = await board('GET', `/documents?entity=applications&entity_id=${appId}`);
  assert.equal(b.status, 200);
  assert.equal(b.body.can_edit, false);
  assert.equal((await board('POST', '/documents', form({ entity: 'applications', entity_id: appId }, { name: 'a.docx', content: 'a' }))).status, 403);
  assert.equal((await intern2('DELETE', `/documents/${docKey}`)).status, 404);
});

test('unsafe files and links are refused, and refused files are not kept', async () => {
  const pm = await login('pm@aiacnb.ca');
  const before = uploads().length;
  let r = await pm('POST', '/documents', form({ entity: 'applications', entity_id: appId }, { name: 'virus.exe', content: 'MZ' }));
  assert.equal(r.status, 400);
  r = await pm('POST', '/documents', form({ entity: 'applications', entity_id: appId }, { name: 'page.html', content: '<script>' }));
  assert.equal(r.status, 400);
  r = await pm('POST', '/documents', form({ entity: 'projects', entity_id: 999999 }, { name: 'a.docx', content: 'a' }));
  assert.equal(r.status, 404);
  assert.equal(uploads().length, before);
  r = await pm('POST', '/documents', form({ entity: 'applications', entity_id: appId, name: 'Shared draft', url: 'javascript:alert(1)' }));
  assert.equal(r.status, 400);
  r = await pm('POST', '/documents', form({ entity: 'applications', entity_id: appId, name: 'Shared draft (OneDrive)', url: 'https://aiacnb-my.sharepoint.com/:w:/g/abc' }));
  assert.equal(r.status, 201);
  const docs = (await pm('GET', `/documents?entity=applications&entity_id=${appId}`)).body.documents;
  assert.ok(docs.some(d => d.kind === 'link' && d.latest.url.startsWith('https://')));
});

test('Executive Director review: request changes, resubmit, approve', async () => {
  const intern = await login('intern@aiacnb.ca');
  const pm = await login('pm@aiacnb.ca');
  const ceo = await login('ceo@aiacnb.ca');
  assert.equal((await intern('PATCH', `/applications/${appId}`, { status: 'internal_review' })).status, 200);
  const dash = (await ceo('GET', '/dashboard')).body;
  assert.ok(dash.applications_to_review.some(a => a.id === appId && a.document_count >= 1));
  assert.equal((await pm('POST', `/applications/${appId}/review`, { decision: 'approved' })).status, 403);
  assert.equal((await ceo('POST', `/applications/${appId}/review`, { decision: 'changes_requested' })).status, 400);
  let r = await ceo('POST', `/applications/${appId}/review`, { decision: 'changes_requested', message: 'Add the partner letters and shorten the summary.' });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'drafting');
  assert.equal(r.body.review_decision, 'changes_requested');
  assert.equal(r.body.reviewed_by_name, get('SELECT name FROM users WHERE id = ?', uid('ceo@aiacnb.ca')).name);
  const n = get("SELECT msg_key FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1", uid('intern@aiacnb.ca'));
  assert.equal(n.msg_key, '{name} requested changes to “{title}”');
  assert.ok(get("SELECT 1 AS x FROM comments WHERE entity = 'applications' AND entity_id = ? AND body LIKE 'Add the partner%'", appId));
  r = await intern('PATCH', `/applications/${appId}`, { status: 'internal_review' });
  assert.equal(r.body.review_decision, null, 'a new review round clears the old decision');
  r = await ceo('POST', `/applications/${appId}/review`, { decision: 'approved', message: 'Good to go.' });
  assert.equal(r.body.review_decision, 'approved');
  assert.equal(r.body.status, 'internal_review');
});

test('follow-up dates after submission appear in deadlines', async () => {
  const intern = await login('intern@aiacnb.ca');
  const date = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  const r = await intern('PATCH', `/applications/${appId}`, { status: 'submitted', follow_up_date: date });
  assert.equal(r.status, 200);
  const items = (await intern('GET', '/deadlines')).body;
  assert.ok(items.some(i => i.type === 'follow_up' && i.id === appId && i.date === date));
});

test('project documents work for the project manager; deleting a record removes its files', async () => {
  const pm = await login('pm@aiacnb.ca');
  const ceo = await login('ceo@aiacnb.ca');
  const pid = get('SELECT id FROM projects WHERE manager_id = ? LIMIT 1', uid('pm@aiacnb.ca')).id;
  let r = await pm('POST', '/documents', form({ entity: 'projects', entity_id: pid, name: 'Work plan' }, { name: 'plan.docx', content: 'p' }));
  assert.equal(r.status, 201);
  const files = all("SELECT file FROM documents WHERE entity = 'applications' AND entity_id = ? AND file IS NOT NULL", appId).map(f => f.file);
  assert.ok(files.length >= 4);
  assert.equal((await ceo('DELETE', `/applications/${appId}`)).status, 200);
  assert.equal(get("SELECT COUNT(*) AS n FROM documents WHERE entity = 'applications' AND entity_id = ?", appId).n, 0);
  for (const f of files) assert.equal(fs.existsSync(path.join(process.env.AICNB_UPLOADS, f)), false);
});
