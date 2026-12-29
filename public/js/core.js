'use strict';
/* Core helpers: DOM, API, formatting, modals, tables, router, layout. */

const App = { me: null, caps: {}, res: {}, settings: {}, roles: {}, lookups: {}, unread: 0 };

// ---------- i18n ----------
// UI text is written in English in the code; FR (js/i18n-fr.js) maps it to French.
// Plain literal strings passed to h() are translated automatically; text built
// from variables uses T('Template with {name}', { name }).
let LANG = localStorage.getItem('lang') || 'fr';
const LOCALE = () => (LANG === 'fr' ? 'fr-CA' : 'en-CA');
function tr(s) {
  if (LANG !== 'fr' || typeof s !== 'string') return s;
  const hit = FR[s];
  if (hit !== undefined) return hit;
  const m = s.match(/^(\s+)?(.*?)(\s+)?$/s);
  if ((m[1] || m[3]) && FR[m[2]] !== undefined) return (m[1] || '') + FR[m[2]] + (m[3] || '');
  for (const [re, fn] of FR_PATTERNS) { const m = s.match(re); if (m) return fn(...m.slice(1)); }
  return s;
}
function T(s, params) {
  let out = tr(s);
  if (params) out = out.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? ''));
  return out;
}
function setLang(lang, { save = true } = {}) {
  LANG = lang === 'en' ? 'en' : 'fr';
  localStorage.setItem('lang', LANG);
  document.documentElement.lang = LANG;
  moneyFmt = new Intl.NumberFormat(LOCALE(), { style: 'currency', currency: 'CAD' });
  if (save && App.me) api('PATCH', '/auth/lang', { lang: LANG }).catch(() => {});
}
function langSwitch() {
  return h('div', { class: 'lang-switch' }, ['fr', 'en'].map(l => h('button', { class: LANG === l ? 'on' : null,
    onclick: () => { if (LANG === l) return; setLang(l); App.me ? (renderShell(), render()) : renderLogin(); } }, l.toUpperCase())));
}

// ---------- DOM ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (k === 'placeholder' || k === 'title' || k === 'aria-label' || k === 'alt') el.setAttribute(k, tr(v));
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(typeof k === 'string' ? tr(k) : String(k)));
  }
  return el;
}
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
const $ = sel => document.querySelector(sel);

// ---------- API ----------
async function api(method, url, body) {
  const opts = { method, headers: { 'X-AICNB': '1' }, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  opts.headers['X-Lang'] = LANG;
  const res = await fetch('/api' + url, opts);
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && !url.startsWith('/auth/login')) { App.me = null; location.hash = '#/login'; throw new Error('Please sign in.'); }
  if (!res.ok) {
    const e = new Error(tr((data && data.error) || T('Request failed ({n})', { n: res.status })));
    e.status = res.status; e.data = data || {};
    throw e;
  }
  return data;
}
const GET = url => api('GET', url);
function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj || {})) if (v !== '' && v != null) p.set(k, v);
  const s = p.toString();
  return s ? '?' + s : '';
}

