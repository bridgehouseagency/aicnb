'use strict';
/* Documents (Word files with versions) on applications and projects,
   and the Executive Director review of applications. */

const DOC_ICON = { docx: '📝', doc: '📝', docm: '📝', dotx: '📝', odt: '📝', rtf: '📝', txt: '📝', pdf: '📕',
  xlsx: '📊', xls: '📊', ods: '📊', csv: '📊', pptx: '📽️', ppt: '📽️', odp: '📽️', png: '🖼️', jpg: '🖼️', jpeg: '🖼️' };
const DOC_ACCEPT = '.docx,.doc,.docm,.dotx,.odt,.rtf,.pdf,.xlsx,.xls,.ods,.csv,.pptx,.ppt,.odp,.txt,.png,.jpg,.jpeg';
const fileSize = n => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
const docIcon = d => (d.kind === 'link' ? '🔗' : DOC_ICON[String(d.latest.original_name || '').split('.').pop().toLowerCase()] || '📄');
const downloadUrl = v => `/api/documents/${v.id}/download`;

function startDownload(v) {
  const a = h('a', { href: downloadUrl(v), download: '' });
  document.body.appendChild(a); a.click(); a.remove();
}

// Sends a document upload; on a conflict (someone is editing / newer version) asks before forcing.
async function sendDocument(fields, file) {
  const build = force => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v != null && v !== '') fd.append(k, v);
    if (force) fd.append('force', '1');
    if (file) fd.append('file', file);
    return fd;
  };
  try { return await api('POST', '/documents', build(false)); }
  catch (e) {
    if (e.status !== 409) throw e;
    const ok = await confirmBox(e.message, { okLabel: 'Upload anyway' });
    if (!ok) { const stop = new Error('Upload cancelled.'); stop.cancelled = true; throw stop; }
    return api('POST', '/documents', build(true));
  }
}

function uploadModal({ entity, row, doc, onDone }) {
  const isNew = !doc;
  const fileInput = h('input', { type: 'file', name: 'file', accept: DOC_ACCEPT });
  const extra = h('label', { class: 'field full' }, h('span', null, isNew ? 'File' : 'Your edited file', h('b', { class: 'req' }, ' *')), fileInput,
    h('div', { class: 'help' }, 'Word, PDF, Excel, PowerPoint or an image, up to 25 MB.'));
  const fields = [
    isNew ? { name: 'name', label: 'Document name', full: true, placeholder: 'e.g. Detailed budget, Letter of support' } : null,
    { name: 'note', label: isNew ? 'Note (optional)' : 'What changed? (optional)', type: 'textarea', placeholder: isNew ? '' : 'e.g. Wrote sections 1 to 3; added the ED’s comments' }
  ].filter(Boolean);
  formModal({ title: isNew ? 'Upload a document' : T('New version of “{doc}”', { doc: doc.name }), fields, extra, submitLabel: 'Upload',
    onSubmit: async data => {
      const file = fileInput.files[0];
      if (!file) throw new Error('Choose a file to upload.');
      try {
        const out = await sendDocument({ entity, entity_id: row.id, doc_key: doc && doc.doc_key, base_version: doc && doc.latest.version, name: data.name, note: data.note }, file);
        toast(T('Uploaded as version {version}', { version: out.version }));
      } catch (e) { if (!e.cancelled) throw e; }
      onDone();
    } });
}

function linkModal({ entity, row, doc, onDone }) {
  const fields = [
    doc ? null : { name: 'name', label: 'Document name', required: true, full: true, placeholder: 'e.g. Application narrative (shared)' },
    { name: 'url', label: 'Link (https://…)', required: true, full: true, placeholder: 'https://…sharepoint.com/…',
      help: 'In Word for Microsoft 365: Share → Copy link. Everyone with access can then edit the same file at the same time.' },
    { name: 'note', label: 'Note (optional)', type: 'textarea' }
  ].filter(Boolean);
  formModal({ title: doc ? T('Change the link for “{doc}”', { doc: doc.name }) : 'Add a OneDrive / SharePoint link', fields,
    values: doc ? { url: doc.latest.url } : {},
    onSubmit: async data => {
      try { await sendDocument({ entity, entity_id: row.id, doc_key: doc && doc.doc_key, base_version: doc && doc.latest.version, ...data }); toast('Link saved'); }
      catch (e) { if (!e.cancelled) throw e; }
      onDone();
    } });
}

async function setEditing(doc, editing, force = false) {
  try { await api('POST', `/documents/${doc.doc_key}/lock`, { editing, force }); return true; }
  catch (e) {
    if (e.status === 409 && editing && !force) {
      const ok = await confirmBox(T('{name} is editing this document. Take over? They will be told, and their changes could be lost if they upload later.', { name: e.data.by || '—' }), { okLabel: 'Take over' });
      return ok ? setEditing(doc, editing, true) : false;
    }
    toast(e.message, true);
    return false;
  }
}

