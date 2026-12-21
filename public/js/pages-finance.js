'use strict';
/* Finance: expenses (bills & contractor receipts), income, vendors & contractors. */

const PAYMENT_METHODS = ['E-transfer', 'Cheque', 'Credit card', 'Debit', 'Direct deposit / EFT', 'Cash', 'Other'];

function expenseFields(t = {}) {
  return [
    { name: 'date', label: 'Invoice / receipt date', type: 'date', required: true },
    { name: 'vendor_id', label: 'Vendor or contractor', type: 'select', options: opt.vendors, help: t.id ? null : 'Not listed? Add it under Vendors & contractors.' },
    { name: 'project_id', label: 'Charge to project', type: 'select', options: opt.projects },
    { name: 'category', label: 'Budget category', type: 'select', options: opt.list(App.settings.expense_categories) },
    { name: 'description', label: 'Description', full: true, required: true, placeholder: 'e.g. Catering for youth workshop, March 12' },
    { name: 'reference', label: 'Invoice / receipt #' },
    { name: 'due_date', label: 'Payment due', type: 'date' },
    { name: 'subtotal', label: 'Amount before tax ($)', type: 'money', required: true },
    { name: 'tax', label: 'HST / GST ($)', type: 'money', help: T('Auto-calculated at {rate}% — edit if the receipt differs.', { rate: App.settings.tax_rate }) },
    { name: 'total', label: 'Total ($)', type: 'money', help: 'Leave blank to use amount + tax.' },
    { name: 'payment_method', label: 'Payment method', type: 'select', options: opt.list(PAYMENT_METHODS) }
  ];
}
function incomeFields() {
  return [
    { name: 'date', label: 'Date', type: 'date', required: true },
    { name: 'funder_id', label: 'From funder', type: 'select', options: opt.funders },
    { name: 'project_id', label: 'For project', type: 'select', options: opt.projects },
    { name: 'category', label: 'Type', type: 'select', options: opt.list(App.settings.income_categories) },
    { name: 'description', label: 'Description', full: true, required: true, placeholder: 'e.g. Installment 1 of 3' },
    { name: 'reference', label: 'Reference / cheque #' },
    { name: 'total', label: 'Amount ($)', type: 'money', required: true },
    { name: 'status', label: 'Status', type: 'select', options: statusOptions('transactions', ['expected', 'received']), required: true },
    { name: 'payment_method', label: 'Received by', type: 'select', options: opt.list(PAYMENT_METHODS) }
  ];
}
function autoTax(form) {
  const sub = form.querySelector('[name=subtotal]');
  const tax = form.querySelector('[name=tax]');
  if (!sub || !tax) return;
  let touched = !!tax.value;
  tax.addEventListener('input', () => { touched = true; });
  sub.addEventListener('input', () => {
    if (touched) return;
    const v = parseFloat(sub.value);
    tax.value = Number.isNaN(v) ? '' : (v * Number(App.settings.tax_rate) / 100).toFixed(2);
  });
}
function receiptInput() {
  return h('label', { class: 'field' }, h('span', null, 'Receipt or invoice (PDF or photo, optional)'),
    h('input', { type: 'file', name: 'receipt', accept: 'application/pdf,image/*' }));
}
async function uploadReceipt(id, file) {
  const fd = new FormData();
  fd.append('file', file);
  await api('POST', `/transactions/${id}/receipt`, fd);
}
function newExpense(defaults = {}) {
  formModal({ title: 'Record an expense / bill', fields: expenseFields(), values: { date: todayStr(), ...defaults }, extra: receiptInput(), onReady: autoTax,
    onSubmit: async (d, form) => {
      const t = await api('POST', '/transactions', { ...d, kind: 'expense' });
      const f = form.querySelector('[name=receipt]').files[0];
      if (f) await uploadReceipt(t.id, f);
      toast(App.me.role === 'ceo' ? 'Expense recorded' : 'Expense recorded and sent to the CEO for approval');
      rerender();
    } });
}
function newIncome() {
  formModal({ title: 'Record funding / income', fields: incomeFields(), values: { date: todayStr(), status: 'received', category: 'Grant installment' },
    onSubmit: async d => { await api('POST', '/transactions', { ...d, kind: 'income', subtotal: d.total, tax: 0 }); toast('Income recorded'); rerender(); } });
}

