import { parseItem, splitItems, normName, CATEGORIES } from '/parse.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = { key: 'ci_key', name: 'ci_name', list: 'ci_list' };

// --- familjekod: från #k=... eller sparad ---
let KEY = '';
const hm = location.hash.match(/k=([A-Za-z0-9_-]+)/);
if (hm) { KEY = hm[1]; localStorage.setItem(LS.key, KEY); }
else KEY = localStorage.getItem(LS.key) || '';
if (KEY && !hm) history.replaceState(null, '', '/#k=' + KEY); // så att "Lägg till på hemskärmen" får med koden

let me = localStorage.getItem(LS.name) || '';
let S = null;           // serverns läge
let curList = localStorage.getItem(LS.list) || '';
let pending = 0;        // pågående ändringar (pausar polling)
const addedOffers = new Set();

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
    if (j.same) return;
    if (pending && !force) return;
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

// --- rendering ---
function list() {
  if (!S) return null;
  return S.lists.find(l => l.id === curList) || S.lists[0];
}

function render() {
  if (!S) return;
  const L = list();
  curList = L.id;
  localStorage.setItem(LS.list, curList);
  $('#listName').textContent = L.name;
  document.title = L.name + ' – Claessons inköp';
  const items = S.items.filter(i => i.listId === L.id);
  const open = items.filter(i => !i.checked);
  const done = items.filter(i => i.checked).sort((a, b) => b.checked.at - a.checked.at);

  // chips
  const onNames = new Set(open.map(i => normName(i.name)));
  const freq = S.frequent.slice(0, 18);
  $('#chips').innerHTML = freq.map(f => `<button class="chip ${onNames.has(normName(f.name)) ? 'on' : ''}" data-chip="${esc(f.name)}">${esc(f.name)}</button>`).join('');
  $('#chips').style.display = freq.length ? '' : 'none';

  // lista
  let h = '';
  if (!items.length) h = `<div class="empty">Listan är tom 🎉<br><small>Skriv en vara ovan, eller säg till Siri.</small></div>`;
  for (const c of CATEGORIES) {
    const g = open.filter(i => (i.cat || 'ovrigt') === c.id).sort((a, b) => a.name.localeCompare(b.name, 'sv'));
    if (!g.length) continue;
    h += `<section class="cat"><h2>${c.icon} ${esc(c.name)} <span class="n">${g.length}</span></h2>${g.map(itemHtml).join('')}</section>`;
  }
  if (done.length) {
    h += `<section class="cat"><div class="donehead"><h2>✓ Köpt <span class="n">${done.length}</span></h2><button class="linkbtn" data-act="clear">Rensa</button></div>${done.map(itemHtml).join('')}</section>`;
  }
  $('#list').innerHTML = h;

  // erbjudanden
  const offers = L.offers ? (S.offers || []).filter(o => o.items && o.items.length) : [];
  const order = (S.stores || []).map(s => s.id);
  offers.sort((a, b) => order.indexOf(a.storeId) - order.indexOf(b.storeId));
  $('#offers').innerHTML = offers.length ? `<h3>🏷️ Veckans erbjudanden</h3>` + offers.map(o => `
    <details class="store" data-store="${esc(o.storeId)}" ${openStores.has(o.storeId) ? 'open' : ''}>
      <summary><span>${esc(o.store)} <span class="n">${o.items.length}</span><span class="sub">Uppdaterad ${fmtDate(o.updated)}</span></span><svg class="chev" width="18" height="18" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></summary>
      ${o.items.map(x => {
        const added = addedOffers.has(x.id) || onNames.has(normName(x.item || x.name));
        return `<div class="offer ${added ? 'added' : ''}">
          <div class="body"><div class="t">${esc(x.name)}</div><div class="p">${esc(x.price)}</div>${x.info || x.why || x.validTo ? `<div class="i">${esc([x.info, x.why, x.validTo ? 't.o.m. ' + x.validTo : ''].filter(Boolean).join(' · '))}</div>` : ''}</div>
          <button class="plus" data-offer="${esc(x.id)}" data-item="${esc(x.item || x.name)}" aria-label="Lägg på listan">${added ? '✓' : '+'}</button>
        </div>`;
      }).join('')}
    </details>`).join('') : '';
}
const openStores = new Set();

function itemHtml(i) {
  const meta = i.checked ? `Köpt${i.checked.by ? ' av ' + esc(i.checked.by) : ''} ${fmtDate(i.checked.at)}` : `${esc(i.by)} · ${fmtDate(i.added)}`;
  return `<div class="item ${i.checked ? 'done' : ''} ${i.pending ? 'pending' : ''}" data-id="${esc(i.id)}">
    <button class="check" data-act="toggle" aria-label="${i.checked ? 'Ångra' : 'Bocka av'}"></button>
    <div class="body" data-act="edit"><div class="name">${i.qty ? `<span class="qty">${esc(i.qty)}</span>` : ''}${esc(i.name)}</div><div class="meta">${meta}</div></div>
  </div>`;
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
function toast(msg, action, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('show'); fn(); };
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), action ? 4500 : 2500);
}

