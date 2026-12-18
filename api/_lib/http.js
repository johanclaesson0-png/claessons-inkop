import crypto from 'node:crypto';

export function getKey(req) {
  const h = req.headers || {};
  const auth = h.authorization || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  if (h['x-key']) return String(h['x-key']).trim();
  const u = new URL(req.url, 'http://x');
  return (u.searchParams.get('key') || '').trim();
}

export function authorized(req) {
  const expected = process.env.HOUSEHOLD_KEY || (process.env.VERCEL ? '' : 'dev');
  const got = getKey(req);
  if (!expected || !got) return false;
  const a = Buffer.from(expected), b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function send(res, status, body, type) {
  res.statusCode = status;
  res.setHeader('Cache-Control', 'no-store');
  if (typeof body === 'string' && type !== 'json') {
    res.setHeader('Content-Type', (type || 'text/plain') + '; charset=utf-8');
    res.end(body);
  } else {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
  }
}

export async function readBody(req) {
  if (req.body !== undefined && req.body !== null && typeof req.body !== 'string' && !Buffer.isBuffer(req.body)) return req.body;
  let raw = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!raw && req.readable !== false && typeof req.on === 'function') {
    raw = await new Promise((resolve, reject) => {
      let d = '';
      req.on('data', c => (d += c));
      req.on('end', () => resolve(d));
      req.on('error', reject);
    });
  }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return { text: raw }; }
}

export function guard(handler) {
  return async (req, res) => {
    try {
      if (!authorized(req)) return send(res, 401, { error: 'Fel eller saknad familjekod' });
      await handler(req, res);
    } catch (e) {
      console.error(e);
      send(res, 500, { error: String(e.message || e) });
    }
  };
}
