const { CONFIG_PATH, sha256, scryptHash, makeRecoveryCode, sessionCookie, readJson, writeJson, isAuthed, crypto } = require('./_lib');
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
    await writeJson(CONFIG_PATH, cfg.data);
    return res.json({ ok: true, code: newCode });
  }

  // forgotten password: one-time code sets a new password and is replaced
  if (action === 'reset') {
    await new Promise(r => setTimeout(r, 700)); // slow down guessing
    const now0 = Date.now();
    const pre = await readJson(CONFIG_PATH, null);
    if (pre.data && pre.data.lockUntil && pre.data.lockUntil > now0) {
      return res.status(429).json({ error: 'locked', retryMin: Math.ceil((pre.data.lockUntil - now0) / 60000) });
    }
    const got = sha256(String(code || '').trim().toUpperCase());
    // blob reads can lag a fresh generate by seconds on some edges; re-read
    // and retry on mismatch so a valid new code is not wrongly rejected
    let fresh = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      fresh = await readJson(CONFIG_PATH, null);
      if (!fresh.data || !fresh.data.passwordHash) return res.status(403).json({ error: 'not_configured' });
      const want = String(fresh.data.recoveryHash || '');
      if (want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) break;
      if (attempt < 2) await new Promise(r => setTimeout(r, 1500));
      else if (!want) return res.status(403).json({ error: 'no_code' });
      else {
        const fails = (fresh.data.fails || 0) + 1;
        const upd = Object.assign({}, fresh.data, { fails });
        if (fails >= 5) upd.lockUntil = Date.now() + Math.min(15 * 60e3 * Math.pow(2, fails - 5), 6 * 3600e3);
        await writeJson(CONFIG_PATH, upd).catch(() => {});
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
    await writeJson(CONFIG_PATH, fresh.data);
    sessionCookie(res);
    return res.json({ ok: true, code: newCode });
  }

  res.status(400).json({ error: 'bad_action' });
};
