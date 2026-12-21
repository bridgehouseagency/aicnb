'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aicnb-test-'));
process.env.AICNB_DB = path.join(tmp, 'test.db');
process.env.AICNB_UPLOADS = path.join(tmp, 'uploads');
const { get } = require('../server/db');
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
  return async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { Cookie: cookie, 'X-AICNB': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
}
const uid = email => get('SELECT id FROM users WHERE email = ?', email).id;

test('unauthenticated requests are rejected', async () => {
  const r = await fetch(base + '/projects');
  assert.equal(r.status, 401);
});

test('wrong password fails, CSRF header is required', async () => {
  let r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AICNB': '1' }, body: JSON.stringify({ email: 'ceo@aiacnb.ca', password: 'nope' }) });
  assert.equal(r.status, 401);
  r = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ceo@aiacnb.ca', password: 'Demo2026' }) });
  assert.equal(r.status, 403);
});

test('intern sees only their own applications and tasks', async () => {
  const intern = await login('intern@aiacnb.ca');
  const me = uid('intern@aiacnb.ca');
  const apps = (await intern('GET', '/applications')).body;
  assert.ok(apps.length > 0);
  assert.ok(apps.every(a => a.assigned_to === me));
  const tasks = (await intern('GET', '/tasks')).body;
  assert.ok(tasks.every(t => t.assigned_to === me || t.created_by === me));
  const other = get('SELECT id FROM applications WHERE assigned_to <> ? LIMIT 1', me).id;
  assert.equal((await intern('GET', `/applications/${other}`)).status, 404);
});

test('intern can update status but not amounts, and cannot record decisions or finish tasks', async () => {
  const intern = await login('intern@aiacnb.ca');
  const me = uid('intern@aiacnb.ca');
  const a = get("SELECT id FROM applications WHERE assigned_to = ? AND status = 'drafting'", me).id;
  assert.equal((await intern('PATCH', `/applications/${a}`, { status: 'internal_review' })).status, 200);
  assert.equal((await intern('PATCH', `/applications/${a}`, { amount_requested: 1 })).status, 403);
  assert.equal((await intern('PATCH', `/applications/${a}`, { status: 'approved' })).status, 403);
  const t = get("SELECT id FROM tasks WHERE assigned_to = ? AND status = 'todo'", me).id;
  assert.equal((await intern('PATCH', `/tasks/${t}`, { status: 'submitted' })).status, 200);
  assert.equal((await intern('PATCH', `/tasks/${t}`, { status: 'done' })).status, 403);
  assert.equal((await intern('POST', '/tasks', { title: 'x' })).status, 403);
});

test('intern and PM cannot reach finance or reports', async () => {
  for (const email of ['intern@aiacnb.ca', 'pm@aiacnb.ca']) {
    const s = await login(email);
    assert.equal((await s('GET', '/transactions')).status, 403);
    assert.equal((await s('GET', '/reports')).status, 403);
    assert.equal((await s('GET', '/users')).status, 403);
  }
});

test('PM assigns a task and the intern is notified', async () => {
  const pm = await login('pm@aiacnb.ca');
  const intern = await login('intern2@aiacnb.ca');
  const r = await pm('POST', '/tasks', { title: 'Call the venue', assigned_to: uid('intern2@aiacnb.ca'), due_date: '2027-01-10', priority: 'high', status: 'todo' });
  assert.equal(r.status, 201);
  const notes = (await intern('GET', '/notifications')).body;
  assert.ok(notes.some(n => n.message.includes('Call the venue')));
});

