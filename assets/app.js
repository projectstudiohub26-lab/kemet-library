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
function loadShards(onTick) {
  if (shardProgress.started) return Promise.resolve();
  shardProgress.started = true;
  const jobs = [];
  for (let i = 0; i < 8; i++) {
    jobs.push(jget(`data/search/sh${i}.json`).then(d => {
      cache.shards[i] = d; shardProgress.loaded++;
      if (onTick) onTick(shardProgress.loaded, 8);
    }).catch(() => { cache.shards[i] = {}; shardProgress.loaded++; if (onTick) onTick(shardProgress.loaded, 8); }));
  }
  return Promise.all(jobs);
}

/* ---------- chrome ---------- */
function setProgress(p) { $progress.style.width = (p * 100) + '%'; }
window.addEventListener('scroll', () => {
  if (!document.body.classList.contains('reading')) return;
  const h = document.documentElement;
  const max = h.scrollHeight - h.clientHeight;
  setProgress(max > 0 ? h.scrollTop / max : 0);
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
      <div class="reader-text">${paras.map(p => `<p>${esc(p)}</p>`).join('')}</div>
      ${a._media.filter(x => x.kind === 'image').length ? `<div class="reader-imgs">${a._media.filter(x => x.kind === 'image').map(x => `<img loading="lazy" src="${esc(x.url)}" alt="صورة من المنشور" data-lb>`).join('')}</div>` : ''}
      ${a._media.filter(x => x.kind === 'video').length ? `<div class="reader-vids">${a._media.filter(x => x.kind === 'video').map(x => `<figure class="vid-embed"><video controls playsinline preload="metadata" src="${esc(x.url)}" style="width:100%;max-height:70vh;border-radius:14px;background:#000"></video></figure>`).join('')}</div>` : ''}
    </article>
  </div>`;
  $app.querySelectorAll('img[data-lb]').forEach(img => {
    img.addEventListener('click', () => openLB(img.src));
  });
  window.scrollTo(0, 0);
}

async function viewArticle(uid) {
  if (String(uid).startsWith('o')) return viewOwnerArticle(String(uid));
  document.body.classList.add('reading');
  setProgress(0);
  const [m, am, od] = await Promise.all([manifest(), artmap(), ownerData()]);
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
  window.scrollTo(0, 0);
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

async function runSearch(qRaw, m, status) {
  const od = await ownerData();
  const q = normQ(qRaw);
  const res = document.getElementById('results');
  if (!res) return;
  if (q.length < 2) {
    res.innerHTML = '';
    status.textContent = q.length ? 'اكتب حرفين على الأقل' : '';
    return;
  }
  status.textContent = shardProgress.loaded < 8
    ? `جاري تجهيز فهرس البحث… ${arNum(shardProgress.loaded)}/${arNum(8)}`
    : 'جاري البحث…';
  const T = await titles();
  await loadShards((l, t) => {
    if (status && q.length >= 2 && l < t) status.textContent = `جاري تجهيز فهرس البحث… ${arNum(l)}/${arNum(t)}`;
  });
  if (normQ(document.getElementById('q').value) !== q) return; // query changed

  const words = q.split(/\s+/).filter(Boolean);
  const seriesName = i => m.series[i] ? m.series[i].name : '';
  const hits = [];
  const matchShard = shardProgress.loaded >= 8;

  // titles first
  for (const [uid, si, t, d] of T) {
    if (od.del.has(String(uid))) continue;
    const nt = normQ(t);
    if (words.every(w => nt.includes(w))) hits.push({ uid, si, t, d, snip: '', titleHit: true });
  }
  // full text
  if (matchShard) {
    const seen = new Set(hits.map(h => h.uid));
    for (const sh of Object.values(cache.shards)) {
      for (const [uid, text] of Object.entries(sh)) {
        if (seen.has(+uid) || od.del.has(String(uid))) continue;
        let at = -1, ok = true, first = -1;
        for (const w of words) {
          at = text.indexOf(w);
          if (at === -1) { ok = false; break; }
          if (first === -1) first = at;
        }
        if (!ok) continue;
        const tEntry = T.find(x => x[0] === +uid);
        if (!tEntry) continue;
        const from = Math.max(0, first - 50);
        let snip = text.slice(from, first + 110).split('\n').slice(1).join(' ') || text.slice(from, first + 110);
        hits.push({ uid: +uid, si: tEntry[1], t: tEntry[2], d: tEntry[3], snip, titleHit: false });
        if (hits.length > 400) break;
      }
      if (hits.length > 400) break;
    }
  }
  hits.sort((a, b) => (b.titleHit - a.titleHit) || ((b.d || '') < (a.d || '') ? -1 : 1));
  const shown = hits.slice(0, 60);
  status.textContent = hits.length
    ? `${arNum(hits.length)} نتيجة${hits.length > 60 ? ' — أفضل ' + arNum(60) + ' معروضة' : ''}`
    : 'لا نتائج — جرّب كلمات أخرى';
  res.innerHTML = shown.map(h => `
    <a class="result-item" href="#/a/${h.uid}">
      <span class="r-series">${esc(seriesName(h.si))}</span>
      <div class="r-title">${esc(h.t || '(بدون عنوان)')}</div>
      ${h.snip ? `<div class="r-snip">…${esc(h.snip.trim())}…</div>` : ''}
      <div class="r-date">${fmtDate(h.d)}</div>
    </a>`).join('');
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
