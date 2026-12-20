import { fetchLinkRecipe } from './linkimage.js';
// Affärslogik: listor, varor, erbjudanden, preferenser.
import crypto from 'node:crypto';
import { pipe, hashToObj } from './db.js';
import { parseItem, splitItems, normName, stem, CATEGORIES, capitalize, categorize } from '../../shared/parse.js';
import { classifyWithLLM } from './classify.js';

const P = 'ci:';
const K = {
  ver: P + 'ver', lists: P + 'lists', items: P + 'items', freq: P + 'freq',
  offers: P + 'offers', prefs: P + 'prefs', people: P + 'people', stores: P + 'stores', stats: P + 'stats',
  catmap: P + 'catmap', // familjens egna kopplingar vara -> kategori (vinner alltid)
  catai: P + 'catai',   // svar från AI-reserven, sparas så att samma vara inte frågas igen
  recipes: P + 'recipes', // receptsamlingen: id -> recept (JSON)
  photos: P + 'photos',   // egna foton: recept-id -> JPEG (base64)
  trips: P + 'trips',     // butikssortering: butik-id -> senaste handlingsrundorna (ordningen varor bockades av)
};

// --- topplista: räknar per person och vecka/månad/totalt ---
function periods(t = Date.now()) {
  const d = new Date(t + 3600e3); // ungefär svensk tid
  const y = d.getUTCFullYear(), m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const x = new Date(Date.UTC(y, d.getUTCMonth(), d.getUTCDate()));
  const day = x.getUTCDay() || 7; x.setUTCDate(x.getUTCDate() + 4 - day);
  const wy = x.getUTCFullYear(), w = Math.ceil(((x - Date.UTC(wy, 0, 1)) / 864e5 + 1) / 7);
  return { w: `w${wy}-${String(w).padStart(2, '0')}`, m: `m${y}-${m}`, a: 'all' };
}
function statCmds(kind, who, n = 1) {
  if (!who || who === 'Någon') return [];
  return Object.values(periods()).map(p => ['HINCRBY', K.stats, `${kind}|${p}|${who}`, n]);
}
export async function getStats() {
  const [raw] = await pipe([['HGETALL', K.stats]]);
  const P = periods(), out = { week: {}, month: {}, all: {} };
  for (const [k, v] of Object.entries(hashToObj(raw))) {
    const [kind, p, who] = k.split('|');
    const bucket = p === P.w ? 'week' : p === P.m ? 'month' : p === 'all' ? 'all' : null;
    if (!bucket || !who) continue;
    const r = out[bucket][who] = out[bucket][who] || { name: who, added: 0, checked: 0 };
    r[kind === 'add' ? 'added' : 'checked'] += Number(v) || 0;
  }
  for (const b of Object.keys(out)) out[b] = Object.values(out[b]).filter(r => r.added > 0 || r.checked > 0).sort((a, c) => (c.added - a.added) || (c.checked - a.checked));
  return out;
}
const CHECKED_TTL = 36 * 3600 * 1000; // avbockade varor syns i 36 timmar

// Butiker nära Sankt Johannesgatan 6, Malmö (ordning = visningsordning)
export const DEFAULT_STORES = [
  { id: 'hemkop-triangeln', name: 'Hemköp Triangeln', chain: 'hemkop', storeId: '4247' },
  { id: 'willys-lugnet', name: 'Willys Lugnet', chain: 'willys', storeId: '2851' },
  { id: 'willys-mollevangen', name: 'Willys Möllevången', chain: 'willys', storeId: '2870' },
  { id: 'lidl-spangatan', name: 'Lidl Spångatan', chain: 'lidl' },
  { id: 'coop-stadion', name: 'Stora Coop Stadion', chain: 'coop' },
  { id: 'ica-varnhem', name: 'ICA Supermarket Värnhem', chain: 'ica' },
  { id: 'ica-hansa', name: 'ICA Supermarket Hansa', chain: 'ica' },
  { id: 'willys-mobilia', name: 'Willys Mobilia', chain: 'willys', storeId: '2253' },
  { id: 'citygross-hyllie', name: 'City Gross Hyllie', chain: 'citygross' },
  { id: 'eko-malmo', name: 'EKO Malmö', chain: 'eko' },
];

