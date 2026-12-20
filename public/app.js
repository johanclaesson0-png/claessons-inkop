import { parseItem, splitItems, normName, stem, categorize, CATEGORIES, matchOffer } from '/parse.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = { key: 'ci_key', name: 'ci_name', list: 'ci_list', look: 'ci_look', store: 'ci_store', page: 'ci_page', shop: 'ci_shop' };
const CAT = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));
const CORD = Object.fromEntries(CATEGORIES.map((c, n) => [c.id, n]));

// --- familjekod: från #k=... eller sparad ---
let KEY = '';
const hm = location.hash.match(/k=([A-Za-z0-9_-]+)/) || location.search.match(/[?&]key=([A-Za-z0-9_-]+)/);
if (hm) { KEY = hm[1]; localStorage.setItem(LS.key, KEY); }
else KEY = localStorage.getItem(LS.key) || '';
if (KEY) history.replaceState(null, '', '/#k=' + KEY); // så att "Lägg till på hemskärmen" får med koden

let me = localStorage.getItem(LS.name) || '';
let S = null;
let curList = localStorage.getItem(LS.list) || '';
let pending = 0;
let offerFilter = 'all';
let curStore = localStorage.getItem(LS.store) || '';
let page = localStorage.getItem(LS.page) || 'lista';
if (!['lista', 'erbj', 'recept'].includes(page)) page = 'lista';
// butiken man handlar i just nu (per telefon, glöms efter 4 timmar utan avbockning)
let shop = (() => { try { const v = JSON.parse(localStorage.getItem(LS.shop) || 'null'); return v && Date.now() - v.at < 4 * 3600e3 ? v : null; } catch { return null; } })();
function setShop(id) { shop = id ? { id, at: Date.now() } : null; shop ? localStorage.setItem(LS.shop, JSON.stringify(shop)) : localStorage.removeItem(LS.shop); render(); }
let R = null;            // receptsamlingen (hämtas när receptsidan öppnas)
let recQ = '';           // sökord på receptsidan

// --- utseende per telefon (sparas bara lokalt, inga konton behövs) ---
let look = {};
try { look = JSON.parse(localStorage.getItem(LS.look) || '{}'); } catch {}
function applyLook() {
  const d = document.documentElement;
  for (const k of ['style', 'theme', 'size', 'mode', 'fx']) { if (look[k]) d.dataset[k] = look[k]; else delete d.dataset[k]; }
  localStorage.setItem(LS.look, JSON.stringify(look));
  // I "Ren lista" ligger skrivfältet överst, direkt under snabbvalen
  const dock = document.querySelector('.dock'), chips = document.querySelector('#chips');
  if (dock && chips) {
    if (look.style === 'ren') { if (dock.parentElement !== chips.parentElement) chips.after(dock); }
    else if (dock.parentElement !== document.body) document.body.insertBefore(dock, document.querySelector('#toast'));
  }
}
const isRen = () => look.style === 'ren';
const fxOn = () => look.style === 'fun' && look.fx !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const fresh = new Set();
let lastOpen = -1;

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-key': KEY, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (r.status === 401) { localStorage.removeItem(LS.key); KEY = ''; showKeyScreen('Familjekoden stämmer inte.'); throw new Error('401'); }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}

async function load(force) {
  if (pending && !force) return;
  try {
    const j = await api('/api/state' + (S && !force ? '?since=' + S.ver : ''));
    if (j.same || (pending && !force)) return;
    S = j; render();
  } catch (e) { if (e.message !== '401') console.warn(e); }
}

async function op(body, optimistic) {
  pending++;
  if (optimistic) { optimistic(); render(); }
  try {
    const j = await api('/api/op', body);
    pending--;
    if (!pending) { S = j; render(); }
    return j.result;
  } catch (e) {
    pending--;
    if (e.message !== '401') toast('Kunde inte spara – kontrollera nätet');
    load(true);
  }
}

// --- erbjudanden ---
const today = () => new Date().toISOString().slice(0, 10);
function chainOf(name) {
  const n = String(name).toLowerCase();
  return n.includes('hemk') ? 'hemkop' : n.includes('willys') ? 'willys' : n.includes('lidl') ? 'lidl' : n.includes('coop') ? 'coop'
    : n.includes('ica') ? 'ica' : n.includes('city') ? 'citygross' : n.includes('eko') ? 'eko' : 'other';
}
function logoText(name) {
  const c = chainOf(name);
  return { hemkop: 'H', willys: 'W', lidl: 'L', coop: 'C', ica: 'ICA', citygross: 'CG', eko: 'E' }[c] || String(name).trim()[0] || '?';
}
function allOffers() {
  const t = today();
  const out = [];
  for (const s of S.offers || []) for (const o of s.items || []) {
    if (o.validTo && o.validTo < t) continue;
    out.push({ ...o, store: s.store, storeId: s.storeId, upcoming: Boolean(o.validFrom && o.validFrom > t) });
  }
  return out;
}
function dealsFor(name, offers) {
  return offers.filter(o => matchOffer(name, o)).sort((a, b) => (b.star - a.star) || (a.upcoming - b.upcoming));
}
const shortStore = (s) => String(s).replace(/^ICA Supermarket /, 'ICA ').replace(/^Stora /, '');
const CHAIN = { hemkop: 'Hemköp', willys: 'Willys', lidl: 'Lidl', coop: 'Coop', ica: 'ICA', citygross: 'City Gross', eko: 'EKO' };
const tabName = (s) => { const n = shortStore(s); const c = CHAIN[chainOf(n)]; const rest = c && n.toLowerCase().startsWith(c.toLowerCase()) ? n.slice(c.length).trim() : ''; return rest && rest.length < 14 ? `${c} ${rest}` : n; };

// --- rendering ---
function list() { return S ? (S.lists.find(l => l.id === curList) || S.lists[0]) : null; }

