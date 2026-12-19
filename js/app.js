// Marzenia — listy życzeń bez serwera.
// Listy właściciela są zapisane w przeglądarce; bliskim wysyła się link,
// w którym zapisana jest cała lista (skompresowana, po znaku #).
(function () {
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');

// ---------- small DOM helper (text always goes in as text, never as HTML) ----------

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Put nodes on the page; nested arrays are flattened, null/false skipped.
function mount(...nodes) {
  app.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false));
}

// ---------- memory of this device ----------

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem('marzenia.' + key)) ?? fallback; } catch { return fallback; }
  },
  set(key, v) { localStorage.setItem('marzenia.' + key, JSON.stringify(v)); },
};

// ---------- language ----------

const I18N = window.MarzeniaI18N;
const iso = I18N.iso;
let T = I18N.STRINGS.pl;

// The first device language the app has, e.g. 'nl' for nl-BE; Polish if none.
function deviceLang() {
  const wanted = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
  for (const tag of wanted) {
    const code = String(tag).toLowerCase().split('-')[0];
    if (I18N.STRINGS[code]) return code;
  }
  return I18N.DEFAULT;
}
const lang = () => { const p = store.get('lang', 'auto'); return I18N.STRINGS[p] ? p : deviceLang(); };

// t('key', ...args): the text in the current language (English fills any gap).
function t(key, ...args) {
  const v = T[key];
  return typeof v === 'function' ? v(...args) : v;
}

function applyLang() {
  const code = lang();
  T = { ...I18N.STRINGS.en, ...I18N.STRINGS[code] };
  document.documentElement.lang = code;
  document.documentElement.dir = T.dir || 'ltr';
  $('#install-label').textContent = t('install');
  $('#lang-label').textContent = T.short;
  $('#lang-btn').title = t('language');
  $('#lang-btn').setAttribute('aria-label', t('language'));
}

// ---------- occasions ----------
// A list is for one or more occasions; the app takes on the look of the nearest one.
// m/d: the day; grace: days after it that still count; lead: days before it from which
// the home page dresses up for it (outside those weeks it wears the birthday look);
// fest: days from the day on with a greeting and confetti, snow or petals (party.js).
const OCC = {
  mikolaj: { m: 12, d: 6, grace: 1, fest: 0, lead: 35, emoji: '🎅', color: '#0f2142', orn: '❄ ✦ ❄' },
  xmas: { m: 12, d: 24, grace: 2, fest: 2, lead: 40, emoji: '🎄', color: '#0d3a2a', orn: '✦ ❦ ✦' },
  nowruz: { m: 3, d: 20, grace: 13, fest: 3, lead: 45, emoji: '🌱', color: '#0a4a4c', orn: '✿ ❦ ✿' },
  bday: { grace: 1, fest: 0, emoji: '🎂', color: '#321a52', orn: '✦ ❀ ✦' },
};
const OCC_CODES = Object.keys(OCC);
const BD_RE = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/; // a birthday: MM-DD

// Occasions named in a list's title, in any spelling people use ("Narouz Wishlist",
// "Urodziny Ani", "Sinterklaas 2026").
const OCC_WORDS = {
  mikolaj: /miko[łl]aj|sinterklaas|nicholas|nikolaus|nicol[aá]s|نیکلاس/iu,
  nowruz: /\bn[aoe][wuv]?r[aoeu]{1,3}z|نوروز/iu,
  bday: /urodzin|birthday|verjaardag|jarig|cumplea|تولد/iu,
};
const occInTitle = (title) => OCC_CODES.filter((c) => OCC_WORDS[c] && OCC_WORDS[c].test(title || ''));
// Lists made before there were occasions (and links from older versions) carry none:
// take them from the title, otherwise Christmas, which those lists were for.
function occFromTitle(title) {
  const found = occInTitle(title);
  return found.length ? found : ['xmas'];
}
const occOf = (L) => (L.occ && L.occ.length ? L.occ : occFromTitle(L.title));
const occName = (code) => t('occ_' + code);

// The next time an occasion comes: { day, days } — days away, 0 while it lasts.
// null for a birthday without a date.
function nextDay(code, bd) {
  let { m, d } = OCC[code];
  if (code === 'bday') {
    if (!BD_RE.test(bd || '')) return null;
    [m, d] = bd.split('-').map(Number);
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let y = today.getFullYear() - 1; ; y++) {
    const day = new Date(y, m - 1, d);
    if (new Date(y, m - 1, d + OCC[code].grace) >= today) {
      const days = Math.round((day - today) / 864e5);
      return { day, days: Math.max(0, days), since: Math.max(0, -days) };
    }
  }
}
// Is it the day itself (or one of the first days of a holiday)?
function isTheDay(code, bd) {
  const n = nextDay(code, bd);
  return !!n && n.days === 0 && n.since <= OCC[code].fest;
}

// The look of a list: its nearest occasion (a birthday without a date comes last).
function lookOf(occ, bd) {
  let best = occ[0], min = Infinity;
  for (const c of occ) {
    const n = nextDay(c, bd);
    const days = n ? n.days : 999;
    if (days < min) { min = days; best = c; }
  }
  return OCC[best] ? best : 'xmas';
}
const listLook = (L) => lookOf(occOf(L), L.bd);

// The look of the home page: a birthday on one of my lists today, a holiday
// coming soon, otherwise birthdays.
function seasonLook() {
  if (Object.values(myLists()).some((l) => occOf(l).includes('bday') && isTheDay('bday', l.bd))) return 'bday';
  let best = 'bday', min = Infinity;
  for (const c of OCC_CODES) {
    if (!OCC[c].lead) continue;
    const { days } = nextDay(c);
    if (days <= OCC[c].lead && days < min) { min = days; best = c; }
  }
  return best;
}

// Colours (css: html[data-occ]) and the picture behind the sheet (motifs.js).
let look = null;
function setLook(code) {
  if (look === code) return;
  look = code;
  document.documentElement.dataset.occ = code;
  $('meta[name="theme-color"]').setAttribute('content', OCC[code].color);
  $('#motif').innerHTML = window.MarzeniaMotifs.svg(code);
}

// On the day: a greeting at the top of the sheet, and confetti (snow, petals) once per
// opened page; clicking the greeting brings more.
let partyKey = '';
function festive(code, bd, name) {
  if (!isTheDay(code, bd)) return null;
  const key = `${state.view}/${state.id}/${code}`;
  if (key !== partyKey) {
    partyKey = key;
    setTimeout(() => window.MarzeniaParty.start(code), 350);
  }
  return h('button', { type: 'button', class: 'festive', title: t('greetAgain'), onclick: () => window.MarzeniaParty.start(code) },
    t('greet_' + code, name || ''));
}

function dateFormat(opts) {
  try { return new Intl.DateTimeFormat(lang() + '-u-ca-gregory', opts); } catch { return new Intl.DateTimeFormat('en', opts); }
}
function dayMonth(bd) {
  const [m, d] = bd.split('-').map(Number);
  return dateFormat({ day: 'numeric', month: 'long' }).format(new Date(2000, m - 1, d));
}
// "Birthday, 14 May · Christmas"
function occLine(L) {
  return occOf(L).map((c) => (c === 'bday' && L.bd ? occName(c) + t('listSep') + dayMonth(L.bd) : occName(c))).join(' · ');
}
// On the home page: "Christmas 2026"; "Nowruz 1406" in Persian.
function seasonTitle(code) {
  if (code === 'bday') return t('wishLists');
  let y = nextDay(code).day.getFullYear();
  if (code === 'nowruz' && lang() === 'fa') y -= 621; // the Persian year Nowruz begins
  return t('season', occName(code), y);
}

