// Hämtar veckans erbjudanden från butikernas öppna webbplatser.
// Willys och Hemköp (Axfood) har butiksspecifika erbjudanden; Lidl har samma i hela landet.
// ICA spärrar automatiska hämtningar – där får AI:n söka upp erbjudandena själv.

const AXFOOD = {
  willys: { host: 'https://www.willys.se', storeIds: { 'willys-lugnet': '2851' } },
  hemkop: { host: 'https://www.hemkop.se', storeIds: { 'hemkop-triangeln': '4247' } },
};

async function getJson(url) {
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`${new URL(url).host} svarade ${r.status}`);
  return r.json();
}

async function findAxfoodStore(host, name) {
  const all = await getJson(`${host}/axfood/rest/store?online=false`);
  const words = name.toLowerCase().replace(/willys|hemköp/g, '').split(/\s+/).filter(Boolean);
  const hit = all.find(s => words.every(w => String(s.name || '').toLowerCase().includes(w)));
  if (!hit) throw new Error('hittade inte butiken ' + name);
  return hit.storeId;
}

function axPrice(l) {
  l = String(l).replace(/\s+/g, ' ').trim();
  if (!l || /kr|:-|%/i.test(l)) return l;
  return l.includes('/') ? l.replace('/', ' kr/') : l + ' kr';
}

function fmtDate(ms) {
  if (!ms) return '';
  return new Date(ms).toISOString().slice(0, 10);
}

async function axfood(chain, store) {
  const cfg = AXFOOD[chain];
  const storeId = store.storeId || cfg.storeIds[store.id] || await findAxfoodStore(cfg.host, store.name);
  const d = await getJson(`${cfg.host}/search/campaigns/offline?q=${storeId}&type=PERSONAL_GENERAL&page=0&size=500`);
  const out = [];
  for (const x of d.results || []) {
    const p = (x.potentialPromotions || [])[0];
    if (!p) continue;
    const qc = p.qualifyingCount && p.qualifyingCount > 1 ? `${p.qualifyingCount} för ` : '';
    out.push({
      name: [x.name, x.displayVolume].filter(Boolean).join(' '),
      brand: x.manufacturer && x.manufacturer !== x.manufacturer.toUpperCase() ? x.manufacturer : '',
      price: qc + axPrice(p.rewardLabel || p.cartLabel || ''),
      compare: p.comparePrice || '',
      condition: [p.conditionLabel, p.redeemLimitLabel].filter(Boolean).join(', '),
      validTo: fmtDate(p.validUntil),
    });
  }
  return out;
}

function decode(s) {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

async function lidl() {
  const home = await (await fetch('https://www.lidl.se/', { signal: AbortSignal.timeout(15000) })).text();
  const want = /\/c\/store\/(mandag-soendag|torsdag-soendag|veckans-frukt-groent|superklipp-fran-torsdag|lidl-plus-erbjudanden)\/a\d+/g;
  const paths = [...new Set(home.match(want) || [])];
  const now = Date.now() / 1000, horizon = now + 7 * 86400;
  const seen = new Set(), out = [];
  for (const path of paths) {
    let html;
    try { html = await (await fetch('https://www.lidl.se' + path, { signal: AbortSignal.timeout(15000) })).text(); } catch { continue; }
    for (const m of html.matchAll(/data-grid-data="([^"]*)"/g)) {
      let d;
      try { d = JSON.parse(decode(m[1])); } catch { continue; }
      if (!d || seen.has(d.productId)) continue;
      if (d.storeEndDate && d.storeEndDate < now) continue;
      if (d.storeStartDate && d.storeStartDate > horizon) continue;
      if (d.category && !/food|f\+v/i.test(d.category)) continue;
      seen.add(d.productId);
      const regions = d.regionsV2 || {};
      const defKey = Object.keys(regions).find(k => regions[k].isDefault) || Object.keys(d.regionsPrices || {})[0];
      const rp = (d.regionsPrices || {})[regions[defKey]?.regionPriceId || defKey] || {};
      const plus = rp.currentLidlPlusPrice?.price;
      const cur = rp.currentPrice;
      const pr = cur || plus;
      if (!pr) continue;
      const kr = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')) + ' kr';
      const disc = (pr.discount && pr.discount.discountText) || '';
      out.push({
        name: [d.fullTitle, pr.packaging?.text].filter(Boolean).join(' '),
        brand: d.brand?.name || '',
        price: kr(pr.price) + (pr.basePrice?.text && pr.basePrice.text.startsWith('/') ? pr.basePrice.text : ''),
        compare: pr.basePrice?.text && !pr.basePrice.text.startsWith('/') ? pr.basePrice.text : '',
        condition: [cur ? '' : 'Med Lidl Plus', plus && cur ? `Lidl Plus: ${kr(plus.price)}` : '', disc && disc !== 'BargainHint_Text' ? disc : '',
          d.stockAvailability?.badgeInfo?.badges?.[0]?.text || ''].filter(Boolean).join(', '),
        validTo: d.storeEndDate ? fmtDate(d.storeEndDate * 1000) : '',
      });
    }
  }
  return out;
}

export async function fetchOffers(store) {
  const chain = store.chain || (/willys/i.test(store.name) ? 'willys' : /hemk/i.test(store.name) ? 'hemkop' : /lidl/i.test(store.name) ? 'lidl' : /ica/i.test(store.name) ? 'ica' : /coop/i.test(store.name) ? 'coop' : /city ?gross/i.test(store.name) ? 'citygross' : '');
  if (chain === 'willys' || chain === 'hemkop') return axfood(chain, store);
  if (chain === 'lidl') return lidl();
  if (chain === 'ica') throw new Error('ICA tillåter inte automatisk hämtning');
  if (chain === 'coop' || chain === 'citygross' || chain === 'eko') throw new Error('automatisk hämtning finns inte för ' + store.name + ' ännu');
  throw new Error('okänd kedja');
}
