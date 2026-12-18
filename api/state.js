import { guard, send } from './_lib/http.js';
import { getState, getVer } from './_lib/store.js';

// GET /api/state?since=<ver>  -> hela läget, eller {same:true} om inget ändrats
export default guard(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const since = u.searchParams.get('since');
  if (since != null && since !== '') {
    const ver = await getVer();
    if (String(ver) === since) return send(res, 200, { same: true, ver });
  }
  send(res, 200, await getState());
});
