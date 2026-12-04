/* Extract the live site's VIDEO_LIBRARY + SHOW_GROUPS + SHOP into the app's data file.
   Source of truth: ~/workspace/deploy_stage_netflix_nov13/index.html (the Dec 3 Netflix-arrangement build).
   Run: node scripts/build-data.js  ->  writes www/data.js                                        */
const fs = require('fs');
const path = require('path');

const SITE = path.join(process.env.HOME, 'workspace/deploy_stage_netflix_nov13/index.html');
const html = fs.readFileSync(SITE, 'utf8');
const BASE = 'https://vertangetv.com/';

function extractArray(name) {
  const i = html.indexOf('var ' + name);
  const start = html.indexOf('[', i);
  let depth = 0, inStr = false, q = '', esc = false;
  for (let j = start; j < html.length; j++) {
    const c = html[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === q) inStr = false; continue; }
    if (c === '"' || c === "'") { inStr = true; q = c; continue; }
    if (c === '[') depth++;
    if (c === ']') { depth--; if (depth === 0) return html.slice(start, j + 1); }
  }
  throw new Error('array not found: ' + name);
}
function extractObjAfter(marker) {
  const i = html.indexOf(marker);
  const start = html.indexOf('{', i);
  let depth = 0, inStr = false, q = '', esc = false;
  for (let j = start; j < html.length; j++) {
    const c = html[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === q) inStr = false; continue; }
    if (c === '"' || c === "'") { inStr = true; q = c; continue; }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (depth === 0) return html.slice(start, j + 1); }
  }
  throw new Error('object not found: ' + marker);
}

const LIB = eval(extractArray('VIDEO_LIBRARY'));
const SHOW_OF = eval('(' + extractObjAfter('var SHOW_OF=') + ')');
// SHOW_GROUPS lives inside the page's render script
const sgStart = html.indexOf('var SHOW_GROUPS=');
const SHOW_GROUPS = eval(extractArray.call ? html.slice(html.indexOf('[', sgStart), (() => { const s = html.indexOf('[', sgStart); let d = 0, inS = false, q = '', e = false; for (let j = s; j < html.length; j++) { const c = html[j]; if (inS) { if (e) e = false; else if (c === '\\') e = true; else if (c === q) inS = false; continue; } if (c === '"' || c === "'") { inS = true; q = c; continue; } if (c === '[') d++; if (c === ']') { d--; if (d === 0) return j + 1; } } })()) : null);

