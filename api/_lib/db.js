// Lagring: Upstash Redis (REST) i produktion, lokal JSON-fil vid utveckling.
import fs from 'node:fs';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redisPipeline(cmds) {
  const r = await fetch(`${URL_}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error(`Redis ${r.status}: ${await r.text()}`);
  const out = await r.json();
  return out.map(o => { if (o.error) throw new Error(o.error); return o.result; });
}

// --- lokal fil-backend (endast utveckling) ---
const FILE = process.env.LOCAL_DB || '/tmp/claessons-db.json';
function load() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } }
function save(d) { fs.writeFileSync(FILE, JSON.stringify(d)); }
function localExec(d, [cmd, key, ...a]) {
  switch (cmd) {
    case 'GET': return d[key] ?? null;
    case 'SET': d[key] = a[0]; return 'OK';
    case 'INCR': d[key] = String((+d[key] || 0) + 1); return +d[key];
    case 'HGETALL': { const h = d[key] || {}; return Object.entries(h).flat(); }
    case 'HGET': return (d[key] || {})[a[0]] ?? null;
    case 'HSET': { d[key] = d[key] || {}; for (let i = 0; i < a.length; i += 2) d[key][a[i]] = a[i + 1]; return 1; }
    case 'HDEL': { const h = d[key] || {}; let n = 0; for (const f of a) if (f in h) { delete h[f]; n++; } return n; }
    case 'HINCRBY': { d[key] = d[key] || {}; d[key][a[0]] = String((+d[key][a[0]] || 0) + Number(a[1])); return +d[key][a[0]]; }
    case 'DEL': delete d[key]; return 1;
    case 'ZINCRBY': { d[key] = d[key] || {}; d[key][a[1]] = (d[key][a[1]] || 0) + Number(a[0]); return d[key][a[1]]; }
    case 'ZREM': { const z = d[key] || {}; for (const m of a) delete z[m]; return 1; }
    case 'ZREVRANGE': {
      const z = Object.entries(d[key] || {}).sort((x, y) => y[1] - x[1]).slice(+a[0], +a[1] + 1);
      return a[2] ? z.flatMap(([m, s]) => [m, String(s)]) : z.map(([m]) => m);
    }
    default: throw new Error('unsupported ' + cmd);
  }
}

export async function pipe(cmds) {
  if (URL_ && TOKEN) return redisPipeline(cmds);
  if (process.env.VERCEL) throw new Error('Databasen är inte kopplad ännu (Upstash Redis saknas).');
  const d = load();
  const res = cmds.map(c => localExec(d, c.map(String)));
  save(d);
  return res;
}


export function hashToObj(arr) {
  const o = {};
  if (!arr) return o;
  if (!Array.isArray(arr)) return arr;
  for (let i = 0; i < arr.length; i += 2) o[arr[i]] = arr[i + 1];
  return o;
}
