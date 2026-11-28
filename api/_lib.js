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
// The owner config (password hash, recovery hash) lives in a public-URL blob,
// so its content is encrypted with a key derived from SESSION_SECRET. Old
// plaintext configs are still read and are re-written encrypted on first read.
function cfgKey() {
  const s = process.env.SESSION_SECRET;
  if (!s) return null;
  return crypto.createHash('sha256').update('kemet-config-v1:' + s).digest();
}
function encryptCfg(data) {
  const key = cfgKey();
  if (!key) return data;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  return { enc: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function decryptCfg(obj) {
  const key = cfgKey();
  if (!key) throw new Error('no key');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(obj.iv, 'base64'));
  d.setAuthTag(Buffer.from(obj.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(obj.ct, 'base64')), d.final()]).toString('utf8'));
}
async function readJson(pathname, fallback) {
  try {
    const { blobs } = await list({ prefix: pathname, limit: 5 });
    const b = blobs.find(x => x.pathname === pathname);
    if (!b) return { url: null, data: fallback };
    const r = await fetch(b.downloadUrl || b.url, { cache: 'no-store' });
    if (!r.ok) return { url: b.url, data: fallback };
    let data = await r.json();
    if (pathname === CONFIG_PATH && data) {
      if (data.enc) data = decryptCfg(data);
      else if (data.passwordHash && cfgKey()) await writeJson(pathname, data).catch(() => {});
    }
    return { url: b.url, data };
  } catch (e) { return { url: null, data: fallback }; }
}
async function writeJson(pathname, data) {
  const body = pathname === CONFIG_PATH ? encryptCfg(data) : data;
  const b = await put(pathname, JSON.stringify(body), {
    access: 'public', addRandomSuffix: false, allowOverwrite: true,
    contentType: 'application/json', cacheControlMaxAge: 0,
  });
  return b.url;
}

const LOCKS_PATH = PREFIX + 'locks.json';
const LOCK_MAX_FAILS = 5;          // per-IP: failed logins before lockout
const GLOBAL_MAX_FAILS_PER_HOUR = 300; // all IPs combined: slow down distributed guessing
function lockMs(fails) { return Math.min(15 * 60e3 * Math.pow(2, fails - LOCK_MAX_FAILS), 6 * 3600e3); }
// the rightmost x-forwarded-for entry is appended by the Vercel edge, so it
// cannot be spoofed by the caller
function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) {
    const parts = String(xff).split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  if (req.headers['x-real-ip']) return String(req.headers['x-real-ip']).trim();
  return 'unknown';
}
// IPs are stored only as keyed hashes so the locks blob never reveals them
function ipKey(req) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET || 'kemet-lock')
    .update(clientIp(req)).digest('hex').slice(0, 24);
}
function pruneLocks(locks, now) {
  const ips = locks.ips || {};
  for (const k of Object.keys(ips)) {
    const e = ips[k] || {};
    if ((!e.fails || e.fails <= 0) && (!e.lockUntil || e.lockUntil <= now)) delete ips[k];
  }
  locks.ips = ips;
  return locks;
}
// {locked, retryMin} when this IP (or the loose global cap) blocks the attempt
function lockStatus(locks, key, now) {
  const g = locks.global || {};
  if (g.start && now - g.start < 3600e3 && (g.count || 0) >= GLOBAL_MAX_FAILS_PER_HOUR) {
    return { locked: true, retryMin: Math.max(1, Math.ceil((g.start + 3600e3 - now) / 60000)) };
  }
  const e = (locks.ips || {})[key];
  if (e && e.lockUntil && e.lockUntil > now) {
    return { locked: true, retryMin: Math.ceil((e.lockUntil - now) / 60000) };
  }
  return { locked: false };
}
// one failed attempt: bump this IP's counter (locks it at 5, doubling, 6 h cap)
// and the global hourly counter, then persist
async function registerFail(locks, key, now) {
  const ips = locks.ips || (locks.ips = {});
  const e = ips[key] || { fails: 0 };
  e.fails = (e.fails || 0) + 1;
  if (e.fails >= LOCK_MAX_FAILS) e.lockUntil = now + lockMs(e.fails);
  ips[key] = e;
  let g = locks.global || {};
  if (!g.start || now - g.start >= 3600e3) g = { start: now, count: 0 };
  g.count = (g.count || 0) + 1;
  locks.global = g;
  pruneLocks(locks, now);
  await writeJson(LOCKS_PATH, locks).catch(() => {});
}
async function clearIpLock(locks, key) {
  if (locks.ips && locks.ips[key]) {
    delete locks.ips[key];
    await writeJson(LOCKS_PATH, locks).catch(() => {});
  }
}

module.exports = { INDEX_PATH, CONFIG_PATH, OVERRIDES_PATH, LOCKS_PATH, lockStatus, registerFail, clearIpLock, ipKey, clientIp, sha256, scryptHash, makeRecoveryCode, sessionCookie, clearCookie, isAuthed, readJson, writeJson, crypto };