function render() {
  if (!S) return;
  const L = list();
  curList = L.id;
  localStorage.setItem(LS.list, curList);
  $('#listName').textContent = page === 'erbj' ? 'Erbjudanden' : page === 'recept' ? 'Recept' : L.name;
  document.title = $('#listName').textContent + ' – Claessons inköp';
  document.querySelectorAll('.tabbar [data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === page));
  const items = S.items.filter(i => i.listId === L.id);
  const open = items.filter(i => !i.checked);
  const done = items.filter(i => i.checked).sort((a, b) => b.checked.at - a.checked.at);
  const offers = allOffers();
  const dealMap = new Map(open.map(i => [i.id, dealsFor(i.name, offers)]));
  const onDeal = [...dealMap.values()].filter(d => d.length).length;

  // statistik: liten text + tunn progressbar
  const pct = items.length ? Math.round(done.length / items.length * 100) : 0;
  $('#progBar').style.width = pct + '%';
  $('#stat').innerHTML = !items.length ? '' : (open.length ? `${open.length} kvar` : '✓ Klart') + (onDeal ? ` · <span class="hot">🔥${onDeal}</span>` : '');
  if (lastOpen > 0 && open.length === 0 && items.length) celebrate(true);
  lastOpen = open.length;

  // snabbval
  const onNames = new Set(open.map(i => normName(i.name)));
  const seen = new Set();
  const freq = S.frequent.filter(f => { const k = stem(f.name); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 18);
  $('#chips').innerHTML = freq.map(f => {
    const deal = !onNames.has(normName(f.name)) && dealsFor(f.name, offers).length;
    return `<button class="chip ${onNames.has(normName(f.name)) ? 'on' : ''}" data-chip="${esc(f.name)}">${esc(f.name)}${deal ? '<span class="tag">🔥</span>' : ''}</button>`;
  }).join('');
  $('#chips').style.display = freq.length ? '' : 'none';

  // lista
  let h = '';
  if (!items.length) h = `<div class="empty"><div class="big">🛒</div><h3>Tom lista – dags att fylla på!</h3><p>Skriv nedan, tryck på ett erbjudande eller säg till Siri.</p></div>`;
  let delay = 0;
  const ord = sorter();
  for (const c of ord.cats) {
    const g = open.filter(i => (i.cat || 'ovrigt') === c.id).sort(ord.items);
    if (!g.length) continue;
    h += `<section class="cat c-${c.id}" style="animation-delay:${delay}ms"><h2><span class="ico">${c.icon}</span>${esc(c.name)}<span class="n">${g.length}</span></h2>${g.map(i => itemHtml(i, dealMap.get(i.id))).join('')}</section>`;
    delay += 50;
  }
  if (!open.length && done.length) h += `<div class="party"><div class="big">🎉</div><h3>Allt handlat!</h3></div>`;
  if (done.length) {
    h += `<section class="cat donecard" style="animation-delay:${delay}ms"><h2 class="donehead"><span class="ico">✅</span>Köpt<span class="n">${done.length}</span><button class="linkbtn" data-act="clear">Rensa</button></h2>${done.map(i => itemHtml(i, [])).join('')}</section>`;
  }
  $('#list').innerHTML = h;
  fresh.clear();
  renderShop();

  renderOffers(L, offers, onNames);
  if (page === 'recept') renderRecipes();
}

// Ordning för listan: standard = kategoriordningen. Med vald butik vägs familjens inlärda
// plockordning in (ju fler rundor, desto mer styr den).
function sorter() {
  const L = shop && S.sortings && S.sortings[shop.id];
  const n = CATEGORIES.length - 1;
  // kategorier som setts i butiken får sin inlärda plats; övriga placeras direkt efter närmaste
  // inlärda kategori som kommer före dem i standardordningen (eller före den första efter)
  const CS = {};
  if (L) {
    for (const c of CATEGORIES) { const d = L.cat[c.id]; if (d) CS[c.id] = (d[0] * d[1] + (CORD[c.id] / n) * 0.3) / (d[1] + 0.3); }
    let prev = null, k = 0;
    for (const c of CATEGORIES) {
      if (CS[c.id] != null && L.cat[c.id]) { prev = CS[c.id]; k = 0; continue; }
      k++;
      if (prev != null) CS[c.id] = prev + k * 0.001;
      else { const next = CATEGORIES.slice(CORD[c.id]).find(x => L.cat[x.id]); CS[c.id] = (next ? CS[next.id] : 1) - (10 - k) * 0.001; }
    }
  }
  const catS = (c) => L ? (CS[c] ?? 1) : (CORD[c] ?? n) / n;
  const itemS = (i) => { const cs = catS(i.cat || 'ovrigt'); const d = L && L.item[stem(i.name)]; return d ? (d[0] * d[1] + cs) / (d[1] + 1) : cs; };
  return {
    cats: L ? CATEGORIES.slice().sort((a, b) => catS(a.id) - catS(b.id)) : CATEGORIES,
    items: L ? (a, b) => (itemS(a) - itemS(b)) || a.name.localeCompare(b.name, 'sv') : (a, b) => a.name.localeCompare(b.name, 'sv'),
  };
}
function shopName(id) { const s = (S.stores || []).find(x => x.id === id); return s ? s.name : id; }
function renderShop() {
  const b = $('#shopBtn');
  if (!shop) { b.className = 'shopbtn'; b.innerHTML = `📍 <span>Var handlar du? <b>Välj butik</b> så sorteras listan</span>`; return; }
  const L = S.sortings && S.sortings[shop.id], t = L ? L.trips : 0;
  const state = !t ? 'lär sig – bocka av i den ordning du plockar' : t < 3 ? `lär sig (${t} ${t === 1 ? 'runda' : 'rundor'})` : `sorterad efter ${t} rundor`;
  b.className = 'shopbtn on';
  b.innerHTML = `📍 <span><b>${esc(shortStore(shopName(shop.id)))}</b> · ${state}</span><span class="x">Byt</span>`;
}
$('#shopBtn').onclick = () => {
  const so = S.sortings || {};
  const rounds = (id) => so[id] ? ` <span class="n">${so[id].trips} ${so[id].trips === 1 ? 'runda' : 'rundor'}</span>` : '';
  openSheet(`<h2>📍 Var handlar du?</h2>
    <p class="hint">Välj butiken du står i. Bocka av varorna i den ordning du plockar dem – då lär sig appen butikens ordning och sorterar listan efter den nästa gång. Valet gäller bara din telefon och släpper efter 4 timmar.</p>
    ${(S.stores || []).map(st => `<button class="menuitem ${shop && shop.id === st.id ? 'cur' : ''}" data-shop="${esc(st.id)}">${esc(st.name)}${rounds(st.id)}</button>`).join('')}
    <button class="menuitem" data-shop="">Ingen butik (vanlig ordning)</button>
    ${shop && so[shop.id] ? `<button class="linkbtn" id="shReset" style="margin-top:14px">Glöm inlärd ordning för ${esc(shopName(shop.id))}</button>` : ''}`, (s) => {
    s.querySelectorAll('[data-shop]').forEach(x => x.onclick = () => { closeSheet(); setShop(x.dataset.shop); if (x.dataset.shop) toast(`📍 Handlar i ${shortStore(shopName(x.dataset.shop))}`); });
    const r = s.querySelector('#shReset');
    if (r) r.onclick = () => { if (!confirm('Glömma den inlärda ordningen för den här butiken?')) return; const id = shop.id; closeSheet(); op({ op: 'resetSorting', storeId: id }, () => { delete S.sortings[id]; }); toast('Ordningen är nollställd'); };
  });
};

function itemHtml(i, deals) {
  const meta = i.checked ? `Köpt${i.checked.by ? ' av ' + esc(i.checked.by) : ''} ${fmtDate(i.checked.at)}` : `${esc(i.by)} · ${fmtDate(i.added)}`;
  let deal = '';
  if (deals && deals.length) {
    const d = deals[0], stores = new Set(deals.map(x => x.storeId)).size;
    deal = `<button class="deal" data-deal="${esc(i.id)}"><b><span class="fire">🔥</span> ${esc(d.price)}</b><small>${esc(CHAIN[chainOf(d.store)] || shortStore(d.store))}${stores > 1 ? ` +${stores - 1}` : ''}</small></button>`;
  }
  return `<div class="item ${i.checked ? 'done' : ''} ${i.pending ? 'pending' : ''} ${fresh.has(normName(i.name)) ? 'fresh' : ''}" data-id="${esc(i.id)}">
    <button class="check" data-act="toggle" aria-label="${i.checked ? 'Ångra' : 'Bocka av'}"></button>
    <div class="body"><div data-act="edit"><div class="name">${i.qty ? `<span class="qty">${esc(i.qty)}</span>` : ''}${esc(i.name)}</div><div class="meta">${meta}</div></div></div>${deal}
  </div>`;
}

function renderOffers(L, offers, onNames) {
  const stores = (S.stores || []);
  const byStore = new Map();
  for (const o of offers) { if (!byStore.has(o.storeId)) byStore.set(o.storeId, []); byStore.get(o.storeId).push(o); }
  const filtered = (arr) => (offerFilter === 'star' ? arr.filter(o => o.star) : offerFilter === 'next' ? arr.filter(o => o.upcoming) : arr)
    .slice().sort((a, b) => (b.star - a.star) || (a.upcoming - b.upcoming) || (CORD[a.cat] ?? 99) - (CORD[b.cat] ?? 99));
  const known = new Set(stores.map(s => s.id));
  const extra = [...byStore.keys()].filter(k => !known.has(k)).map(k => ({ id: k, name: byStore.get(k)[0].store }));
  const all = [...stores, ...extra].filter(s => byStore.has(s.id));
  if (!all.length) { $('#offers').innerHTML = `<div class="empty"><div class="big">🏷️</div><h3>Inga erbjudanden just nu</h3><p>Veckans erbjudanden läses in automatiskt varje måndag morgon.</p></div>`; return; }
  if (curStore !== 'all' && !all.some(s => s.id === curStore)) curStore = all[0].id;
  const total = filtered(offers).length;
  let h = `<div class="offhead"><h2><span>🔥 Veckans fynd</span></h2>
      <div class="seg"><button class="${offerFilter === 'all' ? 'on' : ''}" data-f="all">Alla</button><button class="${offerFilter === 'star' ? 'on' : ''}" data-f="star">⭐ Topp</button>${offers.some(o => o.upcoming) ? `<button class="${offerFilter === 'next' ? 'on' : ''}" data-f="next">Kommande</button>` : ''}</div></div>
    <div class="stabs">${all.map(s => `<button class="stab b-${chainOf(s.name)} ${s.id === curStore ? 'on' : ''}" data-st="${esc(s.id)}"><span class="logo">${esc(logoText(s.name))}</span>${esc(tabName(s.name))}<span class="c">${filtered(byStore.get(s.id)).length}</span></button>`).join('')}
      <button class="stab all ${curStore === 'all' ? 'on' : ''}" data-st="all">Alla butiker<span class="c">${total}</span></button></div>`;
  for (const s of (curStore === 'all' ? all : all.filter(x => x.id === curStore))) {
    const arr = filtered(byStore.get(s.id) || []);
    const rec = (S.offers || []).find(o => o.storeId === s.id);
    const until = [...new Set(arr.map(o => o.validTo).filter(Boolean))].sort()[0];
    h += `<div class="oblock b-${chainOf(s.name)}"><div class="ohead"><span class="logo">${esc(logoText(s.name))}</span><span><span class="sname">${esc(s.name)}</span><span class="ssub">${arr.length} erbjudanden${until ? ' · gäller t.o.m. ' + fmtShort(until) : ''}${rec ? ' · uppd. ' + fmtDate(rec.updated) : ''}</span></span></div>
      ${arr.length ? arr.map(o => offerRow(o, onNames)).join('') : `<div class="nostore">Inga ${offerFilter === 'star' ? 'toppfynd' : 'erbjudanden'} här.</div>`}</div>`;
  }
  $('#offers').innerHTML = h;
}

function offerRow(o, onNames) {
  const key = o.item || o.name;
  const added = [...onNames].some(nm => matchOffer(nm, o));
  const em = (CAT[o.cat] || CAT.ovrigt).icon;
  const sub = [o.upcoming ? `<span class="next">från ${esc(fmtShort(o.validFrom))}</span>` : '', o.why ? `<span class="why">${esc(o.why)}</span>` : '', esc(o.info || '')].filter(Boolean).join(' · ');
  return `<div class="orow ${o.star ? 'star' : ''} ${added ? 'added' : ''}">
    <span class="oem">${em}</span>
    <div class="ob"><div class="ot">${o.star ? '⭐ ' : ''}${esc(o.name)}</div>${sub ? `<div class="os">${sub}</div>` : ''}</div>
    <span class="op">${esc(o.price)}</span>
    <button class="oadd" data-add="${esc(key)}" aria-label="${added ? 'På listan' : 'Lägg till ' + esc(key)}">${added ? '✓' : '+'}</button>
  </div>`;
}

function fmtShort(d) {
  if (!d) return '';
  const x = new Date(d + 'T12:00:00');
  return isNaN(x) ? d : x.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
}
function fmtDate(t) {
  if (!t) return '';
  const d = new Date(t), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  const hm = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  if (days === 0) return 'idag ' + hm;
  if (days === 1) return 'igår';
  if (days < 7) return d.toLocaleDateString('sv-SE', { weekday: 'long' });
  return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' });
}

let toastT;
function toast(msg, action, fn, hot) {
  const t = $('#toast');
  t.className = 'toast' + (hot ? ' hot' : '');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('show'); fn(); };
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), action || hot ? 4500 : 2500);
}
const buzz = (ms = 12) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };

