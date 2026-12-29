'use strict';
/* Dashboard, deadlines, applications, funders, projects, programs, tasks. */

const CHECKLIST_TEMPLATE = [
  'Read funder guidelines & confirm eligibility',
  'Project narrative / description',
  'Objectives, activities & expected outcomes',
  'Budget & budget justification',
  'Letters of support from partners',
  'Financial statements & organization documents',
  'Board approval / signatures',
  'Internal review by CEO',
  'Submit application & save confirmation'
];
const APP_TABS = [
  { key: 'upcoming', label: 'Upcoming', statuses: ['prospect'] },
  { key: 'progress', label: 'In progress', statuses: ['drafting', 'internal_review'] },
  { key: 'submitted', label: 'Submitted – awaiting decision', statuses: ['submitted', 'under_review'] },
  { key: 'finished', label: 'Finished', statuses: ['approved', 'declined', 'withdrawn'] },
  { key: 'all', label: 'All', statuses: null }
];
const OPEN_APP = ['prospect', 'drafting', 'internal_review'];
const deleteBtn = (resource, id, label, after) => h('button', { class: 'danger', onclick: async () => {
  if (!(await confirmBox(T('Delete this {label}? This cannot be undone.', { label: tr(label) }), { okLabel: 'Delete', danger: true }))) return;
  try { await api('DELETE', `/${resource}/${id}`); invalidate(resource); toast('Deleted'); after(); } catch (e) { toast(e.message, true); }
} }, 'Delete');

// ======================= DASHBOARD =======================
route('/', async view => {
  const d = await GET('/dashboard');
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning, {name}' : hour < 18 ? 'Good afternoon, {name}' : 'Good evening, {name}';
  view.appendChild(pageHead(T(greet, { name: App.me.name.split(' ')[0] }), { sub: `${tr(App.me.role_label)} · ${new Date().toLocaleDateString(LOCALE(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}` }));

  if (d.counts) {
    view.appendChild(h('div', { class: 'stats' },
      stat('Current projects', d.counts.current_projects, T('{n} upcoming', { n: d.counts.upcoming_projects }), { href: '#/projects?tab=current' }),
      stat('Applications in progress', d.counts.open_applications, T('{n} awaiting funder decision', { n: d.counts.awaiting_decision }), { href: '#/applications?tab=progress' }),
      stat('Active programs', d.counts.active_programs, null, { href: '#/programs' }),
      stat('Overdue tasks', d.counts.overdue_tasks, null, { href: '#/tasks', warn: d.counts.overdue_tasks > 0 }),
      d.fiscal ? stat('Funding received (FY)', money(d.fiscal.received), `${fmtDate(d.fiscal.from)} – ${fmtDate(d.fiscal.to)}`, { href: '#/reports' }) : null,
      d.fiscal ? stat('Spent (FY)', money(d.fiscal.spent), 'approved & paid expenses', { href: '#/reports' }) : null));
  }

  const left = h('div');
  const right = h('div');

  if (d.pending_expenses && d.pending_expenses.length) {
    left.appendChild(card(T('Expenses awaiting your approval ({n})', { n: d.pending_expenses.length }), h('ul', { class: 'list' }, d.pending_expenses.map(t =>
      h('li', null, h('div', { class: 'grow' }, h('div', { class: 'title' }, t.description || t.category || 'Expense', ' — ', money(t.total)),
        h('div', { class: 'meta' }, [t.vendor_name, t.project_name, T('entered by {name}', { name: t.created_name }), fmtDate(t.date)].filter(Boolean).join(' · '))),
        h('button', { class: 'small', onclick: () => approveExpense(t.id, 'rejected') }, 'Reject'),
        h('button', { class: 'small primary', onclick: () => approveExpense(t.id, 'approved') }, 'Approve'))))));
  }

  if (d.applications_to_review && d.applications_to_review.length) {
    left.appendChild(card(T('Applications waiting for your review ({n})', { n: d.applications_to_review.length }), h('ul', { class: 'list' }, d.applications_to_review.map(a =>
      h('li', null, countdown(a.deadline), h('div', { class: 'grow' }, h('a', { class: 'title', href: `#/applications/${a.id}` }, a.title),
        h('div', { class: 'meta' }, [a.funder_name, a.assigned_name, T(a.document_count === 1 ? '{n} document' : '{n} documents', { n: a.document_count })].filter(Boolean).join(' · '))),
        h('a', { class: 'btn small primary', href: `#/applications/${a.id}` }, 'Review'))))));
  }

  if (d.my_applications.length) {
    left.appendChild(card('My funding applications', h('ul', { class: 'list' }, d.my_applications.map(a =>
      h('li', null, countdown(a.deadline), h('div', { class: 'grow' }, h('a', { class: 'title', href: `#/applications/${a.id}` }, a.title),
        h('div', { class: 'meta' }, a.funder_name || 'No funder', ' · ', statusBadge('applications', a.status))),
        h('div', { style: { width: '140px' } }, progressBar(a.checklist_done, a.checklist_total)))))));
  }

  if (d.my_tasks) {
    left.appendChild(card('My tasks', d.my_tasks.length ? h('ul', { class: 'list' }, d.my_tasks.map(t =>
      h('li', null, h('div', { class: 'grow' }, h('a', { class: 'title', href: `#/tasks/${t.id}` }, t.title),
        h('div', { class: 'meta' }, [t.project_name, t.created_name && T('from {name}', { name: t.created_name })].filter(Boolean).join(' · '))),
        statusBadge('tasks', t.status), dueText(t.due_date)))) : h('div', { class: 'empty' }, 'No open tasks — nice work!'),
      h('a', { href: '#/tasks?mine=1', class: 'btn small' }, 'Open my board')));
  }

  if (d.review_queue && d.review_queue.length) {
    left.appendChild(card('Needs your review', h('ul', { class: 'list' }, d.review_queue.map(t =>
      h('li', null, h('div', { class: 'grow' }, h('a', { class: 'title', href: `#/tasks/${t.id}` }, t.title),
        h('div', { class: 'meta' }, t.assigned_name || 'Unassigned', ' · ', T('updated {when}', { when: timeAgo(t.updated_at || t.created_at) }))), statusBadge('tasks', t.status))))));
  }

  right.appendChild(card('Upcoming deadlines (45 days)', deadlineList(d.deadlines), h('a', { href: '#/deadlines', class: 'btn small' }, 'All deadlines')));

  if (d.recent_activity) {
    right.appendChild(card('Recent team activity', h('ul', { class: 'list' }, d.recent_activity.map(a =>
      h('li', null, h('div', { class: 'grow' }, h('div', null, h('b', null, a.user_name || 'System'), ' ', msgText(a)), h('div', { class: 'meta' }, timeAgo(a.created_at)))))),
      h('a', { href: '#/activity', class: 'btn small' }, 'Full log')));
  }
  view.appendChild(h('div', { class: 'grid side' }, left, right));
});

async function approveExpense(id, status) {
  try { await api('PATCH', `/transactions/${id}`, { status }); toast(status === 'approved' ? 'Expense approved' : 'Expense rejected'); rerender(); }
  catch (e) { toast(e.message, true); }
}

