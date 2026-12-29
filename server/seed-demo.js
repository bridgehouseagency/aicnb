'use strict';
// Fills an EMPTY database with realistic sample data so every screen can be tried.
// Usage: npm run seed:demo   (refuses to run if funders already exist)
const { get, run, tx } = require('./db');
const { hashPassword } = require('./auth');
const { notify, logActivity } = require('./events');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { UPLOAD_DIR } = require('./documents');
const { buildDocx } = require('./docx');
const { proposalBlocks } = require('./proposal-template');

if (get('SELECT 1 AS x FROM funders LIMIT 1')) {
  console.error('The database already has data — demo seed skipped. Delete data/aicnb.db to start over.');
  process.exit(1);
}
const DEMO_PW = 'Demo2026';
const d = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const c = dollars => Math.round(dollars * 100);
const id = info => Number(info.lastInsertRowid);

tx(() => {
  const users = {};
  const people = [
    ['ceo', 'Amina Diallo', 'ceo@aiacnb.ca', 'Chief Executive Officer'],
    ['admin', 'Joseph Mensah', 'admin@aiacnb.ca', 'Office Administrator'],
    ['finance', 'Grace Okafor', 'finance@aiacnb.ca', 'Finance Officer'],
    ['pm', 'Daniel Tremblay', 'pm@aiacnb.ca', 'Project Manager'],
    ['intern', 'Fatou Ndiaye', 'intern@aiacnb.ca', 'Grants Intern'],
    ['intern2', 'Kwame Asante', 'intern2@aiacnb.ca', 'Program Intern'],
    ['board', 'Marie Leblanc', 'board@aiacnb.ca', 'Board Treasurer']
  ];
  for (const [key, name, email, title] of people) {
    const role = key.replace(/\d$/, '');
    const existing = get('SELECT id FROM users WHERE email = ?', email);
    users[key] = existing ? existing.id : id(run('INSERT INTO users (name, email, role, title, password_hash) VALUES (?, ?, ?, ?, ?)', name, email, role, title, hashPassword(DEMO_PW)));
  }
  const by = users.admin;

  const F = {};
  for (const [k, name, type] of [
    ['fed', 'Federal Multiculturalism Fund (demo)', 'Federal government'],
    ['prov', 'NB Population Growth Program (demo)', 'Provincial government'],
    ['city', 'City of Moncton Community Grants (demo)', 'Municipal government'],
    ['found', 'Atlantic Community Foundation (demo)', 'Foundation'],
    ['corp', 'Maritime Bank Community Giving (demo)', 'Corporate']
  ]) F[k] = id(run('INSERT INTO funders (name, type, contact_name, contact_email, created_by) VALUES (?, ?, ?, ?, ?)', name, type, 'Program Officer', 'officer@example.org', by));

  const P = {};
  P.youth = id(run(`INSERT INTO projects (name, code, funder_id, manager_id, status, start_date, end_date, budget, description, objectives, created_by)
    VALUES (?, 'YLI-26', ?, ?, 'current', ?, ?, ?, ?, ?, ?)`, 'Youth Leadership Initiative', F.fed, users.pm, d(-150), d(215), c(85000),
    'Leadership and mentorship program for Afro-Canadian youth aged 15–24 across New Brunswick.', 'Reach 120 youth; 40 complete mentorship; 10 community projects led by youth.', by));
  P.newcomer = id(run(`INSERT INTO projects (name, code, funder_id, manager_id, status, start_date, end_date, budget, description, created_by)
    VALUES (?, 'NSS-26', ?, ?, 'current', ?, ?, ?, ?, ?)`, 'Newcomer Settlement Support', F.prov, users.pm, d(-90), d(90), c(42000), 'Orientation, employment readiness and referrals for newcomer families.', by));
  P.bhm = id(run(`INSERT INTO projects (name, code, funder_id, manager_id, status, start_date, end_date, budget, created_by)
    VALUES (?, 'BHM-27', ?, ?, 'upcoming', ?, ?, ?, ?)`, 'Black History Month Festival 2027', F.city, users.pm, d(35), d(70), c(15000), by));
  P.done = id(run(`INSERT INTO projects (name, code, funder_id, manager_id, status, start_date, end_date, budget, created_by)
    VALUES (?, 'CUL-25', ?, ?, 'completed', ?, ?, ?, ?)`, 'Cultural Heritage Workshops 2025', F.found, users.pm, d(-400), d(-60), c(20000), by));

  const bl = (p, cat, amt) => run('INSERT INTO budget_lines (project_id, category, amount) VALUES (?, ?, ?)', p, cat, c(amt));
  bl(P.youth, 'Salaries & wages', 45000); bl(P.youth, 'Contractor fees', 15000); bl(P.youth, 'Program supplies', 8000); bl(P.youth, 'Food & catering', 7000); bl(P.youth, 'Travel', 6000); bl(P.youth, 'Venue rental', 4000);
  bl(P.newcomer, 'Salaries & wages', 28000); bl(P.newcomer, 'Contractor fees', 6000); bl(P.newcomer, 'Program supplies', 4000); bl(P.newcomer, 'Marketing & communications', 4000);

  const rep = (p, title, due, status, who) => run('INSERT INTO funder_reports (project_id, title, due_date, status, assigned_to, created_by) VALUES (?, ?, ?, ?, ?, ?)', p, title, due, status, who, by);
  rep(P.youth, 'Interim narrative & financial report', d(12), 'in_progress', users.intern);
  rep(P.youth, 'Final report', d(245), 'pending', users.pm);
  rep(P.newcomer, 'Quarterly activity report', d(5), 'pending', users.intern2);
  rep(P.done, 'Final report', d(-30), 'accepted', users.pm);

  const A = {};
  const app = (k, title, f, who, req, deadline, status, extra = {}) => {
    A[k] = id(run(`INSERT INTO applications (title, funder_id, program_name, assigned_to, amount_requested, amount_awarded, deadline, submitted_date, decision_date, status, priority, project_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, title, f, extra.program || null, who, c(req), c(extra.awarded || 0), deadline, extra.submitted || null, extra.decision || null,
      status, extra.priority || 'normal', extra.project || null, users.pm));
  };
  app('a1', 'Women Entrepreneurs Network', F.fed, users.intern, 60000, d(9), 'drafting', { program: 'Community Support Stream', priority: 'high' });
  app('a2', 'Seniors Social Connection Program', F.found, users.intern, 18000, d(24), 'internal_review');
  app('a3', 'Black History Month Festival 2027', F.city, users.intern2, 15000, d(-50), 'approved', { awarded: 15000, submitted: d(-55), decision: d(-20), project: P.bhm });
  app('a4', 'Employment Bridge for Newcomers', F.prov, users.intern2, 75000, d(48), 'prospect');
  app('a5', 'Youth Coding Bootcamp', F.corp, users.intern, 25000, d(-10), 'submitted', { submitted: d(-12) });
  app('a6', 'Youth Leadership Initiative', F.fed, users.pm, 85000, d(-200), 'approved', { awarded: 85000, submitted: d(-210), decision: d(-160), project: P.youth });
  app('a7', 'Arts & Culture Exchange', F.found, users.intern, 12000, d(-120), 'declined', { submitted: d(-130), decision: d(-80) });
  app('a8', 'Newcomer Settlement Support', F.prov, users.pm, 42000, d(-130), 'approved', { awarded: 42000, submitted: d(-140), decision: d(-100), project: P.newcomer });
  app('a9', 'Family Wellness Days', F.city, users.intern2, 8000, d(3), 'drafting');

  const items = ['Read funder guidelines & confirm eligibility', 'Project narrative / description', 'Objectives, activities & expected outcomes', 'Budget & budget justification',
    'Letters of support from partners', 'Financial statements & organization documents', 'Board approval / signatures', 'Internal review by CEO', 'Submit application & save confirmation'];
  const doneCount = { a1: 4, a2: 7, a3: 9, a4: 1, a5: 9, a6: 9, a7: 9, a8: 9, a9: 2 };
  for (const [k, n] of Object.entries(doneCount)) items.forEach((label, i) => run('INSERT INTO application_checklist (application_id, label, done, position) VALUES (?, ?, ?, ?)', A[k], label, i < n ? 1 : 0, i));

  const V = {};
  for (const [k, name, type, hst] of [['cater', 'Taste of Africa Catering', 'vendor', '123456789RT0001'], ['print', 'Moncton Print Shop', 'vendor', '987654321RT0001'],
    ['hall', 'Riverview Community Hall', 'vendor', null], ['coach', 'Samuel Kone (facilitator)', 'contractor', null], ['design', 'Lina Haddad Design', 'contractor', '555444333RT0001']]) {
    V[k] = id(run('INSERT INTO vendors (name, type, hst_number, created_by) VALUES (?, ?, ?, ?)', name, type, hst, users.finance));
  }
  const ex = (date, p, v, cat, desc, sub, status, extra = {}) => {
    const tax = extra.notax ? 0 : Math.round(c(sub) * 0.15);
    run(`INSERT INTO transactions (kind, date, project_id, vendor_id, category, description, reference, subtotal, tax, total, payment_method, status, due_date, approved_by, approved_at, created_by)
      VALUES ('expense', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, date, p, v, cat, desc, extra.ref || null, c(sub), tax, c(sub) + tax, status === 'paid' ? 'E-transfer' : null,
    status, extra.due || null, ['approved', 'paid', 'rejected'].includes(status) ? users.ceo : null, ['approved', 'paid', 'rejected'].includes(status) ? new Date().toISOString() : null, extra.by || users.finance);
  };
  ex(d(-140), P.youth, V.hall, 'Venue rental', 'Hall rental – kickoff event', 800, 'paid', { ref: 'RCH-221' });
  ex(d(-120), P.youth, V.cater, 'Food & catering', 'Catering – kickoff (80 youth)', 1450, 'paid', { ref: 'TOA-1043' });
  ex(d(-100), P.youth, V.coach, 'Contractor fees', 'Leadership workshops – module 1', 3500, 'paid', { notax: true, ref: 'SK-01' });
  ex(d(-70), P.youth, V.coach, 'Contractor fees', 'Leadership workshops – module 2', 3500, 'paid', { notax: true, ref: 'SK-02' });
  ex(d(-45), P.youth, V.print, 'Program supplies', 'Participant workbooks', 920, 'paid', { ref: 'MPS-778' });
  ex(d(-20), P.youth, V.design, 'Marketing & communications', 'Program poster & social media kit', 1200, 'approved', { ref: 'LHD-14', due: d(10) });
  ex(d(-5), P.youth, V.cater, 'Food & catering', 'Catering – mentorship evening', 650, 'pending', { ref: 'TOA-1102', by: users.admin });
  ex(d(-60), P.newcomer, V.print, 'Marketing & communications', 'Flyers in English, French & Arabic', 480, 'paid');
  ex(d(-30), P.newcomer, V.coach, 'Contractor fees', 'Employment readiness sessions', 2400, 'paid', { notax: true });
  ex(d(-3), P.newcomer, V.hall, 'Venue rental', 'Hall rental – family orientation day', 400, 'pending', { due: d(14), by: users.admin });
  ex(d(-200), P.done, V.cater, 'Food & catering', 'Closing ceremony catering', 1800, 'paid');

  const inc = (date, f, p, desc, amt, status) => run(`INSERT INTO transactions (kind, date, funder_id, project_id, category, description, subtotal, tax, total, status, created_by)
    VALUES ('income', ?, ?, ?, 'Grant installment', ?, ?, 0, ?, ?, ?)`, date, f, p, desc, c(amt), c(amt), status, users.finance);
  inc(d(-145), F.fed, P.youth, 'Installment 1 of 3', 34000, 'received');
  inc(d(-25), F.fed, P.youth, 'Installment 2 of 3', 34000, 'received');
  inc(d(230), F.fed, P.youth, 'Installment 3 of 3 (on final report)', 17000, 'expected');
  inc(d(-85), F.prov, P.newcomer, 'Full payment', 42000, 'received');
  inc(d(-380), F.found, P.done, 'Grant payment', 20000, 'received');
  inc(d(20), F.city, P.bhm, 'Festival grant', 15000, 'expected');
  run(`INSERT INTO transactions (kind, date, category, description, subtotal, tax, total, status, created_by) VALUES ('income', ?, 'Donation', 'Community fundraising dinner', ?, 0, ?, 'received', ?)`, d(-40), c(3200), c(3200), users.finance);

  const PR = {};
  PR.ment = id(run(`INSERT INTO programs (name, project_id, coordinator_id, status, start_date, end_date, location, target_participants, description, created_by)
    VALUES ('Youth Mentorship Circles', ?, ?, 'current', ?, ?, 'Moncton & Dieppe', 120, 'Bi-weekly mentorship circles pairing youth with Afro-Canadian professionals.', ?)`, P.youth, users.intern2, d(-130), d(200), users.pm));
  PR.orient = id(run(`INSERT INTO programs (name, project_id, coordinator_id, status, start_date, end_date, location, target_participants, created_by)
    VALUES ('Newcomer Family Orientation', ?, ?, 'current', ?, ?, 'Fredericton', 60, ?)`, P.newcomer, users.intern2, d(-80), d(85), users.pm));
  PR.fest = id(run(`INSERT INTO programs (name, project_id, coordinator_id, status, start_date, end_date, location, target_participants, created_by)
    VALUES ('BHM Festival Day', ?, ?, 'upcoming', ?, ?, 'Moncton', 500, ?)`, P.bhm, users.pm, d(45), d(45), users.pm));
  const ses = (p, date, title, att, nw, vol, hrs) => run('INSERT INTO program_sessions (program_id, date, title, attendance, new_participants, volunteers, volunteer_hours, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', p, date, title, att, nw, vol, hrs, users.intern2);
  ses(PR.ment, d(-125), 'Kickoff circle', 64, 64, 8, 32); ses(PR.ment, d(-110), 'Goal setting', 41, 6, 5, 15); ses(PR.ment, d(-95), 'Career panel', 52, 9, 6, 18);
  ses(PR.ment, d(-60), 'Public speaking', 38, 4, 4, 12); ses(PR.ment, d(-30), 'Community project pitches', 47, 3, 6, 20);
  ses(PR.orient, d(-70), 'Welcome & services overview', 22, 22, 3, 9); ses(PR.orient, d(-40), 'Banking & taxes in Canada', 18, 5, 2, 6); ses(PR.orient, d(-10), 'Job search workshop', 25, 7, 3, 9);

  const task = (title, who, due, status, extra = {}) => run(`INSERT INTO tasks (title, description, project_id, application_id, assigned_to, due_date, priority, status, completed_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, title, extra.desc || null, extra.project || null, extra.app || null, who, due, extra.priority || 'normal', status,
  status === 'done' ? new Date(Date.now() - 5 * 864e5).toISOString() : null, extra.by || users.pm);
  task('Draft project narrative for Women Entrepreneurs Network', users.intern, d(4), 'in_progress', { app: A.a1, priority: 'high', desc: 'Use the funder template. Max 2 pages. Focus on outcomes for women in Moncton and Saint John.' });
  task('Collect 3 letters of support', users.intern, d(6), 'todo', { app: A.a1 });
  task('Prepare budget justification – Seniors program', users.intern, d(-1), 'submitted', { app: A.a2 });
  task('Compile attendance data for interim report', users.intern2, d(8), 'in_progress', { project: P.youth });
  task('Book venue for BHM Festival', users.intern2, d(15), 'todo', { project: P.bhm, priority: 'high' });
  task('Collect receipts from mentorship evening', users.admin, d(-2), 'todo', { project: P.youth, by: users.ceo });
  task('Reconcile Q3 bank statements', users.finance, d(10), 'in_progress', { by: users.ceo });
  task('Translate flyers into French', users.intern2, d(-15), 'done', { project: P.newcomer });
  task('Research new funders for 2027 newcomer programming', users.intern, d(20), 'blocked', { desc: 'Waiting on list of past funders from the CEO.' });

  // A Word narrative in two versions, waiting for the Executive Director's review.
  const a2 = get('SELECT a.*, f.name AS funder_name FROM applications a LEFT JOIN funders f ON f.id = a.funder_id WHERE a.id = ?', A.a2);
  const { blocks, footerText } = proposalBlocks(a2, { lang: 'fr', orgName: 'AIAC-NB — Association Initiatives Afro-Canadiennes du Nouveau-Brunswick', preparedBy: 'Fatou Ndiaye' });
  const docKey = crypto.randomUUID();
  [['Créé à partir du modèle standard', 3], ['Sections 1 à 5 rédigées; le budget reste à vérifier.', 1]].forEach(([note, daysAgo], i) => {
    const buf = buildDocx({ title: a2.title, blocks, footerText, lang: 'fr', author: 'Fatou Ndiaye' });
    const file = 'doc-' + crypto.randomBytes(16).toString('hex') + '.docx';
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
    run(`INSERT INTO documents (doc_key, entity, entity_id, name, version, file, original_name, size, note, uploaded_by, created_at)
      VALUES (?, 'applications', ?, 'Texte de la demande', ?, ?, 'Texte de la demande.docx', ?, ?, ?, datetime('now', ?))`,
    docKey, A.a2, i + 1, file, buf.length, note, users.intern, `-${daysAgo} days`);
  });
  notify(users.ceo, { key: 'Application “{title}” is ready for internal review', params: { title: a2.title } }, `#/applications/${A.a2}`);

  notify(users.intern, { key: 'New task assigned to you: “{title}”', params: { title: 'Draft project narrative for Women Entrepreneurs Network' } }, '#/tasks');
  notify(users.ceo, { key: 'Expense awaiting approval: {title} ({amount})', params: { title: 'Catering – mentorship evening', amount: 747.5 } }, '#/finance?status=pending');
  notify(users.pm, { key: '{name} submitted “{title}” for review', params: { name: 'Fatou Ndiaye', title: 'Prepare budget justification – Seniors program' } }, '#/tasks');
  logActivity(users.ceo, 'created', 'demo', null, { key: 'Loaded demo data', params: {} });
});

console.log(`Demo data loaded. Sign in with any of these (password: ${DEMO_PW}):
  ceo@aiacnb.ca      CEO (sees everything, approves expenses, reports)
  admin@aiacnb.ca    Administrator (data entry)
  finance@aiacnb.ca  Finance Officer
  pm@aiacnb.ca       Project Manager (assigns tasks)
  intern@aiacnb.ca   Intern (applications & tasks assigned to them)
  intern2@aiacnb.ca  Intern
  board@aiacnb.ca    Board member (read-only + reports)`);
