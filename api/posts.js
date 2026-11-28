const { INDEX_PATH, isAuthed, readJson, writeJson } = require('./_lib');
const VIDEO_EXT = /\.(mp4|mov|webm|m4v)(\?|$)/i;
module.exports = async (req, res) => {
  if (!isAuthed(req)) return res.status(401).json({ error: 'auth' });
  const idx = await readJson(INDEX_PATH, { posts: [] });
  if (req.method === 'GET') return res.json(idx.data);

  if (req.method === 'POST') {
    const { title, section, text, media } = req.body || {};
    if (!text || !String(text).trim()) return res.status(400).json({ error: 'empty' });
    if (!section || !String(section).trim()) return res.status(400).json({ error: 'section' });
    const cleanMedia = (Array.isArray(media) ? media : []).slice(0, 9).map(m => ({
      url: String(m.url || ''),
      kind: VIDEO_EXT.test(String(m.url || '')) || m.kind === 'video' ? 'video' : 'image',
      name: String(m.name || '').slice(0, 120),
    })).filter(m => /^https:\/\/[\w.-]+\.public\.blob\.vercel-storage\.com\//.test(m.url));
    const post = {
      id: 'o' + Date.now().toString(36),
      date: new Date().toISOString().slice(0, 10),
      ts: Date.now(),
      title: String(title || '').trim().slice(0, 200),
      section: String(section).trim().slice(0, 60),
      text: String(text).slice(0, 60000),
      media: cleanMedia,
    };
    idx.data.posts.push(post);
    const url = await writeJson(INDEX_PATH, idx.data);
    return res.json({ ok: true, post, indexUrl: url });
  }

  if (req.method === 'PUT') {
    const { id, title, text, section } = req.body || {};
    const p = idx.data.posts.find(x => x.id === id);
    if (!p) return res.status(404).json({ error: 'not_found' });
    if (text !== undefined) {
      if (!String(text).trim()) return res.status(400).json({ error: 'empty' });
      p.text = String(text).slice(0, 60000);
    }
    if (title !== undefined) p.title = String(title).trim().slice(0, 200);
    if (section !== undefined && String(section).trim()) p.section = String(section).trim().slice(0, 60);
    await writeJson(INDEX_PATH, idx.data);
    return res.json({ ok: true, post: p });
  }

  if (req.method === 'DELETE') {
    const { id } = req.body || {};
    const before = idx.data.posts.length;
    idx.data.posts = idx.data.posts.filter(p => p.id !== id);
    if (idx.data.posts.length === before) return res.status(404).json({ error: 'not_found' });
    await writeJson(INDEX_PATH, idx.data);
    return res.json({ ok: true });
  }

  res.status(405).end();
};