const id = () => crypto.randomBytes(6).toString('base64url');
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

export async function getVer() {
  const [v] = await pipe([['GET', K.ver]]);
  return Number(v || 0);
}

export async function getState({ prune = true } = {}) {
  const [ver, lists, items, freq, offers, prefs, people, stores, catmap, catai, trips] = await pipe([
    ['GET', K.ver], ['HGETALL', K.lists], ['HGETALL', K.items],
    ['ZREVRANGE', K.freq, 0, 29, 'WITHSCORES'], ['HGETALL', K.offers],
    ['GET', K.prefs], ['HGETALL', K.people], ['GET', K.stores],
    ['HGETALL', K.catmap], ['HGETALL', K.catai], ['HGETALL', K.trips],
  ]);
  let L = Object.values(hashToObj(lists)).map(parse).filter(Boolean);
  if (!L.length) {
    const first = { id: 'mat', name: 'Inköpslista', created: Date.now(), offers: true };
    await pipe([['HSET', K.lists, first.id, JSON.stringify(first)]]);
    L = [first];
  }
  L.sort((a, b) => a.created - b.created);
  const now = Date.now();
  const I = [], stale = [];
  for (const [k, v] of Object.entries(hashToObj(items))) {
    const it = parse(v);
    if (!it) continue;
    if (it.checked && now - it.checked.at > CHECKED_TTL) stale.push(k);
    else I.push(it);
  }
  if (prune && stale.length) await pipe([['HDEL', K.items, ...stale]]);
  const F = [];
  const fa = Array.isArray(freq) ? freq : [];
  for (let i = 0; i < fa.length; i += 2) F.push({ name: fa[i], count: Number(fa[i + 1]) });
  const O = Object.values(hashToObj(offers)).map(parse).filter(Boolean);
  return {
    ver: Number(ver || 0), lists: L, items: I, frequent: F, offers: O,
    prefs: prefs || '', people: Object.keys(hashToObj(people)),
    stores: parse(stores) || DEFAULT_STORES, categories: CATEGORIES,
    // AI-svar först, familjens egna kopplingar skriver över
    catmap: { ...hashToObj(catai), ...hashToObj(catmap) },
    sortings: learnSortings(hashToObj(trips)),
  };
}

const bump = () => ['INCR', K.ver];

function resolveList(state, list) {
  if (!list) return state.lists[0];
  const n = normName(list);
  return state.lists.find(l => l.id === list || normName(l.name) === n)
    || state.lists.find(l => normName(l.name).includes(n));
}

