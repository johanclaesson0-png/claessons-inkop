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

function ldImage(html) {
  const pick = (img) => {
    if (!img) return '';
    if (typeof img === 'string') return img;
    if (Array.isArray(img)) return pick(img[img.length - 1]) || pick(img[0]);
    return img.url || img.contentUrl || '';
  };
  const find = (o) => {
    if (!o || typeof o !== 'object') return '';
    if (Array.isArray(o)) { for (const x of o) { const r = find(x); if (r) return r; } return ''; }
    const t = [].concat(o['@type'] || []).map(String);
    if (t.includes('Recipe') && o.image) return pick(o.image);
    return find(o['@graph']) || '';
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const r = find(JSON.parse(m[1].trim())); if (r) return r; } catch { /* trasig json */ }
  }
  return '';
}

export async function fetchLinkImage(link) {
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
    const raw = ldImage(html) || metaContent(html, ['og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src', 'image'])
      || ((/<link[^>]+rel=["']?image_src["']?[^>]*href=["']([^"']+)/i.exec(html) || [])[1] || '');
    const img = raw && safeUrl(decode(raw), url);
    if (!img) return null;
    if (img.protocol === 'http:') img.protocol = 'https:';
    return { image: img.href.slice(0, 600), credit: url.hostname.replace(/^www\./, ''), page: url.href.slice(0, 600) };
  } catch { return null; } finally { clearTimeout(timer); }
}