function txDetail(t) {
  const isCeo = App.me.role === 'ceo';
  const locked = t.kind === 'expense' && ['approved', 'paid'].includes(t.status) && !isCeo;
  const file = h('input', { type: 'file', accept: 'application/pdf,image/*', style: { display: 'none' }, onchange: async e => {
    if (!e.target.files[0]) return;
    try { await uploadReceipt(t.id, e.target.files[0]); toast('Receipt attached'); closeModal(); rerender(); } catch (ex) { toast(ex.message, true); }
  } });
  const act = async (patch, msg) => { try { await api('PATCH', `/transactions/${t.id}`, patch); toast(msg); closeModal(); rerender(); } catch (e) { toast(e.message, true); } };
  const buttons = [
    t.kind === 'expense' && t.status === 'pending' && isCeo ? [h('button', { onclick: () => act({ status: 'rejected' }, 'Rejected') }, 'Reject'), h('button', { class: 'primary', onclick: () => act({ status: 'approved' }, 'Approved') }, 'Approve')] : null,
    t.kind === 'expense' && t.status === 'approved' ? h('button', { class: 'primary', onclick: () => formModal({ title: 'Mark as paid', fields: [{ name: 'payment_method', label: 'Paid by', type: 'select', options: opt.list(PAYMENT_METHODS), required: true }, { name: 'reference', label: 'Reference / cheque #' }], values: t,
      onSubmit: async d => { await api('PATCH', `/transactions/${t.id}`, { ...d, status: 'paid' }); toast('Marked paid'); rerender(); } }) }, 'Mark paid') : null,
    t.kind === 'income' && t.status === 'expected' ? h('button', { class: 'primary', onclick: () => act({ status: 'received', date: todayStr() }, 'Marked received') }, 'Mark received') : null,
    h('button', { onclick: () => file.click() }, t.receipt_file ? 'Replace receipt' : 'Attach receipt'), file,
    !locked ? h('button', { onclick: () => {
      const fields = t.kind === 'expense' ? expenseFields(t) : incomeFields();
      formModal({ title: 'Edit', fields, values: t, onReady: autoTax, onSubmit: async d => { await api('PATCH', `/transactions/${t.id}`, t.kind === 'income' ? { ...d, subtotal: d.total, tax: 0 } : d); toast('Saved'); rerender(); } });
    } }, 'Edit') : null,
    h('button', { class: 'danger', onclick: async () => {
      if (!(await confirmBox('Delete this transaction?', { okLabel: 'Delete', danger: true }))) return;
      try { await api('DELETE', `/transactions/${t.id}`); toast('Deleted'); rerender(); } catch (e) { toast(e.message, true); }
    } }, 'Delete')
  ];
  modal({ title: t.kind === 'expense' ? 'Expense' : 'Income', body: kv([
    ['Status', statusBadge('transactions', t.status)], ['Date', fmtDate(t.date)], ['Description', t.description], ['Category', t.category],
    t.kind === 'expense' ? ['Vendor / contractor', t.vendor_name] : ['Funder', t.funder_name], ['Project', t.project_name],
    ['Reference', t.reference], t.kind === 'expense' ? ['Before tax', money(t.subtotal)] : null, t.kind === 'expense' ? ['HST / GST', money(t.tax)] : null,
    ['Total', h('b', null, money(t.total))], ['Payment method', t.payment_method], t.due_date ? ['Due', dueText(t.due_date, ['paid', 'received'].includes(t.status))] : null,
    ['Entered by', `${t.created_name || '—'} · ${fmtDateTime(t.created_at)}`],
    t.approved_name ? [t.status === 'rejected' ? 'Rejected by' : 'Approved by', `${t.approved_name} · ${fmtDateTime(t.approved_at)}`] : null,
    ['Receipt', t.receipt_file ? h('a', { href: `/api/transactions/${t.id}/receipt`, target: '_blank' }, '📎 ', t.receipt_name || 'Download') : h('span', { class: 'badge orange' }, 'Missing receipt')],
    locked ? ['', h('span', { class: 'help' }, 'Approved expenses are locked for editing. Ask the CEO if something needs correcting.')] : null
  ]), footer: buttons });
}