// Lägg till en eller flera varor (fritext). Returnerar vad som hände.
export async function addText({ text, items: arr, listId, list, by, cat, whole }) {
  const state = await getState({ prune: false });
  const L = resolveList(state, listId || list);
  if (!L) throw new Error(`Hittar ingen lista som heter "${list || listId}"`);
  // whole: varje rad är en vara (t.ex. receptingredienser med kommatecken i)
  const raws = arr && arr.length ? (whole ? arr.map(t => String(t).trim()).filter(Boolean) : arr.flatMap(t => splitItems(t))) : splitItems(text);
  const who = capitalize(String(by || '').trim()).slice(0, 30) || 'Någon';
  const added = [], existed = [], cmds = [];
  const now = Date.now();
  for (const raw of raws) {
    const p = parseItem(raw);
    if (!p) continue;
    if (cat && CATEGORIES.some(c => c.id === cat)) p.cat = cat;
    else p.cat = categorize(p.name, state.catmap);
    const ex = state.items.find(i => i.listId === L.id && normName(i.name) === normName(p.name));
    if (ex && !ex.checked) {
      if (p.qty && p.qty !== ex.qty) { ex.qty = p.qty; cmds.push(['HSET', K.items, ex.id, JSON.stringify(ex)]); }
      existed.push(ex.name);
      continue;
    }
    const it = ex
      ? { ...ex, qty: p.qty, checked: null, by: who, added: now }
      : { id: id(), listId: L.id, name: p.name, qty: p.qty, cat: p.cat, by: who, added: now, checked: null };
    state.items.push(it);
    cmds.push(['HSET', K.items, it.id, JSON.stringify(it)]);
    cmds.push(['ZINCRBY', K.freq, 1, it.name]);
    added.push(it);
  }
  // Reserv: varor som ordlistan inte kände igen frågas till AI (om nyckel finns)
  const unknown = added.filter(it => it.cat === 'ovrigt' && !(cat && cat === 'ovrigt') && !state.catmap[stem(it.name)]);
  if (unknown.length) {
    const ai = await classifyWithLLM([...new Set(unknown.map(it => it.name))]);
    for (const it of unknown) {
      const c = ai[it.name];
      if (!c) continue;
      it.cat = c;
      cmds.push(['HSET', K.items, it.id, JSON.stringify(it)], ['HSET', K.catai, stem(it.name), c]);
    }
  }
  if (who !== 'Någon' && !/^(claude|chatgpt|siri|ai)$/i.test(who)) cmds.push(['HSET', K.people, who, now]);
  if (added.length) cmds.push(...statCmds('add', who, added.length));
  if (cmds.length) { cmds.push(bump()); await pipe(cmds); }
  return { list: L, added, existed };
}

async function getItem(itemId) {
  const [v] = await pipe([['HGET', K.items, itemId]]);
  return parse(v);
}
async function putItem(it) { await pipe([['HSET', K.items, it.id, JSON.stringify(it)], bump()]); }

// --- butikssortering som lär sig ---
// Varje gång någon bockar av en vara "i butik X" sparas ordningen. En ny runda börjar när det
// gått mer än 90 minuter sedan förra avbockningen. Av de senaste rundorna räknas en genomsnittlig
// plats (0 = först, 1 = sist) ut per kategori och per vara.
const TRIP_GAP = 90 * 60 * 1000, MAX_TRIPS = 12, MAX_STEPS = 150;
function learnSortings(raw) {
  const out = {};
  for (const [storeId, v] of Object.entries(raw || {})) {
    const trips = (parse(v) || []).filter(t => t.s && t.s.length >= 2);
    if (!trips.length) continue;
    const cat = {}, item = {};
    for (const t of trips) {
      const n = t.s.length - 1;
      t.s.forEach((x, i) => {
        const r = i / n;
        (cat[x.c] = cat[x.c] || []).push(r);
        (item[x.k] = item[x.k] || []).push(r);
      });
    }
    const avg = (o) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, [Math.round(a.reduce((x, y) => x + y, 0) / a.length * 1000) / 1000, a.length]]));
    out[storeId] = { trips: trips.length, cat: avg(cat), item: avg(item) };
  }
  return out;
}
async function recordStep(storeId, it, add) {
  storeId = String(storeId || '').slice(0, 60);
  if (!storeId) return [];
  const [v] = await pipe([['HGET', K.trips, storeId]]);
  const trips = parse(v) || [];
  const now = Date.now();
  let t = trips[trips.length - 1];
  const k = stem(it.name);
  if (add) {
    if (!t || now - t.last > TRIP_GAP) { t = { start: now, last: now, s: [] }; trips.push(t); }
    if (!t.s.some(x => x.k === k) && t.s.length < MAX_STEPS) t.s.push({ k, c: it.cat || 'ovrigt' });
    t.last = now;
  } else if (t && now - t.last < TRIP_GAP) {
    t.s = t.s.filter(x => x.k !== k); // ångrad avbockning räknas inte
  } else return [];
  while (trips.length > MAX_TRIPS) trips.shift();
  return [['HSET', K.trips, storeId, JSON.stringify(trips)]];
}
export async function resetSorting(storeId) { await pipe([['HDEL', K.trips, storeId], bump()]); }

