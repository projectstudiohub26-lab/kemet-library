const { CONFIG_PATH, sha256, scryptHash, sessionCookie, readJson, writeJson, crypto } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const { token, password } = req.body || {};
  const cfg = await readJson(CONFIG_PATH, null);
  if (cfg.data && cfg.data.passwordHash) return res.status(403).json({ error: 'already_set' });
  if (!token || sha256(token) !== (process.env.SETUP_TOKEN_HASH || '')) {
    return res.status(403).json({ error: 'bad_token' });
  }
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'weak' });
  const salt = crypto.randomBytes(16).toString('hex');
  await writeJson(CONFIG_PATH, { passwordHash: salt + '$' + scryptHash(password, salt), setAt: Date.now() });
  sessionCookie(res);
  res.json({ ok: true });
};
