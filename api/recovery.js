const RECOVERY_TTL_MS = 90 * 24 * 3600 * 1000; // a recovery code expires after 90 days
const { CONFIG_PATH, LOCKS_PATH, sha256, scryptHash, makeRecoveryCode, sessionCookie, readJson, writeJson, isAuthed, crypto, ipKey, lockStatus, registerFail, clearIpLock } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const { action, code, password } = req.body || {};
  const cfg = await readJson(CONFIG_PATH, null);
  if (!cfg.data || !cfg.data.passwordHash) return res.status(403).json({ error: 'not_configured' });

  // logged-in owner creates/regenerates the recovery code; only its hash is stored
  if (action === 'generate') {
    if (!isAuthed(req)) return res.status(401).json({ error: 'auth' });
    const newCode = makeRecoveryCode();
    cfg.data.recoveryHash = sha256(newCode);
    cfg.data.recoveryAt = Date.now();
    await writeJson(CONFIG_PATH, cfg.data);
    return res.json({ ok: true, code: newCode });
  }

  // forgotten password: one-time code sets a new password and is replaced.
  // Same per-IP lockout + loose global cap as login: a stranger hammering the
  // form locks only their own IP, never the owner's.
  if (action === 'reset') {
    await new Promise(r => setTimeout(r, 700)); // slow down guessing
    const key = ipKey(req);
    {
      const locks = (await readJson(LOCKS_PATH, null)).data || {};
      const now0 = Date.now();
      const st = lockStatus(locks, key, now0);
      if (st.locked) return res.status(429).json({ error: 'locked', retryMin: st.retryMin });
    }
    const got = sha256(String(code || '').trim().toUpperCase());
    // blob reads can lag a fresh generate by seconds on some edges; re-read
    // and retry on mismatch so a valid new code is not wrongly rejected
    let fresh = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      fresh = await readJson(CONFIG_PATH, null);
      if (!fresh.data || !fresh.data.passwordHash) return res.status(403).json({ error: 'not_configured' });
      const want = String(fresh.data.recoveryHash || '');
      if (want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) {
        const issued = Number(fresh.data.recoveryAt || fresh.data.setAt || 0);
        if (!issued || Date.now() - issued > RECOVERY_TTL_MS) return res.status(403).json({ error: 'expired' });
        break;
      }
      if (attempt < 2) await new Promise(r => setTimeout(r, 1500));
      else if (!want) return res.status(403).json({ error: 'no_code' });
      else {
        const locks = (await readJson(LOCKS_PATH, null)).data || {};
        await registerFail(locks, key, Date.now());
        return res.status(401).json({ error: 'bad_code' });
      }
    }
    if (!password || String(password).length < 6) return res.status(400).json({ error: 'weak' });
    const nsalt = crypto.randomBytes(16).toString('hex');
    fresh.data.passwordHash = nsalt + '$' + scryptHash(password, nsalt);
    fresh.data.setAt = Date.now();
    delete fresh.data.fails; delete fresh.data.lockUntil;
    const newCode = makeRecoveryCode();
    fresh.data.recoveryHash = sha256(newCode);
    fresh.data.recoveryAt = Date.now();
    await writeJson(CONFIG_PATH, fresh.data);
    const locks = (await readJson(LOCKS_PATH, null)).data || {};
    await clearIpLock(locks, key);
    sessionCookie(res);
    return res.json({ ok: true, code: newCode });
  }

  res.status(400).json({ error: 'bad_action' });
};
