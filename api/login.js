const { CONFIG_PATH, LOCKS_PATH, scryptHash, sessionCookie, readJson, writeJson, crypto, ipKey, lockStatus, registerFail, clearIpLock } = require('./_lib');

function match(pw, passwordHash) {
  const [salt, want] = String(passwordHash).split('$');
  const got = scryptHash(pw, salt);
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
// online brute-force guard: 5 failed logins from the same IP lock THAT IP
// (15 min, doubling, capped at 6 h), tracked in the locks blob; a loose
// global cap (a few hundred failures/hour across all IPs) slows distributed
// guessing. Other IPs, including the owner's, are not affected.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  await new Promise(r => setTimeout(r, 700)); // slow down guessing
  const { password } = req.body || {};
  const key = ipKey(req);
  // blob reads can lag a fresh write by seconds on some edges; on mismatch
  // re-read and retry so a just-changed password is not wrongly rejected
  for (let attempt = 0; attempt < 3; attempt++) {
    const cfg = await readJson(CONFIG_PATH, null);
    if (!cfg.data || !cfg.data.passwordHash) return res.status(403).json({ error: 'not_configured' });
    const locks = (await readJson(LOCKS_PATH, null)).data || {};
    const now = Date.now();
    const st = lockStatus(locks, key, now);
    if (st.locked) return res.status(429).json({ error: 'locked', retryMin: st.retryMin });
    if (match(password || '', cfg.data.passwordHash)) {
      if (cfg.data.fails || cfg.data.lockUntil) {
        delete cfg.data.fails; delete cfg.data.lockUntil;
        await writeJson(CONFIG_PATH, cfg.data).catch(() => {});
      }
      await clearIpLock(locks, key);
      sessionCookie(res);
      return res.json({ ok: true });
    }
    if (attempt === 0) await registerFail(locks, key, now);
    if (attempt < 2) await new Promise(r => setTimeout(r, 1500));
  }
  res.status(401).json({ error: 'bad_password' });
};
