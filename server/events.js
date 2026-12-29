'use strict';
const { all, run } = require('./db');

// A message is either plain text or { key, params }. The key is an English
// template like 'New task assigned to you: “{title}”'; it is stored with its
// params so the browser can show it in each reader's language (English or French).
// The rendered English text is also kept as a fallback.
function render(msg) {
  if (typeof msg === 'string') return { text: msg, key: null, params: null };
  const p = msg.params || {};
  const text = msg.key.replace(/\{(\w+)\}/g, (_, k) => (k === 'amount' ? '$' + Number(p[k] || 0).toFixed(2) : (p[k] ?? '')));
  return { text, key: msg.key, params: JSON.stringify(p) };
}

function notify(userId, msg, link) {
  if (!userId) return;
  const m = render(msg);
  run('INSERT INTO notifications (user_id, message, msg_key, msg_params, link) VALUES (?, ?, ?, ?, ?)', userId, m.text, m.key, m.params, link || null);
}

function notifyRole(roles, msg, link, exceptUserId) {
  const rows = all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles);
  const except = new Set([].concat(exceptUserId ?? []));
  for (const r of rows) if (!except.has(r.id)) notify(r.id, msg, link);
}

function logActivity(userId, action, entity, entityId, msg) {
  const m = render(msg || '');
  run('INSERT INTO activity_log (user_id, action, entity, entity_id, summary, msg_key, msg_params) VALUES (?, ?, ?, ?, ?, ?, ?)',
    userId || null, action, entity, entityId ?? null, m.text, m.key, m.params);
}

module.exports = { notify, notifyRole, logActivity };