export async function setChecked(itemId, checked, by, shop) {
  const it = await getItem(itemId);
  if (!it) return null;
  const wasBy = it.checked && it.checked.by;
  if (!checked && !it.checked) return it;
  if (checked && it.checked) return it;
  it.checked = checked ? { at: Date.now(), by: by || '' } : null;
  const who = capitalize(String(checked ? by || '' : wasBy || '').trim()).slice(0, 30);
  const learn = shop ? await recordStep(shop, it, checked) : [];
  await pipe([['HSET', K.items, it.id, JSON.stringify(it)], bump(), ...statCmds('chk', who, checked ? 1 : -1), ...learn]);
  return it;
}

export async function updateItem(itemId, patch) {
  const it = await getItem(itemId);
  if (!it) return null;
  if (patch.name != null) {
    const p = parseItem(patch.name);
    if (p) { it.name = p.name; if (!patch.cat) it.cat = p.cat; if (p.qty && patch.qty == null) it.qty = p.qty; }
  }
  if (patch.qty != null) it.qty = String(patch.qty).trim().slice(0, 20);
  const extra = [];
  if (patch.cat && CATEGORIES.some(c => c.id === patch.cat)) {
    // Kom ihåg familjens val: nästa gång hamnar samma vara här direkt
    if (patch.cat !== it.cat) extra.push(['HSET', K.catmap, stem(it.name), patch.cat]);
    it.cat = patch.cat;
  } else if (patch.name != null) {
    const [m] = await pipe([['HGET', K.catmap, stem(it.name)]]);
    if (m) it.cat = m;
  }
  await pipe([['HSET', K.items, it.id, JSON.stringify(it)], ...extra, bump()]);
  return it;
}

export async function removeItems(ids) {
  if (!ids.length) return;
  await pipe([['HDEL', K.items, ...ids], bump()]);
}

export async function clearChecked(listId) {
  const s = await getState({ prune: false });
  const ids = s.items.filter(i => i.listId === listId && i.checked).map(i => i.id);
  await removeItems(ids);
}

// Hitta varor via namn (för AI/Siri)
export async function findByNames(names, list) {
  const s = await getState({ prune: false });
  const L = resolveList(s, list);
  const found = [], missing = [];
  for (const n of names.flatMap(x => splitItems(x))) {
    const p = parseItem(n);
    const q = normName(p ? p.name : n);
    const cand = s.items.filter(i => (!L || i.listId === L.id));
    const hit = cand.find(i => normName(i.name) === q) || cand.find(i => normName(i.name).includes(q) || q.includes(normName(i.name)));
    if (hit) found.push(hit); else missing.push(n);
  }
  return { list: L, found, missing };
}

export async function addList(name, offers = false) {
  const l = { id: id(), name: capitalize(String(name).trim()).slice(0, 40) || 'Ny lista', created: Date.now(), offers };
  await pipe([['HSET', K.lists, l.id, JSON.stringify(l)], bump()]);
  return l;
}
export async function updateList(listId, patch) {
  const [v] = await pipe([['HGET', K.lists, listId]]);
  const l = parse(v);
  if (!l) return null;
  if (patch.name) l.name = capitalize(String(patch.name).trim()).slice(0, 40);
  if (patch.offers != null) l.offers = Boolean(patch.offers);
  await pipe([['HSET', K.lists, l.id, JSON.stringify(l)], bump()]);
  return l;
}
export async function removeList(listId) {
  const s = await getState({ prune: false });
  if (s.lists.length <= 1) throw new Error('Den sista listan kan inte tas bort');
  const ids = s.items.filter(i => i.listId === listId).map(i => i.id);
  const cmds = [['HDEL', K.lists, listId]];
  if (ids.length) cmds.push(['HDEL', K.items, ...ids]);
  cmds.push(bump());
  await pipe(cmds);
}

export async function forgetFrequent(name) {
  await pipe([['ZREM', K.freq, name], bump()]);
}