// ---------- formatting ----------
let moneyFmt = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });
function money(v) { return v == null ? '—' : moneyFmt.format(v); }
function num(v) { return v == null ? '—' : new Intl.NumberFormat(LOCALE()).format(v); }
function todayStr() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d.length === 10 ? d + 'T12:00:00' : d.replace(' ', 'T') + (d.includes('Z') || d.includes('+') ? '' : 'Z'));
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString(LOCALE(), { year: 'numeric', month: 'short', day: 'numeric' });
}
function fmtDateTime(d) {
  if (!d) return '—';
  const dt = new Date(d.replace(' ', 'T') + (d.includes('Z') || d.includes('+') ? '' : 'Z'));
  return dt.toLocaleString(LOCALE(), { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function timeAgo(d) {
  if (!d) return '';
  const dt = new Date(d.replace(' ', 'T') + (d.includes('Z') || d.includes('+') ? '' : 'Z'));
  const s = (Date.now() - dt.getTime()) / 1000;
  if (s < 60) return tr('just now');
  if (s < 3600) return T('{n} min ago', { n: Math.floor(s / 60) });
  if (s < 86400) return T('{n} h ago', { n: Math.floor(s / 3600) });
  if (s < 86400 * 7) return T('{n} d ago', { n: Math.floor(s / 86400) });
  return fmtDate(d);
}
function daysLeft(date) {
  if (!date) return null;
  return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(todayStr() + 'T00:00:00Z')) / 864e5);
}
function countdown(date, { big = false, done = false } = {}) {
  const d = daysLeft(date);
  if (d == null) return h('span', { class: 'muted' }, 'No deadline');
  if (done) return h('span', { class: `countdown grey${big ? ' big' : ''}` }, h('small', null, fmtDate(date)));
  const color = d < 0 ? 'red' : d <= 3 ? 'red' : d <= 14 ? 'orange' : 'green';
  const label = d < 0 ? 'days overdue' : d === 0 ? 'due today' : d === 1 ? 'day left' : 'days left';
  return h('span', { class: `countdown ${color}${big ? ' big' : ''}`, title: fmtDate(date) },
    h('b', null, d === 0 ? '!' : Math.abs(d)), h('small', null, label));
}
function dueText(date, done) {
  const d = daysLeft(date);
  if (d == null) return h('span', { class: 'muted' }, '—');
  if (done) return h('span', null, fmtDate(date));
  const cls = d < 0 ? 'red' : d <= 3 ? 'red' : d <= 7 ? 'orange' : '';
  const txt = d < 0 ? T('{n}d overdue', { n: -d }) : d === 0 ? tr('Today') : d === 1 ? tr('Tomorrow') : T('in {n}d', { n: d });
  return h('span', { title: fmtDate(date) }, fmtDate(date), ' ', h('span', { class: `badge ${cls}` }, txt));
}

// Status vocabularies used across pages.
const STATUS = {
  applications: {
    prospect: ['Prospect', ''], drafting: ['Drafting', 'blue'], internal_review: ['Internal review', 'orange'],
    submitted: ['Submitted', 'brand'], under_review: ['Under funder review', 'brand'], approved: ['Approved', 'green'],
    declined: ['Declined', 'red'], withdrawn: ['Withdrawn', '']
  },
  projects: { upcoming: ['Upcoming', 'blue'], current: ['Current', 'green'], on_hold: ['On hold', 'orange'], completed: ['Completed', ''] },
  programs: { upcoming: ['Upcoming', 'blue'], current: ['Running', 'green'], completed: ['Completed', ''] },
  tasks: { todo: ['To do', ''], in_progress: ['In progress', 'blue'], submitted: ['Submitted for review', 'orange'], done: ['Done', 'green'], blocked: ['Blocked', 'red'] },
  funder_reports: { pending: ['Not started', ''], in_progress: ['In progress', 'blue'], submitted: ['Submitted', 'brand'], accepted: ['Accepted', 'green'] },
  transactions: { pending: ['Awaiting approval', 'orange'], approved: ['Approved – to pay', 'blue'], paid: ['Paid', 'green'], rejected: ['Rejected', 'red'], expected: ['Expected', 'blue'], received: ['Received', 'green'] },
  priority: { low: ['Low', ''], normal: ['Normal', ''], high: ['High', 'red'] }
};
function statusBadge(kind, value) {
  const s = (STATUS[kind] || {})[value];
  return h('span', { class: `badge ${s ? s[1] : ''}` }, s ? s[0] : (value || '—'));
}
function statusOptions(kind, only) {
  return Object.entries(STATUS[kind]).filter(([k]) => !only || only.includes(k)).map(([value, [label]]) => ({ value, label }));
}
const FUNDER_TYPES = ['Federal government', 'Provincial government', 'Municipal government', 'Foundation', 'Corporate', 'Community organization', 'Individual donor', 'Other'];

function progressBar(done, total, { label = true, over = false } = {}) {
  const pct = total ? Math.min(100, Math.round(100 * done / total)) : 0;
  return h('div', null,
    h('div', { class: `progress${over ? ' over' : pct >= 90 ? ' warn' : ''}` }, h('div', { style: { width: pct + '%' } })),
    label ? h('div', { class: 'progress-label' }, total ? `${done}/${total} · ${pct} %`.replace(' %', LANG === 'fr' ? ' %' : '%') : 'No checklist yet') : null);
}

// ---------- toasts & modals ----------
function toast(msg, err) {
  const el = h('div', { class: 'toast' + (err ? ' err' : '') }, tr(msg));
  $('#toast-root').appendChild(el);
  setTimeout(() => el.remove(), err ? 6000 : 3000);
}
function closeModal() { clear($('#modal-root')); }
function modal({ title, body, footer, wide }) {
  closeModal();
  const m = h('div', { class: 'modal', style: wide ? { width: 'min(900px,100%)' } : null },
    h('header', null, h('h2', null, title), h('button', { onclick: closeModal, 'aria-label': 'Close' }, '×')),
    h('div', { class: 'body' }, body), footer ? h('footer', null, footer) : null);
  const bg = h('div', { class: 'modal-bg', onmousedown: e => { if (e.target === bg) closeModal(); } }, m);
  $('#modal-root').appendChild(bg);
  const first = m.querySelector('input:not([type=checkbox]), select, textarea');
  if (first) setTimeout(() => first.focus(), 30);
  return m;
}
function confirmBox(message, { okLabel = 'Confirm', danger = false } = {}) {
  return new Promise(resolve => {
    modal({ title: 'Please confirm', body: h('p', null, message), footer: [
      h('button', { onclick: () => { closeModal(); resolve(false); } }, 'Cancel'),
      h('button', { class: danger ? 'primary danger' : 'primary', style: danger ? { background: 'var(--red)', borderColor: 'var(--red)' } : null, onclick: () => { closeModal(); resolve(true); } }, okLabel)
    ] });
  });
}

/*
 * Field spec: { name, label, type: text|textarea|number|money|date|select|email|password|checkbox,
 *   options: [{value,label}] | async () => options, required, full, help, placeholder }
 */
async function buildField(f, value) {
  let input;
  const id = 'f_' + f.name;
  if (f.type === 'textarea') { input = h('textarea', { id, name: f.name, placeholder: f.placeholder }); input.value = value ?? ''; }
  else if (f.type === 'select') {
    let opts = typeof f.options === 'function' ? await f.options() : f.options;
    input = h('select', { id, name: f.name },
      f.required && value != null ? null : h('option', { value: '' }, f.placeholder || '— Select —'),
      opts.map(o => h('option', { value: o.value, selected: String(o.value) === String(value ?? '') }, o.label)));
  } else if (f.type === 'checkbox') {
    input = h('input', { id, type: 'checkbox', name: f.name, checked: !!value });
  } else {
    const type = f.type === 'money' ? 'number' : (f.type || 'text');
    input = h('input', { id, name: f.name, type, value: value ?? '', placeholder: f.placeholder,
      step: f.type === 'money' ? '0.01' : f.step, min: f.min, list: f.list });
  }
  if (f.disabled) input.disabled = true;
  if (f.onInput) input.addEventListener('input', f.onInput);
  return h('label', { class: 'field' + (f.full || f.type === 'textarea' ? ' full' : '') },
    h('span', null, f.label, f.required ? h('b', { class: 'req' }, ' *') : null), input,
    f.help ? h('div', { class: 'help' }, f.help) : null);
}
function readForm(form, fields) {
  const out = {};
  for (const f of fields) {
    if (f.disabled) continue;
    const el = form.querySelector(`[name="${f.name}"]`);
    if (!el) continue;
    if (f.type === 'checkbox') out[f.name] = el.checked;
    else out[f.name] = el.value === '' ? null : el.value;
  }
  return out;
}
async function formModal({ title, fields, values = {}, submitLabel = 'Save', onSubmit, extra, onReady }) {
  const err = h('div', { class: 'error', style: { display: 'none' } });
  const grid = h('div', { class: 'form-grid' });
  for (const f of fields) grid.appendChild(await buildField(f, values[f.name]));
  const form = h('form', null, err, grid, extra || null, h('button', { type: 'submit', style: { display: 'none' } }));
  const btn = h('button', { class: 'primary', type: 'button' }, submitLabel);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = readForm(form, fields);
    for (const f of fields) if (f.required && (data[f.name] == null || data[f.name] === '') && !f.disabled) {
      err.textContent = T('{field} is required.', { field: tr(f.label) }); err.style.display = 'block'; return;
    }
    btn.disabled = true;
    try { await onSubmit(data, form); closeModal(); }
    catch (ex) { err.textContent = tr(ex.message); err.style.display = 'block'; btn.disabled = false; }
  });
  modal({ title, body: form, footer: [h('button', { type: 'button', onclick: closeModal }, 'Cancel'), btn] });
  btn.addEventListener('click', e => { e.preventDefault(); form.requestSubmit(); });
  if (onReady) onReady(form);
  return form;
}

