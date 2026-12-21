'use strict';
/* CEO / board: reports, team overview, activity log, user accounts, settings. Everyone: profile. */

function bars(rows, { label, a, b, aLabel, bLabel, fmt = money }) {
  const max = Math.max(1, ...rows.map(r => Math.max(r[a] || 0, b ? r[b] || 0 : 0)));
  return h('div', { class: 'bars' },
    h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: 'var(--brand)' } }), aLabel), b ? h('span', null, h('i', { style: { background: 'var(--accent)' } }), bLabel) : null),
    rows.map(r => h('div', { class: 'row' }, h('div', { class: 'name', title: r[label] }, r[label]),
      h('div', null, h('div', { class: 'track' }, h('div', { class: 'fill', style: { width: `${100 * (r[a] || 0) / max}%` } })),
        b ? h('div', { class: 'track', style: { marginTop: '3px', height: '8px' } }, h('div', { class: 'fill b', style: { width: `${100 * (r[b] || 0) / max}%` } })) : null),
      h('div', { class: 'right' }, fmt(r[a]), b ? h('div', { class: 'help' }, fmt(r[b])) : null))));
}

route('/reports', async (view, _p, q) => {
  const r = await GET('/reports' + qs({ from: q.from, to: q.to }));
  const section = q.section || 'funding';
  view.appendChild(pageHead('Reports', { sub: T('Period: {from} – {to}. All figures are calculated from what administrators have entered.', { from: fmtDate(r.from), to: fmtDate(r.to) }),
    actions: [h('button', { onclick: () => window.print() }, '🖨 Print / PDF')] }));
  const from = h('input', { type: 'date', value: r.from });
  const to = h('input', { type: 'date', value: r.to });
  const fyStartYear = parseInt(r.fiscal_default.from.slice(0, 4), 10);
  const fyMonth = r.fiscal_default.from.slice(5, 7);
  const fy = y => ({ from: `${y}-${fyMonth}-01`, to: new Date(Date.UTC(y + 1, parseInt(fyMonth, 10) - 1, 1) - 864e5).toISOString().slice(0, 10) });
  view.appendChild(h('div', { class: 'filters no-print' }, 'From', from, 'to', to, h('button', { onclick: () => setQuery({ from: from.value, to: to.value }) }, 'Apply'),
    [0, 1, 2].map(i => { const p = fy(fyStartYear - i); return h('button', { class: 'small', onclick: () => setQuery(p) }, `${tr('FY')} ${fyStartYear - i}-${String(fyStartYear - i + 1).slice(2)}`); }),
    h('button', { class: 'small', onclick: () => setQuery({ from: `${new Date().getFullYear()}-01-01`, to: `${new Date().getFullYear()}-12-31` }) }, T('Calendar {year}', { year: new Date().getFullYear() }))));

  const totalAwarded = r.funders.reduce((a, f) => a + f.awarded, 0);
  const totalReceived = r.funders.reduce((a, f) => a + f.received_all_time, 0);
  view.appendChild(h('div', { class: 'stats' }, stat('Income received (period)', money(r.totals.income)), stat('Expenses (period)', money(r.totals.expenses)),
    stat('Net (period)', money(r.totals.income - r.totals.expenses), null, { warn: r.totals.income - r.totals.expenses < 0 }),
    stat('Awarded – all time', money(totalAwarded)), stat('Received – all time', money(totalReceived)), stat('HST paid (period)', money(r.tax.paid))));

  const SECTIONS = [['funding', 'Funding by funder'], ['projects', 'Budgets by project'], ['expenses', 'Expenses'], ['tax', 'Taxes & contractors'], ['programs', 'Community impact'], ['team', 'Team performance']];
  view.appendChild(h('div', { class: 'tabs no-print' }, SECTIONS.map(([k, l]) => h('a', { href: '#/reports' + qs({ ...q, section: k }), class: k === section ? 'active' : null }, l))));

  if (section === 'funding') {
    const cols = [{ label: 'Funder', key: 'name' }, { label: 'Type', key: 'type' }, { label: 'Apps', num: true, key: 'applications' },
      { label: 'Approved', num: true, key: 'approved' }, { label: 'Declined', num: true, key: 'declined' }, { label: 'Pending', num: true, key: 'pending' },
      { label: 'Success rate', num: true, key: 'success_rate', render: f => (f.success_rate == null ? '—' : f.success_rate + '%') },
      { label: 'Requested', num: true, key: 'requested', render: f => money(f.requested) }, { label: 'Awarded', num: true, key: 'awarded', render: f => money(f.awarded) },
      { label: 'Received (period)', num: true, key: 'received_period', render: f => money(f.received_period) },
      { label: 'Received (all time)', num: true, key: 'received_all_time', render: f => h('b', null, money(f.received_all_time)) },
      { label: 'Still expected', num: true, key: 'expected', render: f => money(f.expected) }];
    const sum = k => money(r.funders.reduce((a, f) => a + f[k], 0));
    view.appendChild(card('Total funding by funder', h('div', null, bars(r.funders.filter(f => f.awarded || f.received_all_time).slice(0, 15), { label: 'name', a: 'received_all_time', b: 'awarded', aLabel: 'Received', bLabel: 'Awarded' }),
      h('div', { class: 'mt' }, table(cols, r.funders, { footer: { name: 'Total', requested: sum('requested'), awarded: sum('awarded'), received_period: sum('received_period'), received_all_time: sum('received_all_time'), expected: sum('expected') } }))),
    h('button', { class: 'small', onclick: () => downloadCSV('funding-by-funder.csv', cols, r.funders) }, '⬇ CSV')));
    view.appendChild(card('Application pipeline (all time)', table([{ label: 'Stage', render: p => statusBadge('applications', p.status) }, { label: 'Applications', num: true, key: 'count' },
      { label: 'Requested', num: true, render: p => money(p.requested) }, { label: 'Awarded', num: true, render: p => (p.status === 'approved' ? money(p.awarded) : '—') }],
    Object.keys(STATUS.applications).map(s => r.pipeline.find(p => p.status === s)).filter(Boolean))));
  }
  if (section === 'projects') {
    const cols = [{ label: 'Project', key: 'name' }, { label: 'Funder', key: 'funder_name' }, { label: 'Status', render: p => statusBadge('projects', p.status), csv: p => p.status },
      { label: 'Budget', num: true, key: 'budget', render: p => money(p.budget) }, { label: 'Spent (period)', num: true, key: 'spent_period', render: p => money(p.spent_period) },
      { label: 'Spent (total)', num: true, key: 'spent', render: p => money(p.spent) }, { label: 'Remaining', num: true, key: 'remaining', render: p => h('span', { style: { color: p.remaining < 0 ? 'var(--red)' : null } }, money(p.remaining)) },
      { label: '% used', render: p => h('div', { style: { width: '120px' } }, progressBar(p.spent, p.budget, { label: false, over: p.spent > p.budget }), h('div', { class: 'progress-label' }, p.pct_used == null ? '—' : p.pct_used + '%')), csv: p => p.pct_used },
      { label: 'Funding received', num: true, key: 'received', render: p => money(p.received) }];
    view.appendChild(card('Budget vs. actual by project', table(cols, r.projects, { onClick: p => { location.hash = `#/projects/${p.id}`; } }),
      h('button', { class: 'small', onclick: () => downloadCSV('project-budgets.csv', cols, r.projects) }, '⬇ CSV')));
  }
  if (section === 'expenses') {
    const cols = [{ label: 'Category', key: 'category' }, { label: 'Records', num: true, key: 'count' }, { label: 'Before tax', num: true, key: 'subtotal', render: c => money(c.subtotal) },
      { label: 'Tax', num: true, key: 'tax', render: c => money(c.tax) }, { label: 'Total', num: true, key: 'total', render: c => h('b', null, money(c.total)) }];
    view.appendChild(h('div', { class: 'grid cols-2' },
      card('Expenses by category', h('div', null, bars(r.by_category, { label: 'category', a: 'total', aLabel: 'Total spent' }), h('div', { class: 'mt' }, table(cols, r.by_category))),
        h('button', { class: 'small', onclick: () => downloadCSV('expenses-by-category.csv', cols, r.by_category) }, '⬇ CSV')),
      card('Monthly income vs. expenses', h('div', null, bars(r.by_month, { label: 'month', a: 'income', b: 'expenses', aLabel: 'Income', bLabel: 'Expenses' }),
        h('div', { class: 'mt' }, table([{ label: 'Month', key: 'month' }, { label: 'Income', num: true, render: m => money(m.income) }, { label: 'Expenses', num: true, render: m => money(m.expenses) },
          { label: 'Net', num: true, render: m => money(m.income - m.expenses) }], r.by_month))))));
  }
  if (section === 'tax') {
    view.appendChild(card('Sales tax (HST) summary', h('div', null, kv([['HST/GST paid on approved expenses', h('b', null, money(r.tax.paid))],
      ['HST collected on income', money(r.tax.collected)], [T('Estimated rebate ({rate}%)', { rate: r.tax.rebate_rate }), money(r.tax.estimated_rebate)]]),
    h('p', { class: 'help mt' }, 'Charities and qualifying non-profits may claim a Public Service Bodies’ Rebate on HST paid. The rebate rate used here is set in Settings — confirm the correct rate and filing periods with your accountant or the CRA before filing.'))));
    const cols = [{ label: 'Contractor', key: 'name' }, { label: 'BN / HST #', key: 'hst_number' }, { label: 'Payments', num: true, key: 'payments' },
      { label: 'Tax included', num: true, key: 'tax', render: c => money(c.tax) }, { label: 'Total paid', num: true, key: 'total', render: c => h('b', null, money(c.total)) },
      { label: 'T4A?', render: c => (c.t4a_flag ? h('span', { class: 'badge orange' }, 'Over $500 – review for T4A') : '—'), csv: c => (c.t4a_flag ? 'review' : '') }];
    view.appendChild(card('Payments to contractors', h('div', null, table(cols, r.contractors, { empty: 'No contractor payments in this period.' }),
      h('p', { class: 'help mt' }, 'Tip: choose the calendar year above. Fees for services paid to individuals are generally reported on T4A slips when they exceed $500 in the year.')),
    h('button', { class: 'small', onclick: () => downloadCSV('contractor-payments.csv', cols, r.contractors) }, '⬇ CSV')));
  }
  if (section === 'programs') {
    const tot = k => r.programs.reduce((a, p) => a + Number(p[k] || 0), 0);
    view.appendChild(h('div', { class: 'stats' }, stat('Sessions delivered', num(tot('sessions'))), stat('People reached', num(tot('participants'))),
      stat('Total attendance', num(tot('attendance'))), stat('Volunteers engaged', num(tot('volunteers'))), stat('Volunteer hours', num(tot('volunteer_hours')))));
    const cols = [{ label: 'Program', key: 'name' }, { label: 'Project', key: 'project_name' }, { label: 'Status', render: p => statusBadge('programs', p.status), csv: p => p.status },
      { label: 'Sessions', num: true, key: 'sessions' }, { label: 'People reached', num: true, key: 'participants' }, { label: 'Target', num: true, key: 'target_participants' },
      { label: 'Attendance', num: true, key: 'attendance' }, { label: 'Volunteer hrs', num: true, key: 'volunteer_hours' }];
    view.appendChild(card('Community reach by program (period)', table(cols, r.programs), h('button', { class: 'small', onclick: () => downloadCSV('program-reach.csv', cols, r.programs) }, '⬇ CSV')));
  }
  if (section === 'team') {
    view.appendChild(card('Team performance (period)', table([{ label: 'Name', key: 'name' }, { label: 'Role', render: m => tr(App.roles[m.role]) },
      { label: 'Tasks completed', num: true, key: 'tasks_done' }, { label: 'Open tasks', num: true, key: 'tasks_open' },
      { label: 'Overdue', num: true, render: t => (t.tasks_overdue ? h('span', { class: 'badge red' }, t.tasks_overdue) : 0) },
      { label: 'Applications submitted', num: true, key: 'applications_submitted' }], r.team)));
  }
});

