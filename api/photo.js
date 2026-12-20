import { guard, send, readBody } from './_lib/http.js';
import * as S from './_lib/store.js';

// GET  /api/photo?id=<recept-id>&key=...  -> bilden (JPEG)
// POST /api/photo { id, data: 'data:image/jpeg;base64,...' } -> { recipes }
export default guard(async (req, res) => {
  if (req.method === 'POST') {
    const b = await readBody(req);
    await S.savePhoto(String(b.id || ''), b.data);
    return send(res, 200, { recipes: await S.listRecipes() });
  }
  const id = new URL(req.url, 'http://x').searchParams.get('id') || '';
  const p = await S.getPhoto(id);
  if (!p) { res.statusCode = 404; return res.end(); }
  res.statusCode = 200;
  res.setHeader('Content-Type', p.type);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.end(p.data);
});
