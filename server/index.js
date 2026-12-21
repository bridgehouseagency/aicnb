'use strict';
const { get, run } = require('./db');
const { hashPassword } = require('./auth');
const { createApp } = require('./app');

// First run: create the CEO account so someone can sign in and add the team.
if (!get('SELECT 1 AS x FROM users LIMIT 1')) {
  const email = process.env.AICNB_CEO_EMAIL || 'ceo@aiacnb.ca';
  const password = process.env.AICNB_CEO_PASSWORD || 'ChangeMe123';
  run("INSERT INTO users (name, email, role, title, password_hash, must_change_password) VALUES (?, ?, 'ceo', 'Chief Executive Officer', ?, 1)",
    process.env.AICNB_CEO_NAME || 'CEO', email, hashPassword(password));
  console.log(`Created first CEO account: ${email} / ${password}  (you will be asked to change it)`);
}

const port = parseInt(process.env.PORT, 10) || 3000;
createApp().listen(port, () => console.log(`AIAC-NB platform running at http://localhost:${port}`));