// --- åtgärder ---
function addText(text) {
  const L = list();
  const parsed = splitItems(text).map(parseItem).filter(Boolean);
  if (!parsed.length) return;
  op({ op: 'add', text, listId: L.id, by: me }, () => {
    for (const p of parsed) {
      const ex = S.items.find(i => i.listId === L.id && normName(i.name) === normName(p.name));
      if (ex) { ex.checked = null; if (p.qty) ex.qty = p.qty; }
      else S.items.push({ id: 'tmp' + Math.random(), listId: L.id, ...p, by: me, added: Date.now(), checked: null, pending: true });
    }
  }).then(r => {
    if (r && r.existed && r.existed.length && !r.added.length) toast(`${r.existed.join(', ')} finns redan på listan`);
  });
}

function toggle(id) {
  const it = S.items.find(i => i.id === id);
  if (!it || it.pending) return;
  const check = !it.checked;
  op({ op: check ? 'check' : 'uncheck', id, by: me }, () => { it.checked = check ? { at: Date.now(), by: me } : null; });
  if (check) toast(`${it.name} bockad`, 'Ångra', () => op({ op: 'uncheck', id }, () => { it.checked = null; }));
}

$('#addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#addInput').value.trim();
  if (!v) return;
  addText(v);
  $('#addInput').value = '';
});

$('#list').addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]');
  if (!a) return;
  const row = e.target.closest('.item');
  if (a.dataset.act === 'toggle') toggle(row.dataset.id);
  else if (a.dataset.act === 'edit') editSheet(row.dataset.id);
  else if (a.dataset.act === 'clear') {
    const L = list();
    op({ op: 'clearChecked', listId: L.id }, () => { S.items = S.items.filter(i => !(i.listId === L.id && i.checked)); });
  }
});

// chips: tryck = lägg till / bocka av, håll inne = glöm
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
  if (ex) toggle(ex.id); else addText(c.dataset.chip);
});

$('#offers').addEventListener('click', (e) => {
  const b = e.target.closest('[data-offer]');
  if (b) { e.preventDefault(); addedOffers.add(b.dataset.offer); addText(b.dataset.item); toast(`${b.dataset.item} tillagd`); return; }
});
$('#offers').addEventListener('toggle', (e) => {
  const d = e.target.closest('details[data-store]');
  if (!d) return;
  d.open ? openStores.add(d.dataset.store) : openStores.delete(d.dataset.store);
}, true);

// --- sheets ---
function openSheet(html, bind) {
  $('#sheet').innerHTML = `<div class="grab"></div>` + html;
  $('#sheet').hidden = false; $('#sheetBg').hidden = false;
  $('#sheetBg').onclick = closeSheet;
  bind && bind($('#sheet'));
}
function closeSheet() { $('#sheet').hidden = true; $('#sheetBg').hidden = true; }
$('#sheetBg').onclick = closeSheet;

