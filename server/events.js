'use strict';
const { all, run } = require('./db');

function notify(userId, message, link) {
  if (!userId) return;
  run('INSERT INTO notifications (user_id, message, link) VALUES (?, ?, ?)', userId, message, link || null);
}

function notifyRole(roles, message, link, exceptUserId) {
  const rows = all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles);
  for (const r of rows) if (r.id !== exceptUserId) notify(r.id, message, link);
}

function logActivity(userId, action, entity, entityId, summary) {
  run('INSERT INTO activity_log (user_id, action, entity, entity_id, summary) VALUES (?, ?, ?, ?, ?)',
    userId || null, action, entity, entityId ?? null, summary || null);
}

module.exports = { notify, notifyRole, logActivity };
