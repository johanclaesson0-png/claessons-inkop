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

// Bygg uppslagslista: [keyword, catId]
const KW = [];
for (const [cat, words] of Object.entries(KEYWORDS)) {
  for (const w of words.split(/\s+/)) {
    const k = w.replace(/\?/g, '').trim().toLowerCase();
    if (k) KW.push([k, cat]);
  }
}

export function categorize(name) {
  const text = String(name || '').toLowerCase().trim();
  if (!text) return 'ovrigt';
  const base = text.split(/[\s\-\/,?!.]+/).filter(Boolean);
  // enkel pluralhantering: gurkor -> gurka, morötter -> morot
  const tokens = [...base, ...base.filter(t => /or$/.test(t)).map(t => t.replace(/or$/, 'a'))];
  let best = null, bestScore = 0;
  for (const [k, cat] of KW) {
    let score = 0;
    if (k.includes(' ')) {
      if (text.includes(k)) score = k.length + 2;
    } else {
      for (const t of tokens) {
        let s = 0;
        if (t === k) s = k.length + 3;
        else if (k.length <= 3) {
          if (t.endsWith(k) || t.startsWith(k)) s = k.length;
        } else if (t.includes(k)) {
          s = k.length + (t.endsWith(k) || t.endsWith(k + 'r') || t.endsWith(k + 'n') || t.endsWith(k + 'ar') || t.endsWith(k + 'er') ? 1 : 0);
        }
        if (s > score) score = s;
      }
    }
    if (score > bestScore) { bestScore = score; best = cat; }
  }
  return best || 'ovrigt';
}

const NUMWORDS = {
  en: 1, ett: 1, två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, åtta: 8, nio: 9, tio: 10,
  elva: 11, tolv: 12, 'ett par': 2, några: null,
};
const UNITS = 'st|stycken|kg|kilo|g|gram|hg|l|liter|dl|cl|ml|paket|pkt|förp|förpackning(?:ar)?|burk(?:ar)?|flask(?:a|or)|pås(?:e|ar)|ask(?:ar)?|klas(?:e|ar)|knippe(?:n)?|bit(?:ar)?|rull(?:e|ar)|tub(?:er)?|back(?:ar)?|limp(?:a|or)|frp';
const NUM = `(\\d+(?:[.,]\\d+)?|${Object.keys(NUMWORDS).filter(k => NUMWORDS[k]).join('|')})`;
const RE_PRE = new RegExp(`^${NUM}\\s*(?:(${UNITS})\\.?\\s+)?(?:x\\s+)?(.+)$`, 'i');
const RE_POST = new RegExp(`^(.+?)\\s+(?:x\\s*)?${NUM}\\s*(${UNITS})?\\.?$`, 'i');
const RE_POSTX = /^(.+?)\s+x\s*(\d+)$/i;

function numVal(n) {
  const low = n.toLowerCase();
  if (low in NUMWORDS) return String(NUMWORDS[low]);
  return n.replace('.', ',');
}

export function capitalize(s) {
  s = String(s || '').trim();
  return s ? s[0].toLocaleUpperCase('sv') + s.slice(1) : s;
}

// "2 äpplen" -> { name: 'Äpplen', qty: '2' }, "1 kg potatis" -> qty '1 kg'
export function parseItem(raw) {
  let text = String(raw || '').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '');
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