export async function setPrefs(text) {
  await pipe([['SET', K.prefs, String(text || '').slice(0, 20000)], bump()]);
}
export async function setStores(stores) {
  const clean = (stores || []).filter(s => s && s.name).map(s => ({
    id: s.id || normName(s.name).replace(/[^a-z0-9åäö]+/g, '-'), name: String(s.name).slice(0, 60), chain: s.chain || guessChain(s.name), storeId: s.storeId || '',
  }));
  await pipe([['SET', K.stores, JSON.stringify(clean)], bump()]);
  return clean;
}

function guessChain(n) {
  n = String(n).toLowerCase();
  for (const c of ['willys', 'hemköp', 'lidl', 'coop', 'ica', 'city gross', 'eko']) if (n.includes(c)) return c.replace('ö', 'o').replace(' ', '');
  return '';
}

export async function saveOffers(storeName, offers) {
  const s = await getState({ prune: false });
  const n = normName(storeName);
  const st = s.stores.find(x => x.id === storeName || normName(x.name) === n) || s.stores.find(x => normName(x.name).includes(n) || n.includes(normName(x.name)));
  const storeId = st ? st.id : n.replace(/[^a-z0-9åäö]+/g, '-');
  const rec = {
    storeId, store: st ? st.name : capitalize(storeName), updated: Date.now(),
    items: (offers || []).slice(0, 80).map(o => ({
      id: id(),
      name: capitalize(String(o.namn || o.name || '').replace(/^⭐\s*/, '').slice(0, 90)),
      star: Boolean(o.stjarna || o.star || /^⭐/.test(String(o.namn || o.name || ''))),
      validFrom: String(o.giltig_fran || o.validFrom || '').slice(0, 20),
      cat: categorize(String(o.vara || o.item || o.namn || o.name || ''), s.catmap),
      price: String(o.pris || o.price || '').slice(0, 40),
      info: String(o.info || o.beskrivning || '').slice(0, 160),
      validTo: String(o.giltig_till || o.validTo || '').slice(0, 20),
      item: String(o.vara || o.item || o.namn || o.name || '').slice(0, 60),
      why: String(o.varfor || o.why || '').slice(0, 120),
    })).filter(o => o.name),
  };
  await pipe([['HSET', K.offers, storeId, JSON.stringify(rec)], bump()]);
  return rec;
}
export async function removeOffer(storeId, offerId) {
  const [v] = await pipe([['HGET', K.offers, storeId]]);
  const rec = parse(v);
  if (!rec) return;
  rec.items = rec.items.filter(o => o.id !== offerId);
  await pipe([['HSET', K.offers, storeId, JSON.stringify(rec)], bump()]);
}

export function catName(id) {
  const c = CATEGORIES.find(c => c.id === id);
  return c ? c.name : 'Övrigt';
}

// nollställ topplistan (alla perioder)
export async function resetStats() { await pipe([['DEL', K.stats]]); }