// --- konfetti ---
const cv = $('#confetti'), cx = cv.getContext('2d');
let parts = [], raf = 0;
function burst(x, y, n = 26, spread = 1) {
  if (!fxOn()) return;
  const colors = ['#00d9a3', '#7c5cff', '#ff4fa3', '#ffb02e', '#2ec5ff'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (2 + Math.random() * 6) * spread;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4 * spread, r: 3 + Math.random() * 4, c: colors[i % colors.length], life: 1, rot: Math.random() * 6, vr: (Math.random() - .5) * .4, sq: Math.random() > .5 });
  }
  if (!raf) loop();
}
function loop() {
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
  cx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  cx.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter(p => p.life > 0);
  for (const p of parts) {
    p.x += p.vx; p.y += p.vy; p.vy += .25; p.vx *= .985; p.rot += p.vr; p.life -= .012;
    cx.globalAlpha = Math.max(0, p.life); cx.fillStyle = p.c;
    cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot);
    if (p.sq) cx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); else { cx.beginPath(); cx.arc(0, 0, p.r / 1.4, 0, 7); cx.fill(); }
    cx.restore();
  }
  raf = parts.length ? requestAnimationFrame(loop) : 0;
  if (!raf) cx.clearRect(0, 0, innerWidth, innerHeight);
}
function celebrate(big) {
  if (!fxOn()) return;
  for (let i = 0; i < (big ? 6 : 1); i++) setTimeout(() => burst(innerWidth * (0.15 + Math.random() * .7), innerHeight * (.2 + Math.random() * .3), 60, 1.6), i * 180);
  buzz([20, 40, 20]);
}

// --- åtgärder ---
function addText(text, quiet) {
  const L = list();
  const parsed = splitItems(text).map(parseItem).filter(Boolean).map(p => ({ ...p, cat: categorize(p.name, S.catmap) }));
  if (!parsed.length) return;
  parsed.forEach(p => fresh.add(normName(p.name)));
  buzz();
  op({ op: 'add', text, listId: L.id, by: me }, () => {
    for (const p of parsed) {
      const ex = S.items.find(i => i.listId === L.id && normName(i.name) === normName(p.name));
      if (ex) { ex.checked = null; if (p.qty) ex.qty = p.qty; }
      else S.items.push({ id: 'tmp' + Math.random(), listId: L.id, ...p, by: me, added: Date.now(), checked: null, pending: true });
    }
  }).then(r => {
    if (r && r.existed && r.existed.length && !r.added.length) return toast(`${r.existed.join(', ')} finns redan på listan`);
    if (quiet) return;
    const offers = allOffers();
    for (const p of parsed) {
      const d = dealsFor(p.name, offers);
      if (d.length) { toast(`🔥 ${p.name} är på erbjudande: ${d[0].price} på ${shortStore(d[0].store)}${d.length > 1 ? ` (+${d.length - 1} till)` : ''}`, null, null, true); break; }
    }
  });
}

function toggle(id, el) {
  const it = S.items.find(i => i.id === id);
  if (!it || it.pending) return;
  const check = !it.checked;
  if (check && el) { const r = el.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 22); buzz(15); }
  if (shop) { shop.at = Date.now(); localStorage.setItem(LS.shop, JSON.stringify(shop)); }
  op({ op: check ? 'check' : 'uncheck', id, by: me, shop: shop && shop.id }, () => { it.checked = check ? { at: Date.now(), by: me } : null; });
  if (check) toast(`✓ ${it.name}`, 'Ångra', () => op({ op: 'uncheck', id }, () => { it.checked = null; }));
}

$('#addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#addInput').value.trim();
  if (!v) return;
  addText(v);
  $('#addInput').value = '';
  hideSuggest();
});

// förslag medan man skriver: erbjudanden + vanliga varor
function showSuggest() {
  const q = $('#addInput').value.trim();
  const box = $('#suggest');
  if (!S || q.length < 2) return hideSuggest();
  const last = splitItems(q).pop() || q;
  const p = parseItem(last);
  const name = p ? p.name : last;
  const offers = allOffers();
  const deals = offers.filter(o => matchOffer(name, o) || normName(o.name).includes(normName(name))).slice(0, 8);
  const freq = S.frequent.filter(f => normName(f.name).startsWith(normName(name)) && normName(f.name) !== normName(name)).slice(0, 4);
  if (!deals.length && !freq.length) return hideSuggest();
  box.innerHTML = (deals.length ? `<h4>🔥 På erbjudande just nu</h4>` + deals.map(o => `
      <button class="sg" data-sg="${esc(o.item || o.name)}"><span class="em">${(CAT[o.cat] || CAT.ovrigt).icon}</span><span class="sb"><span class="st">${o.star ? '⭐ ' : ''}${esc(o.name)}</span><span class="ss">${esc(o.store)}${o.upcoming ? ' · från ' + fmtShort(o.validFrom) : ''}</span></span><span class="sp">${esc(o.price)}</span></button>`).join('') : '')
    + (freq.length ? `<h4>Brukar köpas</h4>` + freq.map(f => `<button class="sg" data-sg="${esc(f.name)}"><span class="em">${(CAT[parseItem(f.name)?.cat] || CAT.ovrigt).icon}</span><span class="sb"><span class="st">${esc(f.name)}</span></span></button>`).join('') : '');
  box.hidden = false;
}
function hideSuggest() { $('#suggest').hidden = true; }
$('#addInput').addEventListener('input', showSuggest);
$('#addInput').addEventListener('focus', showSuggest);
$('#addInput').addEventListener('blur', () => setTimeout(hideSuggest, 200));
$('#suggest').addEventListener('pointerdown', (e) => e.preventDefault());
$('#suggest').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sg]');
  if (!b) return;
  const parts = splitItems($('#addInput').value);
  parts.pop();
  addText([...parts, b.dataset.sg].join(', '));
  $('#addInput').value = '';
  hideSuggest();
});

