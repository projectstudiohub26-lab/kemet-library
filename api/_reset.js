// TEMPORARY one-shot store reset, removed after use (Nov 28 e2e cleanup).
const { sha256 } = require('./_lib');
const { list, del } = require('@vercel/blob');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  const { token } = req.body || {};
  if (!token || sha256(token) !== (process.env.SETUP_TOKEN_HASH || '')) {
    return res.status(403).json({ error: 'bad_token' });
  }
  const { blobs } = await list({ limit: 1000 });
  if (blobs.length) await del(blobs.map(b => b.url));
  res.json({ ok: true, deleted: blobs.length });
};