// --- receptsamling ---
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
function cleanRecipe(r, old = {}) {
  const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map(x => clip(x, 300)).filter(Boolean);
  const steps = Array.isArray(r.steps) ? r.steps.map(x => clip(x, 2000)).filter(Boolean).join('\n\n') : clip(r.steps, 20000);
  return {
    ...old,
    title: clip(r.title, 160) || old.title || 'Recept',
    portions: clip(r.portions, 40) || old.portions || '',
    ingredients: r.ingredients !== undefined ? lines(r.ingredients).slice(0, 120) : (old.ingredients || []),
    steps: r.steps !== undefined ? steps : (old.steps || ''),
    url: r.url !== undefined ? clip(r.url, 600) : (old.url || ''),
    image: r.image !== undefined ? clip(r.image, 600) : (old.image || ''),
    imageCredit: r.imageCredit !== undefined ? clip(r.imageCredit, 200) : (old.imageCredit || ''),
    imagePage: r.imagePage !== undefined ? clip(r.imagePage, 600) : (old.imagePage || ''),
    imageQuery: r.imageQuery !== undefined ? clip(r.imageQuery, 80) : (old.imageQuery || ''),
    tags: r.tags !== undefined ? lines(r.tags).slice(0, 12).map(t => t.toLowerCase()) : (old.tags || []),
    time: r.time !== undefined ? clip(r.time, 40) : (old.time || ''),
    note: r.note !== undefined ? clip(r.note, 2000) : (old.note || ''),
    srcId: clip(r.srcId, 80) || old.srcId || '',
  };
}
export async function listRecipes() {
  const [raw] = await pipe([['HGETALL', K.recipes]]);
  return Object.values(hashToObj(raw)).map(parse).filter(Boolean).sort((a, b) => a.title.localeCompare(b.title, 'sv'));
}
// Sparar/uppdaterar recept. Samma id, samma källa-id (t.ex. från Matlistan) eller samma titel = uppdatering.
export async function saveRecipes(arr, by) {
  const all = await listRecipes();
  const who = capitalize(String(by || '').trim()).slice(0, 30) || 'Någon';
  const saved = [], cmds = [];
  for (const r of arr || []) {
    if (!r || !String(r.title || '').trim()) continue;
    const t = normName(r.title);
    const old = (r.id && all.find(x => x.id === r.id)) || (r.srcId && all.find(x => x.srcId && x.srcId === String(r.srcId))) || all.find(x => normName(x.title) === t);
    const rec = cleanRecipe(r, old || { id: id(), added: Date.now(), by: who });
    rec.updated = Date.now();
    // ny länk -> fyll i det som saknas (bild, ingredienser, instruktioner …) från länken
    const wantImg = r.image === undefined && !rec.image;
    if (rec.url && (!old || old.url !== rec.url) && (wantImg || !rec.ingredients.length || !rec.steps)) {
      const li = await fetchLinkRecipe(rec.url);
      if (li) {
        if (wantImg && li.image) Object.assign(rec, { image: li.image, imageCredit: li.credit, imagePage: li.page });
        if (!rec.ingredients.length && li.ingredients.length) rec.ingredients = li.ingredients;
        if (!rec.steps && li.steps.length) rec.steps = li.steps.join('\n');
        if (!rec.portions && li.portions) rec.portions = li.portions;
        if (!rec.time && li.time) rec.time = li.time;
      }
    }
    if (!old) all.push(rec);
    cmds.push(['HSET', K.recipes, rec.id, JSON.stringify(rec)]);
    // eget foto ersatt av annan bild (eller ingen) -> ta bort det sparade fotot
    if (old && old.image && old.image.startsWith('/api/photo') && !rec.image.startsWith('/api/photo')) cmds.push(['HDEL', K.photos, rec.id]);
    saved.push({ ...rec, isNew: !old });
  }
  if (cmds.length) await pipe(cmds);
  return saved;
}
export async function removeRecipe(rid) { await pipe([['HDEL', K.recipes, rid], ['HDEL', K.photos, rid]]); }

// --- egna foton (tagna med kameran eller valda från telefonen) ---
export async function savePhoto(rid, dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Ogiltig bild');
  if (m[2].length > 900000) throw new Error('Bilden är för stor');
  const all = await listRecipes();
  const r = all.find(x => x.id === rid);
  if (!r) throw new Error('Receptet finns inte');
  const v = Date.now().toString(36);
  const rec = { ...r, image: `/api/photo?id=${encodeURIComponent(rid)}&v=${v}`, imageCredit: '', imagePage: '', updated: Date.now() };
  await pipe([['HSET', K.photos, rid, m[1] + ':' + m[2]], ['HSET', K.recipes, rid, JSON.stringify(rec)]]);
  return rec;
}
export async function getPhoto(rid) {
  const [v] = await pipe([['HGET', K.photos, rid]]);
  if (!v) return null;
  const i = v.indexOf(':');
  return { type: 'image/' + v.slice(0, i), data: Buffer.from(v.slice(i + 1), 'base64') };
}
export async function findRecipe(q) {
  const all = await listRecipes();
  const n = normName(q || '');
  return all.find(r => r.id === q) || all.find(r => normName(r.title) === n) || all.find(r => normName(r.title).includes(n));
}