// ---------- lookups (cached select options) ----------
async function lookup(name, force) {
  if (App.lookups[name] && !force) return App.lookups[name];
  const url = { users: '/directory', funders: '/funders', projects: '/projects', vendors: '/vendors', applications: '/applications', programs: '/programs' }[name];
  App.lookups[name] = await GET(url);
  return App.lookups[name];
}
function invalidate(...names) { for (const n of names) delete App.lookups[n]; }
const opt = {
  users: async (roles) => (await lookup('users')).filter(u => !roles || roles.includes(u.role)).map(u => ({ value: u.id, label: `${u.name} — ${tr(App.roles[u.role] || u.role_label)}` })),
  assignees: () => opt.users(['ceo', 'admin', 'finance', 'pm', 'intern']),
  funders: async () => (await lookup('funders')).map(f => ({ value: f.id, label: f.name })),
  projects: async () => (await lookup('projects')).map(p => ({ value: p.id, label: p.name + (p.status === 'completed' ? ' ' + tr('(completed)') : '') })),
  vendors: async () => (await lookup('vendors')).map(v => ({ value: v.id, label: `${v.name}${v.type === 'contractor' ? ' ' + tr('(contractor)') : ''}` })),
  applications: async () => (await lookup('applications')).map(a => ({ value: a.id, label: a.title })),
  list: arr => arr.map(x => ({ value: x, label: x }))
};

