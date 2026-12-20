// MCP-server (Streamable HTTP, tillståndslös) för Claude och ChatGPT.
// Lägg till som anpassad koppling med URL: https://<app>/api/mcp?key=<familjekod>
import { authorized, send, readBody } from './_lib/http.js';
import * as S from './_lib/store.js';
import { fetchOffers } from './_lib/offers.js';
import { normName } from '../shared/parse.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const TOOLS = [
  {
    name: 'visa_listor',
    description: 'Visar familjens inköpslistor och hur många varor som finns kvar att köpa på varje.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'visa_lista',
    description: 'Visar varorna på en inköpslista, grupperade per kategori, med vem som lade till dem. Utan lista visas huvudlistan.',
    inputSchema: { type: 'object', properties: { lista: { type: 'string', description: 'Listans namn (valfritt)' } } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'lagg_till',
    description: 'Lägger till varor på inköpslistan. Varje vara är fritext och får innehålla antal, t.ex. "2 äpplen" eller "1 kg potatis". Kategori sätts automatiskt. Dubbletter läggs inte till.',
    inputSchema: {
      type: 'object',
      properties: {
        varor: { type: 'array', items: { type: 'string' }, description: 'Varor, t.ex. ["mjölk", "2 äpplen"]' },
        lista: { type: 'string', description: 'Listans namn (valfritt, annars huvudlistan)' },
        av: { type: 'string', description: 'Vem som ber om det, t.ex. "Johan". Standard: "Claude".' },
      },
      required: ['varor'],
    },
  },
  {
    name: 'bocka_av',
    description: 'Markerar varor som köpta (de syns överstrukna ett tag och försvinner sedan).',
    inputSchema: {
      type: 'object',
      properties: { varor: { type: 'array', items: { type: 'string' } }, lista: { type: 'string' } },
      required: ['varor'],
    },
  },
  {
    name: 'ta_bort',
    description: 'Tar bort varor helt från listan.',
    inputSchema: {
      type: 'object',
      properties: { varor: { type: 'array', items: { type: 'string' } }, lista: { type: 'string' } },
      required: ['varor'],
    },
    annotations: { destructiveHint: true },
  },
  {
    name: 'skapa_lista',
    description: 'Skapar en ny inköpslista, t.ex. "Apotek" eller "Bauhaus".',
    inputSchema: { type: 'object', properties: { namn: { type: 'string' } }, required: ['namn'] },
  },
  {
    name: 'visa_preferenser',
    description: 'Visar familjens erbjudandeprofil (permanent instruktion för urval av erbjudanden: prioriteringar, bevakningslista, recept, prisankare, butiker), de mest köpta varorna och vilka butiker som bevakas. Läs ALLTID denna innan du väljer erbjudanden.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'spara_preferenser',
    description: 'Ersätter hela erbjudandeprofilen. Används för att successivt utveckla profilen utifrån recept, faktiska inköp, önskemål och återkoppling: läs först med visa_preferenser, ändra försiktigt och spara hela texten.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'hamta_butikserbjudanden',
    description: 'Hämtar veckans alla erbjudanden direkt från en av de bevakade butikernas webbplats (rådata). Välj sedan ut de som passar familjen och spara dem med spara_erbjudanden.',
    inputSchema: { type: 'object', properties: { butik: { type: 'string', description: 'Butikens namn, t.ex. "Willys Lugnet"' } }, required: ['butik'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'spara_erbjudanden',
    description: 'Sparar veckans utvalda erbjudanden för en butik (ersätter butikens tidigare erbjudanden). De visas i appen under butikens namn, och appen markerar automatiskt varor på listan som är på erbjudande. Följ familjens erbjudandeprofil (visa_preferenser): hellre ett relevant erbjudande för mycket än ett för lite, normalt 4–15 per butik, upp till 80. Markera de bästa fynden med stjarna. Kommande veckas verifierade kampanjer får giltig_fran i framtiden.',
    inputSchema: {
      type: 'object',
      properties: {
        butik: { type: 'string' },
        erbjudanden: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              namn: { type: 'string', description: 'Erbjudandets rubrik, t.ex. "Kycklingfilé Kronfågel 900 g"' },
              pris: { type: 'string', description: 'T.ex. "2 för 50 kr" eller "89,90 kr/st"' },
              info: { type: 'string', description: 'Kort info, jämförpris, villkor' },
              giltig_till: { type: 'string', description: 'Datum YYYY-MM-DD' },
              vara: { type: 'string', description: 'Kort varunamn som läggs på listan, t.ex. "Kycklingfilé"' },
              varfor: { type: 'string', description: 'Kort relevans, t.ex. "pannbiff/tacopaj"' },
              stjarna: { type: 'boolean', description: 'true för extra attraktiva fynd (⭐)' },
              giltig_fran: { type: 'string', description: 'Startdatum YYYY-MM-DD (för kommande kampanjer)' },
            },
            required: ['namn'],
          },
        },
      },
      required: ['butik', 'erbjudanden'],
    },
  },
  {
    name: 'spara_recept',
    description: 'Sparar ett eller flera recept i familjens receptsamling i appen (t.ex. recept som flyttas över från Matlistan, eller ett recept användaren skickar). Ett recept med samma matlistan_id eller samma titel uppdateras i stället för att dubbleras. Skicka gärna 10–25 recept per anrop vid en större överföring. Har du bara en länk räcker titel + url: ingredienser, instruktioner, portioner, tid och bild hämtas då automatiskt från länken.',
    inputSchema: {
      type: 'object',
      properties: {
        recept: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              titel: { type: 'string' },
              portioner: { type: 'string', description: 'T.ex. "4" eller "4 portioner"' },
              ingredienser: { type: 'array', items: { type: 'string' }, description: 'En rad per ingrediens med mängd, t.ex. "2 dl vispgrädde"' },
              instruktioner: { type: 'string', description: 'Tillagningen, stegen separerade med radbrytning' },
              url: { type: 'string', description: 'Länk till originalreceptet (det som saknas – bild, ingredienser, instruktioner – hämtas automatiskt därifrån)' },
              bild: { type: 'string', description: 'Bild-URL' },
              bildsok: { type: 'string', description: 'Sökord på engelska för att hitta ett exempelfoto, t.ex. "spaghetti bolognese"' },
              taggar: { type: 'array', items: { type: 'string' }, description: 'T.ex. ["vegetariskt", "snabbt"]' },
              tid: { type: 'string', description: 'Tillagningstid, t.ex. "30 min"' },
              anteckning: { type: 'string', description: 'Familjens egna anteckningar/ändringar' },
              matlistan_id: { type: 'string', description: 'Receptets id i Matlistan, om det kommer därifrån' },
            },
            required: ['titel'],
          },
        },
        av: { type: 'string', description: 'Vem som sparar, t.ex. "Johan"' },
      },
      required: ['recept'],
    },
  },
  {
    name: 'visa_recept',
    description: 'Söker i familjens receptsamling. Utan sökord listas alla recepttitlar. Med ett exakt namn (eller id) visas hela receptet med ingredienser och instruktioner.',
    inputSchema: { type: 'object', properties: { sok: { type: 'string', description: 'Sökord eller receptets namn (valfritt)' } } },
  },
  {
    name: 'recept_till_listan',
    description: 'Lägger ett recepts ingredienser på inköpslistan. Utelämna ingredienser som familjen säkert redan har (salt, peppar, vatten) om inte användaren säger annat.',
    inputSchema: {
      type: 'object',
      properties: {
        recept: { type: 'string', description: 'Receptets namn' },
        ingredienser: { type: 'array', items: { type: 'string' }, description: 'Valfritt: bara dessa rader (annars alla)' },
        lista: { type: 'string', description: 'Listans namn (valfritt)' },
        av: { type: 'string' },
      },
      required: ['recept'],
    },
  },
];