function documentsCard(entity, row) {
  const body = h('div', null, h('div', { class: 'muted' }, 'Loading…'));
  const actions = h('div', { class: 'row-flex' });
  const box = card('Documents', body, actions);
  const open = new Set();

  async function load() {
    let d;
    try { d = await GET(`/documents${qs({ entity, entity_id: row.id })}`); }
    catch (e) { clear(body).appendChild(h('div', { class: 'error' }, e.message)); return; }
    clear(body); clear(actions);
    const ctx = { entity, row, onDone: load };
    if (d.can_edit) {
      if (entity === 'applications') {
        actions.appendChild(h('button', { class: d.documents.length ? 'small' : 'small primary', onclick: async e => {
          const btn = e.currentTarget;
          if (d.documents.length && !(await confirmBox('This application already has documents. Create another document from the Word template?', { okLabel: 'Create' }))) return;
          btn.disabled = true;
          try { await api('POST', '/documents/template', { application_id: row.id }); toast('Word document created from the template'); load(); }
          catch (ex) { toast(ex.message, true); btn.disabled = false; }
        } }, '📝 New from Word template'));
      }
      actions.appendChild(h('button', { class: 'small', onclick: () => uploadModal(ctx) }, '⬆ Upload'));
      actions.appendChild(h('button', { class: 'small', onclick: () => linkModal(ctx) }, '🔗 Add a link'));
    }
    if (!d.documents.length) {
      body.appendChild(h('div', { class: 'empty' }, entity === 'applications'
        ? (d.can_edit ? 'No documents yet. Start the application text from the Word template, or upload a document you already have.' : 'No documents yet.')
        : 'No documents yet. Keep work plans, contracts and reports to the funder here.'));
    } else {
      body.appendChild(h('ul', { class: 'list docs' }, d.documents.map(doc => docItem(doc, d, ctx))));
    }
    if (d.can_edit) {
      body.appendChild(h('div', { class: 'help mt' }, 'How it works: click “Edit” to download the latest version and let others know you are working on it. Write in Word, then click “Upload new version”. Every version is kept, and the Executive Director can add input the same way or with Word comments and track changes.'));
    }
  }

  function docItem(doc, d, ctx) {
    const v = doc.latest;
    const me = App.me.id;
    const lockMine = doc.lock && doc.lock.user_id === me;
    const lockOther = doc.lock && doc.lock.user_id !== me;
    const isLink = doc.kind === 'link';
    const btns = [];
    if (isLink) btns.push(h('a', { class: 'btn small primary', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open'));
    else btns.push(h('a', { class: 'btn small', href: downloadUrl(v) }, 'Download'));
    if (d.can_edit && !isLink) {
      if (lockMine) {
        btns.push(h('button', { class: 'small primary', onclick: () => uploadModal({ ...ctx, doc }) }, '⬆ Upload new version'));
        btns.push(h('button', { class: 'small', onclick: async () => { if (await setEditing(doc, false)) load(); } }, 'Stop editing'));
      } else {
        btns.push(h('button', { class: 'small primary', onclick: async () => {
          if (!(await setEditing(doc, true))) return;
          startDownload(v);
          toast('Downloaded. When you are done in Word, come back and click “Upload new version”.');
          load();
        } }, '✎ Edit'));
        btns.push(h('button', { class: 'small', onclick: () => uploadModal({ ...ctx, doc }) }, '⬆ Upload new version'));
      }
    }
    if (d.can_edit && isLink) btns.push(h('button', { class: 'small', onclick: () => linkModal({ ...ctx, doc }) }, 'Change link'));
    if (doc.versions.length > 1) {
      btns.push(h('button', { class: 'small link', onclick: () => { open.has(doc.doc_key) ? open.delete(doc.doc_key) : open.add(doc.doc_key); load(); } },
        open.has(doc.doc_key) ? 'Hide history' : T('History ({n})', { n: doc.versions.length })));
    }
    if (d.can_manage) {
      btns.push(h('button', { class: 'small link', title: 'Delete', onclick: async () => {
        if (!(await confirmBox(T('Delete “{doc}” and all its versions?', { doc: doc.name }), { okLabel: 'Delete', danger: true }))) return;
        try { await api('DELETE', `/documents/${doc.doc_key}`); toast('Deleted'); load(); } catch (e) { toast(e.message, true); }
      } }, '✕'));
    }
    const meta = [T('Version {version}', { version: v.version }), v.uploaded_name, timeAgo(v.created_at), isLink ? null : fileSize(v.size)].filter(Boolean).join(' · ');
    return h('li', { class: 'doc' },
      h('div', { class: 'doc-icon' }, docIcon(doc)),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, doc.name, ' ', h('span', { class: 'badge' }, `v${v.version}`),
          doc.lock ? [' ', h('span', { class: `badge ${lockMine ? 'blue' : 'orange'}` },
            lockMine ? T('You are editing (since {when})', { when: timeAgo(doc.lock.since) }) : T('{name} is editing (since {when})', { name: doc.lock.user_name, when: timeAgo(doc.lock.since) }))] : null),
        h('div', { class: 'meta' }, meta),
        v.note ? h('div', { class: 'doc-note' }, '“', v.note, '”') : null,
        lockOther ? h('div', { class: 'help' }, 'Wait for their new version before you edit, so no work is lost.') : null,
        open.has(doc.doc_key) ? h('ul', { class: 'versions' }, doc.versions.map(x => h('li', null,
          x.has_file ? h('a', { href: downloadUrl(x) }, T('Version {version}', { version: x.version })) : h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, T('Version {version}', { version: x.version })),
          ' · ', x.uploaded_name || '—', ' · ', fmtDateTime(x.created_at), x.note ? h('span', { class: 'muted' }, ' — ', x.note) : null))) : null),
      h('div', { class: 'doc-actions' }, btns));
  }

  load();
  return box;
}