const OCC_ICONS = {
  mikolaj: '<path d="M5.5 16.5h11a2 2 0 0 1 0 4h-11a2 2 0 0 1 0-4z"/><path d="M6 16.5C7 11 10 6.5 15 5.5c2.2-.4 3.6 1.2 4 3.2M16 16.5c0-3 .4-5.4 1.6-7.4"/><circle cx="19.2" cy="10.4" r="1.7"/>',
  xmas: '<path d="M12 3l4.5 5.5H14l4 5h-2.8l4.3 5h-15l4.3-5H6l4-5H7.5z"/><path d="M12 18.5v3"/>',
  nowruz: '<path d="M4 13.5h16c-.6 4-3.8 6.5-8 6.5s-7.4-2.5-8-6.5z"/><path d="M12 13.5V4.5M12 13.5c0-3-1.5-5.5-4-7M12 13.5c0-3 1.5-5.5 4-7M8.5 13.5c-.3-2-1.3-3.4-3-4.3M15.5 13.5c.3-2 1.3-3.4 3-4.3"/>',
  bday: '<path d="M4.5 20.5h15v-7a1.5 1.5 0 0 0-1.5-1.5H6a1.5 1.5 0 0 0-1.5 1.5z"/><path d="M4.5 15.5c1.25 1.2 2.5 1.2 3.75 0s2.5-1.2 3.75 0 2.5 1.2 3.75 0 2.5-1.2 3.75 0M8 12V9M12 12V9M16 12V9"/><path d="M8 6.8c-.8-.6-.8-1.6 0-2.8.8 1.2.8 2.2 0 2.8zM12 6.8c-.8-.6-.8-1.6 0-2.8.8 1.2.8 2.2 0 2.8zM16 6.8c-.8-.6-.8-1.6 0-2.8.8 1.2.8 2.2 0 2.8z"/>',
};
function occIcon(code) {
  const el = h('span', { class: 'occ-icon', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${OCC_ICONS[code]}</svg>`;
  return el;
}

// Chips for the occasions (at least one) and, for a birthday, its day and month.
// onChange(occ, bd) after every change; bd is '' until both day and month are chosen.
function occPicker(occ, bd, onChange) {
  let sel = [...occ];
  let [mm, dd] = BD_RE.test(bd || '') ? bd.split('-').map(Number) : [0, 0];
  const emit = () => onChange([...sel], mm && dd ? `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}` : '');
  const dayNum = dateFormat({ day: 'numeric' });
  const monthName = dateFormat({ month: 'long' });
  const day = h('select', { class: 'occ-select', name: 'bd-day', 'aria-label': t('day'), onchange: pickDate },
    h('option', { value: '0' }, t('day')),
    Array.from({ length: 31 }, (_, i) => h('option', { value: String(i + 1), selected: dd === i + 1 }, dayNum.format(new Date(2000, 0, i + 1)))));
  const month = h('select', { class: 'occ-select', name: 'bd-month', 'aria-label': t('month'), onchange: pickDate },
    h('option', { value: '0' }, t('month')),
    Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1), selected: mm === i + 1 }, monthName.format(new Date(2000, i, 1)))));
  function pickDate() {
    mm = +month.value;
    dd = +day.value;
    const last = mm ? new Date(2000, mm, 0).getDate() : 31;
    if (dd > last) { dd = last; day.value = String(dd); }
    emit();
  }
  const date = h('div', { class: 'occ-date', hidden: !sel.includes('bday') }, h('span', null, t('bdDate')), day, month);
  const chips = OCC_CODES.map((code) => h('label', { class: 'occ-chip' },
    h('input', {
      type: 'checkbox', value: code, checked: sel.includes(code),
      onchange: (e) => {
        if (!e.target.checked && sel.length === 1) { e.target.checked = true; toast(t('needOcc')); return; }
        sel = OCC_CODES.filter((c) => (c === code ? e.target.checked : sel.includes(c)));
        date.hidden = !sel.includes('bday');
        emit();
      },
    }),
    occIcon(code), h('span', null, occName(code))));
  return h('div', { class: 'occ-picker', role: 'group', 'aria-label': t('occQuestion') }, h('div', { class: 'occ-chips' }, chips), date);
}

function rid(bytes) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return b64u.enc(a);
}

function guestId() {
  let g = store.get('guest', null);
  if (!g) { g = rid(6); store.set('guest', g); }
  return g;
}

// My own lists: id -> { id, title, owner, lg, occ, bd, items:[{id,title,url,note}], createdAt, updatedAt, sharedAt, key, publishedU }
// (lg: the language the list is written in — the app's language when it was made;
// occ: its occasions, e.g. ['bday', 'xmas']; bd: the birthday, 'MM-DD' or '';
// key: the list's own secret key, which signs the versions published for guests, see sync.js;
// publishedU: the newest version the relays are known to have)
const myLists = () => store.get('lists', {});
function saveMine(list) {
  const all = myLists();
  all[list.id] = list;
  store.set('lists', all);
}
function deleteMine(id) {
  const all = myLists();
  delete all[id];
  store.set('lists', all);
}

// Lists from others: id -> { list:{id,title,owner,items,u,lg,p,occ,bd}, marks:{ itemId: {s:'r'|'b', name, g, mine} }, openedAt }
const received = () => store.get('received', {});
function saveReceived(entry) {
  const all = received();
  all[entry.list.id] = entry;
  store.set('received', all);
}
function deleteReceived(id) {
  const all = received();
  delete all[id];
  store.set('received', all);
}

// ---------- the list inside a link ----------

const b64u = {
  enc(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    const b = str.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  },
};

const MAX_JSON = 512 * 1024;

async function squeeze(bytes, stream) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_JSON) { reader.cancel(); throw new Error('za duże'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// '1' + base64url(deflate(json))  — or '0' + base64url(json) where compression is unavailable
async function encode(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') {
    try { return '1' + b64u.enc(await squeeze(raw, new CompressionStream('deflate-raw'))); } catch { /* fall back */ }
  }
  return '0' + b64u.enc(raw);
}

async function decode(str) {
  let bytes = b64u.dec(str.slice(1));
  if (str[0] === '1') bytes = await squeeze(bytes, new DecompressionStream('deflate-raw'));
  else if (str[0] !== '0') throw new Error('nieznany format');
  if (bytes.length > MAX_JSON) throw new Error('za duże');
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Links come from other people: check and trim everything.
function str(v, max) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}
function text(v, max) {
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '';
}
function cleanUrl(v) {
  const s = str(v, 2000);
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
const ID_RE = /^[A-Za-z0-9_-]{4,16}$/;
const HEX64 = /^[0-9a-f]{64}$/;

function toPayload(list, extra) {
  return {
    v: 1, id: list.id, t: list.title, o: list.owner, u: list.updatedAt,
    w: list.items.map((i) => [i.id, i.title, i.url || '', i.note || '']),
    oc: occOf(list),
    ...(list.bd ? { bd: list.bd } : {}),
    ...(list.lg ? { lg: list.lg } : {}),
    ...(list.p ? { p: list.p } : {}), // the list's public key: only versions signed with it count
    ...extra,
  };
}

function fromPayload(p) {
  if (!p || p.v !== 1 || !ID_RE.test(p.id) || !Array.isArray(p.w)) throw new Error('niepoprawna lista');
  const seen = new Set();
  const items = [];
  for (const w of p.w.slice(0, 300)) {
    if (!Array.isArray(w) || !ID_RE.test(w[0]) || seen.has(w[0])) continue;
    const title = str(w[1], 200);
    if (!title) continue;
    seen.add(w[0]);
    items.push({ id: w[0], title, url: cleanUrl(w[2]) || '', note: text(w[3], 1000) });
  }
  return {
    id: p.id,
    title: str(p.t, 120) || t('wishList'),
    owner: str(p.o, 60),
    u: Number.isFinite(p.u) ? p.u : 0,
    lg: typeof p.lg === 'string' && /^[a-z]{2,3}$/.test(p.lg) ? p.lg : '', // language it is written in
    p: HEX64.test(p.p) ? p.p : '',
    occ: Array.isArray(p.oc) && OCC_CODES.some((c) => p.oc.includes(c)) ? OCC_CODES.filter((c) => p.oc.includes(c)) : occFromTitle(str(p.t, 120)),
    bd: BD_RE.test(p.bd) ? p.bd : '',
    items,
  };
}

const baseUrl = () => location.href.split('#')[0];

const listPub = (list) => (list.key ? SYNC.pubOf(list.key) : '');
async function shareLink(list) {
  return `${baseUrl()}#l=${await encode(toPayload({ ...list, lg: list.lg || lang(), p: listPub(list) }))}`;
}
// For the owner's other devices: carries the list's secret key too.
async function transferLink(list) {
  return `${baseUrl()}#e=${await encode(toPayload({ ...list, p: listPub(list) }, list.key ? { s: list.key } : {}))}`;
}
// A guest's link: the list plus every reservation this guest knows about
// (with shared reservations, just the list: everyone reads them from the relays).
async function forwardLink(entry) {
  if (shared(entry)) return `${baseUrl()}#l=${await encode(toPayload({ ...entry.list, updatedAt: entry.list.u }))}`;
  const ids = new Set(entry.list.items.map((i) => i.id));
  const me = guestId();
  const r = Object.entries(entry.marks)
    .filter(([id]) => ids.has(id))
    .map(([id, m]) => [id, m.s, m.mine ? store.get('name', '') : m.name, m.mine ? me : m.g]);
  const list = { ...entry.list, updatedAt: entry.list.u };
  return `${baseUrl()}#l=${await encode(toPayload(list, r.length ? { r } : {}))}`;
}

// ---------- UI bits ----------

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function modal(build) {
  return new Promise((resolve) => {
    const dlg = $('#modal');
    let result = null;
    const done = (v) => { result = v; dlg.close(); };
    dlg.onclose = () => resolve(result);
    dlg.replaceChildren(build(done));
    dlg.showModal();
    const first = dlg.querySelector('input, button.btn-primary');
    if (first) first.focus();
  });
}

function confirmModal(title, body, ok, cancel = t('cancel')) {
  return modal((done) => h('form', { onsubmit: (e) => { e.preventDefault(); done(true); } },
    h('h2', null, title),
    h('p', null, body),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => done(false) }, cancel),
      h('button', { type: 'submit', class: 'btn btn-primary' }, ok))));
}