$('#list').addEventListener('click', (e) => {
  const dl = e.target.closest('[data-deal]');
  if (dl) return dealSheet(dl.dataset.deal);
  const a = e.target.closest('[data-act]');
  const row = e.target.closest('.item');
  if (isRen() && row && (!a || a.dataset.act !== 'clear')) { if (!pressedLong) toggle(row.dataset.id, null); return; }
  if (!a) return;
  if (a.dataset.act === 'toggle') toggle(row.dataset.id, a);
  else if (a.dataset.act === 'edit') {
    editSheet(row.dataset.id);
  }
  else if (a.dataset.act === 'clear') {
    const L = list();
    op({ op: 'clearChecked', listId: L.id }, () => { S.items = S.items.filter(i => !(i.listId === L.id && i.checked)); });
  }
});

// Ren lista: tryck på raden = bocka av, håll inne = ändra
let listPressT, pressedLong = false;
$('#list').addEventListener('pointerdown', (e) => {
  const row = e.target.closest('.item');
  pressedLong = false;
  if (!row || !isRen()) return;
  listPressT = setTimeout(() => { pressedLong = true; buzz(20); editSheet(row.dataset.id); }, 550);
});
['pointerup', 'pointerleave', 'pointercancel', 'scroll'].forEach(ev => $('#list').addEventListener(ev, () => clearTimeout(listPressT), true));
$('#list').addEventListener('contextmenu', (e) => { if (isRen() && e.target.closest('.item')) e.preventDefault(); });

// mikrofon: tal till text (Safari/Chrome), annars tangentbordets mikrofon
$('#micBtn').onclick = () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $('#addInput').focus(); return toast('Tryck på mikrofonen på tangentbordet för att prata'); }
  const r = new SR();
  r.lang = 'sv-SE'; r.interimResults = false; r.maxAlternatives = 1;
  $('#micBtn').classList.add('on');
  r.onresult = (ev) => { const t = ev.results[0][0].transcript; if (t) { addText(t); toast('🎙️ ' + t); } };
  r.onerror = () => toast('Jag hörde inget – försök igen');
  r.onend = () => $('#micBtn').classList.remove('on');
  r.start();
};
$('#moreBtn').onclick = () => $('#listBtn').click();

// snabbval: tryck = lägg till / bocka av, håll inne = glöm
let pressT, longPressed = false;
$('#chips').addEventListener('pointerdown', (e) => {
  const c = e.target.closest('[data-chip]');
  if (!c) return;
  longPressed = false;
  pressT = setTimeout(() => {
    longPressed = true;
    if (confirm(`Ta bort "${c.dataset.chip}" från snabbvalen?`)) op({ op: 'forgetFrequent', name: c.dataset.chip }, () => { S.frequent = S.frequent.filter(f => f.name !== c.dataset.chip); });
  }, 650);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('#chips').addEventListener(ev, () => clearTimeout(pressT)));
$('#chips').addEventListener('scroll', () => clearTimeout(pressT));
$('#chips').addEventListener('click', (e) => {
  const c = e.target.closest('[data-chip]');
  if (!c || longPressed) return;
  const L = list();
  const ex = S.items.find(i => i.listId === L.id && !i.checked && normName(i.name) === normName(c.dataset.chip));
  if (ex) toggle(ex.id, c); else addText(c.dataset.chip);
});

$('#offers').addEventListener('click', (e) => {
  const f = e.target.closest('[data-f]');
  if (f) { offerFilter = f.dataset.f; render(); return; }
  const t = e.target.closest('[data-st]');
  if (t) { curStore = t.dataset.st; localStorage.setItem(LS.store, curStore); render(); return; }
  const b = e.target.closest('[data-add]');
  if (b) {
    if (b.closest('.orow').classList.contains('added')) return;
    const r = b.getBoundingClientRect(); burst(r.left + r.width / 2, r.top, 18);
    addText(b.dataset.add, true);
    toast(`🛒 ${b.dataset.add} tillagd`);
  }
});


// --- sidor: Lista / Erbjudanden / Recept ---
function setPage(p) {
  page = p; localStorage.setItem(LS.page, p);
  document.documentElement.dataset.page = p;
  closeSheet(); render(); scrollTo(0, 0);
  if (p === 'recept') loadRecipes();
}
document.querySelector('.tabbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-page]'); if (b && b.dataset.page !== page) { buzz(8); setPage(b.dataset.page); }
});