// ---------- team overview ----------
route('/team', async view => {
  const team = await GET('/team');
  view.appendChild(pageHead('Team overview', { sub: 'What everyone is working on. Click a person to see all of their activity.' }));
  view.appendChild(card(null, table([
    { label: 'Name', render: u => h('div', null, h('b', null, u.name), h('div', { class: 'muted' }, u.title || u.role_label)) },
    { label: 'Role', key: 'role_label' }, { label: 'Open tasks', num: true, render: u => u.stats.open_tasks },
    { label: 'Overdue', num: true, render: u => (u.stats.overdue_tasks ? h('span', { class: 'badge red' }, u.stats.overdue_tasks) : 0) },
    { label: 'Awaiting review', num: true, render: u => u.stats.awaiting_review }, { label: 'Done (30d)', num: true, render: u => u.stats.done_30d },
    { label: 'Open applications', num: true, render: u => u.stats.open_applications }, { label: 'Entries (7d)', num: true, render: u => u.stats.entries_7d },
    { label: 'Last active', render: u => (u.stats.last_activity ? timeAgo(u.stats.last_activity) : h('span', { class: 'muted' }, 'never')) }
  ], team, { onClick: u => { location.hash = `#/team/${u.id}`; } })));
});
route('/team/:id', async (view, { id }) => {
  const [team, log, tasks, apps] = await Promise.all([GET('/team'), GET(`/activity?user_id=${id}`), GET(`/tasks?assigned_to=${id}`), GET(`/applications?assigned_to=${id}`)]);
  const u = team.find(x => String(x.id) === id) || { name: 'User', stats: {} };
  view.appendChild(pageHead(u.name, { crumbs: [link('#/team', 'Team overview')], sub: `${u.title || ''} ${u.role_label ? '· ' + tr(u.role_label) : ''} · ${u.email || ''}`,
    actions: canWrite('tasks') ? h('button', { class: 'primary', onclick: () => newTask({ assigned_to: u.id }) }, T('+ Assign a task to {name}', { name: u.name.split(' ')[0] })) : null }));
  view.appendChild(h('div', { class: 'stats' }, stat('Open tasks', u.stats.open_tasks), stat('Overdue', u.stats.overdue_tasks, null, { warn: u.stats.overdue_tasks > 0 }),
    stat('Done in 30 days', u.stats.done_30d), stat('Open applications', u.stats.open_applications)));
  view.appendChild(h('div', { class: 'grid cols-2' }, h('div', null, card('Tasks', taskMiniList(tasks.filter(t => t.status !== 'done'))),
    card('Applications', table([{ label: 'Deadline', render: a => countdown(a.deadline, { done: !OPEN_APP.includes(a.status) }) }, { label: 'Title', key: 'title' },
      { label: 'Status', render: a => statusBadge('applications', a.status) }], apps, { onClick: a => { location.hash = `#/applications/${a.id}`; } }))),
  card('Activity', activityList(log))));
});
function activityList(rows) {
  if (!rows.length) return h('div', { class: 'empty' }, 'No activity.');
  return h('ul', { class: 'list' }, rows.map(a => h('li', null, h('div', { class: 'grow' }, h('div', null, h('b', null, a.user_name || 'System'), ' ', msgText(a)),
    h('div', { class: 'meta' }, fmtDateTime(a.created_at), ' · ', tr(a.entity.replace(/_/g, ' ')))))));
}
route('/activity', async (view, _p, q) => {
  const [rows, people] = await Promise.all([GET('/activity' + qs({ user_id: q.user_id, entity: q.entity, from: q.from, to: q.to })), lookup('users')]);
  const entities = ['applications', 'projects', 'programs', 'program_sessions', 'tasks', 'transactions', 'vendors', 'funders', 'funder_reports', 'budget_lines', 'users', 'settings'];
  view.appendChild(pageHead('Activity log', { sub: 'A permanent record of who entered or changed what, and when.',
    actions: h('button', { onclick: () => downloadCSV('activity-log.csv', [{ label: 'When', key: 'created_at' }, { label: 'Who', key: 'user_name' }, { label: 'Action', key: 'action' }, { label: 'Section', key: 'entity' }, { label: 'Summary', csv: msgText }], rows) }, '⬇ CSV') }));
  view.appendChild(h('div', { class: 'filters' },
    h('select', { onchange: e => setQuery({ user_id: e.target.value }) }, h('option', { value: '' }, 'Everyone'), people.map(u => h('option', { value: u.id, selected: q.user_id === String(u.id) }, u.name))),
    h('select', { onchange: e => setQuery({ entity: e.target.value }) }, h('option', { value: '' }, 'All sections'), entities.map(x => h('option', { value: x, selected: q.entity === x }, x.replace(/_/g, ' ')))),
    h('input', { type: 'date', value: q.from || '', onchange: e => setQuery({ from: e.target.value }) }), h('input', { type: 'date', value: q.to || '', onchange: e => setQuery({ to: e.target.value }) })));
  view.appendChild(card(null, activityList(rows)));
});