function askName(sharedList) {
  return modal((done) => {
    const input = h('input', { class: 'text-input', name: 'name', maxlength: '60', placeholder: t('askNamePlaceholder'), autocomplete: 'given-name', dir: 'auto' });
    return h('form', { onsubmit: (e) => { e.preventDefault(); done(input.value.trim()); } },
      h('h2', null, t('askNameTitle')),
      h('p', null, t(sharedList ? 'askNameTextShared' : 'askNameText')),
      input,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => done(null) }, t('cancel')),
        h('button', { type: 'submit', class: 'btn btn-primary' }, t('next'))));
  });
}

async function copy(value, input) {
  try {
    await navigator.clipboard.writeText(value);
    toast(t('copied'));
    return true;
  } catch {
    if (input) { input.focus(); input.select(); }
    toast(t('selectedCopy'));
    return false;
  }
}

// A box with a link that is built asynchronously (compression), plus copy/share buttons.
function linkBox(makeLink, { shareTitle, onShared } = {}) {
  const input = h('input', { class: 'text-input', value: t('preparingLink'), readonly: true, dir: 'ltr', onfocus: (e) => e.target.select() });
  let link = null;
  const ready = makeLink().then((l) => { link = l; input.value = l; return l; });
  const copyBtn = h('button', {
    type: 'button', class: 'btn btn-gold',
    onclick: async () => { await ready; if (await copy(link, input)) onShared && onShared(); },
  }, t('copy'));
  const shareBtn = navigator.share ? h('button', {
    type: 'button', class: 'btn btn-primary',
    onclick: async () => {
      await ready;
      try {
        await navigator.share({ title: shareTitle, text: `${shareTitle} ${OCC[look || 'xmas'].emoji}`, url: link });
        onShared && onShared();
      } catch { /* cancelled */ }
    },
  }, t('share')) : null;
  return [
    h('div', { class: 'copy-row' }, input, copyBtn),
    shareBtn ? h('div', { class: 'row', style: 'margin-top:10px' }, shareBtn) : null,
  ];
}

const ornament = () => h('div', { class: 'ornament', 'aria-hidden': 'true' }, OCC[look || 'xmas'].orn);

function domain(u) {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; }
}

const URL_RE = /(https?:\/\/[^\s]+|\bwww\.[^\s]+)/i;

function titleFromUrl(u) {
  try {
    const url = new URL(/^https?:/i.test(u) ? u : 'https://' + u);
    const segs = url.pathname.split('/').filter(Boolean);
    for (let i = segs.length - 1; i >= 0; i--) {
      let s = segs[i];
      try { s = decodeURIComponent(s); } catch { /* keep raw */ }
      s = s.replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+,]+/g, ' ').replace(/\s+/g, ' ').trim();
      const letters = (s.match(/\p{L}/gu) || []).length;
      if (letters >= 4 && s.includes(' ')) return s[0].toUpperCase() + s.slice(1);
    }
    return domain(url.href);
  } catch {
    return u;
  }
}