// --- recept ---
const PANTRY = /^(salt|flingsalt|havssalt|svartpeppar|peppar|vitpeppar|vatten|kallt vatten|kokande vatten|ljummet vatten|olja|matolja|rapsolja|is|salt och peppar)( efter smak| till såsen| till stekning)?$/i;
async function loadRecipes() {
  try { R = (await api('/api/recipes')).recipes; renderRecipes(); autoPhotos(); } catch (e) { if (e.message !== '401') toast('Kunde inte hämta recepten'); }
}
async function recipeOp(body) {
  try { R = (await api('/api/recipes', body)).recipes; renderRecipes(); return true; } catch { toast('Kunde inte spara – kontrollera nätet'); return false; }
}
function renderRecipes() {
  const el = $('#recipes');
  if (!R) { el.innerHTML = `<div class="empty"><div class="big">📖</div><p>Hämtar recept…</p></div>`; return; }
  const n = normName(recQ);
  const arr = n ? R.filter(r => normName([r.title, ...(r.tags || []), ...(r.ingredients || [])].join(' ')).includes(n)) : R;
  const tags = [...new Set(R.flatMap(r => r.tags || []))].slice(0, 14);
  let h = `<div class="rhead"><input id="rSearch" type="search" placeholder="Sök recept eller ingrediens…" value="${esc(recQ)}"><button class="btn primary" id="rNew">＋ Nytt</button></div>`;
  if (tags.length) h += `<div class="rtags">${tags.map(t => `<button class="chip ${n === t ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
  if (!R.length) {
    h += `<div class="empty"><div class="big">📖</div><h3>Inga recept än</h3>
      <p>Lägg till ett eget recept med <b>＋ Nytt</b>, eller flytta över era recept från Matlistan (se ⚙️ → Recept från Matlistan).</p></div>`;
  } else if (!arr.length) h += `<div class="empty"><p>Inget recept matchar ”${esc(recQ)}”.</p></div>`;
  h += `<div class="rgrid">${arr.map(r => `<button class="rcard" data-rid="${esc(r.id)}">
      ${r.image ? `<img src="${esc(imgSrc(r.image))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="remoji">${recipeEmoji(r)}</span>`}
      <span class="rt">${esc(r.title)}</span>
      <span class="rm">${[r.time, portionsShort(r.portions), r.ingredients.length + ' ingr'].filter(Boolean).map(esc).join(' · ')}</span></button>`).join('')}</div>`;
  const had = document.activeElement && document.activeElement.id === 'rSearch';
  el.innerHTML = h;
  if (had) { const i = $('#rSearch'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
function portionsShort(p) {
  p = String(p || '').split(',')[0].trim();
  if (!p) return '';
  return /^[\d\s–-]+$/.test(p) ? p + ' port' : p.replace(/portioner?/, 'port');
}
function recipeEmoji(r) {
  const t = normName(r.title + ' ' + (r.tags || []).join(' '));
  return /granola|müsli/.test(t) ? '🥣' : /våffl/.test(t) ? '🧇' : /pannkak/.test(t) ? '🥞' : /frall|bulle/.test(t) ? '🥯' : /kyckling|chicken/.test(t) ? '🍗' : /fisk|lax|torsk|räk/.test(t) ? '🐟' : /pasta|spagetti|lasagn|bolognese|nudlar/.test(t) ? '🍝' : /soppa/.test(t) ? '🍲'
    : /taco|burrito|tortilla/.test(t) ? '🌮' : /pizza/.test(t) ? '🍕' : /kaka|tårta|bulle|dessert|paj/.test(t) ? '🍰' : /sallad|vegetar|veg/.test(t) ? '🥗'
    : /färs|köttbull|biff|burgare/.test(t) ? '🍔' : /bröd|fralla/.test(t) ? '🍞' : /gryta|curry|wok/.test(t) ? '🥘' : '🍽️';
}
$('#recipes').addEventListener('input', (e) => { if (e.target.id === 'rSearch') { recQ = e.target.value; renderRecipes(); } });
$('#recipes').addEventListener('click', (e) => {
  if (e.target.closest('#rNew')) return recipeEdit(null);
  const t = e.target.closest('[data-tag]');
  if (t) { recQ = normName(recQ) === t.dataset.tag ? '' : t.dataset.tag; renderRecipes(); return; }
  const c = e.target.closest('[data-rid]');
  if (c) recipeSheet(c.dataset.rid);
});

// --- exempelfoton från Wikimedia Commons (fria licenser) ---
// Sökningen görs från telefonen (inte från servern), så att den inte delar gräns med andra.
async function commonsSearch(q, n = 16) {
  const u = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: q, gsrnamespace: '6', gsrlimit: String(n),
    prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: '640',
  });
  const r = await fetch(u);
  if (!r.ok) throw new Error('commons ' + r.status);
  const j = await r.json();
  const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return Object.values((j.query && j.query.pages) || {}).sort((a, b) => a.index - b.index).map(p => {
    const ii = (p.imageinfo || [])[0] || {}; const m = ii.extmetadata || {};
    const artist = strip(m.Artist && m.Artist.value).slice(0, 60), lic = strip(m.LicenseShortName && m.LicenseShortName.value);
    return { img: ii.thumburl, page: ii.descriptionurl, w: ii.width, h: ii.height, mime: ii.mime, credit: [artist || 'Wikimedia Commons', lic].filter(Boolean).join(' · ') };
  }).filter(x => x.img && /jpeg|png|webp/.test(x.mime || '') && x.w >= 500 && x.w / x.h > 0.7 && x.w / x.h < 2.2);
}
const photoQuery = (r) => r.imageQuery || r.title;
const imgSrc = (u) => String(u || '').startsWith('/api/photo') ? u + '&key=' + encodeURIComponent(KEY) : u;
// krymp bilden i telefonen innan den skickas (max ~1100 px, JPEG)
function shrinkImage(file) {
  return new Promise((ok, fail) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const max = 1100, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      let q = 0.82, d = c.toDataURL('image/jpeg', q);
      while (d.length > 600000 && q > 0.4) { q -= 0.12; d = c.toDataURL('image/jpeg', q); }
      ok(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error('Kunde inte läsa bilden')); };
    img.src = url;
  });
}
async function uploadPhoto(r, file) {
  if (!file) return;
  toast('📷 Sparar bilden…');
  try {
    const data = await shrinkImage(file);
    R = (await api('/api/photo', { id: r.id, data })).recipes;
    renderRecipes(); toast('📷 Bilden är sparad'); recipeSheet(r.id);
  } catch (e) { toast(e.message === '401' ? '' : 'Kunde inte spara bilden – försök igen'); }
}
async function setPhoto(r, p) {
  return recipeOp({ op: 'save', recipe: { id: r.id, title: r.title, image: p ? p.img : '', imageCredit: p ? p.credit : '', imagePage: p ? p.page : '' }, by: me });
}
// fyll i bilder automatiskt för recept som saknar bild (en i taget, lugnt tempo)
let autoPhotoRunning = false;
async function autoPhotos() {
  if (autoPhotoRunning || !R) return;
  autoPhotoRunning = true;
  const tried = new Set(JSON.parse(localStorage.getItem('ci_phototried') || '[]'));
  try {
    for (const r of R.filter(x => !x.image && !tried.has(x.id + '|' + photoQuery(x)))) {
      if (page !== 'recept') break;
      tried.add(r.id + '|' + photoQuery(r)); localStorage.setItem('ci_phototried', JSON.stringify([...tried]));
      try {
        const res = await commonsSearch(photoQuery(r), 10);
        if (res[0]) await setPhoto(r, res[0]);
      } catch (e) { console.warn(e); await new Promise(ok => setTimeout(ok, 4000)); }
      await new Promise(ok => setTimeout(ok, 900));
    }
  } finally { autoPhotoRunning = false; }
}
function photoPicker(r) {
  openSheet(`<h2>📷 Bild till ${esc(r.title)}</h2>
    <div class="row upl"><label class="btn primary">📸 Ta foto<input type="file" accept="image/*" capture="environment" id="pCam" hidden></label>
      <label class="btn">🖼️ Välj bild<input type="file" accept="image/*" id="pLib" hidden></label></div>
    ${r.url ? '<button class="btn wide" id="pLink">🔗 Hämta bilden från länken</button>' : ''}
    <h3>Eller välj en exempelbild</h3>
    <p class="hint">Bilder med fri licens från Wikimedia Commons. Tryck på den som passar bäst.</p>
    <form id="pF" class="rhead"><input id="pQ" type="search" value="${esc(photoQuery(r))}" placeholder="Sök bild (gärna på engelska)"><button class="btn primary">Sök</button></form>
    <div id="pG" class="pgrid"><p class="hint">Söker…</p></div>
    <div class="row">${r.image ? '<button class="btn" id="pNone">Ingen bild</button>' : ''}<button class="btn" id="pBack">Tillbaka</button></div>`, (s) => {
    let found = [];
    const run = async () => {
      const q = s.querySelector('#pQ').value.trim(); if (!q) return;
      s.querySelector('#pG').innerHTML = '<p class="hint">Söker…</p>';
      try { found = await commonsSearch(q, 24); } catch { s.querySelector('#pG').innerHTML = '<p class="hint">Kunde inte söka just nu – försök igen om en stund.</p>'; return; }
      s.querySelector('#pG').innerHTML = found.length ? found.map((p, n) => `<button class="pimg" data-p="${n}"><img src="${esc(p.img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></button>`).join('')
        : '<p class="hint">Inga bilder hittades. Prova ett annat ord, t.ex. på engelska.</p>';
    };
    s.querySelector('#pF').onsubmit = (e) => { e.preventDefault(); run(); };
    for (const id of ['#pCam', '#pLib']) s.querySelector(id).onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) { closeSheet(); uploadPhoto(r, f); } };
    s.querySelector('#pG').onclick = async (e) => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      const p = found[b.dataset.p]; const q = s.querySelector('#pQ').value.trim();
      closeSheet();
      if (await recipeOp({ op: 'save', recipe: { id: r.id, title: r.title, image: p.img, imageCredit: p.credit, imagePage: p.page, imageQuery: q }, by: me })) toast('📷 Bilden är bytt');
    };
    const lb = s.querySelector('#pLink');
    if (lb) lb.onclick = async () => {
      lb.disabled = true; lb.textContent = '🔗 Letar efter bild…';
      let p = null;
      try { p = (await api('/api/recipes', { op: 'linkImage', url: r.url })).photo; } catch { /* ingen bild */ }
      if (!p) { lb.textContent = 'Hittade ingen bild på länken'; return; }
      closeSheet();
      if (await recipeOp({ op: 'save', recipe: { id: r.id, title: r.title, image: p.image, imageCredit: p.credit, imagePage: p.page }, by: me })) toast('📷 Bilden är hämtad från länken');
    };
    const none = s.querySelector('#pNone');
    if (none) none.onclick = async () => { closeSheet(); if (await setPhoto(r, null)) toast('Bilden är borttagen'); };
    s.querySelector('#pBack').onclick = () => recipeSheet(r.id);
    run();
  });
}

