const { CONFIG_PATH, scryptHash, sessionCookie, readJson, crypto } = require('./_lib');

function match(pw, passwordHash) {
  const [salt, want] = String(passwordHash).split('$');
  const got = scryptHash(pw, salt);
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  await new Promise(r => setTimeout(r, 700)); // slow down guessing
  const { password } = req.body || {};
  // blob reads can lag a fresh write by seconds on some edges; on mismatch
  // re-read and retry so a just-changed password is not wrongly rejected
  for (let attempt = 0; attempt < 3; attempt++) {
    const cfg = await readJson(CONFIG_PATH, null);
    if (!cfg.data || !cfg.data.passwordHash) return res.status(403).json({ error: 'not_configured' });
    if (match(password || '', cfg.data.passwordHash)) {
      sessionCookie(res);
      return res.json({ ok: true });
    }
    if (attempt < 2) await new Promise(r => setTimeout(r, 1500));
  }
  res.status(401).json({ error: 'bad_password' });
};
