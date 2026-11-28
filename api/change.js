const { CONFIG_PATH, scryptHash, sessionCookie, readJson, writeJson, isAuthed, crypto } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  if (!isAuthed(req)) return res.status(401).json({ error: 'auth' });
  const { current, password } = req.body || {};
  const cfg = await readJson(CONFIG_PATH, null);
  if (!cfg.data || !cfg.data.passwordHash) return res.status(403).json({ error: 'not_configured' });
  const [salt, want] = cfg.data.passwordHash.split('$');
  const got = scryptHash(current || '', salt);
  if (!(got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)))) {
    return res.status(401).json({ error: 'bad_current' });
  }
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'weak' });
  const nsalt = crypto.randomBytes(16).toString('hex');
  cfg.data.passwordHash = nsalt + '$' + scryptHash(password, nsalt);
  cfg.data.setAt = Date.now();
  await writeJson(CONFIG_PATH, cfg.data);
  sessionCookie(res);
  res.json({ ok: true });
};