function abs(u) {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return BASE + u.replace(/^\//, '');
}
function ytId(url) {
  if (!url) return '';
  const pats = [/[?&]v=([\w-]{11})/, /youtu\.be\/([\w-]{11})/, /youtube\.com\/shorts\/([\w-]{11})/, /youtube\.com\/embed\/([\w-]{11})/];
  for (const p of pats) { const m = url.match(p); if (m) return m[1]; }
  return '';
}

const videos = LIB.map(v => {
  const id = ytId(v.url);
  let kind, play = '';
  if (id) { kind = 'youtube'; play = id; }
  else if (/\.mp4$/i.test(v.url || '')) { kind = 'mp4'; play = abs(v.url); }
  else if (/\.html$/i.test(v.url || '')) { kind = 'collection'; play = v.url; }
  else if (/tiktok\.com/i.test(v.url || '')) {
    const m = (v.url || '').match(/video\/(\d+)/);
    kind = 'social'; play = m ? 'https://www.tiktok.com/embed/v2/' + m[1] : '';
  } else if (/instagram\.com/i.test(v.url || '')) {
    const m = (v.url || '').match(/instagram\.com\/(reel|p)\/([\w-]+)/);
    kind = 'social'; play = m ? 'https://www.instagram.com/' + m[1] + '/' + m[2] + '/embed' : '';
  } else { kind = 'social'; play = ''; }
  return {
    id: v.id, title: v.title || '', duration: v.duration || '', status: v.status || '',
    description: v.description || '', thumb: abs(v.thumb || ''), show: SHOW_OF[v.id] || 'docs',
    kind, play, source: v.url || ''
  };
});

/* ---------- SHOP ---------- */
const sStart = html.indexOf('<section class="shop"');
const shopHtml = html.slice(sStart, html.indexOf('</section>', sStart));
function deent(s) {
  return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
// country panels in order, with heading + blurb
const countries = [];
const panelRe = /<div class="shop-country" id="shop-([\w-]+)"><h3>([^<]+)<\/h3><p>([^<]+)<\/p>/g;
let pm;
while ((pm = panelRe.exec(shopHtml))) countries.push({ key: pm[1], name: deent(pm[2]), blurb: deent(pm[3]), products: [] });
// Nigeria is the site's default first panel and carries no shop-country heading block — seed it.
if (!countries.some(c => c.key === 'nigeria')) {
  countries.unshift({ key: 'nigeria', name: 'Nigeria', blurb: 'The home edition — the Nigerian coat of arms, embroidered. Register your interest and we confirm with you personally before any payment is taken.', products: [] });
}
const byKey = {}; countries.forEach(c => byKey[c.key] = c);
// products: slice the section between panel markers; group front/back views of one design into one product
const markers = [...shopHtml.matchAll(/id="panel-([\w-]+)"/g)].map(m => ({ key: m[1], at: m.index }));
function grabProducts(chunk) {
  const re = /data-name="([^"]*)"\s+data-price="([^"]*)"\s+data-desc="([^"]*)"\s+data-img="([^"]*)"/g;
  let m; const byName = new Map();
  while ((m = re.exec(chunk))) {
    const name = deent(m[1]);
    if (!byName.has(name)) byName.set(name, { name, price: deent(m[2]), desc: deent(m[3]), imgs: [] });
    const img = abs(m[4]);
    if (!byName.get(name).imgs.includes(img)) byName.get(name).imgs.push(img);
  }
  return [...byName.values()];
}
markers.forEach((mk, i) => {
  if (!byKey[mk.key]) return;
  const end = i + 1 < markers.length ? markers[i + 1].at : shopHtml.length;
  byKey[mk.key].products = grabProducts(shopHtml.slice(mk.at, end));
});
const shopIntro = 'THE NATIONALS are here — coat of arms editions for the UAE, Iran, India, Saudi Arabia, Qatar, Kuwait and Bahrain, alongside Nigeria, the United Kingdom and France — made to order, shipped worldwide. Show your interest first: no payment now. Register and we confirm with you personally before any payment is taken. YOUR COUNTRY, YOUR CREST: every design can be customized with your own country\u2019s coat of arms.';
const shopNote = 'Register your interest; minimum order 25 units per item, shipping calculated separately. WhatsApp +1 (860) 266-0476.';

const hero = videos.find(v => v.id === 'rich-man-and-lazarus') || videos[0];

const data = {
  generated: '2026-12-03',
  network: 'VERTANGE AI DIGITAL TV USA',
  heroId: hero.id,
  groups: SHOW_GROUPS.map(g => ({ key: g.key, title: g.title, blurb: g.blurb || '', cover: abs(g.cover || '') })),
  videos,
  shop: { intro: shopIntro, note: shopNote, whatsapp: '18602660476', countries: countries.filter(c => c.products.length) },
  schedule: [
    { day: 'MON', shows: 'KOKO Weekend Review + Football Book' },
    { day: 'TUE', shows: 'KOKO UCL Preview · Bible Stories build' },
    { day: 'WED', shows: 'THE BIBLE STORIES premiere · KOKO UCL Reaction' },
    { day: 'THU', shows: 'Studio day — Top 10 + premieres build' },
    { day: 'FRI', shows: 'TOP TEN DAY (NG · USA · UAE) · Magazine drop' },
    { day: 'SAT', shows: 'KIKI (morning) · OMI TITUN (midnight)' },
    { day: 'SUN', shows: 'KOKO Matchday preview / reaction' }
  ]
};

const kinds = {}; videos.forEach(v => kinds[v.kind] = (kinds[v.kind] || 0) + 1);
const prodCount = data.shop.countries.reduce((n, c) => n + c.products.length, 0);
console.log('videos:', videos.length, kinds);
console.log('groups:', data.groups.length);
console.log('shop countries:', data.shop.countries.map(c => c.key + ':' + c.products.length).join(' '), 'total products:', prodCount);
videos.filter(v => v.kind === 'social' && !v.play).forEach(v => console.log('social-no-embed:', v.id, v.source));
videos.filter(v => v.kind === 'collection').forEach(v => console.log('collection:', v.id, v.source));

const out = '// VERTANGE TV app data — baked from vertangetv.com VIDEO_LIBRARY + SHOP on ' + data.generated + '. Regenerate with scripts/build-data.js\nwindow.VTV_DATA = ' + JSON.stringify(data) + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'www', 'data.js'), out);
console.log('www/data.js written:', out.length, 'bytes');
