import { guard, send, readBody } from './_lib/http.js';
import * as S from './_lib/store.js';

// POST /api/op  { op: '...', ... }  -> nytt läge
export default guard(async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
  const b = await readBody(req);
  let extra = {};
  switch (b.op) {
    case 'add': extra = await S.addText({ text: b.text, listId: b.listId, by: b.by, cat: b.cat }); break;
    case 'addItems': extra = await S.addText({ items: b.items, listId: b.listId, by: b.by, whole: true }); break;
    case 'check': await S.setChecked(b.id, true, b.by, b.shop); break;
    case 'uncheck': await S.setChecked(b.id, false, null, b.shop); break;
    case 'resetSorting': await S.resetSorting(b.storeId); break;
    case 'update': await S.updateItem(b.id, { name: b.name, qty: b.qty, cat: b.cat }); break;
    case 'remove': await S.removeItems([b.id]); break;
    case 'clearChecked': await S.clearChecked(b.listId); break;
    case 'addList': extra = { list: await S.addList(b.name, b.offers) }; break;
    case 'updateList': await S.updateList(b.id, { name: b.name, offers: b.offers }); break;
    case 'removeList': await S.removeList(b.id); break;
    case 'forgetFrequent': await S.forgetFrequent(b.name); break;
    case 'setPrefs': await S.setPrefs(b.text); break;
    case 'setStores': await S.setStores(b.stores); break;
    case 'resetStats': await S.resetStats(); break;
    case 'removeOffer': await S.removeOffer(b.storeId, b.offerId); break;
    default: return send(res, 400, { error: 'Okänd operation' });
  }
  const state = await S.getState();
  send(res, 200, { ...state, result: extra });
});
