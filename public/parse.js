// Delad logik för server och webbläsare: tolka text, antal och kategori.

export const CATEGORIES = [
  { id: 'frukt', name: 'Frukt & grönt', icon: '🥕' },
  { id: 'brod', name: 'Bröd', icon: '🍞' },
  { id: 'kott', name: 'Kött & fisk', icon: '🥩' },
  { id: 'chark', name: 'Chark & pålägg', icon: '🥓' },
  { id: 'mejeri', name: 'Mejeri, ost & ägg', icon: '🥛' },
  { id: 'skafferi', name: 'Skafferi', icon: '🥫' },
  { id: 'frys', name: 'Frys', icon: '🧊' },
  { id: 'dryck', name: 'Dryck', icon: '🥤' },
  { id: 'snacks', name: 'Snacks & godis', icon: '🍫' },
  { id: 'hushall', name: 'Hushåll', icon: '🧻' },
  { id: 'hygien', name: 'Hygien & apotek', icon: '🧴' },
  { id: 'ovrigt', name: 'Övrigt', icon: '🛒' },
];

const KEYWORDS = {
  frukt: `äpple äpplen päron banan apelsin citron lime clementin mandarin grapefrukt kiwi mango ananas melon vattenmelon druvor vindruvor jordgubb hallon blåbär björnbär lingon avokado avocado tomat körsbärstomat gurka paprika sallad isbergssallad romansallad ruccola rucola spenat grönkål kål vitkål rödkål spetskål blomkål broccoli brysselkål morot morötter palsternacka rotselleri selleri stjälkselleri blekselleri lök rödlök gullök schalottenlök purjolök vitlök potatis sötpotatis zucchini squash aubergine champinjon svamp kantarell majs sockerärtor ärtsmör böngroddar ingefära chili persilja dill basilika koriander gräslök timjan rosmarin mynta örter frukt grönsaker bär rädisor rödbetor fänkål sparris granatäpple fikon dadlar nektarin persika plommon physalis pumpa kålrot`,
  brod: `bröd limpa baguette fralla frallor bullar bulle kanelbulle knäckebröd hamburgerbröd korvbröd tunnbröd tortilla tortillabröd pitabröd rostbröd toast formbröd surdeg ciabatta skorpor kaka croissant wienerbröd lavash`,
  kott: `kött köttfärs blandfärs nötfärs fläskfärs kycklingfärs färs kyckling kycklingfilé kycklingklubbor kycklinglår fläskfilé fläskkarré karré kotlett entrecote ryggbiff biff oxfilé högrev grytbitar fläsk sidfläsk revben lamm lammfärs fisk lax laxfilé torsk sej kolja räkor räka scampi musslor tonfiskfilé fiskfilé sill strömming rödspätta pangasius kalkon anka vilt älgfärs renskav`,
  chark: `korv falukorv prinskorv grillkorv chorizo salami skinka kokt skinka rökt skinka bacon pålägg leverpastej pastej kalkonpålägg rostbiff medvurst kassler hamburgare köttbullar`,
  mejeri: `mjölk lättmjölk mellanmjölk standardmjölk filmjölk fil yoghurt grekisk yoghurt kvarg keso grädde vispgrädde matlagningsgrädde gräddfil crème fraiche creme fraiche smör bregott margarin ost hushållsost prästost grevé herrgård cheddar mozzarella parmesan fetaost feta halloumi färskost philadelphia brie ägg havremjölk havredryck sojamjölk mjölkdryck kefir kvarg turkisk`,
  skafferi: `pasta spagetti spaghetti makaroner penne lasagneplattor nudlar ris jasminris basmatiris risotto bulgur couscous quinoa mjöl vetemjöl socker strösocker florsocker farinsocker salt peppar krydda kryddor buljong fond olja olivolja rapsolja vinäger ättika ketchup senap majonnäs dressing sås soja sojasås tacosås salsa tacokrydda tacoskal krossade tomater tomatpuré passerade tomater kokosmjölk bönor kidneybönor kikärtor linser konserv tonfisk sylt marmelad honung sirap jordnötssmör nutella müsli flingor havregryn gryn cornflakes granola kakao kaffe te tepåsar knäck russin nötter mandel kex bakpulver jäst vaniljsocker kanel oregano curry paprikapulver buljongtärning soppa pesto oliver majskorn ärtor burk`,
  frys: `glass fryst frysta fiskpinnar pommes pommes frites frysgrönsaker wokgrönsaker frysta bär pizza fryspizza piroger isglass glasspinne fryst spenat frysta ärtor`,
  dryck: `juice apelsinjuice äppeljuice läsk cola fanta sprite vatten kolsyrat mineralvatten festis saft öl vin cider energidryck smoothie lättöl alkoholfri`,
  snacks: `chips ostbågar popcorn godis lösgodis choklad chokladkaka marabou kexchoklad tuggummi snacks dipp nötmix kakor`,
  hushall: `toalettpapper toapapper hushållspapper diskmedel diskmaskinstabletter disktabletter tvättmedel sköljmedel soppåsar påsar plastpåsar fryspåsar aluminiumfolie folie plastfolie bakplåtspapper servetter tändstickor ljus batterier glödlampa tejp rengöring allrengöring disksvamp diskborste städ kaffefilter sopsäckar wc-rent`,
  hygien: `tandkräm tandborste schampo balsam tvål handtvål duschtvål duschkräm deo deodorant rakhyvel rakblad bindor tamponger blöjor våtservetter bomull tops plåster alvedon ipren panodil värktablett solkräm hudkräm läppbalsam nässpray vitaminer hårspray`,
};