// ---------- tables, tabs ----------
function table(cols, rows, { onClick, empty = 'Nothing here yet.', footer } = {}) {
  if (!rows.length) return h('div', { class: 'empty' }, empty);
  return h('div', { class: 'table-wrap' }, h('table', null,
    h('thead', null, h('tr', null, cols.map(c => h('th', { class: c.num ? 'num' : null }, c.label)))),
    h('tbody', null, rows.map(r => h('tr', { class: onClick ? 'clickable' : null, onclick: onClick ? () => onClick(r) : null },
      cols.map(c => h('td', { class: c.num ? 'num' : c.cls }, c.render ? c.render(r) : (r[c.key] ?? '—')))))),
    footer ? h('tfoot', null, h('tr', null, cols.map(c => h('td', { class: c.num ? 'num' : null }, footer[c.key] ?? '')))) : null));
}
function tabs(items, active, base) {
  return h('div', { class: 'tabs' }, items.map(t => h('a', { href: base + qs(t.query), class: t.key === active ? 'active' : null },
    t.label, t.count != null ? h('span', { class: 'n' }, t.count) : null)));
}
function pageHead(title, { sub, actions, crumbs } = {}) {
  return h('div', null,
    crumbs ? h('div', { class: 'crumbs' }, crumbs) : null,
    h('div', { class: 'page-head' }, h('h1', null, title), actions ? h('div', { class: 'actions' }, actions) : null,
      sub ? h('div', { class: 'sub' }, sub) : null));
}
function card(title, body, actions) {
  return h('div', { class: 'card' }, title || actions ? h('div', { class: 'card-head' }, title ? h('h2', null, title) : null,
    actions ? h('div', { class: 'actions' }, actions) : null) : null, body);
}
function stat(label, value, hint, { href, warn } = {}) {
  return h(href ? 'a' : 'div', { class: 'stat' + (warn ? ' warn' : ''), href }, h('div', { class: 'label' }, label),
    h('div', { class: 'value' }, value), hint ? h('div', { class: 'hint' }, hint) : null);
}
function kv(pairs) { return h('dl', { class: 'kv' }, pairs.filter(Boolean).map(([k, v]) => [h('dt', null, k), h('dd', null, v ?? '—')])); }
function link(href, text) { return h('a', { href, onclick: e => e.stopPropagation() }, text); }