const DEADLINE_TYPES = { application: ['Application', 'brand'], report: ['Funder report', 'orange'], task: ['Task', ''], project_end: ['Project end', 'blue'], bill: ['Bill due', 'red'], follow_up: ['Follow-up with funder', 'green'] };
function deadlineList(items) {
  if (!items.length) return h('div', { class: 'empty' }, 'No deadlines coming up.');
  return h('ul', { class: 'list' }, items.map(i => h('li', null, countdown(i.date),
    h('div', { class: 'grow' }, h('a', { class: 'title', href: i.link }, i.type === 'bill' ? T('Pay {vendor}: {desc}', { vendor: i.vendor || '—', desc: i.desc || '' })
      : i.type === 'project_end' ? T('{name} ends', { name: i.title.replace(/ ends$/, '') }) : i.title),
      h('div', { class: 'meta' }, h('span', { class: `badge ${DEADLINE_TYPES[i.type][1]}` }, DEADLINE_TYPES[i.type][0]), ' ',
        [i.type === 'bill' ? money(i.amount) : i.context, i.who, fmtDate(i.date)].filter(Boolean).join(' · '))))));
}

// ======================= DEADLINES =======================
route('/deadlines', async (view, _p, q) => {
  const all = await GET('/deadlines');
  const items = q.type ? all.filter(i => i.type === q.type) : all;
  view.appendChild(pageHead('Deadlines', { sub: 'Every application deadline, funder report, task due date, bill and project end date you can see, in one countdown.' }));
  const types = [...new Set(all.map(i => i.type))];
  view.appendChild(h('div', { class: 'filters' }, h('select', { onchange: e => setQuery({ type: e.target.value }) },
    h('option', { value: '' }, 'All types'), types.map(t => h('option', { value: t, selected: q.type === t }, DEADLINE_TYPES[t][0])))));
  const buckets = [
    ['Overdue', i => i.days_left < 0], ['Next 7 days', i => i.days_left >= 0 && i.days_left <= 7],
    ['8 – 30 days', i => i.days_left > 7 && i.days_left <= 30], ['Later', i => i.days_left > 30]
  ];
  for (const [label, fn] of buckets) {
    const rows = items.filter(fn);
    if (rows.length) view.appendChild(card(`${tr(label)} (${rows.length})`, deadlineList(rows)));
  }
  if (!items.length) view.appendChild(card(null, h('div', { class: 'empty' }, 'No deadlines.')));
});

// ======================= APPLICATIONS =======================
function applicationFields(a = {}) {
  const owner = !canWrite('applications');
  if (owner) {
    return [
      { name: 'status', label: 'Status', type: 'select', options: statusOptions('applications', ['prospect', 'drafting', 'internal_review', 'submitted']), required: true },
      { name: 'submitted_date', label: 'Date submitted', type: 'date' },
      { name: 'program_name', label: 'Funding program / stream', type: 'text' },
      FOLLOW_UP_FIELD,
      { name: 'notes', label: 'Notes', type: 'textarea' }
    ];
  }
  return [
    { name: 'title', label: 'Application title', required: true, full: true, placeholder: 'e.g. Youth Leadership Initiative 2027' },
    { name: 'funder_id', label: 'Funder', type: 'select', options: opt.funders, help: a.id ? null : 'Not listed? Add it under Funders first.' },
    { name: 'program_name', label: 'Funding program / stream', placeholder: 'e.g. Community Support Program' },
    { name: 'assigned_to', label: 'Assigned to (lead writer)', type: 'select', options: opt.assignees },
    { name: 'deadline', label: 'Submission deadline', type: 'date' },
    { name: 'amount_requested', label: 'Amount requested ($)', type: 'money' },
    { name: 'priority', label: 'Priority', type: 'select', options: statusOptions('priority'), required: true },
    { name: 'status', label: 'Status', type: 'select', options: statusOptions('applications'), required: true },
    { name: 'amount_awarded', label: 'Amount awarded ($)', type: 'money', help: 'Fill in once the funder approves.' },
    { name: 'submitted_date', label: 'Date submitted', type: 'date' },
    { name: 'decision_date', label: 'Decision date', type: 'date' },
    FOLLOW_UP_FIELD,
    { name: 'notes', label: 'Notes', type: 'textarea' }
  ];
}
const FOLLOW_UP_FIELD = { name: 'follow_up_date', label: 'Next follow-up with the funder', type: 'date', help: 'After submitting: when to check in with the funder. It shows in Deadlines.' };
function newApplication(defaults = {}) {
  const tpl = h('label', { class: 'row-flex', style: { marginBottom: '10px' } }, h('input', { type: 'checkbox', id: 'use-tpl', checked: true }), ' Add the standard application checklist');
  formModal({ title: 'New funding application', fields: applicationFields(), values: { status: 'prospect', priority: 'normal', ...defaults }, extra: tpl,
    onSubmit: async (data, form) => {
      const a = await api('POST', '/applications', data);
      if (form.querySelector('#use-tpl').checked) for (const [i, label] of CHECKLIST_TEMPLATE.entries()) await api('POST', '/checklist', { application_id: a.id, label, position: i });
      invalidate('applications'); toast('Application created'); location.hash = `#/applications/${a.id}`;
    } });
}