// Hela namn som alltid ska hamna i en viss kategori (vinner över ordlistan).
const EXACT = {
  skafferi: 'matlagningsvin ströbröd panko lingonsylt jordgubbssylt hallonsylt sylt oxfond kalvfond hönsfond fiskfond grönsaksfond viltfond tomatpuré maizena majsstärkelse chilisås sweet chilisås sriracha malen koriander malen spiskummin kokosmjölk tonfisk krossade tomater',
  mejeri: 'risgröt gräddspray vispgrädde fil filmjölk brie lagrad ost havremjölk',
  kott: 'senapssill matjessill inlagd sill löksill pulled pork',
  chark: 'leverpastej köttbullar kycklingköttbullar rödbetssallad potatissallad sillsallad skagenröra',
  dryck: 'apelsinjuice äppeljuice julmust påskmust must',
  frys: 'fryst spenat frysta ärtor frysta bär',
};
const EXACT_MAP = new Map();
for (const [cat, words] of Object.entries(EXACT)) {
  // fraser skiljs inte med mellanslag här, så vi listar dem en och en
  const list = words.match(/(sweet chilisås|malen koriander|malen spiskummin|krossade tomater|lagrad ost|inlagd sill|fryst spenat|frysta ärtor|frysta bär|\S+)/g);
  for (const w of list) EXACT_MAP.set(w, cat);
}

// Extra ord utöver KEYWORDS
const EXTRA = {
  skafferi: 'maizena majsstärkelse chilisås sriracha puré fond kalvfond oxfond hönsfond spiskummin kardemumma muskot nejlika lagerblad kryddpeppar',
  mejeri: 'gräddspray',
  kott: 'matjessill kebab kebabkött gyros',
  dryck: 'must julmust kaffedryck iskaffe',
};
for (const [cat, words] of Object.entries(EXTRA)) KEYWORDS[cat] += ' ' + words;

// Bygg uppslagslista: [keyword, catId]
const KW = [];
for (const [cat, words] of Object.entries(KEYWORDS)) {
  for (const w of words.split(/\s+/)) {
    const k = w.replace(/\?/g, '').trim().toLowerCase();
    if (k) KW.push([k, cat]);
  }
}
const MULTI = KW.filter(([k]) => k.includes(' '));
const SINGLE = KW.filter(([k]) => !k.includes(' '));

