import { guard, send, readBody } from './_lib/http.js';
import * as S from './_lib/store.js';
import { fetchLinkImage, fetchLinkRecipe } from './_lib/linkimage.js';

// GET  /api/recipes            -> { recipes: [...] }
// POST /api/recipes { op: 'save', recipe, by } | { op: 'remove', id } | { op: 'linkImage', url } -> { photo } | { op: 'linkRecipe', url } -> { recipe }
export default guard(async (req, res) => {
  if (req.method === 'POST') {
    const b = await readBody(req);
    if (b.op === 'linkImage') return send(res, 200, { photo: await fetchLinkImage(b.url) });
    if (b.op === 'linkRecipe') return send(res, 200, { recipe: await fetchLinkRecipe(b.url) });
    if (b.op === 'save') await S.saveRecipes([b.recipe], b.by);
    else if (b.op === 'remove') await S.removeRecipe(b.id);
    else return send(res, 400, { error: 'Okänd operation' });
  }
  send(res, 200, { recipes: await S.listRecipes() });
});