// ---------- users ----------
const roleOptions = () => Object.entries(App.roles).map(([value, label]) => ({ value, label }));
route('/users', async view => {
  const users = await GET('/users');
  const fields = [{ name: 'name', label: 'Full name', required: true }, { name: 'email', label: 'Email (login)', type: 'email', required: true },
    { name: 'role', label: 'Role', type: 'select', options: roleOptions(), required: true }, { name: 'title', label: 'Job title', placeholder: 'e.g. Grants Intern' },
    { name: 'phone', label: 'Phone' }, { name: 'password', label: 'Temporary password', type: 'text', required: true, help: 'At least 8 characters with letters and numbers. They will be asked to change it at first sign-in.' }];
  view.appendChild(pageHead('User accounts', { sub: 'Everyone gets their own login. What they can see and do depends on their role.',
    actions: h('button', { class: 'primary', onclick: () => formModal({ title: 'New user', fields, values: { role: 'intern' },
      onSubmit: async d => { await api('POST', '/users', d); invalidate('users'); toast('Account created — share the temporary password securely'); rerender(); } }) }, '+ New user') }));
  view.appendChild(card(null, table([{ label: 'Name', render: u => h('b', null, u.name) }, { label: 'Email', key: 'email' }, { label: 'Role', key: 'role_label' }, { label: 'Title', key: 'title' },
    { label: 'Status', render: u => (u.active ? h('span', { class: 'badge green' }, 'Active') : h('span', { class: 'badge' }, 'Deactivated')) },
    { label: 'Last sign-in', render: u => (u.last_login ? timeAgo(u.last_login) : 'never') }], users, {
    onClick: u => formModal({ title: T('Edit {name}', { name: u.name }), values: { ...u, active: u.active },
      fields: [...fields.slice(0, 5), { name: 'password', label: 'Reset password (optional)', type: 'text', help: 'Leave blank to keep the current password.' }, { name: 'active', label: 'Account active', type: 'checkbox' }],
      onSubmit: async d => { if (!d.password) delete d.password; await api('PATCH', `/users/${u.id}`, d); invalidate('users'); toast('Saved'); rerender(); } }) })));
  view.appendChild(card('What each role can do', table([{ label: 'Role', key: 'r' }, { label: 'Access', key: 'a' }], [
    { r: 'CEO / Executive Director', a: 'Everything: all sections, reports, team overview, activity log, approves expenses, manages user accounts and settings.' },
    { r: 'Administrator', a: 'Data entry across funders, applications, projects, programs, tasks and finance. Cannot approve expenses or view leadership reports.' },
    { r: 'Finance Officer', a: 'Expenses, income, receipts, vendors and budgets. Sees tasks assigned to them.' },
    { r: 'Project Manager', a: 'Projects, programs, funders and applications. Creates and assigns tasks and reviews submitted work.' },
    { r: 'Intern / Volunteer', a: 'Only the applications, funder reports and tasks assigned to them: updates status, checklist and comments. Can log program attendance.' },
    { r: 'Board Member', a: 'Read-only: dashboard, funders, applications, projects, programs and leadership reports.' }
  ])));
});