// ord som betyder "torkad krydda" – flyttar örter till skafferiet
const DRIED = /^(malen|mald|malda|torkad|torkade|hel|hela)$/;
const PLURAL = ['', 'r', 'n', 'ar', 'er', 'or', 'na', 'en', 'arna', 'erna', 'orna', 's'];

// Svenska sammansättningar: sista ledet (huvudordet) bestämmer.
// "lingonsylt" -> "sylt" (skafferi) väger tyngre än "lingon" (frukt).
function tokenScore(t, k) {
  if (t === k) return 100 + k.length;
  for (const p of PLURAL) {
    const kk = k + p;
    if (t === kk) return 95 + k.length;
    if (t.length > kk.length && t.endsWith(kk) && (k.length >= 4 || t.length - kk.length >= 3)) return 50 + k.length; // huvudled
  }
  if (k.length >= 4 && t.startsWith(k) && t.length - k.length >= 3) return 10 + k.length; // förled
  if (k.length >= 5 && t.includes(k)) return 5 + k.length;
  return 0;
}

export function categorize(name, learned) {
  const text = String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!text) return 'ovrigt';
  // 1) Familjens egna kopplingar (när någon har flyttat en vara) går alltid först
  if (learned) {
    const hit = learned[stem(text)] || learned[text];
    if (hit && CATEGORIES.some(c => c.id === hit)) return hit;
  }
  // 2) Hela namnet i listan över fasta namn
  if (EXACT_MAP.has(text)) return EXACT_MAP.get(text);
  const base = text.split(/[\s\-\/,?!.]+/).filter(Boolean);
  if (base.some(t => DRIED.test(t))) return 'skafferi';
  const tokens = [...base, ...base.filter(t => /or$/.test(t)).map(t => t.replace(/or$/, 'a'))];
  const last = base[base.length - 1];
  for (const t of [last, ...tokens]) if (EXACT_MAP.has(t)) return EXACT_MAP.get(t);
  // 3) Ordlista med huvudled/förled
  let best = null, bestScore = 0;
  for (const [k, cat] of MULTI) if (text.includes(k) && 120 + k.length > bestScore) { bestScore = 120 + k.length; best = cat; }
  for (const [k, cat] of SINGLE) {
    for (let i = 0; i < tokens.length; i++) {
      let sc = tokenScore(tokens[i], k);
      if (!sc) continue;
      if (tokens[i] === last) sc += 3; // sista ordet i flerordsnamn är oftast huvudordet
      if (sc > bestScore) { bestScore = sc; best = cat; }
    }
  }
  return best || 'ovrigt';
}

const NUMWORDS = {
  en: 1, ett: 1, två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, åtta: 8, nio: 9, tio: 10,
  elva: 11, tolv: 12, 'ett par': 2, några: null,
};
const UNITS = 'st|stycken|kg|kilo|g|gram|hg|l|liter|dl|cl|ml|paket|pkt|förp|förpackning(?:ar)?|burk(?:ar)?|flask(?:a|or)|pås(?:e|ar)|ask(?:ar)?|klas(?:e|ar)|knippe(?:n)?|bit(?:ar)?|rull(?:e|ar)|tub(?:er)?|back(?:ar)?|limp(?:a|or)|frp|tsk|msk|krm|nypa|klyft(?:a|or)|skiv(?:a|or)|kruk(?:a|or)|fp|cm';
const NUM = `((?:\\d+\\s*)?[½¼¾⅓⅔]|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?(?:\\s*[-–]\\s*\\d+(?:[.,]\\d+)?)?|${Object.keys(NUMWORDS).filter(k => NUMWORDS[k]).join('|')})`;
const RE_PRE = new RegExp(`^${NUM}\\s*(?:(${UNITS})\\.?\\s+)?(?:x\\s+)?(.+)$`, 'i');
const RE_POST = new RegExp(`^(.+?)\\s+(?:x\\s*)?${NUM}\\s*(${UNITS})?\\.?$`, 'i');
const RE_POSTX = /^(.+?)\s+x\s*(\d+)$/i;