function downloadCSV(filename, cols, rows) {
  const esc = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.map(c => esc(tr(c.label))).join(','), ...rows.map(r => cols.map(c => esc(c.csv ? c.csv(r) : r[c.key])).join(','))].join('\n');
  const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })), download: filename });
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- comments widget ----------
function commentsBox(entity, entityId) {
  const list = h('div', { class: 'comments' });
  const ta = h('textarea', { placeholder: 'Add a comment or progress update…', style: { minHeight: '60px' } });
  async function load() {
    const rows = await GET(`/comments${qs({ entity, entity_id: entityId })}`);
    clear(list);
    if (!rows.length) list.appendChild(h('div', { class: 'muted' }, 'No comments yet.'));
    for (const c of rows) list.appendChild(h('div', { class: 'c' }, h('div', { class: 'meta' }, h('b', null, c.user_name || 'Someone'), ' · ', timeAgo(c.created_at)), h('div', { class: 'prewrap' }, c.body)));
  }
  load();
  return card('Comments & updates', h('div', null, list, h('div', { class: 'mt' }, ta,
    h('div', { class: 'right', style: { marginTop: '8px' } }, h('button', { class: 'primary small', onclick: async () => {
      if (!ta.value.trim()) return;
      try { await api('POST', '/comments', { entity, entity_id: entityId, body: ta.value }); ta.value = ''; load(); } catch (e) { toast(e.message, true); }
    } }, 'Post')))));
}

// ---------- router & layout ----------
const routes = [];
function route(pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ re, keys, handler, ...opts });
}
function parseHash() {
  const raw = location.hash.slice(1) || '/';
  const [path, query] = raw.split('?');
  return { path: path || '/', query: Object.fromEntries(new URLSearchParams(query || '')) };
}
function setQuery(patch) {
  const { path, query } = parseHash();
  location.hash = '#' + path + qs({ ...query, ...patch });
}

const NAV = [
  { group: 'Overview' },
  { href: '#/', icon: '⌂', label: 'Dashboard', match: /^\/$/ },
  { href: '#/deadlines', icon: '⏰', label: 'Deadlines', match: /^\/deadlines/ },
  { group: 'Funding' },
  { href: '#/applications', icon: '✎', label: 'Applications', res: 'applications', match: /^\/applications/ },
  { href: '#/funders', icon: '🏛', label: 'Funders', res: 'funders', match: /^\/funders/, hideFor: ['intern'] },
  { group: 'Delivery' },
  { href: '#/projects', icon: '▣', label: 'Projects', res: 'projects', match: /^\/projects/ },
  { href: '#/programs', icon: '♥', label: 'Community programs', res: 'programs', match: /^\/programs/ },
  { href: '#/tasks', icon: '☑', label: 'Tasks', res: 'tasks', match: /^\/tasks/ },
  { group: 'Finance', cap: 'finance' },
  { href: '#/finance', icon: '$', label: 'Expenses & income', cap: 'finance', match: /^\/finance$/ },
  { href: '#/vendors', icon: '⚒', label: 'Vendors & contractors', cap: 'finance', match: /^\/vendors/ },
  { group: 'Leadership', cap: 'reports' },
  { href: '#/reports', icon: '📊', label: 'Reports', cap: 'reports', match: /^\/reports/ },
  { href: '#/team', icon: '👥', label: 'Team overview', cap: 'team', match: /^\/team/ },
  { href: '#/activity', icon: '≡', label: 'Activity log', cap: 'activity', match: /^\/activity/ },
  { href: '#/users', icon: '🔑', label: 'User accounts', cap: 'users', match: /^\/users/ },
  { href: '#/settings', icon: '⚙', label: 'Settings', cap: 'settings', match: /^\/settings/ }
];
function navVisible(n) {
  if (n.cap && !App.caps[n.cap]) return false;
  if (n.res && !(App.res[n.res] && App.res[n.res].read)) return false;
  if (n.hideFor && n.hideFor.includes(App.me.role)) return false;
  return true;
}