function recipeSheet(rid) {
  const r = R.find(x => x.id === rid); if (!r) return;
  const steps = String(r.steps || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  openSheet(`${r.image ? `<img class="rimg" src="${esc(imgSrc(r.image))}" alt="" referrerpolicy="no-referrer">${r.imageCredit ? `<div class="credit">Bild: ${r.imagePage ? `<a href="${esc(r.imagePage)}" target="_blank" rel="noopener noreferrer">${esc(r.imageCredit)}</a>` : esc(r.imageCredit)}</div>` : ''}` : ''}
    <h2>${esc(r.title)}</h2>
    <p class="hint">${[r.portions && esc(/^[\d\s–-]+$/.test(r.portions) ? r.portions + ' portioner' : r.portions), r.time && esc(r.time), (r.tags || []).map(esc).join(', ')].filter(Boolean).join(' · ')}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Originalet ↗</a>` : ''}</p>
    ${r.ingredients.length ? `<h3>Ingredienser</h3><p class="hint">Bocka ur det ni redan har hemma.</p>
      <div class="ingr">${r.ingredients.map((x, n) => { const p = parseItem(x); const off = p && PANTRY.test(p.name);
        return `<label class="irow"><input type="checkbox" data-i="${n}" ${off ? '' : 'checked'}><span>${esc(x)}</span></label>`; }).join('')}</div>
      <button class="btn primary wide" id="rAdd">🛒 Lägg på listan</button>` : ''}
    ${steps.length ? `<h3>Gör så här</h3><ol class="steps">${steps.map(x => `<li>${esc(x.replace(/^\d+[.)]\s*/, ''))}</li>`).join('')}</ol>` : ''}
    ${r.note ? `<h3>Anteckning</h3><p>${esc(r.note)}</p>` : ''}
    <div class="row"><button class="btn" id="rPic">📷 ${r.image ? 'Byt bild' : 'Välj bild'}</button><button class="btn" id="rEdit">Ändra</button><button class="btn danger" id="rDel">Ta bort</button></div>`, (s) => {
    s.querySelector('#rPic').onclick = () => photoPicker(r);
    const upd = () => { const k = s.querySelectorAll('.ingr input:checked').length; const b = s.querySelector('#rAdd'); if (b) { b.textContent = k ? `🛒 Lägg ${k} ${k === 1 ? 'vara' : 'varor'} på listan` : 'Inget valt'; b.disabled = !k; } };
    s.querySelectorAll('.ingr input').forEach(i => i.onchange = upd); upd();
    const add = s.querySelector('#rAdd');
    if (add) add.onclick = async () => {
      const rows = [...s.querySelectorAll('.ingr input:checked')].map(i => r.ingredients[i.dataset.i]);
      closeSheet();
      const res = await op({ op: 'addItems', items: rows, listId: list().id, by: me });
      if (res) toast(`🛒 ${res.added.length} varor från ${r.title} på listan${res.existed.length ? ` (${res.existed.length} fanns redan)` : ''}`, 'Visa', () => setPage('lista'), true);
    };
    s.querySelector('#rEdit').onclick = () => recipeEdit(r);
    s.querySelector('#rDel').onclick = async () => {
      if (!confirm(`Ta bort ”${r.title}” ur receptsamlingen?`)) return;
      closeSheet(); if (await recipeOp({ op: 'remove', id: r.id })) toast('Receptet är borttaget');
    };
  });
}
function recipeEdit(r) {
  r = r || { title: '', portions: '', ingredients: [], steps: '', url: '', tags: [], time: '', note: '' };
  openSheet(`<h2>${r.id ? 'Ändra recept' : 'Nytt recept'}</h2>
    <label>Namn</label><input type="text" id="fT" value="${esc(r.title)}" placeholder="t.ex. Pannbiff med lök">
    <label>Länk till receptet (valfritt – ingredienser, instruktioner och bild hämtas därifrån)</label><input type="url" id="fU" value="${esc(r.url)}" placeholder="https://…">
    <button type="button" class="btn wide" id="fGet" ${r.url ? '' : 'hidden'}>🔗 Hämta från länken</button>
    <label>Bild</label>
    <div id="fImg" class="fimg"></div>
    <div class="row upl"><label class="btn">📸 Ta foto<input type="file" accept="image/*" capture="environment" id="fCam" hidden></label>
      <label class="btn">🖼️ Välj bild<input type="file" accept="image/*" id="fLib" hidden></label></div>
    <div class="two"><div><label>Portioner</label><input type="text" id="fP" value="${esc(r.portions)}" placeholder="4"></div>
      <div><label>Tid</label><input type="text" id="fTi" value="${esc(r.time)}" placeholder="30 min"></div></div>
    <label>Ingredienser – en per rad</label><textarea id="fI" placeholder="500 g nötfärs&#10;2 gula lökar&#10;2 dl grädde">${esc(r.ingredients.join('\n'))}</textarea>
    <label>Gör så här</label><textarea id="fS" placeholder="Ett steg per rad">${esc(r.steps)}</textarea>
    <label>Taggar (kommatecken emellan)</label><input type="text" id="fG" value="${esc((r.tags || []).join(', '))}" placeholder="vardag, barnvänligt">
    <label>Egen anteckning (valfritt)</label><input type="text" id="fN" value="${esc(r.note)}">
    <div class="row"><button class="btn" id="fC">Avbryt</button><button class="btn primary" id="fOk">Spara</button></div>`, (s) => {
    // bild: undefined = oförändrad, { file } = eget foto, { image, credit, page } = från länken, null = ingen bild
    let pick, preview = '', lastUrl = r.url || '';
    const box = s.querySelector('#fImg');
    const show = (src, note) => {
      box.innerHTML = src ? `<img src="${esc(src)}" alt="" referrerpolicy="no-referrer"><div class="credit">${esc(note || '')} · <button type="button" class="linkbtn" id="fNo">Ta bort bilden</button></div>` : '';
      const no = box.querySelector('#fNo'); if (no) no.onclick = () => { pick = null; show(''); };
    };
    if (r.image) show(imgSrc(r.image), r.imageCredit ? 'Bild: ' + r.imageCredit : 'Nuvarande bild');
    for (const id of ['#fCam', '#fLib']) s.querySelector(id).onchange = (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      if (preview) URL.revokeObjectURL(preview);
      pick = { file: f }; preview = URL.createObjectURL(f); show(preview, 'Ditt foto');
    };
    // hämta receptet från länken; fyll bara i tomma fält (force = knappen: fråga innan något skrivs över)
    const fromLink = async (force) => {
      const u = s.querySelector('#fU').value.trim();
      s.querySelector('#fGet').hidden = !u;
      if (!/^https?:\/\/\S+\.\S+/i.test(u) || (u === lastUrl && force !== true)) return;
      lastUrl = u;
      const before = box.innerHTML;
      if (!(pick && pick.file)) box.innerHTML = '<p class="hint">🔗 Hämtar receptet från länken…</p>';
      let p = null;
      try { p = (await api('/api/recipes', { op: 'linkRecipe', url: u })).recipe; } catch { /* inget */ }
      if (!p) { box.innerHTML = before; return toast('Hittade inget recept på länken'); }
      const f = (id) => s.querySelector(id);
      const fill = { '#fT': p.title, '#fP': p.portions, '#fTi': p.time, '#fI': p.ingredients.join('\n'), '#fS': p.steps.join('\n') };
      const busy = Object.entries(fill).filter(([id, v]) => v && f(id).value.trim() && f(id).value.trim() !== v && id !== '#fT');
      const over = force === true && busy.length && confirm('Ersätta det som redan står med receptet från länken?');
      const got = [];
      for (const [id, v] of Object.entries(fill)) {
        if (!v || (f(id).value.trim() && !(over && id !== '#fT'))) continue;
        f(id).value = v; if (id === '#fI') got.push('ingredienser'); if (id === '#fS') got.push('instruktioner');
      }
      if (p.image && !(pick && pick.file)) { pick = p; show(p.image, 'Bild från ' + p.credit); got.push('bild'); }
      else box.innerHTML = before;
      toast(got.length ? `🔗 Hämtade ${got.join(', ').replace(/, ([^,]*)$/, ' och $1')} från ${p.credit}` : 'Inget nytt att hämta från länken');
    };
    s.querySelector('#fGet').onclick = () => fromLink(true);
    s.querySelector('#fU').addEventListener('input', () => { s.querySelector('#fGet').hidden = !s.querySelector('#fU').value.trim(); });
    s.querySelector('#fU').addEventListener('change', () => fromLink());
    s.querySelector('#fU').addEventListener('blur', () => fromLink());
    s.querySelector('#fC').onclick = closeSheet;
    s.querySelector('#fOk').onclick = async () => {
      const v = (id) => s.querySelector(id).value.trim();
      if (!v('#fT')) return toast('Skriv receptets namn');
      const recipe = { id: r.id, title: v('#fT'), portions: v('#fP'), time: v('#fTi'), ingredients: v('#fI').split('\n'), steps: v('#fS'),
        tags: v('#fG').split(',').map(x => x.trim()).filter(Boolean), url: v('#fU'), note: v('#fN') };
      if (pick === null) Object.assign(recipe, { image: '', imageCredit: '', imagePage: '' });
      else if (pick && pick.image) Object.assign(recipe, { image: pick.image, imageCredit: pick.credit, imagePage: pick.page });
      const file = pick && pick.file;
      closeSheet();
      if (await recipeOp({ op: 'save', recipe, by: me })) {
        const saved = R.find(x => x.id === r.id) || R.find(x => normName(x.title) === normName(recipe.title));
        if (saved && file) return uploadPhoto(saved, file);
        toast('📖 Receptet är sparat');
        if (saved) recipeSheet(saved.id);
      }
    };
  });
}

// --- ark ---
function openSheet(html, bind) {
  $('#sheet').innerHTML = `<div class="grab"></div>` + html;
  $('#sheet').hidden = false; $('#sheetBg').hidden = false;
  $('#sheetBg').onclick = closeSheet;
  bind && bind($('#sheet'));
}
function closeSheet() { const sh = $('#sheet'); sh.hidden = true; $('#sheetBg').hidden = true; sh.style.transform = ''; sh.style.transition = ''; $('#sheetBg').style.opacity = ''; }

// dra fliken neråt för att stänga den (fungerar när fliken är uppscrollad till toppen)
(() => {
  const sh = $('#sheet'), bg = $('#sheetBg');
  let y0 = null, t0 = 0, dy = 0, drag = false;
  sh.addEventListener('touchstart', (e) => {
    const ta = e.target.closest('textarea, select, .rtags, .stabs, .pills');
    if (e.touches.length !== 1 || (ta && !e.target.closest('.grab'))) { y0 = null; return; }
    y0 = sh.scrollTop <= 0 || e.target.closest('.grab') ? e.touches[0].clientY : null;
    t0 = Date.now(); dy = 0; drag = false;
  }, { passive: true });
  sh.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (!drag && (dy < 6 || sh.scrollTop > 0)) { if (dy < 0) y0 = null; return; }
    drag = true;
    e.preventDefault();
    sh.style.transition = 'none';
    sh.style.transform = `translateY(${Math.max(0, dy)}px)`;
    bg.style.opacity = String(Math.max(0.2, 1 - dy / 500));
  }, { passive: false });
  sh.addEventListener('touchend', () => {
    if (y0 == null || !drag) { y0 = null; return; }
    const fast = dy / Math.max(1, Date.now() - t0) > 0.6;
    y0 = null; drag = false;
    sh.style.transition = 'transform .22s ease-out';
    if (dy > 110 || (fast && dy > 40)) {
      sh.style.transform = 'translateY(100%)'; bg.style.opacity = '0';
      setTimeout(closeSheet, 200);
    } else { sh.style.transform = ''; bg.style.opacity = ''; }
  });
})();

function dealSheet(id) {
  const it = S.items.find(i => i.id === id);
  if (!it) return;
  const deals = dealsFor(it.name, allOffers());
  openSheet(`<h2>🔥 ${esc(it.name)} på erbjudande</h2>
    ${deals.map(o => `<div class="dealrow b-${chainOf(o.store)}"><span class="logo">${esc(logoText(o.store))}</span>
      <div class="b"><div class="t">${o.star ? '⭐ ' : ''}${esc(o.name)}</div><div class="s">${esc(o.store)}${o.info ? ' · ' + esc(o.info) : ''}${o.validTo ? ' · t.o.m. ' + fmtShort(o.validTo) : ''}${o.upcoming ? ' · från ' + fmtShort(o.validFrom) : ''}</div></div>
      <div class="p">${esc(o.price)}</div></div>`).join('')}
    <div class="row"><button class="btn primary" id="dOk">Toppen!</button></div>`, (s) => { s.querySelector('#dOk').onclick = closeSheet; });
}

function editSheet(id) {
  const it = S.items.find(i => i.id === id);
  if (!it || it.pending) return;
  openSheet(`<h2>Ändra vara</h2>
    <label>Namn</label><input type="text" id="eName" value="${esc(it.name)}">
    <label>Antal / mängd</label><input type="text" id="eQty" value="${esc(it.qty)}" placeholder="t.ex. 2 eller 1 kg">
    <label>Kategori</label><select id="eCat">${CATEGORIES.map(c => `<option value="${c.id}" ${c.id === it.cat ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select>
    <p class="hint">Lagd av ${esc(it.by)} ${fmtDate(it.added)}. Byter du kategori kommer appen ihåg det till nästa gång.</p>
    <div class="row"><button class="btn danger" id="eDel">Ta bort</button><button class="btn primary" id="eSave">Spara</button></div>`, (s) => {
    s.querySelector('#eSave').onclick = () => {
      const name = s.querySelector('#eName').value.trim(), qty = s.querySelector('#eQty').value.trim(), cat = s.querySelector('#eCat').value;
      op({ op: 'update', id, name, qty, cat }, () => { if (cat !== it.cat) (S.catmap = S.catmap || {})[stem(it.name)] = cat; Object.assign(it, { name: name || it.name, qty, cat }); });
      closeSheet();
    };
    s.querySelector('#eDel').onclick = () => {
      op({ op: 'remove', id }, () => { S.items = S.items.filter(i => i.id !== id); });
      closeSheet();
    };
  });
}

$('#listBtn').onclick = () => {
  if (page !== 'lista') return;
  const L = list();
  openSheet(`<h2>Listor</h2>
    ${S.lists.map(l => `<button class="menuitem ${l.id === L.id ? 'cur' : ''}" data-l="${esc(l.id)}">${esc(l.name)} <span class="n">${S.items.filter(i => i.listId === l.id && !i.checked).length}</span></button>`).join('')}
    <button class="menuitem" id="lNew" style="color:var(--violet)">＋ Ny lista</button>
    <h3>Den här listan</h3>
    <div class="pills">
      <button class="pill" id="lRen">Byt namn</button>
      <button class="pill ${L.offers ? 'on' : ''}" id="lOff">${L.offers ? '✓ ' : ''}Visa erbjudanden</button>
      ${S.lists.length > 1 ? '<button class="pill" id="lDel" style="color:#ff3b5c">Ta bort lista</button>' : ''}
    </div>`, (s) => {
    s.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { curList = b.dataset.l; render(); closeSheet(); window.scrollTo(0, 0); });
    s.querySelector('#lNew').onclick = async () => {
      const n = prompt('Namn på den nya listan:');
      if (!n) return;
      closeSheet();
      const r = await op({ op: 'addList', name: n });
      if (r && r.list) { curList = r.list.id; render(); }
    };
    s.querySelector('#lRen').onclick = () => {
      const n = prompt('Nytt namn:', L.name);
      if (!n) return;
      op({ op: 'updateList', id: L.id, name: n }, () => { L.name = n; }); closeSheet();
    };
    s.querySelector('#lOff').onclick = () => { op({ op: 'updateList', id: L.id, offers: !L.offers }, () => { L.offers = !L.offers; }); closeSheet(); };
    const d = s.querySelector('#lDel');
    if (d) d.onclick = () => {
      if (!confirm(`Ta bort listan "${L.name}" och alla dess varor?`)) return;
      op({ op: 'removeList', id: L.id }, () => { S.lists = S.lists.filter(l => l.id !== L.id); curList = ''; }); closeSheet();
    };
  });
};

