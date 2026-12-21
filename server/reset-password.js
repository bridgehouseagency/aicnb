'use strict';
// Emergency password reset, run on the server:
//   docker compose exec app node --no-warnings server/reset-password.js someone@aiacnb.ca
// Prints a new temporary password; the person must change it at next sign-in.
const crypto = require('node:crypto');
const { get, run } = require('./db');
const { hashPassword } = require('./auth');
const { logActivity } = require('./events');

const email = process.argv[2];
if (!email) { console.error('Usage: node server/reset-password.js <email>'); process.exit(1); }
const u = get('SELECT id, name FROM users WHERE email = ?', email);
if (!u) { console.error(`No account with the email ${email}.`); process.exit(1); }

const temp = crypto.randomBytes(9).toString('base64').replace(/[^A-Za-z0-9]/g, '') + '7a';
run('UPDATE users SET password_hash = ?, must_change_password = 1, active = 1 WHERE id = ?', hashPassword(temp), u.id);
run('DELETE FROM sessions WHERE user_id = ?', u.id);
logActivity(null, 'updated', 'users', u.id, { key: 'Reset password for {name}', params: { name: u.name } });
console.log(`Temporary password for ${u.name} (${email}): ${temp}`);