function renderShell() {
  const nav = h('nav', { class: 'nav' });
  const groups = [];
  let cur = null;
  for (const n of NAV) {
    if (n.group) { cur = { head: n, items: [] }; groups.push(cur); continue; }
    if (navVisible(n)) cur.items.push(n);
  }
  for (const g of groups) {
    if (!g.items.length || (g.head.cap && !App.caps[g.head.cap])) continue;
    nav.appendChild(h('div', { class: 'nav-group' }, g.head.group));
    for (const n of g.items) nav.appendChild(h('a', { href: n.href, 'data-match': n.match.source }, h('span', { class: 'ico' }, n.icon), n.label));
  }
  nav.appendChild(h('div', { class: 'nav-group' }, 'Me'));
  nav.appendChild(h('a', { href: '#/profile', 'data-match': '^\\/profile' }, h('span', { class: 'ico' }, '☺'), 'My profile'));
  nav.appendChild(h('a', { href: '#', onclick: async e => { e.preventDefault(); await api('POST', '/auth/logout'); App.me = null; location.hash = '#/login'; boot(); } }, h('span', { class: 'ico' }, '⎋'), 'Sign out'));

  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('img', { class: 'logo', src: '/img/logo.webp', alt: '' }), h('div', null, h('b', null, App.settings.org_short || 'AIAC-NB'), h('small', null, 'Administration platform'))), nav);
  const bellDot = h('span', { class: 'dot', id: 'bell-dot', style: { display: 'none' } });
  const bell = h('button', { class: 'bell', title: 'Notifications', onclick: toggleNotifications }, '🔔', bellDot);
  const top = h('header', { class: 'topbar' },
    h('button', { class: 'menu-btn', onclick: () => sidebar.classList.toggle('open') }, '☰'),
    h('div', { class: 'muted' }, App.settings.org_name), h('div', { class: 'spacer' }), langSwitch(), bell,
    h('div', { class: 'who' }, h('b', null, App.me.name), h('small', null, App.me.title || tr(App.me.role_label))));
  const main = h('main', { class: 'main' }, top, h('div', { class: 'content', id: 'content' }));
  clear($('#app')).appendChild(h('div', { class: 'shell' }, sidebar, main));
  sidebar.addEventListener('click', e => { if (e.target.closest('a')) sidebar.classList.remove('open'); });
  refreshBell();
}

async function refreshBell() {
  try {
    const rows = await GET('/notifications');
    App.notifications = rows;
    const n = rows.filter(r => !r.read).length;
    const dot = $('#bell-dot');
    if (dot) { dot.textContent = n; dot.style.display = n ? 'block' : 'none'; }
  } catch { /* ignore */ }
}
function toggleNotifications() {
  const existing = $('.dropdown');
  if (existing) { existing.remove(); return; }
  const rows = App.notifications || [];
  const dd = h('div', { class: 'dropdown' },
    h('div', { class: 'n', style: { display: 'flex' } }, h('b', null, 'Notifications'), h('span', { style: { flex: 1 } }),
      h('button', { class: 'link', onclick: async () => { await api('POST', '/notifications/read', {}); dd.remove(); refreshBell(); } }, 'Mark all read')),
    rows.length ? rows.map(r => h('a', { class: 'n' + (r.read ? '' : ' unread'), href: r.link || '#/', onclick: async () => {
      dd.remove(); await api('POST', '/notifications/read', { ids: [r.id] }); refreshBell();
    } }, msgText(r), h('small', null, timeAgo(r.created_at)))) : h('div', { class: 'n muted' }, 'You are all caught up.'));
  document.body.appendChild(dd);
  setTimeout(() => document.addEventListener('click', function off(e) { if (!dd.contains(e.target)) { dd.remove(); document.removeEventListener('click', off); } }), 0);
}

