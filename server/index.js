'use strict';
const { db, get, run } = require('./db');
const { hashPassword } = require('./auth');
const { createApp } = require('./app');
const { scheduleBackups } = require('./backup');

// First run: create the CEO account so someone can sign in and add the team.
if (!get('SELECT 1 AS x FROM users LIMIT 1')) {
  const email = process.env.AICNB_CEO_EMAIL || 'ceo@aiacnb.ca';
  const fromEnv = !!process.env.AICNB_CEO_PASSWORD;
  const password = process.env.AICNB_CEO_PASSWORD || 'ChangeMe123';
  run("INSERT INTO users (name, email, role, title, password_hash, must_change_password) VALUES (?, ?, 'ceo', 'Chief Executive Officer', ?, 1)",
    process.env.AICNB_CEO_NAME || 'CEO', email, hashPassword(password));
  console.log(`Created first CEO account: ${email}${fromEnv ? ' (password from AICNB_CEO_PASSWORD)' : ` / ${password}`} — you will be asked to change the password at first sign-in.`);
}

scheduleBackups();

const port = parseInt(process.env.PORT, 10) || 3000;
const server = createApp().listen(port, () => console.log(`AIAC-NB platform running at http://localhost:${port}`));

// Stop cleanly when the host restarts or updates the app.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`${sig} received, shutting down…`);
    server.close(() => { try { db.close(); } catch { /* already closed */ } process.exit(0); });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
