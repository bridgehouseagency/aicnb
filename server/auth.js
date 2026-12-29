'use strict';
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { get, run } = require('./db');

const SESSION_DAYS = 7;
const COOKIE = 'aicnb_session';

const ROLES = {
  ceo: 'CEO / Executive Director',
  admin: 'Administrator',
  finance: 'Finance Officer',
  pm: 'Project Manager',
  intern: 'Intern / Volunteer',
  board: 'Board Member (read-only)'
};

// Capabilities that are not tied to one table.
const CAPS = {
  reports: ['ceo', 'board'],
  team: ['ceo'],
  activity: ['ceo'],
  users: ['ceo'],
  settings: ['ceo'],
  approve_expenses: ['ceo'],
  review_applications: ['ceo'],
  finance: ['ceo', 'admin', 'finance']
};

function can(user, cap) { return !!user && (CAPS[cap] || []).includes(user.role); }

function hashPassword(pw) { return bcrypt.hashSync(pw, 10); }
function checkPassword(pw, hash) { return bcrypt.compareSync(pw, hash); }

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain letters and numbers.';
  return null;
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', token, userId, expires);
  run("DELETE FROM sessions WHERE expires_at < ?", new Date().toISOString());
  return token;
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(token, req) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  return `${COOKIE}=${token || ''}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

// Loads req.user from the session cookie.
function loadUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  req.user = null;
  if (token) {
    const row = get(`SELECT u.id, u.name, u.email, u.role, u.title, u.active, u.must_change_password, s.expires_at
                     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`, token);
    if (row && row.active && row.expires_at > new Date().toISOString()) {
      req.user = { id: row.id, name: row.name, email: row.email, role: row.role, title: row.title,
                   must_change_password: !!row.must_change_password };
      req.sessionToken = token;
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  next();
}

function requireCap(cap) {
  return (req, res, next) => {
    if (!can(req.user, cap)) return res.status(403).json({ error: 'You do not have access to this section.' });
    next();
  };
}

// CSRF defence: state-changing requests must carry a custom header,
// which browsers will not send cross-site without a CORS preflight.
function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-AICNB') !== '1') return res.status(403).json({ error: 'Missing request header.' });
  next();
}

// Simple in-memory login throttle: 10 failures per 15 minutes per IP+email.
const attempts = new Map();
function throttleKey(req, email) { return `${req.ip}|${String(email || '').toLowerCase()}`; }
function isThrottled(key) {
  const a = attempts.get(key);
  if (!a) return false;
  if (Date.now() - a.first > 15 * 60e3) { attempts.delete(key); return false; }
  return a.count >= 10;
}
function recordFailure(key) {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > 15 * 60e3) attempts.set(key, { first: Date.now(), count: 1 });
  else a.count++;
}
function clearFailures(key) { attempts.delete(key); }

module.exports = {
  ROLES, CAPS, can, hashPassword, checkPassword, validatePassword, createSession, sessionCookie,
  loadUser, requireAuth, requireCap, csrfGuard, isThrottled, recordFailure, clearFailures, throttleKey, COOKIE
};