route('/finance', async (view, _p, q) => {
  const kind = q.kind || 'expense';
  const filter = { kind, project_id: q.project_id, status: q.status, category: q.category, vendor_id: q.vendor_id };
  const [rows, projects] = await Promise.all([GET('/transactions' + qs(filter)), lookup('projects')]);
  const list = rows.filter(r => (!q.from || r.date >= q.from) && (!q.to || r.date <= q.to) &&
    (!q.q || `${r.description} ${r.vendor_name} ${r.funder_name} ${r.reference}`.toLowerCase().includes(q.q.toLowerCase())) &&
    (!q.missing || !r.receipt_file));
  view.appendChild(pageHead('Expenses & income', { sub: 'Record bills, contractor receipts and funding received. Expenses are approved by the CEO before payment.',
    actions: [h('button', { onclick: () => downloadCSV(`aiacnb-${kind}-${todayStr()}.csv`, CSV_COLS, list) }, '⬇ Export CSV'),
      h('button', { onclick: newIncome }, '+ Income'), h('button', { class: 'primary', onclick: () => newExpense({ project_id: q.project_id }) }, '+ Expense')] }));
  view.appendChild(tabs([{ key: 'expense', label: 'Expenses & bills', query: { kind: 'expense' } }, { key: 'income', label: 'Funding & income', query: { kind: 'income' } }], kind, '#/finance'));
  const statuses = kind === 'expense' ? ['pending', 'approved', 'paid', 'rejected'] : ['expected', 'received'];
  const cats = kind === 'expense' ? App.settings.expense_categories : App.settings.income_categories;
  view.appendChild(h('div', { class: 'filters' },
    h('input', { placeholder: 'Search…', value: q.q || '', onchange: e => setQuery({ q: e.target.value }) }),
    h('select', { onchange: e => setQuery({ status: e.target.value }) }, h('option', { value: '' }, 'Any status'), statuses.map(s => h('option', { value: s, selected: q.status === s }, STATUS.transactions[s][0]))),
    h('select', { onchange: e => setQuery({ project_id: e.target.value }) }, h('option', { value: '' }, 'All projects'), projects.map(p => h('option', { value: p.id, selected: q.project_id === String(p.id) }, p.name))),
    h('select', { onchange: e => setQuery({ category: e.target.value }) }, h('option', { value: '' }, 'All categories'), cats.map(c => h('option', { value: c, selected: q.category === c }, c))),
    h('input', { type: 'date', value: q.from || '', title: 'From', onchange: e => setQuery({ from: e.target.value }) }),
    h('input', { type: 'date', value: q.to || '', title: 'To', onchange: e => setQuery({ to: e.target.value }) }),
    kind === 'expense' ? h('label', { class: 'row-flex' }, h('input', { type: 'checkbox', checked: !!q.missing, onchange: e => setQuery({ missing: e.target.checked ? '1' : '' }) }), 'Missing receipt') : null));

  const counted = list.filter(r => r.status !== 'rejected');
  const s = k => counted.reduce((a, r) => a + (r[k] || 0), 0);
  if (kind === 'expense') {
    view.appendChild(h('div', { class: 'stats' }, stat('Total (excl. rejected)', money(s('total')), T('{n} records', { n: counted.length })),
      stat('HST / GST paid', money(s('tax'))), stat('Awaiting approval', money(list.filter(r => r.status === 'pending').reduce((a, r) => a + r.total, 0)), null, { href: '#/finance?status=pending' }),
      stat('Approved – to pay', money(list.filter(r => r.status === 'approved').reduce((a, r) => a + r.total, 0)), null, { href: '#/finance?status=approved' }),
      stat('Missing receipts', list.filter(r => !r.receipt_file && r.status !== 'rejected').length, null, { href: '#/finance?missing=1', warn: list.some(r => !r.receipt_file && r.status !== 'rejected') })));
  } else {
    view.appendChild(h('div', { class: 'stats' }, stat('Received', money(list.filter(r => r.status === 'received').reduce((a, r) => a + r.total, 0))),
      stat('Expected', money(list.filter(r => r.status === 'expected').reduce((a, r) => a + r.total, 0)))));
  }
  const cols = [
    { label: 'Date', render: r => fmtDate(r.date) },
    { label: 'Description', render: r => h('div', null, h('b', null, r.description || '—'), h('div', { class: 'muted' }, [tr(r.category), r.reference && `#${r.reference}`].filter(Boolean).join(' · '))) },
    { label: kind === 'expense' ? 'Vendor / contractor' : 'Funder', render: r => (kind === 'expense' ? r.vendor_name : r.funder_name) || '—' },
    { label: 'Project', key: 'project_name' },
    kind === 'expense' ? { label: 'Tax', num: true, key: 'tax', render: r => money(r.tax) } : null,
    { label: 'Total', num: true, key: 'total', render: r => h('b', null, money(r.total)) },
    { label: 'Status', render: r => statusBadge('transactions', r.status) },
    kind === 'expense' ? { label: '', render: r => (r.receipt_file ? h('span', { title: r.receipt_name }, '📎') : h('span', { class: 'badge orange', title: 'No receipt attached' }, 'no receipt')) } : null
  ].filter(Boolean);
  view.appendChild(card(null, table(cols, list, { onClick: txDetail, empty: 'No transactions match these filters.',
    footer: list.length ? { tax: money(s('tax')), total: money(s('total')) } : null })));
});
const CSV_COLS = [{ label: 'Date', key: 'date' }, { label: 'Type', key: 'kind' }, { label: 'Description', key: 'description' }, { label: 'Category', key: 'category' },
  { label: 'Vendor', key: 'vendor_name' }, { label: 'Funder', key: 'funder_name' }, { label: 'Project', key: 'project_name' }, { label: 'Reference', key: 'reference' },
  { label: 'Subtotal', key: 'subtotal' }, { label: 'Tax', key: 'tax' }, { label: 'Total', key: 'total' }, { label: 'Status', key: 'status' },
  { label: 'Payment method', key: 'payment_method' }, { label: 'Receipt attached', csv: r => (r.receipt_file ? 'yes' : 'no') }, { label: 'Entered by', key: 'created_name' }, { label: 'Approved by', key: 'approved_name' }];

