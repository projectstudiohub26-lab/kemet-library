const { INDEX_PATH, OVERRIDES_PATH, isAuthed, readJson, writeJson } = require('./_lib');
const PREFIX = INDEX_PATH.slice(0, -'index.json'.length);
const EMPTY_OV = { deleted: [], edited: {}, series: [] };
module.exports = async (req, res) => {
  if (!isAuthed(req)) return res.status(401).json({ error: 'auth' });

  // full export: owner posts (with media links) + edits + series + deleted log
  if (req.method === 'GET') {
    const [idx, ov] = await Promise.all([
      readJson(INDEX_PATH, { posts: [] }),
      readJson(OVERRIDES_PATH, EMPTY_OV),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      app: 'kemet-library-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      index: idx.data,
      overrides: ov.data,
    });
  }

  // restore: validate, snapshot current state, then overwrite
  if (req.method === 'POST') {
    const b = req.body || {};
    const idx = b.index, ov = b.overrides;
    if (b.app !== 'kemet-library-backup') return res.status(400).json({ error: 'bad_backup' });
    if (!idx || !Array.isArray(idx.posts)) return res.status(400).json({ error: 'bad_backup' });
    if (!ov || !Array.isArray(ov.deleted) || !ov.edited || typeof ov.edited !== 'object' || !Array.isArray(ov.series)) {
      return res.status(400).json({ error: 'bad_backup' });
    }
    const [curIdx, curOv] = await Promise.all([
      readJson(INDEX_PATH, { posts: [] }),
      readJson(OVERRIDES_PATH, EMPTY_OV),
    ]);
    await writeJson(PREFIX + 'pre-restore-' + Date.now() + '.json', {
      savedAt: new Date().toISOString(),
      index: curIdx.data,
      overrides: curOv.data,
    });
    await writeJson(INDEX_PATH, { posts: idx.posts });
    await writeJson(OVERRIDES_PATH, { deleted: ov.deleted, edited: ov.edited, series: ov.series });
    return res.json({ ok: true, posts: idx.posts.length });
  }

  res.status(405).end();
};
