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
    if (!cfg.data.recoveryHash) return res.status(403).json({ error: 'no_code' });
    const got = sha256(String(code || '').trim().toUpperCase());
    const want = String(cfg.data.recoveryHash);
    if (!(got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)))) {
      return res.status(401).json({ error: 'bad_code' });
    }
    if (!password || String(password).length < 6) return res.status(400).json({ error: 'weak' });
    const nsalt = crypto.randomBytes(16).toString('hex');
    cfg.data.passwordHash = nsalt + '$' + scryptHash(password, nsalt);
    cfg.data.setAt = Date.now();
    const newCode = makeRecoveryCode();
    cfg.data.recoveryHash = sha256(newCode);
    await writeJson(CONFIG_PATH, cfg.data);
    sessionCookie(res);
    return res.json({ ok: true, code: newCode });
  }

  res.status(400).json({ error: 'bad_action' });
};