route('/applications', async (view, _p, q) => {
  const rows = await GET('/applications');
  const tab = APP_TABS.find(t => t.key === (q.tab || 'progress')) || APP_TABS[1];
  const funders = [...new Map(rows.filter(r => r.funder_id).map(r => [r.funder_id, r.funder_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const people = [...new Map(rows.filter(r => r.assigned_to).map(r => [r.assigned_to, r.assigned_name])).entries()];
  const filtered = rows.filter(r => (!tab.statuses || tab.statuses.includes(r.status)) &&
    (!q.funder || String(r.funder_id) === q.funder) && (!q.who || String(r.assigned_to) === q.who) &&
    (!q.q || r.title.toLowerCase().includes(q.q.toLowerCase())));

  view.appendChild(pageHead('Funding applications', {
    sub: App.me.role === 'intern' ? 'Applications assigned to you. Keep the checklist and status up to date so the team can see your progress.' : 'Track every application from idea to funder decision.',
    actions: canWrite('applications') ? h('button', { class: 'primary', onclick: () => newApplication() }, '+ New application') : null }));
  view.appendChild(tabs(APP_TABS.map(t => ({ key: t.key, label: t.label, query: { ...q, tab: t.key }, count: rows.filter(r => !t.statuses || t.statuses.includes(r.status)).length })), tab.key, '#/applications'));
  const search = h('input', { placeholder: 'Search title…', value: q.q || '', onchange: e => setQuery({ q: e.target.value }) });
  view.appendChild(h('div', { class: 'filters' }, search,
    h('select', { onchange: e => setQuery({ funder: e.target.value }) }, h('option', { value: '' }, 'All funders'), funders.map(([id, n]) => h('option', { value: id, selected: q.funder === String(id) }, n))),
    App.me.role !== 'intern' ? h('select', { onchange: e => setQuery({ who: e.target.value }) }, h('option', { value: '' }, 'Anyone'), people.map(([id, n]) => h('option', { value: id, selected: q.who === String(id) }, n))) : null,
    h('label', { class: 'row-flex' }, h('input', { type: 'checkbox', checked: q.group === '1', onchange: e => setQuery({ group: e.target.checked ? '1' : '' }) }), 'Group by funder')));

  const cols = [
    { label: 'Deadline', render: r => countdown(r.deadline, { done: !OPEN_APP.includes(r.status) }) },
    { label: 'Application', render: r => h('div', null, h('b', null, r.title), h('div', { class: 'muted' }, [r.funder_name, r.program_name, r.document_count ? `📝 ${r.document_count}` : null].filter(Boolean).join(' · ') || '—')) },
    { label: 'Assigned to', key: 'assigned_name' },
    { label: 'Status', render: r => h('div', null, statusBadge('applications', r.status),
      r.review_decision === 'approved' && OPEN_APP.includes(r.status) ? h('div', null, h('span', { class: 'badge green' }, '✓ ED approved')) : null,
      r.review_decision === 'changes_requested' && r.status === 'drafting' ? h('div', null, h('span', { class: 'badge orange' }, 'Changes requested')) : null) },
    { label: 'Progress', render: r => h('div', { style: { width: '130px' } }, progressBar(r.checklist_done, r.checklist_total)) },
    { label: 'Requested', num: true, render: r => money(r.amount_requested) },
    tab.key === 'finished' || tab.key === 'all' ? { label: 'Awarded', num: true, render: r => (r.status === 'approved' ? money(r.amount_awarded) : '—') } : null
  ].filter(Boolean);
  const open = r => { location.hash = `#/applications/${r.id}`; };
  if (q.group === '1') {
    const groups = new Map();
    for (const r of filtered) { const k = r.funder_name || 'No funder'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    if (!groups.size) view.appendChild(card(null, h('div', { class: 'empty' }, 'No applications in this view.')));
    for (const [name, list] of [...groups.entries()].sort()) {
      const req = list.reduce((a, r) => a + (r.amount_requested || 0), 0);
      view.appendChild(card(`${tr(name)} · ${T(list.length > 1 ? '{n} applications' : '{n} application', { n: list.length })} · ${T('{amount} requested', { amount: money(req) })}`, table(cols, list, { onClick: open })));
    }
  } else {
    view.appendChild(card(null, table(cols, filtered, { onClick: open, empty: 'No applications in this view.' })));
  }
});

route('/applications/:id', async (view, { id }) => {
  const [a, checklist, tasks] = await Promise.all([GET(`/applications/${id}`), GET(`/checklist?application_id=${id}`), App.res.tasks.read ? GET(`/tasks?application_id=${id}`) : []]);
  const write = canWrite('applications');
  const owner = !write && ownerFields('applications') && a.assigned_to === App.me.id;
  const editable = write || owner;
  const open = OPEN_APP.includes(a.status);

  view.appendChild(pageHead(a.title, {
    crumbs: [link('#/applications', 'Applications'), ' / ', a.funder_name ? link(`#/funders/${a.funder_id}`, a.funder_name) : 'No funder'],
    actions: [
      a.status === 'approved' && !a.project_id && write ? h('button', { class: 'primary', onclick: async () => {
        try { const p = await api('POST', `/applications/${a.id}/convert`); invalidate('projects'); toast('Project created'); location.hash = `#/projects/${p.id}`; } catch (e) { toast(e.message, true); }
      } }, 'Create project from this grant') : null,
      editable ? h('button', { onclick: () => formModal({ title: 'Edit application', fields: applicationFields(a), values: a,
        onSubmit: async data => { await api('PATCH', `/applications/${a.id}`, data); invalidate('applications'); toast('Saved'); rerender(); } }) }, 'Edit') : null,
      write ? deleteBtn('applications', a.id, 'application', () => { location.hash = '#/applications'; }) : null
    ] }));

  // Pipeline stepper
  const steps = ['prospect', 'drafting', 'internal_review', 'submitted', 'under_review', 'approved'];
  const idx = steps.indexOf(a.status);
  const ownerAllowed = ['prospect', 'drafting', 'internal_review', 'submitted'];
  const stepper = h('div', { class: 'stepper' }, steps.map((s, i) => {
    const can = write || (owner && ownerAllowed.includes(s));
    const cls = `step${i < idx ? ' done' : ''}${i === idx ? ' current' : ''}`;
    return can && s !== a.status
      ? h('button', { class: cls, title: T('Move to {status}', { status: tr(STATUS.applications[s][0]) }), onclick: () => setAppStatus(a, s) }, STATUS.applications[s][0])
      : h('div', { class: cls }, STATUS.applications[s][0]);
  }));
  if (['declined', 'withdrawn'].includes(a.status)) stepper.appendChild(h('div', { class: 'step current', style: { background: 'var(--red)' } }, STATUS.applications[a.status][0]));

  const done = checklist.filter(c => c.done).length;
  view.appendChild(h('div', { class: 'card' }, h('div', { class: 'row-flex', style: { gap: '20px', alignItems: 'center' } },
    countdown(a.deadline, { big: true, done: !open }),
    h('div', { class: 'grow', style: { flex: 1, minWidth: '240px' } },
      h('div', { class: 'muted' }, open ? T('Deadline {date}', { date: fmtDate(a.deadline) }) : T('Status: {status}', { status: tr(STATUS.applications[a.status][0]) })),
      stepper, h('div', { style: { marginTop: '8px' } }, progressBar(done, checklist.length))),
    write && !['approved', 'declined', 'withdrawn'].includes(a.status) ? h('div', { class: 'row-flex' },
      h('button', { class: 'small', onclick: () => recordDecision(a, 'approved') }, '✓ Record approval'),
      h('button', { class: 'small', onclick: () => recordDecision(a, 'declined') }, '✗ Declined'),
      h('button', { class: 'small', onclick: () => setAppStatus(a, 'withdrawn') }, 'Withdraw')) : null), reviewPanel(a, editable)));

  const info = card('Details', kv([
    ['Funder', a.funder_name ? link(`#/funders/${a.funder_id}`, a.funder_name) : '—'], ['Program / stream', a.program_name],
    ['Assigned to', a.assigned_name], ['Priority', statusBadge('priority', a.priority)], ['Amount requested', money(a.amount_requested)],
    a.status === 'approved' ? ['Amount awarded', money(a.amount_awarded)] : null, ['Deadline', fmtDate(a.deadline)],
    ['Submitted', fmtDate(a.submitted_date)], ['Decision', fmtDate(a.decision_date)],
    a.follow_up_date ? ['Next follow-up', fmtDate(a.follow_up_date)] : null,
    a.project_id ? ['Project', link(`#/projects/${a.project_id}`, a.project_name)] : null,
    ['Notes', a.notes ? h('div', { class: 'prewrap' }, a.notes) : '—']
  ]));

  // Checklist
  const canCheck = write || owner;
  const cl = h('ul', { class: 'list checklist' }, checklist.map(c => h('li', { class: c.done ? 'done' : '' },
    h('input', { type: 'checkbox', checked: !!c.done, disabled: !canCheck, onchange: async e => {
      try { await api('PATCH', `/checklist/${c.id}`, { done: e.target.checked }); rerender(); } catch (ex) { toast(ex.message, true); }
    } }), h('span', { class: 'lbl grow' }, c.label),
    canCheck ? h('button', { class: 'link small', title: 'Remove', onclick: async () => { await api('DELETE', `/checklist/${c.id}`); rerender(); } }, '✕') : null)));
  const newItem = h('input', { placeholder: 'Add a checklist item and press Enter', onkeydown: async e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    e.preventDefault();
    try { await api('POST', '/checklist', { application_id: a.id, label: e.target.value, position: checklist.length }); rerender(); } catch (ex) { toast(ex.message, true); }
  } });
  const checklistCard = card(T('Checklist ({done}/{total})', { done, total: checklist.length }), h('div', null, checklist.length ? cl : h('div', { class: 'muted' }, 'No checklist items yet.'),
    canCheck ? h('div', { class: 'mt' }, newItem) : null,
    canCheck && !checklist.length ? h('button', { class: 'small mt', onclick: async () => {
      for (const [i, label] of CHECKLIST_TEMPLATE.entries()) await api('POST', '/checklist', { application_id: a.id, label, position: i });
      rerender();
    } }, 'Use standard checklist') : null));

  const taskCard = App.res.tasks.read ? card('Related tasks', taskMiniList(tasks),
    canWrite('tasks') ? h('button', { class: 'small', onclick: () => newTask({ application_id: a.id, assigned_to: a.assigned_to, due_date: a.deadline }) }, '+ Task') : null) : null;

  view.appendChild(h('div', { class: 'grid side mt' }, h('div', null, documentsCard('applications', a), checklistCard, taskCard, commentsBox('applications', a.id)), h('div', null, info)));
});

async function setAppStatus(a, status) {
  if (status === 'submitted' && a.review_decision !== 'approved' &&
      !(await confirmBox('The Executive Director has not approved this application yet. Mark it as submitted anyway?', { okLabel: 'Mark as submitted' }))) return;
  try { await api('PATCH', `/applications/${a.id}`, { status }); invalidate('applications'); toast(T('Moved to {status}', { status: tr(STATUS.applications[status][0]) })); rerender(); }
  catch (e) { toast(e.message, true); }
}
function recordDecision(a, status) {
  const fields = status === 'approved'
    ? [{ name: 'amount_awarded', label: 'Amount awarded ($)', type: 'money', required: true }, { name: 'decision_date', label: 'Decision date', type: 'date', required: true }]
    : [{ name: 'decision_date', label: 'Decision date', type: 'date', required: true }, { name: 'notes', label: 'Feedback from funder', type: 'textarea' }];
  formModal({ title: status === 'approved' ? '🎉 Record approval' : 'Record decline', fields,
    values: { amount_awarded: a.amount_requested, decision_date: todayStr(), notes: a.notes },
    onSubmit: async data => { await api('PATCH', `/applications/${a.id}`, { ...data, status }); invalidate('applications'); toast('Decision recorded'); rerender(); } });
}

// ======================= FUNDERS =======================
const funderFields = () => [
  { name: 'name', label: 'Funder name', required: true, full: true },
  { name: 'type', label: 'Type', type: 'select', options: opt.list(FUNDER_TYPES) },
  { name: 'website', label: 'Website' },
  { name: 'contact_name', label: 'Contact person' },
  { name: 'contact_email', label: 'Contact email', type: 'email' },
  { name: 'contact_phone', label: 'Contact phone' },
  { name: 'notes', label: 'Notes (priorities, eligibility, intake cycles)', type: 'textarea' }
];
function newFunder() {
  formModal({ title: 'New funder', fields: funderFields(), onSubmit: async data => { const f = await api('POST', '/funders', data); invalidate('funders'); toast('Funder added'); location.hash = `#/funders/${f.id}`; } });
}
route('/funders', async (view, _p, q) => {
  const rows = (await GET('/funders')).filter(f => (!q.type || f.type === q.type) && (!q.q || f.name.toLowerCase().includes(q.q.toLowerCase())));
  view.appendChild(pageHead('Funders', { sub: 'Who funds us, what we have asked for, what was awarded and what has actually been received.',
    actions: canWrite('funders') ? h('button', { class: 'primary', onclick: newFunder }, '+ New funder') : null }));
  view.appendChild(h('div', { class: 'filters' }, h('input', { placeholder: 'Search…', value: q.q || '', onchange: e => setQuery({ q: e.target.value }) }),
    h('select', { onchange: e => setQuery({ type: e.target.value }) }, h('option', { value: '' }, 'All types'), FUNDER_TYPES.map(t => h('option', { value: t, selected: q.type === t }, t)))));
  const sum = k => rows.reduce((a, r) => a + (r[k] || 0), 0);
  view.appendChild(card(null, table([
    { label: 'Funder', render: r => h('b', null, r.name) }, { label: 'Type', key: 'type' },
    { label: 'Applications', num: true, render: r => `${r.application_count}${r.open_applications ? ' ' + T('({n} open)', { n: r.open_applications }) : ''}` },
    { label: 'Requested', num: true, key: 'total_requested', render: r => money(r.total_requested) },
    { label: 'Awarded', num: true, key: 'total_awarded', render: r => money(r.total_awarded) },
    { label: 'Received', num: true, key: 'total_received', render: r => h('b', null, money(r.total_received)) }
  ], rows, { onClick: r => { location.hash = `#/funders/${r.id}`; }, empty: 'No funders yet.',
    footer: { total_requested: money(sum('total_requested')), total_awarded: money(sum('total_awarded')), total_received: money(sum('total_received')) } })));
});
route('/funders/:id', async (view, { id }) => {
  const [f, apps, projects, payments] = await Promise.all([GET(`/funders/${id}`), GET(`/applications?funder_id=${id}`), GET(`/projects?funder_id=${id}`),
    App.caps.finance ? GET(`/transactions?funder_id=${id}&kind=income`) : null]);
  view.appendChild(pageHead(f.name, { crumbs: [link('#/funders', 'Funders')], sub: f.type,
    actions: canWrite('funders') ? [
      h('button', { class: 'primary', onclick: () => newApplication({ funder_id: f.id }) }, '+ Application to this funder'),
      h('button', { onclick: () => formModal({ title: 'Edit funder', fields: funderFields(), values: f, onSubmit: async d => { await api('PATCH', `/funders/${f.id}`, d); invalidate('funders'); rerender(); } }) }, 'Edit'),
      deleteBtn('funders', f.id, 'funder', () => { location.hash = '#/funders'; })] : null }));
  view.appendChild(h('div', { class: 'stats' }, stat('Applications', f.application_count, T('{n} open', { n: f.open_applications })),
    stat('Requested', money(f.total_requested)), stat('Awarded', money(f.total_awarded)), stat('Received', money(f.total_received))));
  view.appendChild(h('div', { class: 'grid side' }, h('div', null,
    card('Applications', table([
      { label: 'Deadline', render: r => countdown(r.deadline, { done: !OPEN_APP.includes(r.status) }) }, { label: 'Title', key: 'title' },
      { label: 'Status', render: r => statusBadge('applications', r.status) }, { label: 'Requested', num: true, render: r => money(r.amount_requested) },
      { label: 'Awarded', num: true, render: r => (r.status === 'approved' ? money(r.amount_awarded) : '—') }
    ], apps, { onClick: r => { location.hash = `#/applications/${r.id}`; } })),
    card('Projects funded', table([{ label: 'Project', key: 'name' }, { label: 'Status', render: r => statusBadge('projects', r.status) },
      { label: 'Budget', num: true, render: r => money(r.budget) }, { label: 'Received', num: true, render: r => money(r.received) }], projects, { onClick: r => { location.hash = `#/projects/${r.id}`; } })),
    payments ? card('Payments from this funder', table([{ label: 'Date', render: r => fmtDate(r.date) }, { label: 'Description', key: 'description' },
      { label: 'Project', key: 'project_name' }, { label: 'Status', render: r => statusBadge('transactions', r.status) }, { label: 'Amount', num: true, render: r => money(r.total) }], payments)) : null),
  card('Contact', kv([['Contact', f.contact_name], ['Email', f.contact_email ? h('a', { href: 'mailto:' + f.contact_email }, f.contact_email) : '—'],
    ['Phone', f.contact_phone], ['Website', f.website ? h('a', { href: /^https?:/.test(f.website) ? f.website : 'https://' + f.website, target: '_blank', rel: 'noopener' }, f.website) : '—'],
    ['Notes', f.notes ? h('div', { class: 'prewrap' }, f.notes) : '—']]))));
});

// ======================= PROJECTS =======================
const projectFields = () => [
  { name: 'name', label: 'Project name', required: true, full: true },
  { name: 'code', label: 'Project code', placeholder: 'e.g. YLI-2027' },
  { name: 'funder_id', label: 'Main funder', type: 'select', options: opt.funders },
  { name: 'manager_id', label: 'Project manager', type: 'select', options: () => opt.users(['ceo', 'admin', 'pm']) },
  { name: 'status', label: 'Status', type: 'select', options: statusOptions('projects'), required: true },
  { name: 'start_date', label: 'Start date', type: 'date' },
  { name: 'end_date', label: 'End date', type: 'date' },
  { name: 'budget', label: 'Total budget ($)', type: 'money' },
  { name: 'description', label: 'Description', type: 'textarea' },
  { name: 'objectives', label: 'Objectives & expected outcomes (for funder reporting)', type: 'textarea' }
];
const PROJECT_TABS = [{ key: 'current', label: 'Current' }, { key: 'upcoming', label: 'Upcoming' }, { key: 'on_hold', label: 'On hold' }, { key: 'completed', label: 'Completed' }, { key: 'all', label: 'All' }];
route('/projects', async (view, _p, q) => {
  const rows = await GET('/projects');
  const t = q.tab || 'current';
  const list = rows.filter(r => t === 'all' || r.status === t);
  view.appendChild(pageHead('Projects', { sub: 'Funded projects we are delivering — budgets, funder reporting deadlines and tasks.',
    actions: canWrite('projects') ? h('button', { class: 'primary', onclick: () => formModal({ title: 'New project', fields: projectFields(), values: { status: 'upcoming' },
      onSubmit: async d => { const p = await api('POST', '/projects', d); invalidate('projects'); location.hash = `#/projects/${p.id}`; } }) }, '+ New project') : null }));
  view.appendChild(tabs(PROJECT_TABS.map(x => ({ ...x, query: { tab: x.key }, count: rows.filter(r => x.key === 'all' || r.status === x.key).length })), t, '#/projects'));
  view.appendChild(card(null, table([
    { label: 'Project', render: r => h('div', null, h('b', null, r.name), h('div', { class: 'muted' }, [r.code, r.funder_name].filter(Boolean).join(' · '))) },
    { label: 'Manager', key: 'manager_name' },
    { label: 'Dates', render: r => `${fmtDate(r.start_date)} → ${fmtDate(r.end_date)}` },
    { label: 'Status', render: r => statusBadge('projects', r.status) },
    { label: 'Budget used', render: r => h('div', { style: { width: '150px' } }, progressBar(r.spent, r.budget, { label: false, over: r.spent > r.budget }), h('div', { class: 'progress-label' }, T('{spent} of {budget}', { spent: money(r.spent), budget: money(r.budget) }))) },
    { label: 'Open tasks', num: true, key: 'open_tasks' },
    { label: 'Next report', render: r => (r.next_report_due ? dueText(r.next_report_due) : '—') }
  ], list, { onClick: r => { location.hash = `#/projects/${r.id}`; }, empty: 'No projects in this view.' })));
});

route('/projects/:id', async (view, { id }) => {
  const canBudget = App.res.budget_lines.read;
  const [p, reports, programs, tasks, budget, txs] = await Promise.all([GET(`/projects/${id}`), GET(`/funder_reports?project_id=${id}`), GET(`/programs?project_id=${id}`),
    App.res.tasks.read ? GET(`/tasks?project_id=${id}`) : [], canBudget ? GET(`/budget_lines?project_id=${id}`) : [], App.caps.finance ? GET(`/transactions?project_id=${id}`) : null]);
  const write = canWrite('projects');
  view.appendChild(pageHead(p.name, { crumbs: [link('#/projects', 'Projects')], sub: [p.code, p.funder_name && T('Funded by {name}', { name: p.funder_name }), p.manager_name && T('Managed by {name}', { name: p.manager_name })].filter(Boolean).join(' · '),
    actions: write ? [h('button', { onclick: () => formModal({ title: 'Edit project', fields: projectFields(), values: p, onSubmit: async d => { await api('PATCH', `/projects/${p.id}`, d); invalidate('projects'); rerender(); } }) }, 'Edit'),
      deleteBtn('projects', p.id, 'project', () => { location.hash = '#/projects'; })] : null }));
  view.appendChild(h('div', { class: 'stats' }, stat('Status', statusBadge('projects', p.status), `${fmtDate(p.start_date)} → ${fmtDate(p.end_date)}`),
    canBudget ? stat('Budget', money(p.budget)) : null, canBudget ? stat('Spent', money(p.spent), p.pending_spend ? T('{amount} awaiting approval', { amount: money(p.pending_spend) }) : null, { warn: p.spent > p.budget }) : null,
    canBudget ? stat('Remaining', money(p.budget - p.spent), null, { warn: p.budget - p.spent < 0 }) : null,
    canBudget ? stat('Funding received', money(p.received)) : null, p.end_date && p.status !== 'completed' ? stat('Time left', countdown(p.end_date)) : null));

  const left = h('div'); const right = h('div');
  // Funder reports
  const rw = canWrite('funder_reports');
  const reportFields = [{ name: 'title', label: 'Report', required: true, full: true, placeholder: 'e.g. Interim report, Final report, Financial claim' },
    { name: 'due_date', label: 'Due date', type: 'date' }, { name: 'assigned_to', label: 'Assigned to', type: 'select', options: opt.assignees },
    { name: 'status', label: 'Status', type: 'select', options: statusOptions('funder_reports'), required: true }, { name: 'submitted_date', label: 'Submitted on', type: 'date' },
    { name: 'notes', label: 'Notes', type: 'textarea' }];
  left.appendChild(card('Reporting to the funder', table([
    { label: 'Due', render: r => countdown(r.due_date, { done: ['submitted', 'accepted'].includes(r.status) }) }, { label: 'Report', key: 'title' },
    { label: 'Assigned', key: 'assigned_name' }, { label: 'Status', render: r => statusBadge('funder_reports', r.status) }, { label: 'Submitted', render: r => fmtDate(r.submitted_date) }
  ], reports, { empty: 'No reporting deadlines yet. Add the interim and final reports the funder requires.',
    onClick: r => (rw || r.assigned_to === App.me.id) && formModal({ title: 'Funder report', values: r,
      fields: rw ? reportFields : reportFields.filter(f => ['status', 'submitted_date', 'notes'].includes(f.name)).map(f => (f.name === 'status' ? { ...f, options: statusOptions('funder_reports', ['pending', 'in_progress', 'submitted']) } : f)),
      onSubmit: async d => { await api('PATCH', `/funder_reports/${r.id}`, d); rerender(); } }) }),
  rw ? h('button', { class: 'small', onclick: () => formModal({ title: 'Add reporting deadline', fields: reportFields, values: { status: 'pending', project_id: p.id },
    onSubmit: async d => { await api('POST', '/funder_reports', { ...d, project_id: p.id }); rerender(); } }) }, '+ Report') : null));

  // Budget
  if (canBudget) {
    const bw = canWrite('budget_lines');
    const cats = App.settings.expense_categories;
    const bFields = [{ name: 'category', label: 'Category', type: 'select', options: opt.list(cats), required: true, help: 'Expenses with the same category count against this line.' },
      { name: 'amount', label: 'Budgeted amount ($)', type: 'money', required: true }, { name: 'notes', label: 'Notes', type: 'textarea' }];
    const tb = budget.reduce((a, b) => a + b.amount, 0), ts = budget.reduce((a, b) => a + b.spent, 0);
    left.appendChild(card('Budget vs. actual', table([
      { label: 'Category', key: 'category' }, { label: 'Budget', num: true, key: 'amount', render: b => money(b.amount) },
      { label: 'Spent', num: true, key: 'spent', render: b => money(b.spent) }, { label: 'Remaining', num: true, key: 'rem', render: b => h('span', { style: { color: b.amount - b.spent < 0 ? 'var(--red)' : null } }, money(b.amount - b.spent)) },
      { label: 'Used', render: b => h('div', { style: { width: '120px' } }, progressBar(b.spent, b.amount, { label: false, over: b.spent > b.amount })) }
    ], budget, { empty: 'No budget lines. Break the budget down by category to track spending.',
      onClick: bw ? b => formModal({ title: 'Edit budget line', fields: bFields, values: b, onSubmit: async d => { await api('PATCH', `/budget_lines/${b.id}`, d); rerender(); } }) : null,
      footer: budget.length ? { category: 'Total', amount: money(tb), spent: money(ts), rem: money(tb - ts) } : null }),
    bw ? h('button', { class: 'small', onclick: () => formModal({ title: 'Add budget line', fields: bFields, onSubmit: async d => { await api('POST', '/budget_lines', { ...d, project_id: p.id }); rerender(); } }) }, '+ Budget line') : null));
  }

  if (App.res.tasks.read) left.appendChild(card('Tasks', taskMiniList(tasks), canWrite('tasks') ? h('button', { class: 'small', onclick: () => newTask({ project_id: p.id }) }, '+ Task') : null));
  if (txs) left.appendChild(card('Recent transactions', table([{ label: 'Date', render: r => fmtDate(r.date) }, { label: 'Description', render: r => r.description || r.category },
    { label: 'Vendor / funder', render: r => r.vendor_name || r.funder_name || '—' }, { label: 'Status', render: r => statusBadge('transactions', r.status) },
    { label: 'Amount', num: true, render: r => h('span', { style: { color: r.kind === 'income' ? 'var(--green)' : null } }, (r.kind === 'income' ? '+' : '') + money(r.total)) }], txs.slice(0, 15)),
    h('a', { class: 'btn small', href: `#/finance?project_id=${p.id}` }, 'All transactions')));
  left.appendChild(documentsCard('projects', p));
  left.appendChild(commentsBox('projects', p.id));

  right.appendChild(card('About', kv([['Funder', p.funder_id ? link(`#/funders/${p.funder_id}`, p.funder_name) : '—'], ['Manager', p.manager_name],
    ['Description', p.description ? h('div', { class: 'prewrap' }, p.description) : '—'], ['Objectives', p.objectives ? h('div', { class: 'prewrap' }, p.objectives) : '—']])));
  right.appendChild(card('Community programs', programs.length ? h('ul', { class: 'list' }, programs.map(pr => h('li', null, h('div', { class: 'grow' },
    h('a', { class: 'title', href: `#/programs/${pr.id}` }, pr.name), h('div', { class: 'meta' }, T('{n} sessions · {att} attendance', { n: pr.session_count, att: num(pr.total_attendance) }))), statusBadge('programs', pr.status))))
    : h('div', { class: 'muted' }, 'No programs linked.'), canWrite('programs') ? h('button', { class: 'small', onclick: () => newProgram({ project_id: p.id }) }, '+ Program') : null));
  view.appendChild(h('div', { class: 'grid side' }, left, right));
});

// ======================= PROGRAMS =======================
const programFields = () => [
  { name: 'name', label: 'Program name', required: true, full: true, placeholder: 'e.g. Newcomer Youth Mentorship' },
  { name: 'project_id', label: 'Funded under project', type: 'select', options: opt.projects },
  { name: 'coordinator_id', label: 'Coordinator', type: 'select', options: opt.assignees },
  { name: 'status', label: 'Status', type: 'select', options: statusOptions('programs'), required: true },
  { name: 'location', label: 'Location' },
  { name: 'start_date', label: 'Start date', type: 'date' }, { name: 'end_date', label: 'End date', type: 'date' },
  { name: 'target_participants', label: 'Target number of participants', type: 'number' },
  { name: 'description', label: 'Description', type: 'textarea' }
];
function newProgram(defaults = {}) {
  formModal({ title: 'New community program', fields: programFields(), values: { status: 'upcoming', ...defaults },
    onSubmit: async d => { const p = await api('POST', '/programs', d); invalidate('programs'); location.hash = `#/programs/${p.id}`; } });
}
route('/programs', async (view, _p, q) => {
  const rows = await GET('/programs');
  const t = q.tab || 'current';
  const tabsDef = [{ key: 'current', label: 'Running' }, { key: 'upcoming', label: 'Upcoming' }, { key: 'completed', label: 'Completed' }, { key: 'all', label: 'All' }];
  view.appendChild(pageHead('Community programs', { sub: 'The services and activities we deliver to the community, with attendance and volunteer hours for reporting.',
    actions: canWrite('programs') ? h('button', { class: 'primary', onclick: () => newProgram() }, '+ New program') : null }));
  view.appendChild(tabs(tabsDef.map(x => ({ ...x, query: { tab: x.key }, count: rows.filter(r => x.key === 'all' || r.status === x.key).length })), t, '#/programs'));
  view.appendChild(card(null, table([
    { label: 'Program', render: r => h('div', null, h('b', null, r.name), h('div', { class: 'muted' }, [r.project_name, r.location].filter(Boolean).join(' · '))) },
    { label: 'Coordinator', key: 'coordinator_name' }, { label: 'Dates', render: r => `${fmtDate(r.start_date)} → ${fmtDate(r.end_date)}` },
    { label: 'Status', render: r => statusBadge('programs', r.status) }, { label: 'Sessions', num: true, key: 'session_count' },
    { label: 'Participants', render: r => h('div', { style: { width: '140px' } }, progressBar(r.unique_participants, r.target_participants, { label: false }), h('div', { class: 'progress-label' }, `${num(r.unique_participants)}${r.target_participants ? ' / ' + T('{n} target', { n: num(r.target_participants) }) : ''}`)) },
    { label: 'Total attendance', num: true, render: r => num(r.total_attendance) }
  ], rows.filter(r => t === 'all' || r.status === t), { onClick: r => { location.hash = `#/programs/${r.id}`; }, empty: 'No programs in this view.' })));
});
route('/programs/:id', async (view, { id }) => {
  const [p, sessions] = await Promise.all([GET(`/programs/${id}`), GET(`/program_sessions?program_id=${id}`)]);
  const sFields = [{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'title', label: 'Session / activity', placeholder: 'e.g. Workshop: CV writing' },
    { name: 'attendance', label: 'Total attendance', type: 'number', min: 0 }, { name: 'new_participants', label: 'First-time participants', type: 'number', min: 0, help: 'Used to count unique people reached.' },
    { name: 'volunteers', label: 'Volunteers', type: 'number', min: 0 }, { name: 'volunteer_hours', label: 'Volunteer hours', type: 'number', step: '0.5', min: 0 },
    { name: 'notes', label: 'Notes, outcomes, testimonials', type: 'textarea' }];
  view.appendChild(pageHead(p.name, { crumbs: [link('#/programs', 'Programs')], sub: [p.project_name, p.location, p.coordinator_name && T('Coordinator: {name}', { name: p.coordinator_name })].filter(Boolean).join(' · '),
    actions: [h('button', { class: 'primary', onclick: () => formModal({ title: 'Log a session', fields: sFields, values: { date: todayStr() }, onSubmit: async d => { await api('POST', '/program_sessions', { ...d, program_id: p.id }); rerender(); } }) }, '+ Log session'),
      canWrite('programs') ? h('button', { onclick: () => formModal({ title: 'Edit program', fields: programFields(), values: p, onSubmit: async d => { await api('PATCH', `/programs/${p.id}`, d); invalidate('programs'); rerender(); } }) }, 'Edit') : null,
      canWrite('programs') ? deleteBtn('programs', p.id, 'program', () => { location.hash = '#/programs'; }) : null] }));
  view.appendChild(h('div', { class: 'stats' }, stat('Status', statusBadge('programs', p.status), `${fmtDate(p.start_date)} → ${fmtDate(p.end_date)}`),
    stat('Sessions held', p.session_count), stat('People reached', num(p.unique_participants), p.target_participants ? T('target {n}', { n: num(p.target_participants) }) : null),
    stat('Total attendance', num(p.total_attendance)), stat('Volunteer hours', num(p.volunteer_hours))));
  view.appendChild(card('Sessions & attendance', table([{ label: 'Date', render: r => fmtDate(r.date) }, { label: 'Session', key: 'title' },
    { label: 'Attendance', num: true, key: 'attendance' }, { label: 'New', num: true, key: 'new_participants' }, { label: 'Volunteers', num: true, key: 'volunteers' },
    { label: 'Vol. hours', num: true, key: 'volunteer_hours' }, { label: 'Notes', render: r => h('span', { class: 'muted' }, (r.notes || '').slice(0, 80)) }, { label: 'Logged by', key: 'created_name' }],
  sessions, { empty: 'No sessions logged yet.', onClick: r => formModal({ title: 'Edit session', fields: sFields, values: r, onSubmit: async d => { await api('PATCH', `/program_sessions/${r.id}`, d); rerender(); } }) })));
  if (p.description) view.appendChild(card('Description', h('div', { class: 'prewrap' }, p.description)));
});

// ======================= TASKS =======================
const TASK_COLS = ['todo', 'in_progress', 'blocked', 'submitted', 'done'];
const taskFields = () => [
  { name: 'title', label: 'Task', required: true, full: true },
  { name: 'assigned_to', label: 'Assign to', type: 'select', options: opt.assignees },
  { name: 'due_date', label: 'Due date', type: 'date' },
  { name: 'project_id', label: 'Project', type: 'select', options: opt.projects },
  { name: 'application_id', label: 'Funding application', type: 'select', options: opt.applications },
  { name: 'priority', label: 'Priority', type: 'select', options: statusOptions('priority'), required: true },
  { name: 'status', label: 'Status', type: 'select', options: statusOptions('tasks'), required: true },
  { name: 'description', label: 'Instructions / details', type: 'textarea' }
];
function newTask(defaults = {}) {
  formModal({ title: 'New task', fields: taskFields(), values: { priority: 'normal', status: 'todo', ...defaults },
    onSubmit: async d => { await api('POST', '/tasks', d); toast('Task created and assignee notified'); rerender(); } });
}
function taskMiniList(tasks) {
  if (!tasks.length) return h('div', { class: 'muted' }, 'No tasks.');
  return h('ul', { class: 'list' }, tasks.map(t => h('li', null, h('div', { class: 'grow' }, h('a', { class: 'title', href: `#/tasks/${t.id}` }, t.title),
    h('div', { class: 'meta' }, t.assigned_name || 'Unassigned')), statusBadge('tasks', t.status), dueText(t.due_date, t.status === 'done'))));
}
function allowedTaskStatuses(t) {
  if (canWrite('tasks')) return TASK_COLS;
  if (ownerFields('tasks') && t.assigned_to === App.me.id) return ['todo', 'in_progress', 'blocked', 'submitted'];
  return [];
}
async function moveTask(t, status) {
  try { await api('PATCH', `/tasks/${t.id}`, { status }); toast(T('Moved to {status}', { status: tr(STATUS.tasks[status][0]) })); rerender(); } catch (e) { toast(e.message, true); }
}
route('/tasks', async (view, _p, q) => {
  const [rows, people] = await Promise.all([GET('/tasks'), lookup('users')]);
  const projects = [...new Map(rows.filter(r => r.project_id).map(r => [r.project_id, r.project_name])).entries()];
  const filtered = rows.filter(r => (!q.mine || r.assigned_to === App.me.id) && (!q.who || String(r.assigned_to) === q.who) &&
    (!q.project || String(r.project_id) === q.project) && (!q.q || r.title.toLowerCase().includes(q.q.toLowerCase())));
  const mode = q.view || 'board';
  view.appendChild(pageHead('Tasks', { sub: canWrite('tasks') ? 'Assign work and follow it from “To do” to “Submitted for review” to “Done”. Drag cards between columns.' : 'Your assigned work. Move a task to “Submitted for review” when it is ready — your manager will mark it done.',
    actions: [h('a', { class: 'btn' + (mode === 'board' ? ' primary' : ''), href: '#/tasks' + qs({ ...q, view: 'board' }) }, 'Board'),
      h('a', { class: 'btn' + (mode === 'list' ? ' primary' : ''), href: '#/tasks' + qs({ ...q, view: 'list' }) }, 'List'),
      canWrite('tasks') ? h('button', { class: 'primary', onclick: () => newTask() }, '+ New task') : null] }));
  view.appendChild(h('div', { class: 'filters' }, h('input', { placeholder: 'Search…', value: q.q || '', onchange: e => setQuery({ q: e.target.value }) }),
    h('label', { class: 'row-flex' }, h('input', { type: 'checkbox', checked: !!q.mine, onchange: e => setQuery({ mine: e.target.checked ? '1' : '', who: '' }) }), 'Only mine'),
    canWrite('tasks') ? h('select', { onchange: e => setQuery({ who: e.target.value, mine: '' }) }, h('option', { value: '' }, 'Everyone'),
      people.filter(u => u.role !== 'board').map(u => h('option', { value: u.id, selected: q.who === String(u.id) }, u.name))) : null,
    h('select', { onchange: e => setQuery({ project: e.target.value }) }, h('option', { value: '' }, 'All projects'), projects.map(([id, n]) => h('option', { value: id, selected: q.project === String(id) }, n)))));

  if (mode === 'list') {
    view.appendChild(card(null, table([{ label: 'Task', render: r => h('b', null, r.title) }, { label: 'Assigned to', key: 'assigned_name' },
      { label: 'Project', render: r => r.project_name || r.application_title || '—' }, { label: 'Priority', render: r => statusBadge('priority', r.priority) },
      { label: 'Status', render: r => statusBadge('tasks', r.status) }, { label: 'Due', render: r => dueText(r.due_date, r.status === 'done') }],
    filtered, { onClick: r => { location.hash = `#/tasks/${r.id}`; } })));
    return;
  }
  const board = h('div', { class: 'board' });
  for (const s of TASK_COLS) {
    const items = filtered.filter(r => r.status === s).slice(0, s === 'done' ? 30 : 500);
    const col = h('div', { class: 'column', 'data-status': s },
      h('div', { class: 'column-head' }, h('span', null, STATUS.tasks[s][0]), h('span', { class: 'muted' }, filtered.filter(r => r.status === s).length)),
      items.map(t => h('div', { class: 'tcard' + (t.priority === 'high' ? ' high' : ''), draggable: allowedTaskStatuses(t).length ? 'true' : null,
        ondragstart: e => e.dataTransfer.setData('text/plain', String(t.id)), onclick: () => { location.hash = `#/tasks/${t.id}`; } },
        h('div', { class: 't' }, t.title), h('div', { class: 'meta' }, h('span', null, '👤 ', t.assigned_name || 'Unassigned'),
          t.due_date ? dueText(t.due_date, t.status === 'done') : null, t.comment_count ? h('span', null, `💬 ${t.comment_count}`) : null),
        t.project_name ? h('div', { class: 'meta', style: { marginTop: '4px' } }, t.project_name) : null)));
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drop'); });
    col.addEventListener('dragleave', () => col.classList.remove('drop'));
    col.addEventListener('drop', e => {
      e.preventDefault(); col.classList.remove('drop');
      const t = rows.find(r => String(r.id) === e.dataTransfer.getData('text/plain'));
      if (!t || t.status === s) return;
      if (!allowedTaskStatuses(t).includes(s)) { toast(s === 'done' ? 'Only your manager can mark a task done. Submit it for review instead.' : 'You cannot move this task.', true); return; }
      moveTask(t, s);
    });
    board.appendChild(col);
  }
  view.appendChild(board);
});
route('/tasks/:id', async (view, { id }) => {
  const t = await GET(`/tasks/${id}`);
  const write = canWrite('tasks');
  const statuses = allowedTaskStatuses(t);
  view.appendChild(pageHead(t.title, { crumbs: [link('#/tasks', 'Tasks')],
    actions: write ? [h('button', { onclick: () => formModal({ title: 'Edit task', fields: taskFields(), values: t, onSubmit: async d => { await api('PATCH', `/tasks/${t.id}`, d); rerender(); } }) }, 'Edit'),
      deleteBtn('tasks', t.id, 'task', () => { location.hash = '#/tasks'; })] : null }));
  const steps = ['todo', 'in_progress', 'submitted', 'done'];
  const idx = steps.indexOf(t.status);
  view.appendChild(h('div', { class: 'card' }, h('div', { class: 'stepper' }, steps.map((s, i) => {
    const cls = `step${i < idx ? ' done' : ''}${i === idx ? ' current' : ''}`;
    return statuses.includes(s) && s !== t.status ? h('button', { class: cls, onclick: () => moveTask(t, s) }, STATUS.tasks[s][0]) : h('div', { class: cls }, STATUS.tasks[s][0]);
  })), h('div', { class: 'row-flex mt' },
    t.status === 'blocked' ? h('span', { class: 'badge red' }, 'Blocked') : null,
    statuses.includes('blocked') && t.status !== 'blocked' ? h('button', { class: 'small', onclick: () => moveTask(t, 'blocked') }, '⚠ I am blocked') : null,
    write && t.status === 'submitted' ? [h('button', { class: 'small primary', onclick: () => moveTask(t, 'done') }, '✓ Approve & mark done'), h('button', { class: 'small', onclick: () => moveTask(t, 'in_progress') }, '↩ Send back')] : null)));
  view.appendChild(h('div', { class: 'grid side mt' }, h('div', null,
    t.description ? card('Instructions', h('div', { class: 'prewrap' }, t.description)) : null, commentsBox('tasks', t.id)),
  card('Details', kv([['Assigned to', t.assigned_name || 'Unassigned'], ['Assigned by', t.created_name], ['Priority', statusBadge('priority', t.priority)],
    ['Due', dueText(t.due_date, t.status === 'done')], ['Project', t.project_id ? link(`#/projects/${t.project_id}`, t.project_name) : '—'],
    ['Application', t.application_id ? link(`#/applications/${t.application_id}`, t.application_title) : '—'],
    ['Created', fmtDateTime(t.created_at)], ['Completed', t.completed_at ? fmtDateTime(t.completed_at) : '—']]))));
});