// ---------- vendors & contractors ----------
const vendorFields = () => [
  { name: 'name', label: 'Name', required: true, full: true },
  { name: 'type', label: 'Type', type: 'select', required: true, options: [{ value: 'vendor', label: 'Vendor / supplier (business)' }, { value: 'contractor', label: 'Contractor / consultant (paid for services)' }],
    help: 'Contractors are tracked for year-end T4A reporting.' },
  { name: 'contact_name', label: 'Contact person' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone' },
  { name: 'hst_number', label: 'HST / Business number' }, { name: 'address', label: 'Address', full: true }, { name: 'notes', label: 'Notes', type: 'textarea' }
];
route('/vendors', async (view, _p, q) => {
  const rows = (await GET('/vendors' + qs({ type: q.type }))).filter(v => !q.q || v.name.toLowerCase().includes(q.q.toLowerCase()));
  view.appendChild(pageHead('Vendors & contractors', { sub: 'Businesses we buy from and contractors we pay for services.',
    actions: canWrite('vendors') ? h('button', { class: 'primary', onclick: () => formModal({ title: 'New vendor / contractor', fields: vendorFields(), values: { type: 'vendor' },
      onSubmit: async d => { await api('POST', '/vendors', d); invalidate('vendors'); rerender(); } }) }, '+ New') : null }));
  view.appendChild(tabs([{ key: '', label: 'All' }, { key: 'vendor', label: 'Vendors' }, { key: 'contractor', label: 'Contractors' }].map(t => ({ ...t, query: { type: t.key } })), q.type || '', '#/vendors'));
  view.appendChild(card(null, table([{ label: 'Name', render: r => h('b', null, r.name) }, { label: 'Type', render: r => h('span', { class: 'badge ' + (r.type === 'contractor' ? 'blue' : '') }, r.type === 'contractor' ? 'Contractor' : 'Vendor') },
    { label: 'Contact', render: r => [r.contact_name, r.email, r.phone].filter(Boolean).join(' · ') || '—' }, { label: 'HST #', key: 'hst_number' },
    { label: 'Total paid', num: true, render: r => money(r.total_paid) }], rows, { onClick: r => { location.hash = `#/vendors/${r.id}`; }, empty: 'No vendors yet.' })));
});
route('/vendors/:id', async (view, { id }) => {
  const [v, txs] = await Promise.all([GET(`/vendors/${id}`), GET(`/transactions?vendor_id=${id}`)]);
  view.appendChild(pageHead(v.name, { crumbs: [link('#/vendors', 'Vendors & contractors')], sub: v.type === 'contractor' ? 'Contractor' : 'Vendor',
    actions: [h('button', { class: 'primary', onclick: () => newExpense({ vendor_id: v.id }) }, v.type === 'contractor' ? '+ Expense from this contractor' : '+ Expense from this vendor'),
      canWrite('vendors') ? h('button', { onclick: () => formModal({ title: 'Edit', fields: vendorFields(), values: v, onSubmit: async d => { await api('PATCH', `/vendors/${v.id}`, d); invalidate('vendors'); rerender(); } }) }, 'Edit') : null,
      canWrite('vendors') ? deleteBtn('vendors', v.id, v.type === 'contractor' ? 'contractor' : 'vendor', () => { location.hash = '#/vendors'; }) : null] }));
  view.appendChild(h('div', { class: 'grid side' }, card('Transactions', table([{ label: 'Date', render: r => fmtDate(r.date) }, { label: 'Description', key: 'description' },
    { label: 'Project', key: 'project_name' }, { label: 'Status', render: r => statusBadge('transactions', r.status) }, { label: 'Total', num: true, render: r => money(r.total) }], txs, { onClick: txDetail })),
  card('Details', kv([['Contact', v.contact_name], ['Email', v.email], ['Phone', v.phone], ['HST / BN', v.hst_number], ['Address', v.address], ['Total paid', money(v.total_paid)],
    ['Notes', v.notes ? h('div', { class: 'prewrap' }, v.notes) : '—']]))));
});