test('expense approval: only CEO approves; admin cannot mark unapproved paid; approved is locked', async () => {
  const admin = await login('admin@aiacnb.ca');
  const ceo = await login('ceo@aiacnb.ca');
  const r = await admin('POST', '/transactions', { kind: 'expense', date: '2026-12-01', description: 'Test supplies', subtotal: 100, tax: 15 });
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'pending');
  assert.equal(r.body.total, 115);
  const tid = r.body.id;
  assert.equal((await admin('PATCH', `/transactions/${tid}`, { status: 'approved' })).status, 403);
  assert.equal((await admin('PATCH', `/transactions/${tid}`, { status: 'paid' })).status, 403);
  assert.ok((await ceo('GET', '/notifications')).body.some(n => n.message.includes('Test supplies')));
  assert.equal((await ceo('PATCH', `/transactions/${tid}`, { status: 'approved' })).status, 200);
  assert.equal((await admin('PATCH', `/transactions/${tid}`, { subtotal: 1 })).status, 403);
  assert.equal((await admin('PATCH', `/transactions/${tid}`, { status: 'paid', payment_method: 'Cheque' })).status, 200);
  assert.equal((await admin('DELETE', `/transactions/${tid}`)).status, 403);
});

test('reports: CEO and board see totals by funder', async () => {
  for (const email of ['ceo@aiacnb.ca', 'board@aiacnb.ca']) {
    const s = await login(email);
    const r = await s('GET', '/reports?from=2000-01-01&to=2100-12-31');
    assert.equal(r.status, 200);
    const fed = r.body.funders.find(f => f.name.startsWith('Federal'));
    assert.equal(fed.received_all_time, 68000);
    assert.equal(fed.awarded, 85000);
    assert.ok(r.body.contractors.length > 0);
  }
  const board = await login('board@aiacnb.ca');
  assert.equal((await board('POST', '/funders', { name: 'x' })).status, 403);
});

test('CEO sees team overview and activity log of everyone', async () => {
  const ceo = await login('ceo@aiacnb.ca');
  const team = (await ceo('GET', '/team')).body;
  assert.ok(team.length >= 6);
  const log = (await ceo('GET', '/activity')).body;
  assert.ok(log.some(l => l.user_name === 'Joseph Mensah'));
  const admin = await login('admin@aiacnb.ca');
  assert.equal((await admin('GET', '/activity')).status, 403);
});

test('approved application converts into a project', async () => {
  const pm = await login('pm@aiacnb.ca');
  const a = (await pm('POST', '/applications', { title: 'Convert me', amount_requested: 5000, status: 'approved', priority: 'normal' })).body;
  await pm('PATCH', `/applications/${a.id}`, { amount_awarded: 4000 });
  const p = await pm('POST', `/applications/${a.id}/convert`);
  assert.equal(p.status, 201);
  assert.equal(p.body.budget, 4000);
  assert.equal((await pm('POST', `/applications/${a.id}/convert`)).status, 400);
});

test('deadlines and dashboard load for every role', async () => {
  for (const email of ['ceo@aiacnb.ca', 'admin@aiacnb.ca', 'finance@aiacnb.ca', 'pm@aiacnb.ca', 'intern@aiacnb.ca', 'board@aiacnb.ca']) {
    const s = await login(email);
    assert.equal((await s('GET', '/dashboard')).status, 200, email);
    assert.equal((await s('GET', '/deadlines')).status, 200, email);
    assert.equal((await s('GET', '/auth/me')).status, 200, email);
  }
});

test('language preference is saved, and messages carry translatable keys', async () => {
  const intern = await login('intern@aiacnb.ca');
  assert.equal((await intern('PATCH', '/auth/lang', { lang: 'en' })).status, 200);
  assert.equal((await intern('GET', '/auth/me')).body.user.lang, 'en');
  assert.equal((await intern('PATCH', '/auth/lang', { lang: 'xx' })).body.lang, 'fr');
  const pm = await login('pm@aiacnb.ca');
  await pm('POST', '/tasks', { title: 'Traduire le rapport', assigned_to: uid('intern@aiacnb.ca'), priority: 'normal', status: 'todo' });
  const n = (await intern('GET', '/notifications')).body.find(x => x.message.includes('Traduire le rapport'));
  assert.equal(n.msg_key, 'New task assigned to you: “{title}”');
  assert.equal(JSON.parse(n.msg_params).title, 'Traduire le rapport');
  const ceo = await login('ceo@aiacnb.ca');
  const log = (await ceo('GET', '/activity')).body.find(l => l.msg_key === 'Created {entity} “{title}”');
  assert.ok(log);
  assert.equal((await ceo('GET', '/auth/me')).body.settings.default_lang, 'fr');
});
