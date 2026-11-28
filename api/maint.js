// TEMPORARY maintenance endpoint - remove after the lockout migration.
const { readJson, writeJson, sha256, scryptHash, crypto } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const { token, action, prefix, password } = req.body || {};
  if (!token || sha256(token) !== (process.env.SETUP_TOKEN_HASH || '')) {
    return res.status(403).json({ error: 'bad_token' });
  }
  const path = (String(prefix || 'owner').replace(/[/]+$/, '')) + '/config.json';
  const cfg = (await readJson(path, null)).data;
  if (action === 'clear-lock') {
    if (!cfg) return res.status(404).json({ error: 'no_config' });
    delete cfg.fails; delete cfg.lockUntil;
    await writeJson(path, cfg);
    return res.json({ ok: true });
  }
  if (action === 'set-password') {
    if (!password || String(password).length < 6) return res.status(400).json({ error: 'weak' });
    const salt = crypto.randomBytes(16).toString('hex');
    const next = Object.assign({}, cfg || {}, { passwordHash: salt + '$' + scryptHash(password, salt), setAt: Date.now() });
    delete next.fails; delete next.lockUntil;
    await writeJson(path, next);
    return res.json({ ok: true });
  }
  res.status(400).json({ error: 'bad_action' });
};
