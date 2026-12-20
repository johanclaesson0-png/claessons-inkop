// Hämtar receptbilden från en länk (og:image, twitter:image eller schema.org Recipe-bild).
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

function safeUrl(u, base) {
  let x;
  try { x = new URL(String(u || '').trim(), base); } catch { return null; }
  if (!/^https?:$/.test(x.protocol)) return null;
  const h = x.hostname.toLowerCase();
  // inga interna adresser
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(localhost|local|internal|lan|home)$/.test(h)) return null;
  return x;
}

const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#0*38;/g, '&').replace(/&quot;/g, '"').replace(/&#x2F;/gi, '/').replace(/&#0*47;/g, '/').trim();

function metaContent(html, names) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = /\b(?:property|name|itemprop)\s*=\s*["']?([^"'\s>]+)/i.exec(tag);
    if (!key || !names.includes(key[1].toLowerCase())) continue;
    const c = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const v = c && decode(c[1] ?? c[2] ?? c[3]);
    if (v) return v;
  }
  return '';
}

const pickImg = (img) => {
  if (!img) return '';
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return pickImg(img[img.length - 1]) || pickImg(img[0]);
  return img.url || img.contentUrl || '';
};
function ldRecipe(html) {
  const find = (o) => {
    if (!o || typeof o !== 'object') return null;
    if (Array.isArray(o)) { for (const x of o) { const r = find(x); if (r) return r; } return null; }
    const t = [].concat(o['@type'] || []).map(String);
    if (t.includes('Recipe')) return o;
    return find(o['@graph']) || find(o.mainEntity) || null;
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const r = find(JSON.parse(m[1].trim())); if (r) return r; } catch { /* trasig json */ }
  }
  return null;
}
// text från HTML/JSON: ta bort taggar och avkoda entiteter
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', frac12: '½', frac14: '¼', frac34: '¾', deg: '°', aring: 'å', auml: 'ä', ouml: 'ö', Aring: 'Å', Auml: 'Ä', Ouml: 'Ö', eacute: 'é' };
const txt = (v) => String(v ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&(#x[\da-f]+|#\d+|[a-z]+\d*);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] ?? m))
  .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').trim();
function steps(v) {
  const out = [];
  const walk = (x) => {
    if (!x) return;
    if (typeof x === 'string') { for (const l of txt(x).split(/\n+/)) if (l.trim()) out.push(l.trim()); return; }
    if (Array.isArray(x)) return x.forEach(walk);
    if (x.itemListElement) { if (x.name && [].concat(x['@type']).includes('HowToSection')) out.push(txt(x.name) + ':'); return walk(x.itemListElement); }
    walk(x.text || x.name || '');
  };
  walk(v);
  return out.slice(0, 60);
}
function isoTime(v) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(String(v || ''));
  if (!m) return '';
  const min = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  if (!min) return '';
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ' ' + (min % 60) + ' min' : ''}`;
}
function portions(v) {
  const a = [].concat(v || []).map(txt).filter(Boolean);
  const s = a.find(x => /\D/.test(x)) || a[0] || '';
  return s.replace(/\s*(portioner|portion|servings?|pers(oner)?|st)\.?$/i, '').trim().slice(0, 40);
}

export async function fetchLinkImage(link) {
  const r = await fetchLinkRecipe(link);
  return r && r.image ? { image: r.image, credit: r.credit, page: r.page } : null;
}

// Läser receptet på en länk: bild, namn, portioner, tid, ingredienser och instruktioner.
export async function fetchLinkRecipe(link) {
  let url = safeUrl(link);
  if (!url) return null;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 6000);
  try {
    let res;
    for (let hop = 0; hop < 4; hop++) {
      res = await fetch(url, { redirect: 'manual', signal: ctl.signal, headers: { 'user-agent': UA, accept: 'text/html,*/*', 'accept-language': 'sv-SE,sv;q=0.9,en;q=0.8' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = safeUrl(res.headers.get('location'), url); if (!url) return null; continue;
      }
      break;
    }
    if (!res.ok || !/html/i.test(res.headers.get('content-type') || 'text/html')) return null;
    // läs högst ~1,5 MB
    const reader = res.body.getReader(); let html = '', size = 0; const dec = new TextDecoder();
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; html += dec.decode(value, { stream: true }); if (size > 1500000) { ctl.abort(); break; } }
    const rec = ldRecipe(html) || {};
    const raw = pickImg(rec.image) || metaContent(html, ['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src', 'image'])
      || ((/<link[^>]+rel=["']?image_src["']?[^>]*href=["']([^"']+)/i.exec(html) || [])[1] || '');
    const img = raw && safeUrl(decode(raw), url);
    if (img && img.protocol === 'http:') img.protocol = 'https:';
    const out = {
      image: img ? img.href.slice(0, 600) : '', credit: url.hostname.replace(/^www\./, ''), page: url.href.slice(0, 600),
      title: txt(rec.name || metaContent(html, ['og:title'])).slice(0, 160),
      portions: portions(rec.recipeYield),
      time: isoTime(rec.totalTime) || isoTime(rec.cookTime),
      ingredients: [].concat(rec.recipeIngredient || rec.ingredients || []).map(x => txt(x).replace(/(\d)\.(\d)/g, '$1,$2')).filter(Boolean).slice(0, 120),
      steps: steps(rec.recipeInstructions),
    };
    return out.image || out.ingredients.length || out.steps.length ? out : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