function numVal(n) {
  const low = n.toLowerCase();
  if (low in NUMWORDS) return String(NUMWORDS[low]);
  return n.replace('.', ',').replace(/\s*[-–]\s*/, '–').replace(/\s+/g, ' ');
}

export function capitalize(s) {
  s = String(s || '').trim();
  return s ? s[0].toLocaleUpperCase('sv') + s.slice(1) : s;
}

// "2 äpplen" -> { name: 'Äpplen', qty: '2' }, "1 kg potatis" -> qty '1 kg'
export function parseItem(raw) {
  let text = String(raw || '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '');
  text = text.replace(/^(?:ca\.?|cirka|ungefär|c:a)\s+/i, '');
  if (!text) return null;
  let qty = '';
  let m = text.match(RE_POSTX);
  if (m) { text = m[1]; qty = m[2]; }
  else if ((m = text.match(RE_PRE)) && m[3] && !/^\d/.test(m[3])) {
    const unit = (m[2] || '').toLowerCase();
    qty = numVal(m[1]) + (unit && !/^st(ycken)?$/.test(unit) ? ' ' + unit : '');
    text = m[3];
  } else if ((m = text.match(RE_POST)) && m[1]) {
    const unit = (m[3] || '').toLowerCase();
    // undvik att tolka t.ex. "Coca cola 33" utan enhet som antal om det inte är litet tal
    const n = numVal(m[2]);
    if (unit || /^\d{1,2}$/.test(n) || NUMWORDS[m[2].toLowerCase()]) {
      qty = n + (unit && !/^st(ycken)?$/.test(unit) ? ' ' + unit : '');
      text = m[1];
    }
  }
  if (qty === '1') qty = '';
  text = text.trim();
  if (!text) return null;
  return { name: capitalize(text), qty, cat: categorize(text) };
}

// Dela upp "mjölk, ägg och 2 äpplen" i flera varor
export function splitItems(text) {
  return String(text || '')
    .split(/\s*(?:,|;|\n|\+|&|\boch\b|\bsamt\b|\bplus\b)\s*/i)
    .map(s => s.trim())
    .filter(s => s && !/^(lägg till|lägg|till|på inköpslistan|inköpslistan|handla|köp)$/i.test(s))
    .map(s => s.replace(/^(lägg till|köp|handla)\s+/i, '').replace(/\s+(på|till) (inköps)?listan$/i, ''));
}

export function normName(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// --- koppling vara <-> erbjudande ---
export function stem(s) {
  return normName(s).replace(/[^a-zåäöéü0-9 ]/g, ' ').trim().replace(/(arna|erna|orna|ar|er|or|na|en)$/, '');
}

// Matchar en vara (t.ex. "Kycklingfilé" eller "2 äpplen") mot ett erbjudande.
export function matchOffer(itemName, offer) {
  const k = stem(itemName);
  if (!k || k.length < 3) return false;
  if (offer.item && stem(offer.item) === k) return true;
  const words = normName(`${offer.item || ''} ${offer.name || ''}`).split(/[^a-zåäöéü]+/).filter(Boolean);
  const kw = k.split(' ');
  if (kw.length > 1) return normName(`${offer.item || ''} ${offer.name || ''}`).includes(normName(itemName));
  const badPrefix = /^(kokos|havre|soja|mandel|choklad|ris|kärn|fil|lätt|mellan)$/;
  return words.some(w => w === k || (w.startsWith(k) && w.length - k.length <= 3) ||
    (k.length >= 4 && w.endsWith(k) && w.length - k.length >= 4 && !badPrefix.test(w.slice(0, w.length - k.length))));
}
