const crypto = require('crypto');
const { put, list } = require('@vercel/blob');

const PREFIX = (process.env.OWNER_PREFIX || 'owner').replace(/\/+$/, '') + '/';
const INDEX_PATH = PREFIX + 'index.json';
const CONFIG_PATH = PREFIX + 'config.json';
const OVERRIDES_PATH = PREFIX + 'overrides.json';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1

function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function scryptHash(pw, salt) { return crypto.scryptSync(String(pw), salt, 32).toString('hex'); }
function makeRecoveryCode() {
  const bytes = crypto.randomBytes(20);
  const groups = [];
  for (let g = 0; g < 5; g++) {
    let s = '';
    for (let i = 0; i < 4; i++) s += CODE_ALPHABET[bytes[g * 4 + i] % CODE_ALPHABET.length];
    groups.push(s);
  }
  return groups.join('-');
}

function parseCookies(req) {
  const h = req.headers.cookie || '';
  const out = {};
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function sign(exp) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update('owner:' + exp).digest('hex');
}
function sessionCookie(res) {
  const exp = Date.now() + 30 * 24 * 3600 * 1000;
  const val = exp + '.' + sign(exp);
  res.setHeader('Set-Cookie', 'kemet_owner=' + encodeURIComponent(val) +
    '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + 30 * 24 * 3600);
}
function clearCookie(res) {
  res.setHeader('Set-Cookie', 'kemet_owner=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
}
function isAuthed(req) {
  const c = parseCookies(req).kemet_owner || '';
  const dot = c.lastIndexOf('.');
  if (dot < 0) return false;
  const exp = c.slice(0, dot), sig = c.slice(dot + 1);
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  const want = sign(exp);
  if (sig.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
async function readJson(pathname, fallback) {
  try {
    const { blobs } = await list({ prefix: pathname, limit: 5 });
    const b = blobs.find(x => x.pathname === pathname);
    if (!b) return { url: null, data: fallback };
    const r = await fetch(b.downloadUrl || b.url, { cache: 'no-store' });
    if (!r.ok) return { url: b.url, data: fallback };
    return { url: b.url, data: await r.json() };
  } catch (e) { return { url: null, data: fallback }; }
}
async function writeJson(pathname, data) {
  const b = await put(pathname, JSON.stringify(data), {
    access: 'public', addRandomSuffix: false, allowOverwrite: true,
    contentType: 'application/json', cacheControlMaxAge: 0,
  });
  return b.url;
}
module.exports = { INDEX_PATH, CONFIG_PATH, OVERRIDES_PATH, sha256, scryptHash, makeRecoveryCode, sessionCookie, clearCookie, isAuthed, readJson, writeJson, crypto };