// ---------- Executive Director review ----------
function reviewModal(a, decision) {
  const approve = decision === 'approved';
  formModal({ title: approve ? 'Approve for submission' : 'Request changes',
    fields: [{ name: 'message', label: approve ? 'Message to the team (optional)' : 'What needs to change?', type: 'textarea', required: !approve,
      placeholder: approve ? 'e.g. Well done. Submit once the budget is signed.' : 'e.g. Shorten the summary and add the partner letters.' }],
    submitLabel: approve ? 'Approve' : 'Send back for changes',
    onSubmit: async data => {
      await api('POST', `/applications/${a.id}/review`, { decision, message: data.message });
      invalidate('applications'); toast(approve ? 'Approved for submission' : 'Sent back to the writer'); rerender();
    } });
}

function sendForReview(a) {
  formModal({ title: 'Send to the Executive Director for review',
    fields: [{ name: 'message', label: 'Message (optional)', type: 'textarea', placeholder: 'e.g. Version 3 is ready. Please check the budget section.' }],
    submitLabel: 'Send for review',
    onSubmit: async data => {
      await api('PATCH', `/applications/${a.id}`, { status: 'internal_review' });
      if (data.message) await api('POST', '/comments', { entity: 'applications', entity_id: a.id, body: data.message });
      invalidate('applications'); toast('Sent for review'); rerender();
    } });
}

function reviewPanel(a, editable) {
  const isED = App.caps.review_applications;
  const parts = [];
  if (a.review_decision && ['prospect', 'drafting', 'internal_review'].includes(a.status)) {
    const ok = a.review_decision === 'approved';
    parts.push(h('div', { class: `review-banner ${ok ? 'ok' : 'changes'}` },
      h('b', null, ok ? T('✓ Approved for submission by {name}', { name: a.reviewed_by_name || '—' }) : T('Changes requested by {name}', { name: a.reviewed_by_name || '—' })),
      h('span', { class: 'muted' }, ' · ', fmtDateTime(a.reviewed_at)),
      a.review_note ? h('div', { class: 'prewrap', style: { marginTop: '4px' } }, a.review_note) : null));
  }
  if (a.status === 'internal_review') {
    if (isED) {
      parts.push(h('div', { class: 'review-box' },
        h('div', { class: 'grow' }, h('b', null, 'Your review'), h('div', { class: 'muted' },
          'Read the latest documents below. Add your input by uploading an edited version or posting a comment, then decide.')),
        h('div', { class: 'row-flex' },
          h('button', { class: 'small', onclick: () => reviewModal(a, 'changes_requested') }, 'Request changes'),
          a.review_decision === 'approved' ? null : h('button', { class: 'small primary', onclick: () => reviewModal(a, 'approved') }, '✓ Approve for submission'))));
    } else if (a.review_decision !== 'approved') {
      parts.push(h('div', { class: 'review-box' }, h('div', { class: 'grow muted' }, '⏳ Waiting for the Executive Director’s review.')));
    }
  } else if (editable && ['prospect', 'drafting'].includes(a.status)) {
    parts.push(h('div', { class: 'review-box' },
      h('div', { class: 'grow muted' }, 'When the documents are ready, send them to the Executive Director, who can read them, add input and approve.'),
      h('button', { class: 'small primary', onclick: () => sendForReview(a) }, 'Send to Executive Director for review')));
  }
  return parts.length ? h('div', { class: 'mt' }, parts) : null;
}
