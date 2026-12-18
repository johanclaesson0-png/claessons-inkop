import { guard, send, readBody } from './_lib/http.js';
import { addText } from './_lib/store.js';

// Enkel ingång för Siri-genvägar och andra automatiseringar.
// POST /api/add  {"text":"mjölk och 2 äpplen","by":"Johan","list":"Inköpslista"}
// eller GET /api/add?key=...&text=mjölk&by=Johan
export default guard(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const b = req.method === 'POST' ? await readBody(req) : {};
  const text = b.text || b.vara || b.varor || u.searchParams.get('text') || '';
  const by = b.by || b.av || u.searchParams.get('by') || 'Siri';
  const list = b.list || b.lista || u.searchParams.get('list') || '';
  if (!String(text).trim()) return send(res, 200, 'Jag hörde ingen vara.', 'text/plain');
  const r = await addText({ text: Array.isArray(text) ? text.join(', ') : String(text), by, list });
  const names = r.added.map(i => (i.qty ? i.qty + ' ' : '') + i.name.toLowerCase());
  let msg = '';
  if (names.length) msg = `La till ${joinSv(names)} på ${r.list.name.toLowerCase()}.`;
  if (r.existed.length) { const e = joinSv(r.existed.map(n => n.toLowerCase())); msg += `${msg ? " " : ""}${e[0].toUpperCase() + e.slice(1)} fanns redan.`; }
  if (!msg) msg = 'Inget lades till.';
  const wantsJson = (req.headers.accept || '').includes('application/json') && !(req.headers['user-agent'] || '').includes('Shortcuts');
  if (wantsJson) return send(res, 200, { message: msg, added: r.added, existed: r.existed });
  send(res, 200, msg, 'text/plain');
});

function joinSv(a) {
  return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' och ' + a[a.length - 1];
}
