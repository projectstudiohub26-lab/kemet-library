/* مكتبة كيميت العظمي — static library app */
'use strict';

const $app = document.getElementById('app');
const $progress = document.getElementById('progress');
const EDN = '٠١٢٣٤٥٦٧٨٩';
const arNum = s => String(s).replace(/\d/g, d => EDN[d]);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = d => {
  if (!d) return 'بدون تاريخ';
  const p = d.split('-');
  return p.length === 3 ? arNum(`${p[2]}/${p[1]}/${p[0]}`) : arNum(d);
};
const normQ = s => s
  .replace(/[ً-ْٰـ]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').toLowerCase().trim();

const GLYPHS = ['𓂀', '𓋹', '𓆣', '𓇳', '𓅓', '𓊵', '𓈖', '𓉐', '𓊹', '𓌙'];
const glyphFor = i => GLYPHS[i % GLYPHS.length];

/* ---------- data layer ---------- */
const cache = { manifest: null, titles: null, artmap: null, series: {}, shards: {} };
let shardProgress = { loaded: 0, total: 8, started: false };

async function jget(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('fetch ' + url);
  return r.json();
}
const manifest = () => cache.manifest || (cache.manifest = jget('data/manifest.json'));
const titles = () => cache.titles || (cache.titles = jget('data/titles.json'));
const artmap = () => cache.artmap || (cache.artmap = jget('data/artmap.json'));
const seriesChunk = i => cache.series[i] || (cache.series[i] = jget(`data/series/s${i}.json`));

/* owner posts (owner interface, Vercel) — merged read-only into the public views */
const API_BASE = location.hostname.endsWith('.vercel.app') ? '' : 'https://kemet-library.vercel.app';
let _ownerData = null;
async function ownerData() {
  if (_ownerData) return _ownerData;
  try {
    const r = await fetch(API_BASE + '/api/index-url', { cache: 'no-store' });
    const { url, overridesUrl } = await r.json();
    let posts = [], ov = {};
    if (url) { const d = await (await fetch(url, { cache: 'no-store' })).json(); posts = d.posts || []; }
    if (overridesUrl) { ov = await (await fetch(overridesUrl, { cache: 'no-store' })).json(); }
    _ownerData = {
      posts: posts.map(p => ({
        u: p.id, d: p.date, t: p.title, x: p.text, n: null, F: false, f: [],
        s: '', g: false, v: [], c: [], V: false, p: [], _section: p.section,
        _thumb: (p.media.find(m => m.kind === 'image') || {}).url || '',
        _media: p.media || [],
      })),
      del: new Set((ov.deleted || []).map(d => String(d.u))),
      delList: ov.deleted || [],
      edited: ov.edited || {},
      series: (ov.series || []).map(x => x.name),
    };
  } catch (e) { _ownerData = { posts: [], del: new Set(), delList: [], edited: {}, series: [] }; }
  return _ownerData;
}
const ownerPosts = async () => (await ownerData()).posts;
const ownerFor = (all, name) => all.filter(p => p._section === name);
// originals moved into series `name` by an owner edit
async function editedInArticles(od, name) {
  const out = [];
  const am = await artmap();
  for (const [u, e] of Object.entries(od.edited)) {
    if (e.sec !== name || od.del.has(u)) continue;
    const pos = am[u]; if (!pos) continue;
    const arts = await seriesChunk(pos[0]);
    const a = arts[pos[1]]; if (!a) continue;
    out.push(Object.assign({}, a, { t: e.t || a.t, x: e.x || a.x }));
  }
  return out;
}
// visible articles of a static series: minus deleted, minus moved-out, edits applied
function visibleArts(arts, od, name) {
  return arts.filter(a => {
    const u = String(a.u), e = od.edited[u];
    if (od.del.has(u)) return false;
    if (e && e.sec && e.sec !== name) return false;
    return true;
  }).map(a => {
    const e = od.edited[String(a.u)];
    return e ? Object.assign({}, a, { t: e.t || a.t, x: e.x || a.x }) : a;
  });
}
/* progressive shard loader: 2 at a time, results rendered after each shard.
   Nothing is fetched until the visitor actually searches. */
function loadShardsProgressive(onShard) {
  if (shardProgress.started) return;
  shardProgress.started = true;
  (async () => {
    for (let i = 0; i < 8; i += 2) {
      await Promise.all([i, i + 1].map(k =>
        jget(`data/search/sh${k}.json`)
          .then(d => { cache.shards[k] = d; })
          .catch(() => { cache.shards[k] = {}; })
      ));
      shardProgress.loaded = Math.min(i + 2, 8);
      if (onShard) onShard(shardProgress.loaded, 8);
    }
  })();
}
/* uid -> titles entry, built once: avoids rescanning 10k titles per hit */
let _titleMap = null;
async function titleMap() {
  if (_titleMap) return _titleMap;
  const T = await titles();
  _titleMap = new Map(T.map(x => [String(x[0]), x]));
  return _titleMap;
}

/* ---------- visitor device storage: favorites + continue reading ---------- */
const FAVS_KEY = 'kemet:favs';
const LAST_KEY = 'kemet:last';
const getFavs = () => { try { return JSON.parse(localStorage.getItem(FAVS_KEY)) || []; } catch (e) { return []; } };
const isFav = uid => getFavs().some(f => String(f.u) === String(uid));
function toggleFav(entry) {
  let favs = getFavs();
  const i = favs.findIndex(f => String(f.u) === String(entry.u));
  if (i >= 0) favs.splice(i, 1); else favs.unshift(Object.assign({ ts: Date.now() }, entry));
  try { localStorage.setItem(FAVS_KEY, JSON.stringify(favs.slice(0, 500))); } catch (e) {}
  return i < 0;
}
const getLast = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY)); } catch (e) { return null; } };
function saveLast(entry) {
  try {
    const cur = getLast() || {};
    localStorage.setItem(LAST_KEY, JSON.stringify(Object.assign({}, cur, entry, { ts: Date.now() })));
  } catch (e) {}
}
function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._tm);
  t._tm = setTimeout(() => t.classList.remove('show'), 2200);
}
/* share: static /a/<uid>.html pages carry per-article OG previews; owner posts share the reader link */
async function shareArticle(uid, title) {
  const isOwner = String(uid).startsWith('o');
  const url = isOwner ? location.origin + '/#/a/' + uid : location.origin + '/a/' + uid + '.html';
  if (navigator.share) {
    try { await navigator.share({ title: title || 'مقال من مكتبة كيميت العظمي', url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(url); toast('تم نسخ رابط المقال'); }
  catch (e) { window.prompt('انسخ رابط المقال:', url); }
}
function readerActionsHTML(uid) {
  const fav = isFav(uid);
  return `<div class="reader-actions">
    <button class="r-act" id="share-btn" type="button" aria-label="مشاركة المقال">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="10.7" x2="15.4" y2="6.3"/><line x1="8.6" y1="13.3" x2="15.4" y2="17.7"/></svg>
      <span>مشاركة</span>
    </button>
    <button class="r-act ${fav ? 'is-fav' : ''}" id="fav-btn" type="button" aria-label="حفظ في المفضلة">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="${fav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 21c-5.5-3.8-9-7.3-9-11a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 3.7-3.5 7.2-9 11z"/></svg>
      <span>${fav ? 'في المفضلة' : 'مفضلة'}</span>
    </button>
  </div>`;
}
function wireReaderActions(uid, entry) {
  const sb = document.getElementById('share-btn');
  if (sb) sb.addEventListener('click', () => shareArticle(uid, entry.t));
  const fb = document.getElementById('fav-btn');
  if (fb) fb.addEventListener('click', () => {
    const on = toggleFav(entry);
    fb.classList.toggle('is-fav', on);
    fb.querySelector('svg').setAttribute('fill', on ? 'currentColor' : 'none');
    fb.querySelector('span').textContent = on ? 'في المفضلة' : 'مفضلة';
    toast(on ? 'أضيف إلى المفضلة' : 'أزيل من المفضلة');
  });
}

/* ---------- owner tools in the reader (visible only with an owner session, API hosts only) ---------- */
let _ownerAuthed = null;
async function ownerAuthed() {
  if (_ownerAuthed !== null) return _ownerAuthed;
  try {
    const r = await fetch('api/status', { cache: 'no-store' });
    if (!r.ok) throw new Error('no api');
    const j = await r.json();
    _ownerAuthed = !!j.authed;
  } catch (e) { _ownerAuthed = false; }
  return _ownerAuthed;
}
async function ownerApi(body) {
  const r = await fetch('api/library', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  let j = {};
  try { j = await r.json(); } catch (e) {}
  return { ok: r.ok && j.ok !== false, data: j };
}
function ownerToolsHTML() {
  return `<div class="reader-actions owner-actions">
    <button class="r-act" id="own-edit" type="button" aria-label="تعديل المقال">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg>
      <span>تعديل</span>
    </button>
    <button class="r-act own-danger" id="own-del" type="button" aria-label="حذف المقال">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
      <span>حذف</span>
    </button>
  </div>`;
}
function wireOwnerTools(uid, si, a, m, od) {
  const ed = document.getElementById('own-edit');
  const dl = document.getElementById('own-del');
  if (dl) dl.addEventListener('click', async () => {
    if (!confirm('حذف هذا المقال من المكتبة؟ يمكن استعادته لاحقًا من سجل المحذوفات في بوابة الصاحب.')) return;
    dl.disabled = true;
    const r = await ownerApi({ action: 'deleteOriginal', u: String(uid), si });
    if (r.ok) { _ownerData = null; toast('تم الحذف ✓'); location.hash = '#/'; }
    else { dl.disabled = false; toast('تعذر الحذف — حاول مرة أخرى'); }
  });
  if (ed) ed.addEventListener('click', () => {
    const cur = od.edited[String(uid)] || {};
    const secs = [...new Set([...(m.series || []).map(s => s.name), ...((od && od.series) || []).map(s => s.name || s)])].filter(Boolean);
    const curSec = cur.sec || m.series[si].name;
    const ov = document.createElement('div');
    ov.className = 'own-modal';
    ov.innerHTML = `<div class="own-card">
      <h3>تعديل المقال</h3>
      <label>العنوان</label>
      <input id="oe-title" type="text" value="${esc(cur.t || a.t || '')}">
      <label>النص</label>
      <textarea id="oe-text" rows="12">${esc(cur.x || a.x || '')}</textarea>
      <label>القسم</label>
      <select id="oe-sec">${secs.map(n => `<option value="${esc(n)}" ${n === curSec ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <div class="own-btns">
        <button id="oe-save" class="r-act" type="button">حفظ التعديل</button>
        <button id="oe-cancel" class="r-act" type="button">إلغاء</button>
      </div>
      <div id="oe-msg" class="own-msg"></div>
    </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
    ov.querySelector('#oe-cancel').addEventListener('click', () => ov.remove());
    ov.querySelector('#oe-save').addEventListener('click', async () => {
      const btn = ov.querySelector('#oe-save');
      const title = ov.querySelector('#oe-title').value.trim();
      const text = ov.querySelector('#oe-text').value;
      const sec = ov.querySelector('#oe-sec').value;
      if (!text.trim()) { ov.querySelector('#oe-msg').textContent = 'النص فارغ'; return; }
      btn.disabled = true;
      const r = await ownerApi({ action: 'editOriginal', u: String(uid), si, title, text, section: sec });
      if (r.ok) { _ownerData = null; ov.remove(); toast('تم حفظ التعديل ✓'); viewArticle(uid); }
      else { btn.disabled = false; ov.querySelector('#oe-msg').textContent = 'تعذر الحفظ — حاول مرة أخرى'; }
    });
  });
}

/* ---------- chrome ---------- */
function setProgress(p) { $progress.style.width = (p * 100) + '%'; }
let _posTm = null;
window.addEventListener('scroll', () => {
  if (!document.body.classList.contains('reading')) return;
  const h = document.documentElement;
  const max = h.scrollHeight - h.clientHeight;
  const frac = max > 0 ? h.scrollTop / max : 0;
  setProgress(frac);
  if (_posTm) return;
  _posTm = setTimeout(() => {
    _posTm = null;
    const cur = getLast();
    if (cur && document.body.classList.contains('reading')) saveLast({ pos: Math.round(frac * 1000) / 1000 });
  }, 800);
}, { passive: true });

const observer = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) { e.target.classList.add('in'); observer.unobserve(e.target); }
}), { rootMargin: '40px' });
function revealIn(el) { el.querySelectorAll('.reveal:not(.in)').forEach(x => observer.observe(x)); }

function footHTML(m) {
  return `<footer class="site-foot">
    <span class="glyph">𓋹 𓂀 𓆣 𓇳 𓅓</span>
    نسخة أرشيفية خاصة من منشورات صفحة «كيميت العظمي — خفايا وأسرار» ·
    ${arNum(m.total)} مقال في ${arNum(m.nseries)} قسمًا · النصوص كما نشرتها الصفحة
    <br><a href="owner.html" style="color:inherit;opacity:.35;font-size:.7rem;text-decoration:none">𓋹 بوابة صاحب المكتبة</a>
  </footer>`;
}

function snippet(text, n = 130) {
  const t = text.replace(/\s+/g, ' ').trim();
  return esc(t.length > n ? t.slice(0, n) + '…' : t);
}

/* ---------- home ---------- */
async function viewHome() {
  document.body.classList.remove('reading');
  const [m0, od] = await Promise.all([manifest(), ownerData()]);
  // live-adjust: deleted/moved articles and owner-created series
  const movedIn = {}, movedOut = {}, delIn = {};
  for (const d of od.delList) delIn[d.si] = (delIn[d.si] || 0) + 1;
  for (const e of Object.values(od.edited)) {
    if (e.si !== null && e.si !== undefined) movedOut[e.si] = (movedOut[e.si] || 0) + 1;
    if (e.sec) movedIn[e.sec] = (movedIn[e.sec] || 0) + 1;
  }
  const m = Object.assign({}, m0, {
    total: m0.total - od.del.size,
    series: m0.series.map(x => Object.assign({}, x, {
      n: x.n - (delIn[x.i] || 0) - (movedOut[x.i] || 0) + (movedIn[x.name] || 0),
    })),
  });
  const customCards = od.series.filter(n => !m.series.some(x => x.name === n)).map((name, k) => ({
    i: m.series.length + k, name,
    n: ownerFor(od.posts, name).length + (movedIn[name] || 0),
    desc: 'owner', oldest: '', newest: '',
  }));
  m.series = m.series.concat(customCards);
  m.nseries = m.series.length;
  const years = m.series.map(s => s.oldest).filter(Boolean).sort()[0] || '';
  $app.innerHTML = `
  <section class="hero">
    <div class="hero-glyphs glyph">𓋹 𓂀 𓆣 𓇳 𓅓 𓊵 𓈖</div>
    <h1>مكتبة كيميت العظمي</h1>
    <div class="sub">خفايا وأسرار · أرشيف الصفحة الكامل${years ? ' منذ ' + arNum(years.slice(0, 4)) : ''}</div>
    <div class="hero-stats">
      <div class="stat"><b>${arNum(m.total)}</b><span>مقال</span></div>
      <div class="stat"><b>${arNum(m.nseries)}</b><span>سلسلة وقسم</span></div>
      <div class="stat"><b>${arNum(m.nvids || 0)}+</b><span>فيديو مرتبط</span></div>
    </div>
  </section>
  <div class="search-wrap">
    <div class="search-box">
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg>
      <input id="home-q" type="search" placeholder="ابحث في ${arNum(m.total)} مقال…" autocomplete="off">
    </div>
    <div class="search-status" id="home-q-status"></div>
  </div>
  ${continueCardHTML()}
  ${favStripHTML()}
  <div class="h-divider glyph">𓂀 𓋹 𓂀</div>
  <section class="section">
    <h3 class="section-title">السلاسل والأقسام</h3>
    <div class="series-grid">
      ${m.series.map((s, k) => `
        <a class="series-card reveal ${BUCKET(s.name) ? 'is-bucket' : ''}" data-glyph="${glyphFor(k)}" href="#/s/${s.i}" style="transition-delay:${Math.min(k * 30, 300)}ms">
          <span class="s-count">${arNum(s.n)}</span>
          <span class="s-name">${esc(s.name)}</span>
          <span class="s-meta">${s.oldest ? arNum(s.oldest.slice(0, 4)) + ' — ' + arNum((s.newest || s.oldest).slice(0, 4)) : 'بدون تاريخ ظاهر'}</span>
        </a>`).join('')}
    </div>
  </section>
  ${footHTML(m)}`;
  revealIn($app);
  const q = document.getElementById('home-q');
  q.addEventListener('input', () => { location.hash = '#/q/' + encodeURIComponent(q.value); });
  q.addEventListener('focus', () => { if (q.value) location.hash = '#/q/' + encodeURIComponent(q.value); });
  const dismiss = document.getElementById('continue-dismiss');
  if (dismiss) dismiss.addEventListener('click', e => {
    e.preventDefault();
    try { localStorage.removeItem(LAST_KEY); } catch (err) {}
    document.getElementById('continue-card').remove();
  });
}

function continueCardHTML() {
  const last = getLast();
  if (!last || !last.u) return '';
  const pct = Math.round((last.pos || 0) * 100);
  return `<a class="continue-card reveal" id="continue-card" href="#/a/${last.u}">
    <span class="c-glyph glyph">𓂀</span>
    <span class="c-body">
      <span class="c-kicker">تابع القراءة من حيث توقفت</span>
      <span class="c-title">${esc(last.t || 'مقال')}</span>
      <span class="c-meta">${fmtDate(last.d)}${pct > 1 ? ' · قرأت ' + arNum(pct) + '٪' : ''}</span>
      <span class="c-bar"><span style="width:${pct}%"></span></span>
    </span>
    <button class="c-dismiss" id="continue-dismiss" type="button" aria-label="إخفاء">✕</button>
  </a>`;
}

function favStripHTML() {
  const favs = getFavs();
  if (!favs.length) return '';
  return `<section class="section fav-strip">
    <h3 class="section-title"><a href="#/favs">المفضلة · ${arNum(favs.length)}</a></h3>
    <div class="fav-strip-row">
      ${favs.slice(0, 4).map(f => `<a class="fav-chip" href="#/a/${f.u}">${esc(f.t || 'مقال')}</a>`).join('')}
      ${favs.length > 4 ? `<a class="fav-chip more" href="#/favs">+${arNum(favs.length - 4)}</a>` : ''}
    </div>
  </section>`;
}

/* ---------- favorites ---------- */
async function viewFavs() {
  document.body.classList.remove('reading');
  const [m, od] = await Promise.all([manifest(), ownerData()]);
  const favs = getFavs().filter(f => !od.del.has(String(f.u)));
  $app.innerHTML = `
  <div class="page-head">
    <div class="crumb"><a href="#/">المكتبة</a> ‹ المفضلة</div>
    <h2>المفضلة</h2>
    <div class="p-meta">محفوظة على هذا الجهاز فقط · ${arNum(favs.length)} مقال</div>
  </div>
  <div class="h-divider glyph">𓆣 𓇳 𓆣</div>
  <div class="art-list" id="fav-list">
    ${favs.length ? favs.map(f => `
      <div class="art-row fav-row">
        <a class="a-body" href="#/a/${f.u}">
          <span class="a-title">${esc(f.t || 'مقال')}</span>
          <span class="a-meta"><span class="chip">𓏞 ${fmtDate(f.d)}</span>${f.sec ? `<span class="chip">${esc(f.sec)}</span>` : ''}</span>
        </a>
        <button class="fav-remove" data-u="${esc(String(f.u))}" type="button" aria-label="إزالة من المفضلة">✕</button>
      </div>`).join('') : '<div class="loading-screen"><p>لا مفضلة بعد — افتح أي مقال واضغط «مفضلة».</p></div>'}
  </div>
  ${footHTML(m)}`;
  $app.querySelectorAll('.fav-remove').forEach(b => b.addEventListener('click', () => {
    toggleFav({ u: b.dataset.u });
    toast('أزيل من المفضلة');
    viewFavs();
  }));
}
const BUCKETS = ['منشورات منفردة', 'متفرقات', 'صباح الخير', 'سكرين شوت', 'متفرقات للتاريخ'];
const BUCKET = n => BUCKETS.includes(n);


/* ---------- series ---------- */
async function viewSeries(i, shown = 40) {
  document.body.classList.remove('reading');
  const [m, od] = await Promise.all([manifest(), ownerData()]);
  const customNames = od.series.filter(n => !m.series.some(x => x.name === n));
  let s, arts;
  $app.innerHTML = '<div class="loading-screen"><span class="glyph spin-sun">𓇳</span><p>جاري تحميل السلسلة…</p></div>';
  if (i >= m.series.length) {
    // owner-created series: owner posts + moved-in originals, newest first
    const name = customNames[i - m.series.length];
    if (!name) { location.hash = '#/'; return; }
    s = { i, name, n: 0, desc: 'owner', oldest: '', newest: '' };
    arts = ownerFor(od.posts, name).concat(await editedInArticles(od, name));
    s.n = arts.length;
  } else {
    s = m.series[i];
    if (!s) { location.hash = '#/'; return; }
    arts = visibleArts(await seriesChunk(i), od, s.name);
    const own = ownerFor(od.posts, s.name).concat(await editedInArticles(od, s.name));
    if (s.desc) arts.unshift(...own); else arts.push(...own);
  }
  $app.innerHTML = `
  <div class="page-head">
    <div class="crumb"><a href="#/">المكتبة</a> ‹ سلسلة</div>
    <h2>${esc(s.name)}</h2>
    <div class="p-meta">${arNum(s.n)} مقال · ${s.oldest ? fmtDate(s.oldest) + ' — ' + fmtDate(s.newest) : 'بدون تاريخ ظاهر'} · ${s.desc ? 'الأحدث أولًا' : 'مرتبة بالرقم ثم التاريخ'}</div>
  </div>
  <div class="h-divider glyph">𓆣 𓇳 𓆣</div>
  <div class="art-list" id="art-list"></div>`;
  const list = document.getElementById('art-list');
  const render = () => {
    const slice = arts.slice(0, shown);
    list.innerHTML = slice.map((a, k) => {
      const label = a.n ? `مقال ${arNum(a.n)}` : (a.F ? 'الأخيرة' : arNum(k + 1));
      const title = a.t && a.t !== s.name ? esc(a.t) : snippet(a.x, 80);
      return `<a class="art-row reveal" href="#/a/${a.u}">
        <span class="art-num">${label}</span>
        <span class="a-body">
          <span class="a-title">${title}</span>
          ${a.t && a.t !== s.name ? `<span class="a-snip">${snippet(a.x)}</span>` : ''}
          <span class="a-meta">
            <span class="chip">𓏞 ${fmtDate(a.d)}</span>
            ${(a.p.length || (a._media || []).filter(m => m.kind === 'image').length) ? `<span class="chip">𓏏 ${arNum(a.p.length || a._media.filter(m => m.kind === 'image').length)} صورة</span>` : ''}
            ${(a.v.length || a.c.length || a.V || (a._media || []).some(m => m.kind === 'video')) ? '<span class="chip">▶ فيديو</span>' : ''}
          </span>
        </span>
        ${(a.p.length || a._thumb) ? `<img class="a-thumb" loading="lazy" src="${a.p.length ? 'img/' + a.p[0] + '.webp' : a._thumb}" alt="">` : ''}
      </a>`;
    }).join('') + (shown < arts.length ? `<button class="more-btn" id="more">عرض المزيد — باقي ${arNum(arts.length - shown)}</button>` : '');
    revealIn(list);
    const btn = document.getElementById('more');
    if (btn) btn.onclick = () => { shown += 50; render(); };
  };
  render();
  $app.insertAdjacentHTML('beforeend', footHTML(m));
}

/* ---------- article ---------- */
async function viewOwnerArticle(uid) {
  document.body.classList.add('reading');
  setProgress(0);
  const all = await ownerPosts();
  const a = all.find(p => p.u === uid);
  if (!a) { location.hash = '#/'; return; }
  const paras = a.x.split(/\n+/).filter(p => p.trim());
  $app.innerHTML = `
  <div class="reader">
    <nav class="reader-nav">
      <a href="#/">المكتبة</a>
      <span class="dim">منشور صاحب المكتبة</span>
      <a href="#/">المكتبة</a>
    </nav>
    <article class="reader-card">
      <header class="reader-head">
        <div class="r-glyph glyph">𓋹 𓂀 𓋹</div>
        <h1 class="reader-title">${esc(a.t || 'منشور')}</h1>
        <div class="reader-meta">
          <span class="m-chip">${esc(a._section)}</span>
          <span class="m-chip">${fmtDate(a.d)}</span>
        </div>
      </header>
      ${readerActionsHTML(uid)}
      <div class="reader-text">${paras.map(p => `<p>${esc(p)}</p>`).join('')}</div>
      ${a._media.filter(x => x.kind === 'image').length ? `<div class="reader-imgs">${a._media.filter(x => x.kind === 'image').map(x => `<img loading="lazy" src="${esc(x.url)}" alt="صورة من المنشور" data-lb>`).join('')}</div>` : ''}
      ${a._media.filter(x => x.kind === 'video').length ? `<div class="reader-vids">${a._media.filter(x => x.kind === 'video').map(x => `<figure class="vid-embed"><video controls playsinline preload="metadata" src="${esc(x.url)}" style="width:100%;max-height:70vh;border-radius:14px;background:#000"></video></figure>`).join('')}</div>` : ''}
    </article>
  </div>`;
  wireReaderActions(uid, { u: uid, t: a.t || 'منشور', d: a.d, sec: a._section });
  saveLast({ u: uid, t: a.t || 'منشور', d: a.d, pos: 0 });
  window.scrollTo(0, 0);
  $app.querySelectorAll('img[data-lb]').forEach(img => {
    img.addEventListener('click', () => openLB(img.src));
  });
}

async function viewArticle(uid) {
  if (String(uid).startsWith('o')) return viewOwnerArticle(String(uid));
  document.body.classList.add('reading');
  setProgress(0);
  const [m, am, od, isOwn] = await Promise.all([manifest(), artmap(), ownerData(), ownerAuthed()]);
  if (od.del.has(String(uid))) { location.hash = '#/'; return; }
  const pos = am[String(uid)];
  if (!pos) { location.hash = '#/'; return; }
  const [si] = pos;
  const arts = visibleArts(await seriesChunk(si), od, m.series[si].name);
  const idx = arts.findIndex(x => String(x.u) === String(uid));
  if (idx < 0) { location.hash = '#/'; return; }
  const a = arts[idx];
  const s = m.series[si];
  const prev = arts[idx - 1], next = arts[idx + 1];
  const paras = a.x.split(/\n+/).filter(p => p.trim());
  $app.innerHTML = `
  <div class="reader">
    <nav class="reader-nav">
      <a href="#/s/${si}">‹ ${esc(s.name)}</a>
      <span class="dim">${arNum(idx + 1)} / ${arNum(arts.length)}</span>
      <a href="#/">المكتبة</a>
    </nav>
    <article class="reader-card">
      <header class="reader-head">
        <div class="r-glyph glyph">𓋹 𓂀 𓋹</div>
        <h1 class="reader-title">${esc(a.t || 'مقال')}</h1>
        <div class="reader-meta">
          <span class="m-chip">${esc((od.edited[String(uid)] && od.edited[String(uid)].sec) || s.name)}</span>
          ${a.n ? `<span class="m-chip">مقال رقم ${arNum(a.n)}</span>` : ''}
          ${a.F ? '<span class="m-chip">الحلقة الأخيرة</span>' : ''}
          <span class="m-chip">${fmtDate(a.d)}</span>
        </div>
        ${a.f.length ? `<div class="flag-note">ملاحظة أرشيفية: ${esc(a.f.join('، '))}</div>` : ''}
      </header>
      ${readerActionsHTML(uid)}
      ${isOwn ? ownerToolsHTML() : ''}
      <div class="reader-text">${paras.map(p => `<p>${esc(p)}</p>`).join('')}</div>
      ${a.p.length ? `<div class="reader-imgs">${a.p.map(k => `<img loading="lazy" src="img/${k}.webp" alt="صورة من المقال" data-lb>`).join('')}</div>` : ''}
      ${(() => {
        const isDirect = u => /\/reel\/|\/videos\//.test(u);
        const seen = new Set(); const direct = []; const links = [];
        for (const [u, c] of [...a.v.map(u => [u, 0]), ...a.c.map(u => [u, 1])]) {
          if (seen.has(u)) continue; seen.add(u);
          (isDirect(u) ? direct : links).push([u, c]);
        }
        if (!direct.length && !links.length && !a.V) return '';
        const label = c => c ? 'فيديو توثيقي من تعليق الصفحة' : 'فيديو المنشور';
        return `<div class="reader-vids">
        ${direct.map(([u, c]) => `<figure class="vid-embed">
          <figcaption class="vid-cap">${label(c)}</figcaption>
          <iframe loading="lazy" src="https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u)}&show_text=false" scrolling="no" frameborder="0" allowfullscreen allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" title="${label(c)}"></iframe>
          <a class="vid-chip" href="${esc(u)}" target="_blank" rel="noopener">فتح على فيسبوك ↗</a>
        </figure>`).join('')}
        ${links.map(([u]) => `<a class="vid-chip" href="${esc(u)}" target="_blank" rel="noopener">فيديو مرتبط على فيسبوك ↗</a>`).join('')}
        ${!direct.length && !links.length && a.V ? '<div class="vid-chip">المنشور فيه فيديو — الرابط غير محفوظ</div>' : ''}
      </div>`;
      })()}
      ${a.s ? `<span class="reader-src"><a href="${esc(a.s)}" target="_blank" rel="noopener">${a.g ? 'الأصل على تلجرام' : 'الأصل على فيسبوك'} ↗</a></span>` : ''}
    </article>
    <nav class="reader-foot-nav">
      ${prev ? `<a href="#/a/${prev.u}"><small>‹ السابق</small>${prev.t ? esc(prev.t) : snippet(prev.x, 40)}</a>` : '<span></span>'}
      ${next ? `<a href="#/a/${next.u}"><small>التالي ›</small>${next.t ? esc(next.t) : snippet(next.x, 40)}</a>` : '<span></span>'}
    </nav>
  </div>
  ${footHTML(m)}`;
  wireReaderActions(uid, { u: uid, si, t: a.t || snippet(a.x, 60), d: a.d, sec: s.name });
  if (isOwn) wireOwnerTools(uid, si, a, m, od);
  const last = getLast();
  const back = last && String(last.u) === String(uid) && last.pos ? last.pos : 0;
  saveLast({ u: uid, si, t: a.t || snippet(a.x, 60), d: a.d, pos: 0 });
  if (back > 0.02) setTimeout(() => {
    const h = document.documentElement;
    window.scrollTo(0, back * (h.scrollHeight - h.clientHeight));
  }, 350);
  else window.scrollTo(0, 0);
  $app.querySelectorAll('img[data-lb]').forEach(img => {
    img.addEventListener('click', () => openLB(img.src));
  });
}

/* ---------- search ---------- */
let searchState = { q: '', timer: null };
async function viewSearch(qRaw) {
  document.body.classList.remove('reading');
  const m = await manifest();
  $app.innerHTML = `
  <div class="page-head"><h2>البحث في المكتبة</h2></div>
  <div class="search-wrap">
    <div class="search-box">
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg>
      <input id="q" type="search" placeholder="كلمة أو جملة من أي مقال…" autocomplete="off">
    </div>
    <div class="search-status" id="q-status"></div>
  </div>
  <div class="results" id="results"></div>
  ${footHTML(m)}`;
  const inp = document.getElementById('q');
  const status = document.getElementById('q-status');
  inp.value = qRaw;
  inp.focus();
  inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.addEventListener('input', () => {
    clearTimeout(searchState.timer);
    const v = inp.value;
    searchState.timer = setTimeout(() => {
      history.replaceState(null, '', '#/q/' + encodeURIComponent(v));
      runSearch(v, m, status);
    }, 220);
  });
  runSearch(qRaw, m, status);
}

let searchToken = 0;
async function runSearch(qRaw, m, status) {
  const token = ++searchToken;
  const od = await ownerData();
  const q = normQ(qRaw);
  const res = document.getElementById('results');
  if (!res) return;
  if (q.length < 2) {
    res.innerHTML = '';
    status.textContent = q.length ? 'اكتب حرفين على الأقل' : '';
    return;
  }
  const words = q.split(/\s+/).filter(Boolean);
  const seriesName = i => m.series[i] ? m.series[i].name : '';
  const T = await titles();
  const tMap = await titleMap();
  if (token !== searchToken) return;

  const render = (hits, partial) => {
    if (token !== searchToken) return;
    hits.sort((a, b) => (b.titleHit - a.titleHit) || ((b.d || '') < (a.d || '') ? -1 : 1));
    const shown = hits.slice(0, 60);
    status.textContent = (hits.length
      ? `${arNum(hits.length)} نتيجة${hits.length > 60 ? ' — أفضل ' + arNum(60) + ' معروضة' : ''}`
      : (partial ? '' : 'لا نتائج — جرّب كلمات أخرى'))
      + (partial ? ` · يفحص النصوص… ${arNum(shardProgress.loaded)}/${arNum(8)}` : '');
    res.innerHTML = shown.map(h => `
      <a class="result-item" href="#/a/${h.uid}">
        <span class="r-series">${esc(seriesName(h.si))}</span>
        <div class="r-title">${esc(h.t || '(بدون عنوان)')}</div>
        ${h.snip ? `<div class="r-snip">…${esc(h.snip.trim())}…</div>` : ''}
        <div class="r-date">${fmtDate(h.d)}</div>
      </a>`).join('');
  };

  // title hits render instantly, no shards needed
  const titleHits = [];
  for (const [uid, si, t, d] of T) {
    if (od.del.has(String(uid))) continue;
    const nt = normQ(t);
    if (words.every(w => nt.includes(w))) titleHits.push({ uid, si, t, d, snip: '', titleHit: true });
  }
  const partial = shardProgress.loaded < 8;
  render(titleHits.concat(scanLoadedShards(words, od, tMap, titleHits)), partial);
  if (partial) {
    status.textContent = `يفحص النصوص… ${arNum(shardProgress.loaded)}/${arNum(8)}`;
    loadShardsProgressive(() => {
      if (token !== searchToken) return;
      render(titleHits.concat(scanLoadedShards(words, od, tMap, titleHits)), shardProgress.loaded < 8);
    });
  }
}

function scanLoadedShards(words, od, tMap, titleHits) {
  const seen = new Set(titleHits.map(h => String(h.uid)));
  const out = [];
  for (const sh of Object.values(cache.shards)) {
    for (const [uid, text] of Object.entries(sh)) {
      if (seen.has(uid) || od.del.has(uid)) continue;
      let ok = true, first = -1;
      for (const w of words) {
        const at = text.indexOf(w);
        if (at === -1) { ok = false; break; }
        if (first === -1) first = at;
      }
      if (!ok) continue;
      const tEntry = tMap.get(uid);
      if (!tEntry) continue;
      const from = Math.max(0, first - 50);
      let snip = text.slice(from, first + 110).split('\n').slice(1).join(' ') || text.slice(from, first + 110);
      out.push({ uid: +uid, si: tEntry[1], t: tEntry[2], d: tEntry[3], snip, titleHit: false });
      if (out.length > 400) return out;
    }
  }
  return out;
}

/* ---------- lightbox ---------- */
const $lb = document.getElementById('lightbox');
function openLB(src) { $lb.querySelector('img').src = src; $lb.hidden = false; }
$lb.addEventListener('click', () => { $lb.hidden = true; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') $lb.hidden = true; });

/* ---------- router ---------- */
function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const parts = h.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (parts[0] === 's' && parts[1] !== undefined) return viewSeries(+parts[1]).catch(fail);
  if (parts[0] === 'a' && parts[1]) return viewArticle(parts[1].startsWith('o') ? parts[1] : +parts[1]).catch(fail);
  if (parts[0] === 'q') return viewSearch(decodeURIComponent(parts.slice(1).join('/') || '')).catch(fail);
  if (parts[0] === 'favs') return viewFavs().catch(fail);
  return viewHome().catch(fail);
}
function fail(e) {
  console.error(e);
  $app.innerHTML = '<div class="loading-screen"><p>حصلت مشكلة في التحميل — حدّث الصفحة.</p></div>';
}
document.getElementById('search-btn').addEventListener('click', () => {
  location.hash = '#/q/';
});
window.addEventListener('hashchange', route);
route();
