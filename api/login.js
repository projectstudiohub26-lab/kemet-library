const { CONFIG_PATH, scryptHash, sessionCookie, readJson, crypto } = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  await new Promise(r => setTimeout(r, 700)); // slow down guessing
  const { password } = req.body || {};
  const cfg = await readJson(CONFIG_PATH, null);
  if (!cfg.data || !cfg.data.passwordHash) return res.status(403).json({ error: 'not_configured' });
  const [salt, want] = cfg.data.passwordHash.split('$');
  const got = scryptHash(password || '', salt);
  const ok = got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return res.status(401).json({ error: 'bad_password' });
  sessionCookie(res);
  res.json({ ok: true });
};