function autosize(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

const fileWarning = () => location.protocol === 'file:'
  ? h('p', { class: 'banner' }, t('fileWarning'))
  : null;

// ---------- routing (everything after #) ----------

const state = { view: null, id: null, editing: null, preview: false, focusNew: false };

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function route() {
  partyKey = '';
  SYNC.stop();
  SYNC.unfollowList();
  const hash = location.hash;
  let m;
  if ((m = hash.match(/^#([le])=(.+)$/))) return importLink(m[1], m[2]);
  if ((m = hash.match(/^#\/edytuj\/([A-Za-z0-9_-]+)$/))) return showMine(m[1]);
  if ((m = hash.match(/^#\/lista\/([A-Za-z0-9_-]+)$/))) return showReceived(m[1]);
  showHome();
}
addEventListener('hashchange', route);

async function importLink(kind, data) {
  mount(h('p', { class: 'loading' }, t('opening')));
  let payload, list;
  try {
    payload = await decode(decodeURIComponent(data));
    list = fromPayload(payload);
  } catch {
    return showProblem(t('brokenTitle'), t('brokenText'));
  }
  const mine = myLists()[list.id];

  if (kind === 'e') {
    // Moving my own list to this device.
    if (mine && mine.updatedAt > list.u &&
        !(await confirmModal(t('newerTitle'), t('newerText'), t('replace'), t('keepMine')))) {
      return location.replace('#/edytuj/' + list.id);
    }
    saveMine({
      id: list.id, title: list.title, owner: list.owner, lg: list.lg || mine?.lg || '', occ: list.occ, bd: list.bd,
      items: list.items, createdAt: mine?.createdAt || Date.now(), updatedAt: list.u || Date.now(), sharedAt: mine?.sharedAt || 0,
      key: HEX64.test(payload.s) ? payload.s : mine?.key || '',
    });
    toast(t('movedHere'));
    return location.replace('#/edytuj/' + list.id);
  }

  if (mine) {
    // My own list came back to me — open it for editing and ignore any reservations (no spoilers).
    toast(t('yourList'));
    return location.replace('#/edytuj/' + list.id);
  }

  const entry = received()[list.id] || { list: null, marks: {}, openedAt: 0 };
  const had = entry.list;
  if (!had || list.u >= had.u) entry.list = { ...list, p: list.p || had?.p || '', lg: list.lg || had?.lg || '' };
  else if (list.p && !had.p) had.p = list.p;
  const me = guestId();
  const known = new Set(entry.list.items.map((i) => i.id));
  for (const r of Array.isArray(payload.r) && !shared(entry) ? payload.r.slice(0, 300) : []) {
    if (!Array.isArray(r) || !known.has(r[0])) continue;
    const g = str(r[3], 16);
    if (g === me || entry.marks[r[0]]?.mine) continue; // my own reservations: this device knows best
    entry.marks[r[0]] = { s: r[1] === 'b' ? 'b' : 'r', name: str(r[2], 60), g, mine: false };
  }
  entry.openedAt = Date.now();
  saveReceived(entry);
  location.replace('#/lista/' + list.id);
}

function showProblem(title, body) {
  state.view = null;
  setLook(seasonLook());
  mount(
    h('p', { class: 'eyebrow' }, t('oops')),
    h('h1', { class: 'title' }, title),
    h('p', { class: 'byline' }, body),
    ornament(),
    h('a', { class: 'btn btn-primary', href: '#/' }, t('home')));
}

// ---------- home ----------

function showHome() {
  state.view = 'home';
  state.id = null;
  document.title = t('docTitle');
  const season = seasonLook();
  setLook(season);
  const mine = Object.values(myLists()).sort((a, b) => b.updatedAt - a.updatedAt);
  const others = Object.values(received()).sort((a, b) => b.openedAt - a.openedAt);

  const name = h('input', { class: 'text-input', name: 'owner', maxlength: '60', value: store.get('name', ''), placeholder: t('namePlaceholder'), autocomplete: 'given-name', dir: 'auto' });
  // The occasions follow the title ("Urodziny Ani" → birthday) until they are picked by hand.
  let occ = [season], bd = '', picked = false;
  const picker = h('div', null);
  const showPicker = () => picker.replaceChildren(occPicker(occ, bd, (o, b) => {
    picked = true;
    occ = o;
    bd = b;
    setLook(lookOf(occ, bd));
  }));
  showPicker();
  const title = h('input', {
    class: 'text-input', name: 'title', maxlength: '120', placeholder: t('defaultTitle'), dir: 'auto',
    oninput: (e) => {
      if (picked) return;
      const found = occInTitle(e.target.value);
      const next = found.length ? found : [season];
      if (next.join() === occ.join()) return;
      occ = next;
      showPicker();
      setLook(lookOf(occ, bd));
    },
  });

  function create(e) {
    e.preventDefault();
    const owner = name.value.trim();
    if (owner) store.set('name', owner);
    const now = Date.now();
    const list = { id: rid(6), title: title.value.trim() || t('defaultTitle'), owner, lg: lang(), occ, bd, items: [], createdAt: now, updatedAt: now, sharedAt: 0 };
    saveMine(list);
    state.focusNew = true;
    go('#/edytuj/' + list.id);
  }

  const pasted = h('input', { class: 'text-input', inputmode: 'url', autocomplete: 'off', placeholder: t('pastePlaceholder'), 'aria-label': t('linkAria'), dir: 'auto' });
  function open(e) {
    e.preventDefault();
    const m = pasted.value.trim().match(/#([le])=([A-Za-z0-9_%-]+)/);
    if (!m) { toast(t('notALink')); return; }
    location.hash = `${m[1]}=${m[2]}`;
  }

  mount(
    festive(season, '', store.get('name', '')),
    h('p', { class: 'eyebrow' }, seasonTitle(season)),
    h('h1', { class: 'home-title' }, 'Marzenia'),
    h('p', { class: 'home-sub' }, t('homeSub')),
    ornament(),
    h('form', { class: 'create-form', onsubmit: create },
      h('label', { class: 'field' }, h('span', null, t('yourName')), name),
      h('label', { class: 'field' }, h('span', null, t('listName')), title),
      h('div', { class: 'field' }, h('span', null, t('occQuestion')), picker, h('small', { class: 'occ-hint' }, t('occMany'))),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-primary' }, t('create')))),
    mine.length ? [
      h('h2', { class: 'section-title' }, t('yourLists')),
      h('ul', { class: 'my-lists' }, mine.map((l) =>
        h('li', null,
          h('a', { href: '#/edytuj/' + l.id }, h('span', { class: 'occ-icons' }, occOf(l).map(occIcon)), h('span', { dir: 'auto' }, shownTitle(l, true))),
          h('span', { class: 'who' }, t('wishes', l.items.length)))))
    ] : null,
    others.length ? [
      h('h2', { class: 'section-title' }, t('othersLists')),
      h('ul', { class: 'my-lists' }, others.map((e) =>
        h('li', null,
          h('a', { href: '#/lista/' + e.list.id }, h('span', { class: 'occ-icons' }, occOf(e.list).map(occIcon)), h('span', { dir: 'auto' }, shownTitle(e.list, false))),
          e.list.owner ? h('span', { class: 'who', dir: 'auto' }, e.list.owner) : null)))
    ] : null,
    h('h2', { class: 'section-title' }, t('haveLink')),
    h('form', { class: 'open-link', onsubmit: open }, pasted, h('button', { type: 'submit', class: 'btn btn-gold' }, t('open'))),
    h('p', { class: 'hint', style: 'margin-top:28px;font-size:16px' }, t('localNote')),
  );
}

// ---------- my list (editing) ----------

function getMine() { return myLists()[state.id]; }

function updateMine(fn) {
  const list = getMine();
  if (!list) return;
  fn(list);
  list.updatedAt = Date.now();
  saveMine(list);
  renderMine();
  publishSoon(list.id);
}

function showMine(id) {
  if (!myLists()[id]) {
    if (received()[id]) return location.replace('#/lista/' + id);
    return showProblem(t('notHereTitle'), t('notHereMine'));
  }
  if (state.view !== 'mine' || state.id !== id) Object.assign(state, { editing: null, preview: false });
  state.view = 'mine';
  state.id = id;
  scrollTo(0, 0);
  ensureKey(id);
  renderMine();
  followMine(id);
}

function renderMine() {
  const L = getMine();
  if (!L) return showHome();
  document.title = `${L.title} — Marzenia`;
  setLook(listLook(L));
  const active = document.activeElement;
  const keepNewFocus = (active && active.id === 'new-wish-input') || state.focusNew;
  const draft = $('#new-wish-input')?.value || '';
  mount(state.preview ? guestView(L, null) : ownerView(L));
  translatePage(trTarget(L, true));
  document.querySelectorAll('.title-input').forEach(autosize);
  const input = $('#new-wish-input');
  if (input) {
    input.value = draft;
    if (keepNewFocus) input.focus();
  }
  state.focusNew = false;
  const ed = $('.editor input[name="title"]');
  if (ed) { ed.focus(); ed.select(); }
}

function ownerView(L) {
  const synced = SYNC.enabled() && !!L.key; // guests get every change by themselves
  const changed = !synced && L.sharedAt && L.updatedAt > L.sharedAt;
  const markShared = () => {
    const l = getMine();
    l.sharedAt = Date.now();
    saveMine(l);
    const panel = $('.panel.attention');
    if (panel) {
      panel.classList.remove('attention');
      panel.querySelector('.changed').textContent = t('sentUpdated');
    }
  };

  const title = h('textarea', {
    class: 'title-input', rows: '1', maxlength: '120', 'aria-label': t('listName'), value: L.title, dir: 'auto',
    oninput: (e) => autosize(e.target),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
    onchange: (e) => updateMine((l) => { l.title = e.target.value.trim() || t('defaultTitle'); }),
  });
  const owner = h('input', {
    class: 'byline-input', maxlength: '60', placeholder: t('yourName'), 'aria-label': t('yourName'), value: L.owner, dir: 'auto',
    size: String(Math.max(8, L.owner.length + 1)),
    oninput: (e) => { e.target.size = Math.max(8, e.target.value.length + 1); },
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    onchange: (e) => updateMine((l) => { l.owner = e.target.value.trim(); }),
  });

  const occasions = occPicker(occOf(L), L.bd || '', (occ, bd) => {
    if (occ.join() === occOf(L).join() && bd === (L.bd || '')) return;
    const f = document.activeElement;
    const again = f?.matches('.occ-chip input') ? `.occ-chip input[value="${f.value}"]`
      : f?.matches('.occ-select') ? `.occ-select[name="${f.name}"]` : null;
    updateMine((l) => { l.occ = occ; l.bd = bd; });
    if (again) $(again)?.focus();
  });

  return [
    festive(listLook(L), L.bd, L.owner),
    h('p', { class: 'eyebrow' }, occLine(L)),
    title,
    h('p', { class: 'byline' }, t('from') + ' ', owner),
    h('div', { class: 'occ-edit' }, occasions),
    ornament(),
    L.items.length ? translateRow(L, true) : h('p', { class: 'hint' }, t('emptyHint')),
    h('ol', { class: 'wishes' }, L.items.map((it, i) => state.editing === it.id ? editorItem(it) : ownerItem(it, i, L.items.length))),
    newWishLine(),
    h('section', { class: 'panel' + (changed ? ' attention' : '') },
      h('h2', null, t('sendTitle')),
      synced ? h('p', null, t('sendTextSynced'))
        : changed ? h('p', { class: 'changed' }, t('changedText'))
        : h('p', null, t('sendText')),
      fileWarning(),
      L.items.length
        ? linkBox(() => shareLink(L), { shareTitle: L.title, onShared: markShared })
        : h('p', { class: 'empty' }, t('addFirst')),
      synced && L.items.length ? listSyncLine(L) : null),
    h('details', { class: 'panel secret' },
      h('summary', null, t('moveTitle')),
      h('p', { style: 'margin-top:8px' }, t(synced ? 'moveTextSynced' : 'moveText')),
      linkBox(() => transferLink(L), { shareTitle: t('editSuffix', L.title) })),
    h('div', { class: 'footer-links' },
      h('button', { type: 'button', class: 'btn-link', onclick: () => { state.preview = true; state.editing = null; renderMine(); scrollTo(0, 0); } }, t('previewLink')),
      h('button', { type: 'button', class: 'btn-link', onclick: deleteList }, t('deleteList'))),
  ];
}

function itemMeta(it, forGuest) {
  return h('div', { class: 'wish-meta' },
    it.url
      ? h('a', { class: 'wish-link', href: it.url, target: '_blank', rel: 'noopener noreferrer', dir: 'ltr' }, `${domain(it.url)} ↗`)
      : h('span', { class: 'wish-free' }, forGuest ? t('freeGuest') : t('freeOwner')));
}

function ownerItem(it, i, n) {
  const tool = (label, title, onclick, opts = {}) =>
    h('button', { type: 'button', class: 'icon-btn' + (opts.danger ? ' danger' : ''), title, 'aria-label': title, disabled: !!opts.disabled, onclick }, label);
  return h('li', { class: 'wish' },
    h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, '✦'),
    h('div', {
      class: 'wish-main',
      onclick: (e) => { if (!e.target.closest('a')) { state.editing = it.id; renderMine(); } },
    },
      translatable(h('div', { class: 'wish-title', dir: 'auto' }, it.title)),
      it.note ? translatable(h('p', { class: 'wish-note', dir: 'auto' }, it.note)) : null,
      itemMeta(it, false)),
    h('div', { class: 'wish-tools' },
      tool('↑', t('moveUp'), () => move(i, -1), { disabled: i === 0 }),
      tool('↓', t('moveDown'), () => move(i, 1), { disabled: i === n - 1 }),
      tool('✎', t('edit'), () => { state.editing = it.id; renderMine(); }),
      tool('✕', t('remove'), () => removeItem(it), { danger: true })),
  );
}

function editorItem(it) {
  let kind = it.url ? 'link' : 'idea';
  const title = h('input', { name: 'title', maxlength: '200', required: true, value: it.title, dir: 'auto' });
  const url = h('input', { name: 'url', inputmode: 'url', placeholder: 'https://…', value: it.url, dir: 'ltr' });
  const note = h('textarea', { name: 'note', maxlength: '1000', rows: '2', placeholder: t('notesPlaceholder'), value: it.note, dir: 'auto' });
  const urlField = h('label', { class: 'field' }, h('span', null, t('link')), url);
  const showKind = () => { urlField.hidden = kind !== 'link'; };
  showKind();

  const radio = (value, label) => h('label', null,
    h('input', { type: 'radio', name: 'kind', value, checked: kind === value, onchange: () => { kind = value; showKind(); if (value === 'link') url.focus(); } }),
    label);

  function save(e) {
    e.preventDefault();
    const u = kind === 'link' ? cleanUrl(url.value) : '';
    if (u === null) { toast(t('badLink')); url.focus(); return; }
    const name = str(title.value, 200);
    if (!name) { toast(t('needTitle')); return; }
    state.editing = null;
    state.focusNew = true;
    updateMine((l) => {
      const item = l.items.find((x) => x.id === it.id);
      if (item) Object.assign(item, { title: name, url: u, note: text(note.value, 1000) });
    });
  }
  const cancel = () => { state.editing = null; renderMine(); };

  return h('li', { class: 'wish editing', onkeydown: (e) => { if (e.key === 'Escape') cancel(); } },
    h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, '✦'),
    h('form', { class: 'editor', onsubmit: save },
      h('div', { class: 'kind-switch', role: 'radiogroup', 'aria-label': t('kindAria') },
        radio('link', t('kindLink')),
        radio('idea', t('kindIdea'))),
      h('label', { class: 'field' }, h('span', null, t('whatIsIt')), title),
      urlField,
      h('label', { class: 'field' }, h('span', null, t('notes')), note),
      h('div', { class: 'row' },
        h('button', { type: 'submit', class: 'btn btn-primary btn-small' }, t('save')),
        h('button', { type: 'button', class: 'btn btn-ghost btn-small', onclick: cancel }, t('cancel')))));
}

function newWishLine() {
  function add(input) {
    const value = input.value.trim();
    if (!value) return;
    if (getMine().items.length >= 300) { toast(t('listFull')); return; }
    const m = value.match(URL_RE);
    const rest = m ? value.replace(m[0], '').replace(/\s+/g, ' ').replace(/^[\s,:–—-]+|[\s,:–—-]+$/g, '') : value;
    const url = m ? cleanUrl(m[0]) || '' : '';
    const item = { id: rid(4), title: str(rest || titleFromUrl(m[0]), 200), url, note: '' };
    input.value = '';
    if (m && !rest) {
      // Name guessed from the link — open the editor so it can be corrected.
      state.editing = item.id;
      toast(t('addedFix'));
    } else {
      state.focusNew = true;
    }
    updateMine((l) => { l.items.push(item); });
  }
  return [
    h('div', { class: 'new-wish' },
      h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, '+'),
      h('input', {
        id: 'new-wish-input', maxlength: '2000', autocomplete: 'off', 'aria-label': t('newWishAria'), dir: 'auto',
        placeholder: t('newWishPlaceholder'),
        onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(e.target); } },
      })),
    h('p', { class: 'new-wish-help' }, t('newWishHelp')),
  ];
}

function move(i, d) {
  updateMine((l) => { [l.items[i], l.items[i + d]] = [l.items[i + d], l.items[i]]; });
}

async function removeItem(it) {
  if (!(await confirmModal(t('deleteWishTitle'), t('deleteWishText', it.title), t('remove')))) return;
  updateMine((l) => { l.items = l.items.filter((x) => x.id !== it.id); });
  toast(t('deleted'));
}

async function deleteList() {
  if (!(await confirmModal(t('deleteListTitle'), t('deleteListText'), t('deleteList')))) return;
  deleteMine(state.id);
  toast(t('listDeleted'));
  go('#/');
}

// ---------- a list from someone else ----------

function getReceived() { return received()[state.id]; }

function showReceived(id) {
  if (myLists()[id]) return location.replace('#/edytuj/' + id);
  if (!received()[id]) return showProblem(t('notHereTitle'), t('notHereReceived'));
  state.view = 'received';
  state.id = id;
  renderReceived();
  scrollTo(0, 0);
  if (shared(received()[id])) {
    follow(received()[id]);
    followList(received()[id]);
  }
}

function renderReceived() {
  const entry = getReceived();
  if (!entry) return showHome();
  document.title = `${entry.list.title} — Marzenia`;
  setLook(listLook(entry.list));
  mount(guestView(entry.list, entry));
  translatePage(trTarget(entry.list, false));
}

// entry === null: the owner's preview (no reservations shown)
function guestView(L, entry) {
  const preview = !entry;
  const items = L.items;
  const marks = entry ? entry.marks : {};
  const taken = items.filter((i) => marks[i.id]).length;
  const mineCount = items.filter((i) => marks[i.id]?.mine).length;
  return [
    preview ? h('div', { class: 'banner' },
      t('previewBanner') + ' ',
      h('button', { type: 'button', class: 'btn-link', onclick: () => { state.preview = false; renderMine(); } }, t('backToEdit'))) : null,
    festive(listLook(L), L.bd, L.owner),
    h('p', { class: 'eyebrow' }, occLine(L)),
    translatable(h('h1', { class: 'title', dir: 'auto' }, L.title)),
    L.owner ? h('p', { class: 'byline' }, t('from') + ' ', h('bdi', null, L.owner)) : null,
    ornament(),
    items.length ? translateRow(L, preview) : null,
    items.length
      ? h('p', { class: 'hint' }, t('guestHint', L.owner))
      : h('p', { class: 'empty' }, t('emptyList')),
    h('ol', { class: 'wishes' }, items.map((it) => guestItem(it, marks[it.id], preview))),
    items.length && !preview ? h('p', { class: 'hint', style: 'margin-top:18px' },
      taken === items.length ? t('allTaken') : t('takenCount', taken, items.length)) : null,
    items.length && shared(entry) ? h('p', { class: 'sync-status' + (sync.ok === false ? ' off' : '') },
      sync.ok === false ? t('syncOffline') : t('syncLive')) : null,
    !preview && items.length && shared(entry) ? h('section', { class: 'panel' },
      h('h2', null, t('sendOn')),
      h('p', null, t('sendOnText', L.owner)),
      fileWarning(),
      linkBox(() => forwardLink(entry), { shareTitle: L.title })) : null,
    !preview && items.length && !shared(entry) ? h('section', { class: 'panel' + (mineCount ? ' attention' : '') },
      h('h2', null, t('tellOthers')),
      h('p', null, t('tellOthersText', L.owner)),
      fileWarning(),
      linkBox(() => forwardLink(entry), { shareTitle: t('reservationsSuffix', L.title) })) : null,
    !preview ? h('div', { class: 'footer-links' },
      h('button', { type: 'button', class: 'btn-link', onclick: removeReceived }, t('removeHere')),
      h('a', { class: 'btn-link', href: '#/' }, t('createOwn'))) : null,
  ];
}

function guestItem(it, m, preview) {
  const tr = translatable;
  const bought = m?.s === 'b';
  let claim;
  if (preview) {
    claim = h('div', { class: 'claim' }, h('button', { type: 'button', class: 'btn btn-claim btn-small', disabled: true }, t('buy')));
  } else if (!m) {
    claim = h('div', { class: 'claim' }, h('button', { type: 'button', class: 'btn btn-claim btn-small', onclick: () => setMark(it, 'r') }, t('buy')));
  } else if (m.mine) {
    claim = h('div', { class: 'claim' },
      h('span', { class: 'claim-status mine' + (bought ? ' done' : '') }, bought ? t('mineBought') : t('mineReserved')),
      h('span', { class: 'claim-actions' },
        bought ? null : h('button', { type: 'button', class: 'btn btn-gold btn-small', title: t('doneTitle'), onclick: () => setMark(it, 'b') }, t('done')),
        h('button', { type: 'button', class: 'btn-link', onclick: () => unmark(it, bought) }, bought ? t('undo') : t('release'))));
  } else {
    claim = h('div', { class: 'claim' },
      h('span', { class: 'claim-status' + (bought ? ' done' : '') },
        (bought ? t('bought') : t('reserved')) + (m.name ? ' · ' + iso(m.name) : '')),
      h('button', { type: 'button', class: 'btn-link', title: t('staleTitle'), onclick: () => clearOther(it) }, t('stale')));
  }
  return h('li', { class: 'wish' + (m && !preview ? ' claimed' : '') + (bought && !preview ? ' bought' : '') },
    h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, bought && !preview ? '✓' : '✦'),
    h('div', { class: 'wish-main' },
      tr(h('div', { class: 'wish-title', dir: 'auto' }, it.title)),
      it.note ? tr(h('p', { class: 'wish-note', dir: 'auto' }, it.note)) : null,
      itemMeta(it, true)),
    claim);
}

function updateReceived(fn) {
  const entry = getReceived();
  if (!entry) return;
  fn(entry);
  saveReceived(entry);
  renderReceived();
}

async function setMark(it, s) {
  if (s === 'r' && !store.get('name', '') && !store.get('nameAsked', false)) {
    const answer = await askName(shared(getReceived()));
    if (answer === null) return;
    store.set('nameAsked', true);
    if (answer) store.set('name', answer);
  }
  if (shared(getReceived())) {
    // Everyone's notes decide who has it (onSync); someone may have been quicker.
    const id = state.id;
    if (!(await publishOwn((own) => { own.m[it.id] = [s, own.m[it.id]?.[1] || Date.now()]; }))) return;
    if (!received()[id]?.own.m[it.id]) return; // someone was quicker (onSync said so)
    if (state.view === 'received' && state.id === id) renderReceived();
    return toast(s === 'b' ? t('toastBought') : t('toastReservedShared'));
  }
  updateReceived((e) => { e.marks[it.id] = { s, mine: true }; });
  toast(s === 'b' ? t('toastBought') : t('toastReserved'));
}

// Release my reservation, or mark someone else's out of date, for everyone.
async function release(it, mine) {
  if (!shared(getReceived())) return true;
  return publishOwn((own) => { if (mine) delete own.m[it.id]; else own.x[it.id] = Date.now(); });
}

async function unmark(it, bought) {
  if (bought && !(await confirmModal(t('undoTitle'), t('undoText'), t('undoOk')))) return;
  const id = state.id;
  if (!(await release(it, true)) || state.id !== id) return;
  updateReceived((e) => { delete e.marks[it.id]; });
  toast(t('released'));
}

async function clearOther(it) {
  if (!(await confirmModal(t('staleConfirmTitle'), t(shared(getReceived()) ? 'staleConfirmTextShared' : 'staleConfirmText'), t('staleOk')))) return;
  const id = state.id;
  if (!(await release(it, false)) || state.id !== id) return;
  updateReceived((e) => { delete e.marks[it.id]; });
}

async function removeReceived() {
  if (!(await confirmModal(t('removeHereTitle'), t(shared(getReceived()) ? 'removeHereTextShared' : 'removeHereText'), t('removeOk')))) return;
  deleteReceived(state.id);
  go('#/');
}

// ---------- shared reservations (public Nostr relays, see sync.js) ----------

const SYNC = window.MarzeniaSync;
// Every list from someone else, old links included: the key comes from the list's id.
const shared = (entry) => !!entry && SYNC.enabled();
const sync = { ok: null }; // does a relay answer?

// This device's own reservations of a list: { m: { wish: [status, time] }, x: { wish: time } }
function ownOf(entry) {
  if (!entry.own) {
    // Reservations made on this device before they were shared. fresh: not yet compared
    // with what the relays have from this device (e.g. the list was removed and opened again).
    entry.own = { m: {}, x: {}, fresh: true };
    for (const [w, mk] of Object.entries(entry.marks)) if (mk.mine) entry.own.m[w] = [mk.s, Date.now()];
  }
  return entry.own;
}
function ownState(id) {
  const e = received()[id];
  const own = e ? ownOf(e) : { m: {}, x: {} };
  return { n: store.get('name', ''), m: own.m, x: own.x };
}

function follow(entry) {
  const id = entry.list.id;
  sync.ok = null;
  SYNC.watch(id, () => ownState(id), (res) => onSync(id, res), (have) => adopt(id, have));
}

// The relays answered with this device's own last note: take back what is not known here.
function adopt(id, have) {
  const e = received()[id];
  if (!e) return;
  const own = ownOf(e);
  if (own.fresh && have) {
    own.m = { ...have.m, ...own.m };
    own.x = { ...have.x, ...own.x };
  }
  delete own.fresh;
  saveReceived(e);
}

// Everyone's reservations changed (or whether a relay answers).
function onSync(id, { best, ok }) {
  const e = received()[id];
  if (!e) return;
  const before = JSON.stringify([e.marks, sync.ok]);
  const own = ownOf(e);
  const me = SYNC.me();
  let lost = false;
  for (const w of Object.keys(own.m)) {
    if (best[w] && best[w].p === me) continue;
    delete own.m[w]; // someone reserved it earlier, or marked mine out of date
    if (best[w]) lost = true;
  }
  const known = new Set(e.list.items.map((i) => i.id));
  e.marks = {};
  for (const [w, b] of Object.entries(best)) {
    if (!known.has(w)) continue;
    e.marks[w] = b.p === me ? { s: b.s, mine: true } : { s: b.s, name: b.n, g: b.p.slice(0, 16), mine: false };
  }
  if (ok !== null) sync.ok = ok;
  saveReceived(e);
  if (lost) { toast(t('takenMeanwhile')); SYNC.save(id); }
  if (state.view === 'received' && state.id === id && JSON.stringify([e.marks, sync.ok]) !== before) renderReceived();
}

// Change this device's reservations and publish them; undone if no relay takes them.
async function publishOwn(fn) {
  const id = state.id;
  const e = received()[id];
  const own = ownOf(e);
  const before = JSON.stringify(own);
  fn(own);
  saveReceived(e);
  if (await SYNC.save(id)) return true;
  const back = received()[id];
  if (back) { back.own = JSON.parse(before); saveReceived(back); }
  SYNC.refresh();
  toast(t('syncFailed'));
  return false;
}

// ---------- the list itself, kept up to date for guests (see sync.js) ----------
// The owner's device publishes every version, signed with the list's own key; guests and
// the owner's other devices take newer versions by themselves, so nobody resends links.

const listSync = { id: null, ok: null }; // the list open in the editor; does a relay answer?
const knownRemote = new Set(); // lists whose newest version on the relays this device knows
const pub = { running: false, again: new Set(), timer: 0, retry: 0 };

function ensureKey(id) {
  const l = myLists()[id];
  if (l && SYNC.enabled() && !l.key) { l.key = SYNC.newListKey(); saveMine(l); }
}

function remoteVersion(id, data) {
  try { return data && typeof data === 'object' ? fromPayload({ ...data, v: 1, id }) : null; } catch { return null; }
}

// Owner: follow the list's versions (from this owner's other devices) and publish this one's.
function followMine(id) {
  const L = myLists()[id];
  if (!SYNC.enabled() || !L?.key) return;
  Object.assign(listSync, { id, ok: null });
  SYNC.followList(id, SYNC.pubOf(L.key),
    (data, author, superseded) => fromOtherDevice(id, data, superseded),
    (data, author, superseded) => { knownRemote.add(id); fromOtherDevice(id, data, superseded); },
    (ok) => {
      if (listSync.id !== id) return;
      listSync.ok = ok;
      showListSync();
      if (ok) publishMine(id);
    });
}

// A version of my list from the relays (made on this device or another of mine).
function fromOtherDevice(id, data, superseded) {
  const L = myLists()[id];
  const v = remoteVersion(id, data);
  if (!L || !v) return publishMine(id);
  // The relays have that version, unless a later note from here has replaced it there.
  if (!superseded) L.publishedU = Math.max(L.publishedU || 0, v.u);
  const newer = v.u > L.updatedAt;
  if (newer) Object.assign(L, { title: v.title, owner: v.owner, items: v.items, lg: v.lg || L.lg, occ: v.occ, bd: v.bd, updatedAt: v.u });
  saveMine(L);
  publishMine(id);
  if (!newer || state.view !== 'mine' || state.id !== id) return showListSync();
  toast(t('listFromDevice'));
  const active = document.activeElement;
  if (state.editing) return; // shown once the wish being edited is saved or cancelled
  if (active && active.matches('.title-input, .byline-input')) {
    active.addEventListener('blur', () => setTimeout(() => { if (state.view === 'mine' && state.id === id && !state.editing) renderMine(); }), { once: true });
    return;
  }
  renderMine();
}

function publishSoon(id) {
  showListSync();
  clearTimeout(pub.timer);
  pub.timer = setTimeout(() => publishMine(id), 700);
}

// Publish this device's version of a list if the relays do not have it yet. Only once the
// relays have answered: a newer version from another device must not be overwritten.
async function publishMine(id) {
  const L = myLists()[id];
  if (!SYNC.enabled() || !L?.key || !knownRemote.has(id) || (L.publishedU || 0) >= L.updatedAt) return;
  if (pub.running) { pub.again.add(id); return; }
  pub.running = true;
  clearTimeout(pub.retry);
  const u = L.updatedAt;
  const ok = await SYNC.publishList(id, L.key, toPayload(L));
  pub.running = false;
  const now = myLists()[id];
  if (ok && now) { now.publishedU = Math.max(now.publishedU || 0, u); saveMine(now); }
  const again = new Set(pub.again);
  pub.again.clear();
  if (now && (now.publishedU || 0) < now.updatedAt) {
    if (ok) again.add(id);
    else pub.retry = setTimeout(() => publishMine(id), 20000); // try again a little later
  }
  showListSync();
  for (const x of again) publishMine(x);
}

function listSyncState(L) {
  if ((L.publishedU || 0) >= L.updatedAt) return ['', t('listSyncOk')];
  return listSync.ok === false ? ['off', t('listSyncOffline')] : ['pending', t('listSyncPending')];
}
function listSyncLine(L) {
  const [cls, msg] = listSyncState(L);
  return h('p', { class: 'sync-status list-sync ' + cls }, msg);
}
function showListSync() {
  const el = $('.list-sync');
  const L = getMine();
  if (!el || !L || state.view !== 'mine') return;
  const [cls, msg] = listSyncState(L);
  el.className = 'sync-status list-sync ' + cls;
  el.textContent = msg;
}

// Guest: take newer versions of the list (signed with the list's key from the link; for
// older links, by whoever published it first) and show them.
function followList(entry) {
  const id = entry.list.id;
  const take = (data, author) => newVersion(id, data, author);
  SYNC.followList(id, entry.list.p || null, take, take);
}

function newVersion(id, data, author) {
  const e = received()[id];
  const v = remoteVersion(id, data);
  if (!e || !v) return;
  const newer = v.u > e.list.u;
  if (!newer && (e.list.p || !author)) return;
  if (newer) e.list = { ...v, p: e.list.p || author, lg: v.lg || e.list.lg };
  else e.list.p = author; // from now on, only versions signed with this key count
  saveReceived(e);
  if (!newer) return;
  SYNC.refresh(); // reservations of wishes no longer on the list drop out
  if (state.view === 'received' && state.id === id) {
    renderReceived();
    toast(t('listUpdated'));
  }
}

// ---------- translation of a list (own or someone else's) ----------
// Each list has a "Translation" choice at the top. Lists from others follow the last
// choice made on one of them (that is the automatic part); own lists only their own.

const TR = window.MarzeniaTranslate;
const sameLang = (code, target) => !!code && code.toLowerCase().split('-')[0] === target;
function langName(code) {
  try { return new Intl.DisplayNames([lang()], { type: 'language' }).of(code) || code; } catch { return code; }
}

// Lists written before the setting moved onto the lists: carry the old global switch over.
if (store.get('translate', false) === true && store.get('trDefault', null) === null) store.set('trDefault', lang());

// The language a list is shown in: '' = as written.
function trTarget(L, own) {
  const chosen = store.get('trList', {})[L.id];
  if (typeof chosen === 'string') return I18N.STRINGS[chosen] ? chosen : '';
  if (own) return '';
  const d = store.get('trDefault', '');
  return I18N.STRINGS[d] && !sameLang(L.lg, d) ? d : '';
}

// Text that may be shown translated; the original stays in data-tr.
function translatable(el) {
  el.dataset.tr = el.textContent;
  return el;
}

// A list title on the home page: translated if it was before (no new requests there).
function shownTitle(L, own) {
  const target = trTarget(L, own);
  const hit = target && TR.lookup(L.title, target);
  return hit && !sameLang(hit[1], target) ? hit[0] : L.title;
}

const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
function globe() {
  const icon = h('span', { class: 'tr-icon', 'aria-hidden': 'true' });
  icon.innerHTML = GLOBE;
  return icon;
}

// The "Translation: [original ▾]" line at the top of a list.
function translateRow(L, own) {
  const target = trTarget(L, own);
  const select = h('select', {
    class: 'tr-select', id: 'tr-select', title: t('trPrivacy'),
    onchange: (e) => {
      const v = e.target.value;
      const all = store.get('trList', {});
      all[L.id] = v;
      store.set('trList', all);
      if (!own) store.set('trDefault', v);
      e.target.classList.toggle('on', !!v);
      for (const el of app.querySelectorAll('[data-tr]')) { el.textContent = el.dataset.tr; el.removeAttribute('lang'); }
      translatePage(v);
    },
  },
    h('option', { value: '' }, t('trOriginal')),
    I18N.LANGS.map((code) => h('option', { value: code, lang: code, selected: code === target }, I18N.STRINGS[code].name)));
  if (target) select.classList.add('on');
  return h('div', { class: 'tr-row' },
    h('label', { class: 'tr-label' }, globe(), h('span', null, t('trLabel')), select),
    h('span', { class: 'tr-status', id: 'tr-status', 'aria-live': 'polite' }));
}

function trStatus(st, from) {
  const el = $('#tr-status');
  if (!el) return;
  const names = [...(from || [])].map(langName).join(t('listSep'));
  el.replaceChildren(...({
    busy: [t('translating')],
    done: [`${t('byGoogle')} · ${t('trOriginalIs', names)}`],
    same: [t('alreadyInLanguage')],
    failed: [t('translateFailed') + ' ', h('button', { type: 'button', class: 'btn-link', onclick: () => translatePage($('#tr-select').value) }, t('retry'))],
  }[st] || []));
}

// Show everything marked translatable in `target`: known translations at once (no flicker
// on re-render), the rest when Google Translate answers.
let trRun = 0;
async function translatePage(target) {
  const run = ++trRun;
  const els = [...app.querySelectorAll('[data-tr]')];
  if (!target || !els.length) return trStatus(null);
  const apply = () => {
    const from = new Set();
    for (const el of els) {
      const hit = TR.lookup(el.dataset.tr, target);
      if (!hit || sameLang(hit[1], target) || hit[0] === el.dataset.tr) continue;
      el.textContent = hit[0];
      el.lang = target;
      from.add(hit[1]);
    }
    return from;
  };
  const finish = (failed, from) => {
    learnLanguage(els, target);
    trStatus(failed ? 'failed' : from.size ? 'done' : 'same', from);
  };
  let from = apply();
  const missing = els.filter((el) => !TR.lookup(el.dataset.tr, target)).map((el) => el.dataset.tr);
  if (!missing.length) return finish(0, from);
  trStatus('busy');
  const failed = await TR.translate(missing, target);
  if (run !== trRun || !els[0].isConnected) return; // the page changed meanwhile
  finish(failed, apply());
}

// A list from an older link does not say its language: remember the one Google found,
// so it travels on in forwarded links.
function learnLanguage(els, target) {
  const found = new Set(els.map((el) => TR.lookup(el.dataset.tr, target)?.[1]?.toLowerCase().split('-')[0]));
  if (found.size !== 1) return;
  const code = [...found][0];
  if (!code || !/^[a-z]{2,3}$/.test(code)) return;
  if (state.view === 'received') {
    const entry = getReceived();
    if (entry && !entry.list.lg) { entry.list.lg = code; saveReceived(entry); }
  } else if (state.view === 'mine') {
    const all = myLists();
    if (all[state.id] && !all[state.id].lg) { all[state.id].lg = code; store.set('lists', all); }
  }
}

// Another tab changed the data (e.g. a link opened elsewhere): refresh.
addEventListener('storage', (e) => {
  if (!e.key || !e.key.startsWith('marzenia.') || e.key === 'marzenia.tr' || state.editing) return;
  if (e.key === 'marzenia.lang') applyLang();
  if (state.view === 'mine') renderMine();
  else if (state.view === 'received') renderReceived();
  else if (state.view === 'home') showHome();
});

// ---------- language picker ----------

function chooseLanguage() {
  const current = store.get('lang', 'auto');
  const option = (value, label) => h('label', { class: 'lang-option' },
    h('input', { type: 'radio', name: 'lang', value, checked: current === value || (value === 'auto' && !I18N.STRINGS[current]) }),
    h('span', { lang: value === 'auto' ? null : value, dir: 'auto' }, label));
  return modal((done) => h('form', {
    class: 'lang-form',
    onchange: (e) => done(e.target.value),
    onsubmit: (e) => { e.preventDefault(); done(null); },
  },
    h('h2', null, t('language')),
    option('auto', `${t('deviceLanguage')} (${I18N.STRINGS[deviceLang()].name})`),
    I18N.LANGS.map((code) => option(code, I18N.STRINGS[code].name)),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-ghost' }, t('cancel'))))).then((choice) => {
    if (!choice || choice === current) return;
    store.set('lang', choice);
    applyLang();
    rerender();
  });
}

function rerender() {
  if (state.view === 'mine') renderMine();
  else if (state.view === 'received') renderReceived();
  else route();
}

$('#lang-btn').addEventListener('click', chooseLanguage);
applyLang();

// ---------- installable app (PWA) ----------

const installBtn = $('#install-btn');
let installPrompt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  installBtn.hidden = false;
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  installBtn.hidden = true;
  toast(t('installed'));
});
if (iOS && !standalone() && location.protocol !== 'file:') installBtn.hidden = false;

installBtn.addEventListener('click', async () => {
  if (installPrompt) {
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    if (outcome === 'accepted') installBtn.hidden = true;
  } else if (iOS) {
    iosInstallHelp();
  }
});

function iosInstallHelp() {
  const shareIcon = h('span', { class: 'ios-share-icon', 'aria-hidden': 'true' });
  shareIcon.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3v12M12 3l-4 4M12 3l4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return modal((done) => h('form', { onsubmit: (e) => { e.preventDefault(); done(true); } },
    h('h2', null, t('iosTitle')),
    h('ol', { class: 'ios-steps' },
      h('li', null, t('iosStep1a') + ' ', shareIcon, ' ' + t('iosStep1b')),
      h('li', null, t('iosStep2')),
      h('li', null, t('iosStep3'))),
    h('p', null, t('iosNote')),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-primary' }, t('gotIt')))));
}

// Offline support; new versions install and reload by themselves (see sw.js).
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    } catch (e) {
      console.warn('Service worker:', e);
    }
  });
}

route();
})();