function editSheet(id) {
  const it = S.items.find(i => i.id === id);
  if (!it || it.pending) return;
  openSheet(`<h2>Ändra vara</h2>
    <label>Namn</label><input type="text" id="eName" value="${esc(it.name)}">
    <label>Antal / mängd</label><input type="text" id="eQty" value="${esc(it.qty)}" placeholder="t.ex. 2 eller 1 kg">
    <label>Kategori</label><select id="eCat">${CATEGORIES.map(c => `<option value="${c.id}" ${c.id === it.cat ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select>
    <p class="hint">Lagd av ${esc(it.by)} ${fmtDate(it.added)}</p>
    <div class="row"><button class="btn danger" id="eDel">Ta bort</button><button class="btn primary" id="eSave">Spara</button></div>`, (s) => {
    s.querySelector('#eSave').onclick = () => {
      const name = s.querySelector('#eName').value.trim(), qty = s.querySelector('#eQty').value.trim(), cat = s.querySelector('#eCat').value;
      op({ op: 'update', id, name, qty, cat }, () => { Object.assign(it, { name: name || it.name, qty, cat }); });
      closeSheet();
    };
    s.querySelector('#eDel').onclick = () => {
      op({ op: 'remove', id }, () => { S.items = S.items.filter(i => i.id !== id); });
      closeSheet();
    };
  });
}

$('#listBtn').onclick = () => {
  const L = list();
  openSheet(`<h2>Listor</h2>
    ${S.lists.map(l => `<button class="menuitem ${l.id === L.id ? 'cur' : ''}" data-l="${esc(l.id)}">${esc(l.name)} <span class="n">${S.items.filter(i => i.listId === l.id && !i.checked).length}</span></button>`).join('')}
    <button class="menuitem" id="lNew" style="color:var(--accent)">＋ Ny lista</button>
    <h3>Den här listan</h3>
    <div class="pills">
      <button class="pill" id="lRen">Byt namn</button>
      <button class="pill ${L.offers ? 'on' : ''}" id="lOff">${L.offers ? '✓ ' : ''}Visa erbjudanden</button>
      ${S.lists.length > 1 ? '<button class="pill" id="lDel" style="color:var(--danger)">Ta bort lista</button>' : ''}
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
  openSheet(`<h2>Inställningar</h2>
    <label>Ditt namn (visas på varor du lägger till)</label>
    <input type="text" id="sName" value="${esc(me)}">

    <h3>👨‍👩‍👧 Dela med familjen</h3>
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

    <h3>✨ Claude & ChatGPT</h3>
    <p><b>Claude:</b> Inställningar → Kopplingar (Connectors) → <b>Lägg till anpassad koppling</b>. Namn: Claessons inköp, URL: nedan.<br>
    <b>ChatGPT:</b> Inställningar → Appar och kopplingar → Avancerat → Utvecklarläge → <b>Skapa</b>, URL: nedan, autentisering: ingen.<br>
    Sedan kan du skriva ”lägg till tacokrydda och gräddfil på inköpslistan”.</p>
    <code class="code" id="sMcp">${esc(mcp)}</code><button class="copy" data-copy="#sMcp">Kopiera kopplings-URL</button>

    <h3>🏷️ Butiker för erbjudanden</h3>
    <p>En butik per rad. Erbjudanden läses in varje måndag.</p>
    <textarea id="sStores" style="min-height:110px">${esc((S.stores || []).map(s => s.name).join('\n'))}</textarea>

    <h3>❤️ Vad familjen gillar</h3>
    <p>Klistra in en lista över varor ni brukar köpa, kost, favoritmärken och sådant ni vill undvika. Används för att välja erbjudanden.</p>
    <textarea id="sPrefs" placeholder="T.ex. Vi är 4 personer, 2 barn. Köper ofta kyckling, laxfilé, pasta, mellanmjölk, Bregott…">${esc(S.prefs || '')}</textarea>

    <div class="row"><button class="btn" id="sClose">Stäng</button><button class="btn primary" id="sSave">Spara</button></div>`, (s) => {
    s.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
      const t = s.querySelector(b.dataset.copy).textContent;
      try { await navigator.clipboard.writeText(t); toast('Kopierat'); } catch { prompt('Kopiera:', t); }
    });
    s.querySelector('#sClose').onclick = closeSheet;
    s.querySelector('#sSave').onclick = async () => {
      const n = s.querySelector('#sName').value.trim();
      if (n) { me = n; localStorage.setItem(LS.name, me); }
      const prefs = s.querySelector('#sPrefs').value;
      if (prefs !== (S.prefs || '')) await op({ op: 'setPrefs', text: prefs });
      const names = s.querySelector('#sStores').value.split('\n').map(x => x.trim()).filter(Boolean);
      const cur = (S.stores || []).map(x => x.name);
      if (names.join('|') !== cur.join('|')) {
        const stores = names.map(n => S.stores.find(x => x.name === n) || { name: n });
        await op({ op: 'setStores', stores });
      }
      closeSheet(); toast('Sparat');
    };
  });
};

// --- start: kod och namn ---
function showKeyScreen(msg) {
  document.body.innerHTML = `<div class="who"><h1>Claessons inköp</h1>
    <p>${esc(msg || 'Öppna länken du fått från familjen, eller skriv in familjekoden.')}</p>
    <form id="kf"><input type="text" id="kIn" placeholder="Familjekod" style="width:100%;height:50px;border:0;border-radius:14px;background:var(--bg2);padding:0 16px;font-size:18px">
    <button class="btn primary" style="width:100%;margin-top:12px">Fortsätt</button></form></div>`;
  document.querySelector('#kf').onsubmit = (e) => {
    e.preventDefault();
    const k = document.querySelector('#kIn').value.trim();
    if (k) location.href = '/#k=' + encodeURIComponent(k), location.reload();
  };
}

function askName() {
  const people = (S && S.people) || [];
  openSheet(`<h2>Vem är du?</h2><p>Ditt namn visas på varorna du lägger till.</p>
    <div class="pills">${people.map(p => `<button class="pill" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div>
    <label>${people.length ? 'Eller skriv ditt namn' : 'Ditt namn'}</label><input type="text" id="nIn" placeholder="t.ex. Johan">
    <div class="row"><button class="btn primary" id="nOk">Klar</button></div>`, (s) => {
    const done = (n) => { me = n; localStorage.setItem(LS.name, me); closeSheet(); };
    s.querySelectorAll('[data-p]').forEach(b => b.onclick = () => done(b.dataset.p));
    s.querySelector('#nOk').onclick = () => { const n = s.querySelector('#nIn').value.trim(); if (n) done(n); };
  });
  $('#sheetBg').onclick = null;
}

async function start() {
  if (!KEY) return showKeyScreen();
  await load(true);
  if (!S) return;
  if (!me) askName();
  setInterval(() => { if (!document.hidden) load(); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  window.addEventListener('focus', () => load());
}
start();
