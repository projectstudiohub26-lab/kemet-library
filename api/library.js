const { OVERRIDES_PATH, INDEX_PATH, readJson, writeJson, isAuthed } = require('./_lib');

const EMPTY = { deleted: [], edited: {}, series: [] };

async function loadOv() {
  const r = await readJson(OVERRIDES_PATH, null);
  const d = r.data || {};
  return {
    deleted: Array.isArray(d.deleted) ? d.deleted : [],
    edited: d.edited && typeof d.edited === 'object' ? d.edited : {},
    series: Array.isArray(d.series) ? d.series : [],
  };
}
// fetch a static data file from this very deployment (same static archive the public site serves)
async function fetchStatic(req, path) {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const r = await fetch(`${proto}://${req.headers.host}/${path}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('static ' + path);
  return r.json();
}

module.exports = async (req, res) => {
  if (!isAuthed(req)) return res.status(401).json({ error: 'auth' });
  const ov = await loadOv();

  if (req.method === 'GET') return res.json(ov);
  if (req.method !== 'POST') return res.status(405).end();
  const b = req.body || {};
  const action = b.action;

  if (action === 'editOriginal') {
    const u = String(b.u || '');
    if (!/^\d+$/.test(u)) return res.status(400).json({ error: 'bad_uid' });
    if (!b.text || !String(b.text).trim()) return res.status(400).json({ error: 'empty' });
    ov.edited[u] = {
      t: String(b.title || '').trim().slice(0, 200),
      x: String(b.text).slice(0, 60000),
      sec: String(b.section || '').trim().slice(0, 60),
      si: Number.isInteger(b.si) ? b.si : null,
      ts: Date.now(),
    };
    await writeJson(OVERRIDES_PATH, ov);
    return res.json({ ok: true });
  }

  if (action === 'revertOriginal') {
    const u = String(b.u || '');
    if (!(u in ov.edited)) return res.status(404).json({ error: 'not_edited' });
    delete ov.edited[u];
    await writeJson(OVERRIDES_PATH, ov);
    return res.json({ ok: true });
  }

  if (action === 'deleteOriginal') {
    const u = String(b.u || ''), si = Number(b.si);
    if (!/^\d+$/.test(u) || !(si >= 0)) return res.status(400).json({ error: 'bad_uid' });
    if (ov.deleted.some(d => String(d.u) === u)) return res.json({ ok: true, already: true });
    // snapshot the exact record from the static archive so it can be restored
    const arts = await fetchStatic(req, `data/series/s${si}.json`);
    const idx = arts.findIndex(a => String(a.u) === u);
    if (idx < 0) return res.status(404).json({ error: 'not_found' });
    ov.deleted.push({ u, si, idx, art: arts[idx], ts: Date.now() });
    await writeJson(OVERRIDES_PATH, ov);
    return res.json({ ok: true });
  }

  if (action === 'restoreOriginal') {
    const u = String(b.u || '');
    const before = ov.deleted.length;
    ov.deleted = ov.deleted.filter(d => String(d.u) !== u);
    if (ov.deleted.length === before) return res.status(404).json({ error: 'not_found' });
    await writeJson(OVERRIDES_PATH, ov);
    return res.json({ ok: true });
  }

  if (action === 'createSeries') {
    const name = String(b.name || '').trim().slice(0, 60);
    if (!name) return res.status(400).json({ error: 'empty' });
    if (ov.series.some(s => s.name === name)) return res.status(400).json({ error: 'exists' });
    try {
      const m = await fetchStatic(req, 'data/manifest.json');
      if ((m.series || []).some(s => s.name === name)) return res.status(400).json({ error: 'exists' });
    } catch (e) { /* manifest unreachable: allow, public merge will dedupe by name anyway */ }
    ov.series.push({ name, ts: Date.now() });
    await writeJson(OVERRIDES_PATH, ov);
    return res.json({ ok: true });
  }

  if (action === 'deleteSeries') {
    const name = String(b.name || '').trim();
    if (!ov.series.some(s => s.name === name)) return res.status(404).json({ error: 'not_found' });
    const idx = await readJson(INDEX_PATH, { posts: [] });
    if ((idx.data.posts || []).some(p => p.section === name)) {
      return res.status(400).json({ error: 'not_empty' });
    }
    if (Object.values(ov.edited).some(e => e.sec === name)) {
      return res.status(400).json({ error: 'not_empty' });
    }
    ov.series = ov.series.filter(s => s.name !== name);
    await writeJson(OVERRIDES_PATH, ov);
    return res.json({ ok: true });
  }

  res.status(400).json({ error: 'bad_action' });
};