const text = (t) => ({ content: [{ type: 'text', text: t }] });

function fmtItem(i) {
  return `- ${i.qty ? i.qty + ' ' : ''}${i.name}${i.checked ? ' (köpt)' : ''} — lagt av ${i.by}`;
}

async function callTool(name, a = {}) {
  switch (name) {
    case 'visa_listor': {
      const s = await S.getState();
      return text(s.lists.map(l => `- ${l.name}: ${s.items.filter(i => i.listId === l.id && !i.checked).length} varor kvar`).join('\n'));
    }
    case 'visa_lista': {
      const s = await S.getState();
      const L = a.lista ? s.lists.find(l => l.name.toLowerCase().includes(String(a.lista).toLowerCase())) : s.lists[0];
      if (!L) return text(`Hittar ingen lista "${a.lista}". Listor: ${s.lists.map(l => l.name).join(', ')}`);
      const its = s.items.filter(i => i.listId === L.id);
      if (!its.length) return text(`${L.name} är tom.`);
      const out = [`# ${L.name}`];
      for (const c of s.categories) {
        const g = its.filter(i => i.cat === c.id).sort((x, y) => x.name.localeCompare(y.name, 'sv'));
        if (g.length) out.push(`\n## ${c.name}`, ...g.map(fmtItem));
      }
      return text(out.join('\n'));
    }
    case 'lagg_till': {
      const varor = Array.isArray(a.varor) ? a.varor : [String(a.varor || '')];
      const r = await S.addText({ items: varor, list: a.lista, by: a.av || 'Claude' });
      const parts = [];
      if (r.added.length) parts.push(`Lade till på "${r.list.name}": ${r.added.map(i => `${i.qty ? i.qty + ' ' : ''}${i.name} (${S.catName(i.cat)})`).join(', ')}.`);
      if (r.existed.length) parts.push(`Fanns redan: ${r.existed.join(', ')}.`);
      return text(parts.join(' ') || 'Inget lades till.');
    }
    case 'bocka_av':
    case 'ta_bort': {
      const r = await S.findByNames(a.varor || [], a.lista);
      if (name === 'bocka_av') for (const it of r.found) await S.setChecked(it.id, true, 'Claude');
      else await S.removeItems(r.found.map(i => i.id));
      const verb = name === 'bocka_av' ? 'Bockade av' : 'Tog bort';
      let t = r.found.length ? `${verb}: ${r.found.map(i => i.name).join(', ')}.` : 'Hittade inga matchande varor.';
      if (r.missing.length) t += ` Fanns inte på listan: ${r.missing.join(', ')}.`;
      return text(t);
    }
    case 'skapa_lista': {
      const l = await S.addList(a.namn);
      return text(`Skapade listan "${l.name}".`);
    }
    case 'visa_preferenser': {
      const s = await S.getState();
      return text([
        '## Familjens preferenser', s.prefs || '(inga sparade ännu – utgå från en vanlig barnfamilj i Malmö)',
        '\n## Mest köpta varor', s.frequent.map(f => `- ${f.name} (${f.count} ggr)`).join('\n') || '(ingen historik ännu)',
        '\n## Bevakade butiker', s.stores.map(x => `- ${x.name}`).join('\n'),
      ].join('\n'));
    }
    case 'spara_preferenser': {
      await S.setPrefs(a.text);
      return text('Preferenserna är sparade.');
    }
    case 'hamta_butikserbjudanden': {
      const s = await S.getState({ prune: false });
      const q = String(a.butik || '').toLowerCase();
      const st = s.stores.find(x => x.name.toLowerCase() === q) || s.stores.find(x => x.name.toLowerCase().includes(q) || q.includes(x.name.toLowerCase()));
      if (!st) return text(`Okänd butik. Bevakade: ${s.stores.map(x => x.name).join(', ')}`);
      try {
        const offers = await fetchOffers(st);
        if (!offers.length) return text(`Hittade inga erbjudanden för ${st.name} automatiskt. Sök gärna upp butikens erbjudanden på webben själv.`);
        return text(`${offers.length} erbjudanden för ${st.name}:\n` + offers.map(o =>
          `- ${o.name}${o.brand ? ' (' + o.brand + ')' : ''}: ${o.price}${o.compare ? ' – ' + o.compare : ''}${o.condition ? ' – ' + o.condition : ''}${o.validTo ? ' – t.o.m. ' + o.validTo : ''}`).join('\n'));
      } catch (e) {
        return text(`Kunde inte hämta erbjudanden för ${st.name} (${e.message}). Sök gärna upp butikens erbjudanden på webben själv.`);
      }
    }
    case 'spara_erbjudanden': {
      const rec = await S.saveOffers(a.butik, a.erbjudanden || []);
      return text(`Sparade ${rec.items.length} erbjudanden för ${rec.store}.`);
    }
    case 'spara_recept': {
      const arr = (Array.isArray(a.recept) ? a.recept : [a.recept]).filter(Boolean).map(r => ({
        title: r.titel, portions: r.portioner, ingredients: r.ingredienser, steps: r.instruktioner, url: r.url,
        image: r.bild, imageQuery: r.bildsok, tags: r.taggar, time: r.tid, note: r.anteckning, srcId: r.matlistan_id ? 'ml:' + r.matlistan_id : undefined,
      }));
      const saved = await S.saveRecipes(arr, a.av || 'Claude');
      const nya = saved.filter(r => r.isNew).length;
      return text(`Sparade ${saved.length} recept (${nya} nya, ${saved.length - nya} uppdaterade): ${saved.map(r => r.title).join(', ')}.`);
    }
    case 'visa_recept': {
      const all = await S.listRecipes();
      if (!all.length) return text('Receptsamlingen är tom.');
      const q = String(a.sok || '').trim();
      const hit = q && await S.findRecipe(q);
      if (hit && (normName(hit.title) === normName(q) || hit.id === q)) {
        return text([`# ${hit.title}`, hit.portions && `Portioner: ${hit.portions}`, hit.time && `Tid: ${hit.time}`, hit.url && `Källa: ${hit.url}`,
          '\n## Ingredienser', ...hit.ingredients.map(x => '- ' + x), hit.steps && '\n## Gör så här\n' + hit.steps, hit.note && '\n## Anteckning\n' + hit.note].filter(Boolean).join('\n'));
      }
      const n = normName(q);
      const res = q ? all.filter(r => normName([r.title, ...(r.tags || []), ...(r.ingredients || [])].join(' ')).includes(n)) : all;
      return text(`${res.length} av ${all.length} recept:\n` + res.map(r => `- ${r.title}${r.tags?.length ? ' (' + r.tags.join(', ') + ')' : ''}`).join('\n'));
    }
    case 'recept_till_listan': {
      const r = await S.findRecipe(a.recept);
      if (!r) return text(`Hittar inget recept som heter "${a.recept}".`);
      const rows = Array.isArray(a.ingredienser) && a.ingredienser.length ? a.ingredienser : r.ingredients;
      const res = await S.addText({ items: rows, list: a.lista, by: a.av || 'Claude', whole: true });
      return text(`Från "${r.title}" lade jag till på "${res.list.name}": ${res.added.map(i => (i.qty ? i.qty + ' ' : '') + i.name).join(', ') || 'inget nytt'}.${res.existed.length ? ' Fanns redan: ' + res.existed.join(', ') + '.' : ''}`);
    }
    default:
      throw Object.assign(new Error('Okänt verktyg: ' + name), { code: -32602 });
  }
}

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined || id === null) return null; // notifiering
  try {
    let result;
    if (method === 'initialize') {
      const v = VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[1];
      result = {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'claessons-inkop', title: 'Claessons inköp', version: '1.0.0' },
        instructions: 'Familjen Claessons gemensamma inköpslista och receptsamling. Använd lagg_till när användaren vill handla något. Skriv varunamn på svenska. Recept sparas med spara_recept och läggs på listan med recept_till_listan.',
      };
    } else if (method === 'ping') result = {};
    else if (method === 'tools/list') result = { tools: TOOLS };
    else if (method === 'tools/call') {
      try { result = await callTool(params?.name, params?.arguments || {}); }
      catch (e) { if (e.code) throw e; result = { ...text('Fel: ' + e.message), isError: true }; }
    } else if (method === 'resources/list') result = { resources: [] };
    else if (method === 'prompts/list') result = { prompts: [] };
    else return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
    return { jsonrpc: '2.0', id, result };
  } catch (e) {
    return { jsonrpc: '2.0', id, error: { code: e.code || -32603, message: e.message } };
  }
}

export default async function (req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (!authorized(req)) return send(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Fel eller saknad familjekod i URL:en' } });
  if (req.method === 'GET') { res.statusCode = 405; res.setHeader('Allow', 'POST'); return res.end(); }
  if (req.method === 'DELETE') { res.statusCode = 200; return res.end(); }
  const body = await readBody(req);
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handle))).filter(Boolean);
    if (!out.length) { res.statusCode = 202; return res.end(); }
    return send(res, 200, out);
  }
  const r = await handle(body);
  if (!r) { res.statusCode = 202; return res.end(); }
  send(res, 200, r);
}