// ---------- settings ----------
route('/settings', async view => {
  const s = await GET('/settings');
  const fields = [{ name: 'org_name', label: 'Organization name', full: true }, { name: 'org_short', label: 'Short name' },
    { name: 'default_lang', label: 'Default language', type: 'select', required: true, options: [{ value: 'fr', label: 'Français' }, { value: 'en', label: 'English' }], help: 'Used for people who have not picked a language yet.' },
    { name: 'fiscal_year_start', label: 'Fiscal year starts in', type: 'select', options: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map(m => ({ value: m, label: new Date(2000, Number(m) - 1, 1).toLocaleString(LOCALE(), { month: 'long' }) })) },
    { name: 'tax_rate', label: 'Sales tax rate (%)', type: 'number', step: '0.01', help: 'New Brunswick HST is 15%.' },
    { name: 'tax_rebate_rate', label: 'Estimated HST rebate (%)', type: 'number', step: '0.01', help: 'Used only for the estimate in Reports. Confirm with your accountant.' },
    { name: 'expense_categories', label: 'Expense / budget categories (comma separated)', type: 'textarea' },
    { name: 'income_categories', label: 'Income categories (comma separated)', type: 'textarea' }];
  const form = h('form');
  for (const f of fields) form.appendChild(await buildField(f, s[f.name]));
  form.appendChild(h('button', { class: 'primary', type: 'submit' }, 'Save settings'));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    try { await api('PATCH', '/settings', readForm(form, fields)); toast('Settings saved'); await boot(); location.hash = '#/settings'; } catch (ex) { toast(ex.message, true); }
  });
  view.appendChild(pageHead('Settings'));
  view.appendChild(card(null, form));
  const b = await GET('/backup/status');
  view.appendChild(card('Backups', h('div', null,
    h('p', null, 'The server saves a copy of the database automatically every day and keeps the last 30.'),
    kv([['Last automatic backup', b.last ? fmtDateTime(b.last) : 'None yet'], ['Copies kept on the server', b.count]]),
    h('p', { class: 'help mt' }, 'Download a full backup (database and receipts) at least once a month and store it somewhere safe, outside the server — for example the organization’s shared drive.'),
    h('a', { class: 'btn primary', href: '/api/backup/download', download: '' }, '⬇ Download full backup'))));
});

// ---------- profile ----------
route('/profile', async view => {
  view.appendChild(pageHead('My profile', { sub: `${App.me.name} · ${App.me.email} · ${tr(App.me.role_label)}` }));
  if (App.me.must_change_password) view.appendChild(h('div', { class: 'notice' }, 'Please choose a new password before continuing.'));
  const fields = [{ name: 'current', label: 'Current password', type: 'password', required: true }, { name: 'next', label: 'New password', type: 'password', required: true, help: 'At least 8 characters, with letters and numbers.' },
    { name: 'confirm', label: 'Confirm new password', type: 'password', required: true }];
  const form = h('form', { style: { maxWidth: '420px' } });
  for (const f of fields) form.appendChild(await buildField(f));
  form.appendChild(h('button', { class: 'primary', type: 'submit' }, 'Change password'));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const d = readForm(form, fields);
    if (d.next !== d.confirm) { toast('The new passwords do not match.', true); return; }
    try { await api('POST', '/auth/password', { current: d.current, next: d.next }); toast('Password changed'); App.me.must_change_password = false; location.hash = '#/'; }
    catch (ex) { toast(ex.message, true); }
  });
  view.appendChild(card('Change password', form));
});

boot();