$('#settingsBtn').onclick = () => {
  const origin = location.origin;
  const share = `${origin}/#k=${KEY}`;
  const mcp = `${origin}/api/mcp?key=${KEY}`;
  const opt = (k, v, label, cls = 'pill') => `<button class="${cls} ${(look[k] || '') === v ? 'on' : ''}" data-look="${k}" data-v="${v}">${label}</button>`;
  const THEMES = [['', 'Norrsken', 'linear-gradient(135deg,#00d9a3,#7c5cff,#ff4fa3)'], ['hav', 'Hav', 'linear-gradient(135deg,#00d4ff,#0a84ff,#5e5ce6)'], ['skog', 'Skog', 'linear-gradient(135deg,#a3e635,#10b981,#0d9488)'], ['sol', 'Solnedgång', 'linear-gradient(135deg,#ffb02e,#ff4f6d,#c026d3)'], ['lugn', 'Lugn', 'linear-gradient(135deg,#a3acbd,#5b6478)']];
  openSheet(`<h2>Inställningar</h2>
    <label>Ditt namn (visas på varor du lägger till)</label>
    <input type="text" id="sName" value="${esc(me)}">

    <h3>🎨 Mitt utseende</h3>
    <p>Gäller bara den här telefonen – alla i familjen kan välja sitt eget.</p>
    <label>Stil</label>
    <div class="pills">${opt('style', 'ren', '📝 Ren lista (som Matlistan)')}${opt('style', '', '🤍 Enkel och lugn')}${opt('style', 'fun', '🌈 Färgglad med effekter')}</div>
    <label>Färg</label>
    <div class="swatches">${THEMES.map(([v, n, g]) => `<button class="sw ${(look.theme || '') === v ? 'on' : ''}" data-look="theme" data-v="${v}"><i style="background:${g}"></i>${n}</button>`).join('')}</div>
    <label>Textstorlek</label>
    <div class="pills">${opt('size', 's', 'Liten')}${opt('size', '', 'Normal')}${opt('size', 'l', 'Stor')}${opt('size', 'xl', 'Extra stor')}</div>
    <label>Ljust / mörkt</label>
    <div class="pills">${opt('mode', '', 'Som telefonen')}${opt('mode', 'light', '☀️ Ljust')}${opt('mode', 'dark', '🌙 Mörkt')}</div>
    <label>Effekter i färgglad stil (konfetti, rörlig bakgrund)</label>
    <div class="pills">${opt('fx', '', '✨ På')}${opt('fx', 'off', 'Av')}</div>

    <h3>👨‍👩‍👧‍👦 Dela med familjen</h3>
    <p>Skicka länken till familjen. Öppna den i Safari/Chrome och välj <b>Dela → Lägg till på hemskärmen</b>. Länken innehåller er hemliga familjekod – dela den bara inom familjen.</p>
    <code class="code" id="sShare">${esc(share)}</code><button class="copy" data-copy="#sShare">Kopiera länk</button>

    <h3>🎙️ Siri (iPhone)</h3>
    <ol>
      <li>Öppna appen <b>Genvägar</b> → <b>＋</b> → döp genvägen till <b>Lägg till på inköpslistan</b>.</li>
      <li>Lägg till åtgärden <b>Diktera text</b> (språk: svenska).</li>
      <li>Lägg till <b>Hämta innehåll från URL</b> med URL:en nedan. Tryck på pilen: Metod <b>POST</b>, Begärans brödtext <b>JSON</b>, fält <b>text</b> = <i>Dikterad text</i> och fält <b>by</b> = ditt namn.</li>
      <li>Lägg till <b>Visa resultat</b> (eller <b>Läs upp text</b>) så att Siri bekräftar.</li>
      <li>Säg: <b>”Hej Siri, lägg till på inköpslistan”</b> – och sedan t.ex. ”mjölk, ägg och två gurkor”.</li>
    </ol>
    <code class="code" id="sSiri">${esc(origin)}/api/add?key=${esc(KEY)}</code><button class="copy" data-copy="#sSiri">Kopiera Siri-URL</button>

    <h3>🤖 Android</h3>
    <p>Lägg till appen på hemskärmen via Chrome-menyn → <b>Lägg till på startskärmen</b>. Mikrofonen på tangentbordet fungerar för att prata in varor (”mjölk och ägg”).</p>

    <h3>📖 Recept från Matlistan</h3>
    <p>Har ni Matlistan Premium kan Claude flytta över alla sparade recept hit:</p>
    <ol><li>I Claude: Inställningar → Kopplingar → <b>Lägg till anpassad koppling</b>. Namn: Matlistan, URL nedan. Logga in på Matlistan och godkänn – det räcker att den får <b>läsa</b>.</li>
      <li>Se till att kopplingen <b>Claessons inköp</b> också är på.</li>
      <li>Skriv i en ny chatt: <i>”Flytta över alla mina recept från Matlistan till Claessons inköp.”</i></li></ol>
    <code class="code" id="sMl">https://mcp.alacart.io/mcp</code><button class="copy" data-copy="#sMl">Kopiera Matlistan-URL</button>

    <h3>✨ Claude & ChatGPT</h3>
    <p><b>Claude:</b> Inställningar → Kopplingar (Connectors) → <b>Lägg till anpassad koppling</b>. Namn: Claessons inköp, URL: nedan.<br>
    <b>ChatGPT:</b> Inställningar → Appar och kopplingar → Avancerat → Utvecklarläge → <b>Skapa</b>, URL: nedan, autentisering: ingen.</p>
    <code class="code" id="sMcp">${esc(mcp)}</code><button class="copy" data-copy="#sMcp">Kopiera kopplings-URL</button>

    <div class="row"><button class="btn" id="sClose">Stäng</button><button class="btn primary" id="sSave">Spara</button></div>`, (s) => {
    s.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      const t = s.querySelector(b.dataset.copy).textContent;
      try { await navigator.clipboard.writeText(t); toast('📋 Kopierat'); } catch { prompt('Kopiera:', t); }
    });
    s.querySelectorAll('[data-look]').forEach(b => b.onclick = () => {
      look[b.dataset.look] = b.dataset.v; applyLook();
      s.querySelectorAll(`[data-look="${b.dataset.look}"]`).forEach(x => x.classList.toggle('on', x === b));
      if (b.dataset.look === 'style' || (b.dataset.look === 'fx' && b.dataset.v === '')) celebrate(false);
    });
    s.querySelector('#sClose').onclick = closeSheet;
    s.querySelector('#sSave').onclick = async () => {
      const n = s.querySelector('#sName').value.trim();
      if (n) { me = n; localStorage.setItem(LS.name, me); }
      closeSheet(); render(); toast('✨ Sparat');
    };
  });
};

