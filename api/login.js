const { CONFIG_PATH, scryptHash, sessionCookie, readJson, writeJson, crypto } = require('./_lib');

function match(pw, passwordHash) {
  const [salt, want] = String(passwordHash).split('$');
  const got = scryptHash(pw, salt);
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
// online brute-force guard: after 5 failed logins, exponential lockout
// (15 min, doubling, capped at 6 h), tracked in the owner config blob
function lockMs(fails) { return Math.min(15 * 60e3 * Math.pow(2, fails - 5), 6 * 3600e3); }
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  await new Promise(r => setTimeout(r, 700)); // slow down guessing
  const { password } = req.body || {};
  // blob reads can lag a fresh write by seconds on some edges; on mismatch
  // re-read and retry so a just-changed password is not wrongly rejected
  for (let attempt = 0; attempt < 3; attempt++) {
    const cfg = await readJson(CONFIG_PATH, null);
    if (!cfg.data || !cfg.data.passwordHash) return res.status(403).json({ error: 'not_configured' });
    const now = Date.now();
    if (cfg.data.lockUntil && cfg.data.lockUntil > now) {
      return res.status(429).json({ error: 'locked', retryMin: Math.ceil((cfg.data.lockUntil - now) / 60000) });
    }
    if (match(password || '', cfg.data.passwordHash)) {
      if (cfg.data.fails || cfg.data.lockUntil) {
        delete cfg.data.fails; delete cfg.data.lockUntil;
        await writeJson(CONFIG_PATH, cfg.data).catch(() => {});
      }
      sessionCookie(res);
      return res.json({ ok: true });
    }
    if (attempt === 0) {
      const fails = (cfg.data.fails || 0) + 1;
      const upd = Object.assign({}, cfg.data, { fails });
      if (fails >= 5) upd.lockUntil = Date.now() + lockMs(fails);
      await writeJson(CONFIG_PATH, upd).catch(() => {});
    }
    if (attempt < 2) await new Promise(r => setTimeout(r, 1500));
  }
  res.status(401).json({ error: 'bad_password' });
};