async function render() {
  if (!App.me) return;
  const { path, query } = parseHash();
  if (path === '/login') { location.hash = '#/'; return; }
  if (App.me.must_change_password && path !== '/profile') { location.hash = '#/profile'; return; }
  for (const a of document.querySelectorAll('.nav a[data-match]')) a.classList.toggle('active', new RegExp(a.dataset.match).test(path));
  const content = $('#content');
  if (!content) return;
  for (const r of routes) {
    const m = path.match(r.re);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const token = (render.token = (render.token || 0) + 1);
    const view = h('div');
    try {
      await r.handler(view, params, query);
      if (token !== render.token) return; // a newer navigation started
      clear(content).appendChild(view);
    } catch (e) {
      if (token !== render.token) return;
      clear(content).appendChild(h('div', { class: 'card' }, h('h2', null, 'Could not open this page'), h('p', { class: 'muted' }, e.message)));
    }
    return;
  }
  clear(content).appendChild(h('div', { class: 'card' }, h('h2', null, 'Page not found'), h('a', { href: '#/' }, 'Back to dashboard')));
}
function rerender() { render(); }
window.addEventListener('hashchange', () => { closeModal(); render(); });

function renderLogin() {
  const err = h('div', { class: 'error', style: { display: 'none' } });
  const email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true });
  const pw = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'primary', type: 'submit', style: { width: '100%', justifyContent: 'center' } }, 'Sign in');
  const form = h('form', { class: 'login', onsubmit: async e => {
    e.preventDefault(); btn.disabled = true; err.style.display = 'none';
    try { await api('POST', '/auth/login', { email: email.value, password: pw.value }); location.hash = '#/'; await boot(); }
    catch (ex) { err.textContent = ex.message; err.style.display = 'block'; btn.disabled = false; }
  } },
    h('img', { class: 'logo', src: '/img/logo.webp', alt: 'AIAC-NB' }), h('h1', null, 'AIAC-NB Admin Platform'),
    h('p', null, 'Association Initiatives Afro-Canadiennes du Nouveau-Brunswick'), err,
    h('label', { class: 'field' }, h('span', null, 'Email'), email),
    h('label', { class: 'field' }, h('span', null, 'Password'), pw), btn,
    h('p', { class: 'help', style: { marginTop: '14px' } }, 'Forgot your password? Ask the CEO to reset it from User accounts.'));
  clear($('#app')).appendChild(h('div', { class: 'login-wrap' }, h('div', { class: 'login-lang' }, langSwitch()), form));
  email.focus();
}

async function boot() {
  try {
    const me = await api('GET', '/auth/me');
    Object.assign(App, { me: me.user, caps: me.caps, res: me.resources, settings: me.settings, roles: me.roles, lookups: {} });
    setLang(me.user.lang || me.settings.default_lang || 'fr', { save: false });
  } catch { App.me = null; setLang(LANG, { save: false }); }
  if (!App.me) { renderLogin(); return; }
  renderShell();
  render();
}
setInterval(() => { if (App.me) refreshBell(); }, 60000);

 // Notifications and activity entries carry a message key + params so each reader sees their own language.
function msgText(row) {
  if (row.msg_key) {
    try {
      const p = JSON.parse(row.msg_params || '{}');
      for (const k of ['from', 'to']) if (p[k]) p[k] = tr(((STATUS[p.table] || {})[p[k]] || [p[k]])[0]);
      if (p.entity) p.entity = tr(p.entity);
      if (p.amount != null) p.amount = money(p.amount);
      if (p.role) p.role = tr(App.roles[p.role] || p.role);
      return T(row.msg_key, p);
    } catch { /* fall through */ }
  }
  return row.message || row.summary || '';
}
const isManager = () => ['ceo', 'admin', 'pm'].includes(App.me.role);
const canWrite = r => App.res[r] && App.res[r].write;
const ownerFields = r => (App.res[r] && App.res[r].ownerEdit) || null;