// --- topplista: vem har lagt in mest? ---
let boardPeriod = 'week';
async function statsSheet() {
  let st;
  try { st = await api('/api/state?stats'); } catch { return toast('Kunde inte hämta topplistan'); }
  const draw = () => {
    const rows = st[boardPeriod] || [];
    const max = Math.max(1, ...rows.map(r => r.added));
    const medal = (n) => ['🥇', '🥈', '🥉'][n] || `${n + 1}.`;
    const label = { week: 'veckan', month: 'månaden', all: 'hittills' }[boardPeriod];
    const top = rows[0];
    const mine = rows.find(r => r.name === me);
    const lead = !top ? `<div class="big">🛒</div><p>Ingen har lagt in något ${boardPeriod === 'all' ? 'än' : 'denna ' + (boardPeriod === 'week' ? 'vecka' : 'månad')}.</p><p class="hint">Var först – lägg till det som håller på att ta slut!</p>`
      : top.name === me ? `<div class="big">👑</div><p>Du leder ${label}!</p>`
      : `<div class="big">🏆</div><p>${esc(top.name)} leder ${label}</p>${mine ? `<p class="hint">Du är ${top.added - mine.added + 1} varor från att ta ledningen 💪</p>` : '<p class="hint">Lägg till något som tagit slut för att komma med!</p>'}`;
    return `<div class="board"><h2>Topplista</h2>
      <div class="seg">${[['week', 'Vecka'], ['month', 'Månad'], ['all', 'Totalt']].map(([k, n]) => `<button class="${k === boardPeriod ? 'on' : ''}" data-per="${k}">${n}</button>`).join('')}</div>
      <div class="lead">${lead}</div>
      ${rows.map((r, n) => `<div class="prow ${r.name === me ? 'me' : ''}"><span class="medal">${medal(n)}</span>
        <div class="pb"><div class="pn">${esc(r.name)}</div><div class="bar"><i style="width:${Math.round(r.added / max * 100)}%"></i></div>
        <div class="ps">${r.added} tillagda · ${r.checked} handlade</div></div><span class="pc">${r.added}</span></div>`).join('')}
      <p class="hint">Räknar varor som läggs till (i appen, via Siri eller AI) och varor som bockas av.</p>
      <div class="row"><button class="btn primary" id="bOk">Stäng</button></div></div>`;
  };
  const bind = (sh) => {
    sh.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { boardPeriod = b.dataset.per; openSheet(draw(), bind); });
    sh.querySelector('#bOk').onclick = closeSheet;
  };
  openSheet(draw(), bind);
}
$('#statsBtn').onclick = statsSheet;

// --- start ---
function showKeyScreen(msg) {
  document.querySelector('#app').innerHTML = `<div class="who"><h1>Claessons inköp</h1>
    <p>${esc(msg || 'Öppna länken du fått från familjen, eller skriv in familjekoden.')}</p>
    <form id="kf"><input type="text" id="kIn" placeholder="Familjekod" style="width:100%;height:56px;border:0;border-radius:18px;background:var(--glass2);padding:0 18px;font-size:18px">
    <button class="btn primary" style="width:100%;margin-top:12px">Fortsätt</button></form></div>`;
  document.querySelector('.dock').style.display = 'none';
  document.querySelector('#kf').onsubmit = (e) => {
    e.preventDefault();
    let k = document.querySelector('#kIn').value.trim();
    const m = k.match(/(?:k|key)=([A-Za-z0-9_-]+)/); if (m) k = m[1];   // hela länken inklistrad går också bra
    if (k) { location.hash = 'k=' + encodeURIComponent(k); location.reload(); }
  };
}

function askName() {
  const people = (S && S.people) || [];
  openSheet(`<h2>Vem är du? 👋</h2><p>Ditt namn visas på varorna du lägger till.</p>
    <div class="pills">${people.map(p => `<button class="pill" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
    <label>${people.length ? 'Eller skriv ditt namn' : 'Ditt namn'}</label><input type="text" id="nIn" placeholder="t.ex. Johan">
    <div class="row"><button class="btn primary" id="nOk">Kör! 🚀</button></div>`, (s) => {
    const done = (n) => { me = n; localStorage.setItem(LS.name, me); closeSheet(); render(); celebrate(false); };
    s.querySelectorAll('[data-p]').forEach(b => b.onclick = () => done(b.dataset.p));
    s.querySelector('#nOk').onclick = () => { const n = s.querySelector('#nIn').value.trim(); if (n) done(n); };
  });
  $('#sheetBg').onclick = null;
}

async function start() {
  if (!KEY) return showKeyScreen();
  await load(true);
  if (!S) return;
  if (page === 'recept') loadRecipes();
  if (!me) askName();
  setInterval(() => { if (!document.hidden) load(); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  window.addEventListener('focus', () => load());
}
applyLook();
start();
