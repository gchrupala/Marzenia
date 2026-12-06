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

function rid(bytes) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return b64u.enc(a);
}

function guestId() {
  let g = store.get('guest', null);
  if (!g) { g = rid(6); store.set('guest', g); }
  return g;
}

// My own lists: id -> { id, title, owner, items:[{id,title,url,note}], createdAt, updatedAt, sharedAt }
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

// Lists from others: id -> { list:{id,title,owner,items,u}, marks:{ itemId: {s:'r'|'b', name, g, mine} }, openedAt }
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

function toPayload(list, extra) {
  return {
    v: 1, id: list.id, t: list.title, o: list.owner, u: list.updatedAt,
    w: list.items.map((i) => [i.id, i.title, i.url || '', i.note || '']),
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
    title: str(p.t, 120) || 'Lista życzeń',
    owner: str(p.o, 60),
    u: Number.isFinite(p.u) ? p.u : 0,
    items,
  };
}

const baseUrl = () => location.href.split('#')[0];

async function shareLink(list) {
  return `${baseUrl()}#l=${await encode(toPayload(list))}`;
}
async function transferLink(list) {
  return `${baseUrl()}#e=${await encode(toPayload(list))}`;
}
// A guest's link: the list plus every reservation this guest knows about.
async function forwardLink(entry) {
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
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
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

function confirmModal(title, body, ok, cancel = 'Anuluj') {
  return modal((done) => h('form', { onsubmit: (e) => { e.preventDefault(); done(true); } },
    h('h2', null, title),
    h('p', null, body),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => done(false) }, cancel),
      h('button', { type: 'submit', class: 'btn btn-primary' }, ok))));
}

function askName() {
  return modal((done) => {
    const input = h('input', { class: 'text-input', name: 'name', maxlength: '60', placeholder: 'np. Tomek', autocomplete: 'given-name' });
    return h('form', { onsubmit: (e) => { e.preventDefault(); done(input.value.trim()); } },
      h('h2', null, 'Jak masz na imię?'),
      h('p', null, 'Imię pojawi się przy Twoich rezerwacjach, gdy wyślesz link dalej — żeby nikt nie kupił tego samego.'),
      input,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => done(null) }, 'Anuluj'),
        h('button', { type: 'submit', class: 'btn btn-primary' }, 'Dalej')));
  });
}

async function copy(value, input) {
  try {
    await navigator.clipboard.writeText(value);
    toast('Skopiowano ✦');
    return true;
  } catch {
    if (input) { input.focus(); input.select(); }
    toast('Zaznaczono — skopiuj (Ctrl+C)');
    return false;
  }
}

// A box with a link that is built asynchronously (compression), plus copy/share buttons.
function linkBox(makeLink, { shareTitle, onShared } = {}) {
  const input = h('input', { class: 'text-input', value: 'Przygotowuję link…', readonly: true, onfocus: (e) => e.target.select() });
  let link = null;
  const ready = makeLink().then((l) => { link = l; input.value = l; return l; });
  const copyBtn = h('button', {
    type: 'button', class: 'btn btn-gold',
    onclick: async () => { await ready; if (await copy(link, input)) onShared && onShared(); },
  }, 'Kopiuj');
  const shareBtn = navigator.share ? h('button', {
    type: 'button', class: 'btn btn-primary',
    onclick: async () => {
      await ready;
      try {
        await navigator.share({ title: shareTitle, text: `${shareTitle} 🎄`, url: link });
        onShared && onShared();
      } catch { /* cancelled */ }
    },
  }, 'Udostępnij…') : null;
  return [
    h('div', { class: 'copy-row' }, input, copyBtn),
    shareBtn ? h('div', { class: 'row', style: 'margin-top:10px' }, shareBtn) : null,
  ];
}

const ornament = () => h('div', { class: 'ornament', 'aria-hidden': 'true' }, '✦ ❦ ✦');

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
  ? h('p', { class: 'banner' }, 'Aplikacja jest otwarta z pliku na dysku — taki link zadziała tylko na tym komputerze. Żeby wysyłać listy innym, umieść aplikację w internecie (np. GitHub Pages).')
  : null;

// ---------- routing (everything after #) ----------

const state = { view: null, id: null, editing: null, preview: false, focusNew: false };

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function route() {
  const hash = location.hash;
  let m;
  if ((m = hash.match(/^#([le])=(.+)$/))) return importLink(m[1], m[2]);
  if ((m = hash.match(/^#\/edytuj\/([A-Za-z0-9_-]+)$/))) return showMine(m[1]);
  if ((m = hash.match(/^#\/lista\/([A-Za-z0-9_-]+)$/))) return showReceived(m[1]);
  showHome();
}
addEventListener('hashchange', route);

async function importLink(kind, data) {
  mount(h('p', { class: 'loading' }, 'Otwieram listę…'));
  let payload, list;
  try {
    payload = await decode(decodeURIComponent(data));
    list = fromPayload(payload);
  } catch {
    return showProblem('Ten link jest uszkodzony', 'Może skopiował się tylko kawałek? Poproś o link jeszcze raz.');
  }
  const mine = myLists()[list.id];

  if (kind === 'e') {
    // Moving my own list to this device.
    if (mine && mine.updatedAt > list.u &&
        !(await confirmModal('Masz tu nowszą wersję', 'Na tym urządzeniu ta lista była zmieniana później niż w linku. Zastąpić ją wersją z linku?', 'Zastąp', 'Zostaw moją'))) {
      return location.replace('#/edytuj/' + list.id);
    }
    saveMine({
      id: list.id, title: list.title, owner: list.owner,
      items: list.items, createdAt: mine?.createdAt || Date.now(), updatedAt: list.u || Date.now(), sharedAt: mine?.sharedAt || 0,
    });
    toast('Lista jest na tym urządzeniu ✦');
    return location.replace('#/edytuj/' + list.id);
  }

  if (mine) {
    // My own list came back to me — open it for editing and ignore any reservations (no spoilers).
    toast('To Twoja lista ✦');
    return location.replace('#/edytuj/' + list.id);
  }

  const entry = received()[list.id] || { list: null, marks: {}, openedAt: 0 };
  if (!entry.list || list.u >= entry.list.u) entry.list = list;
  const me = guestId();
  const known = new Set(entry.list.items.map((i) => i.id));
  for (const r of Array.isArray(payload.r) ? payload.r.slice(0, 300) : []) {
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
  mount(
    h('p', { class: 'eyebrow' }, 'Ups'),
    h('h1', { class: 'title' }, title),
    h('p', { class: 'byline' }, body),
    ornament(),
    h('a', { class: 'btn btn-primary', href: '#/' }, 'Na stronę główną'));
}

// ---------- home ----------

function showHome() {
  state.view = 'home';
  state.id = null;
  document.title = 'Marzenia — listy życzeń na Święta';
  const mine = Object.values(myLists()).sort((a, b) => b.updatedAt - a.updatedAt);
  const others = Object.values(received()).sort((a, b) => b.openedAt - a.openedAt);

  const name = h('input', { class: 'text-input', name: 'owner', maxlength: '60', value: store.get('name', ''), placeholder: 'np. Ania', autocomplete: 'given-name' });
  const title = h('input', { class: 'text-input', name: 'title', maxlength: '120', placeholder: 'Moja lista życzeń' });

  function create(e) {
    e.preventDefault();
    const owner = name.value.trim();
    if (owner) store.set('name', owner);
    const now = Date.now();
    const list = { id: rid(6), title: title.value.trim() || 'Moja lista życzeń', owner, items: [], createdAt: now, updatedAt: now, sharedAt: 0 };
    saveMine(list);
    state.focusNew = true;
    go('#/edytuj/' + list.id);
  }

  const pasted = h('input', { class: 'text-input', inputmode: 'url', autocomplete: 'off', placeholder: 'Wklej link do listy', 'aria-label': 'Link do listy' });
  function open(e) {
    e.preventDefault();
    const m = pasted.value.trim().match(/#([le])=([A-Za-z0-9_%-]+)/);
    if (!m) { toast('To nie wygląda na link do listy'); return; }
    location.hash = `${m[1]}=${m[2]}`;
  }

  mount(
    h('p', { class: 'eyebrow' }, `Boże Narodzenie ${new Date().getFullYear()}`),
    h('h1', { class: 'home-title' }, 'Marzenia'),
    h('p', { class: 'home-sub' }, 'Listy życzeń pod choinkę. Zapisz, czego pragniesz, i wyślij link bliskim.'),
    ornament(),
    h('form', { class: 'create-form', onsubmit: create },
      h('label', { class: 'field' }, h('span', null, 'Twoje imię'), name),
      h('label', { class: 'field' }, h('span', null, 'Nazwa listy'), title),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-primary' }, 'Stwórz listę ✦'))),
    mine.length ? [
      h('h2', { class: 'section-title' }, 'Twoje listy'),
      h('ul', { class: 'my-lists' }, mine.map((l) =>
        h('li', null,
          h('a', { href: '#/edytuj/' + l.id }, l.title),
          h('span', { class: 'who' }, `${l.items.length} ${plural(l.items.length, 'życzenie', 'życzenia', 'życzeń')}`))))
    ] : null,
    others.length ? [
      h('h2', { class: 'section-title' }, 'Listy bliskich'),
      h('ul', { class: 'my-lists' }, others.map((e) =>
        h('li', null,
          h('a', { href: '#/lista/' + e.list.id }, e.list.title),
          e.list.owner ? h('span', { class: 'who' }, e.list.owner) : null)))
    ] : null,
    h('h2', { class: 'section-title' }, 'Masz link do listy?'),
    h('form', { class: 'open-link', onsubmit: open }, pasted, h('button', { type: 'submit', class: 'btn btn-gold' }, 'Otwórz')),
    h('p', { class: 'hint', style: 'margin-top:28px;font-size:16px' },
      'Wszystko zapisuje się tylko w tej przeglądarce. Nie ma kont ani serwera — lista podróżuje w linku.'),
  );
}

function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, t = n % 100;
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many;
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
}

function showMine(id) {
  if (!myLists()[id]) {
    if (received()[id]) return location.replace('#/lista/' + id);
    return showProblem('Nie ma tu takiej listy', 'Ta lista nie jest zapisana na tym urządzeniu. Otwórz ją z linku „Przenieś na inne urządzenie”.');
  }
  if (state.view !== 'mine' || state.id !== id) Object.assign(state, { editing: null, preview: false });
  state.view = 'mine';
  state.id = id;
  scrollTo(0, 0);
  renderMine();
}

function renderMine() {
  const L = getMine();
  if (!L) return showHome();
  document.title = `${L.title} — Marzenia`;
  const active = document.activeElement;
  const keepNewFocus = (active && active.id === 'new-wish-input') || state.focusNew;
  const draft = $('#new-wish-input')?.value || '';
  mount(state.preview ? guestView(L, null) : ownerView(L));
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
  const changed = L.sharedAt && L.updatedAt > L.sharedAt;
  const markShared = () => {
    const l = getMine();
    l.sharedAt = Date.now();
    saveMine(l);
    const panel = $('.panel.attention');
    if (panel) {
      panel.classList.remove('attention');
      panel.querySelector('.changed').textContent = 'Wysłane ✦ Po kolejnych zmianach wyślij link ponownie.';
    }
  };

  const title = h('textarea', {
    class: 'title-input', rows: '1', maxlength: '120', 'aria-label': 'Nazwa listy', value: L.title,
    oninput: (e) => autosize(e.target),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
    onchange: (e) => updateMine((l) => { l.title = e.target.value.trim() || 'Moja lista życzeń'; }),
  });
  const owner = h('input', {
    class: 'byline-input', maxlength: '60', placeholder: 'Twoje imię', 'aria-label': 'Twoje imię', value: L.owner,
    size: String(Math.max(8, L.owner.length + 1)),
    oninput: (e) => { e.target.size = Math.max(8, e.target.value.length + 1); },
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    onchange: (e) => updateMine((l) => { l.owner = e.target.value.trim(); }),
  });

  return [
    h('p', { class: 'eyebrow' }, 'Lista życzeń'),
    title,
    h('p', { class: 'byline' }, 'od ', owner),
    ornament(),
    L.items.length ? null : h('p', { class: 'hint' },
      'Pisz poniżej — jedno życzenie w linijce. Wklej link do konkretnej rzeczy albo po prostu opisz, czego chcesz, np. „czarne buty, rozmiar 42” — wtedy wybór należy do kupującego.'),
    h('ol', { class: 'wishes' }, L.items.map((it, i) => state.editing === it.id ? editorItem(it) : ownerItem(it, i, L.items.length))),
    newWishLine(),
    h('section', { class: 'panel' + (changed ? ' attention' : '') },
      h('h2', null, 'Wyślij bliskim'),
      changed
        ? h('p', { class: 'changed' }, 'Lista zmieniła się od ostatniego wysłania — wyślij link jeszcze raz, żeby bliscy widzieli nową wersję.')
        : h('p', null, 'Cała lista jest zapisana w tym linku. Po każdej zmianie wyślij go ponownie.'),
      fileWarning(),
      L.items.length
        ? linkBox(() => shareLink(L), { shareTitle: L.title, onShared: markShared })
        : h('p', { class: 'empty' }, 'Najpierw dopisz jakieś życzenie.')),
    h('details', { class: 'panel secret' },
      h('summary', null, 'Przenieś na inne urządzenie'),
      h('p', { style: 'margin-top:8px' }, 'Otwórz ten link na telefonie albo innym komputerze, żeby edytować tam tę listę. Urządzenia nie synchronizują się same — każde ma swoją kopię.'),
      linkBox(() => transferLink(L), { shareTitle: `${L.title} (edycja)` })),
    h('div', { class: 'footer-links' },
      h('button', { type: 'button', class: 'btn-link', onclick: () => { state.preview = true; state.editing = null; renderMine(); scrollTo(0, 0); } }, 'Zobacz, jak widzą to goście'),
      h('button', { type: 'button', class: 'btn-link', onclick: deleteList }, 'Usuń listę')),
  ];
}

function itemMeta(it, forGuest) {
  return h('div', { class: 'wish-meta' },
    it.url
      ? h('a', { class: 'wish-link', href: it.url, target: '_blank', rel: 'noopener noreferrer' }, `${domain(it.url)} ↗`)
      : h('span', { class: 'wish-free' }, forGuest ? 'dowolny model — wybór należy do Ciebie' : 'dowolny model — wybór należy do kupującego'));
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
      h('div', { class: 'wish-title' }, it.title),
      it.note ? h('p', { class: 'wish-note' }, it.note) : null,
      itemMeta(it, false)),
    h('div', { class: 'wish-tools' },
      tool('↑', 'Przesuń wyżej', () => move(i, -1), { disabled: i === 0 }),
      tool('↓', 'Przesuń niżej', () => move(i, 1), { disabled: i === n - 1 }),
      tool('✎', 'Edytuj', () => { state.editing = it.id; renderMine(); }),
      tool('✕', 'Usuń', () => removeItem(it), { danger: true })),
  );
}

function editorItem(it) {
  let kind = it.url ? 'link' : 'idea';
  const title = h('input', { name: 'title', maxlength: '200', required: true, value: it.title });
  const url = h('input', { name: 'url', inputmode: 'url', placeholder: 'https://…', value: it.url });
  const note = h('textarea', { name: 'note', maxlength: '1000', rows: '2', placeholder: 'rozmiar, kolor, cokolwiek pomoże…', value: it.note });
  const urlField = h('label', { class: 'field' }, h('span', null, 'Link'), url);
  const showKind = () => { urlField.hidden = kind !== 'link'; };
  showKind();

  const radio = (value, label) => h('label', null,
    h('input', { type: 'radio', name: 'kind', value, checked: kind === value, onchange: () => { kind = value; showKind(); if (value === 'link') url.focus(); } }),
    label);

  function save(e) {
    e.preventDefault();
    const u = kind === 'link' ? cleanUrl(url.value) : '';
    if (u === null) { toast('Niepoprawny link'); url.focus(); return; }
    const t = str(title.value, 200);
    if (!t) { toast('Życzenie musi mieć nazwę'); return; }
    state.editing = null;
    state.focusNew = true;
    updateMine((l) => {
      const item = l.items.find((x) => x.id === it.id);
      if (item) Object.assign(item, { title: t, url: u, note: text(note.value, 1000) });
    });
  }
  const cancel = () => { state.editing = null; renderMine(); };

  return h('li', { class: 'wish editing', onkeydown: (e) => { if (e.key === 'Escape') cancel(); } },
    h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, '✦'),
    h('form', { class: 'editor', onsubmit: save },
      h('div', { class: 'kind-switch', role: 'radiogroup', 'aria-label': 'Rodzaj życzenia' },
        radio('link', 'Konkretna rzecz (link)'),
        radio('idea', 'Pomysł — niech wybierze kupujący')),
      h('label', { class: 'field' }, h('span', null, 'Co to jest?'), title),
      urlField,
      h('label', { class: 'field' }, h('span', null, 'Uwagi'), note),
      h('div', { class: 'row' },
        h('button', { type: 'submit', class: 'btn btn-primary btn-small' }, 'Zapisz'),
        h('button', { type: 'button', class: 'btn btn-ghost btn-small', onclick: cancel }, 'Anuluj'))));
}

function newWishLine() {
  function add(input) {
    const value = input.value.trim();
    if (!value) return;
    if (getMine().items.length >= 300) { toast('Lista jest pełna'); return; }
    const m = value.match(URL_RE);
    const rest = m ? value.replace(m[0], '').replace(/\s+/g, ' ').replace(/^[\s,:–—-]+|[\s,:–—-]+$/g, '') : value;
    const url = m ? cleanUrl(m[0]) || '' : '';
    const item = { id: rid(4), title: str(rest || titleFromUrl(m[0]), 200), url, note: '' };
    input.value = '';
    if (m && !rest) {
      // Name guessed from the link — open the editor so it can be corrected.
      state.editing = item.id;
      toast('Dodano — popraw nazwę, jeśli trzeba');
    } else {
      state.focusNew = true;
    }
    updateMine((l) => { l.items.push(item); });
  }
  return [
    h('div', { class: 'new-wish' },
      h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, '+'),
      h('input', {
        id: 'new-wish-input', maxlength: '2000', autocomplete: 'off', 'aria-label': 'Nowe życzenie',
        placeholder: 'Napisz życzenie albo wklej link…',
        onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(e.target); } },
      })),
    h('p', { class: 'new-wish-help' }, 'Enter dodaje. Kliknij życzenie, żeby dopisać szczegóły.'),
  ];
}

function move(i, d) {
  updateMine((l) => { [l.items[i], l.items[i + d]] = [l.items[i + d], l.items[i]]; });
}

async function removeItem(it) {
  if (!(await confirmModal('Usunąć życzenie?', `„${it.title}” zniknie z listy.`, 'Usuń'))) return;
  updateMine((l) => { l.items = l.items.filter((x) => x.id !== it.id); });
  toast('Usunięto');
}

async function deleteList() {
  if (!(await confirmModal('Usunąć całą listę?', 'Lista zniknie z tego urządzenia. Osoby, które dostały link, nadal będą ją miały.', 'Usuń listę'))) return;
  deleteMine(state.id);
  toast('Lista usunięta');
  go('#/');
}

// ---------- a list from someone else ----------

function getReceived() { return received()[state.id]; }

function showReceived(id) {
  if (myLists()[id]) return location.replace('#/edytuj/' + id);
  if (!received()[id]) return showProblem('Nie ma tu takiej listy', 'Otwórz ją z linku, który dostałeś/aś.');
  state.view = 'received';
  state.id = id;
  renderReceived();
  scrollTo(0, 0);
}

function renderReceived() {
  const entry = getReceived();
  if (!entry) return showHome();
  document.title = `${entry.list.title} — Marzenia`;
  mount(guestView(entry.list, entry));
}

// entry === null: the owner's preview (no reservations shown)
function guestView(L, entry) {
  const preview = !entry;
  const items = L.items;
  const marks = entry ? entry.marks : {};
  const taken = items.filter((i) => marks[i.id]).length;
  const mineCount = items.filter((i) => marks[i.id]?.mine).length;
  const who = L.owner || 'autor listy';
  return [
    preview ? h('div', { class: 'banner' },
      'Tak zobaczą Twoją listę bliscy. ',
      h('button', { type: 'button', class: 'btn-link', onclick: () => { state.preview = false; renderMine(); } }, 'Wróć do edycji')) : null,
    h('p', { class: 'eyebrow' }, 'Lista życzeń'),
    h('h1', { class: 'title' }, L.title),
    L.owner ? h('p', { class: 'byline' }, 'od ', L.owner) : null,
    ornament(),
    items.length
      ? h('p', { class: 'hint' }, `Kliknij „Kupię to”, żeby zarezerwować prezent. ${who} się nie dowie.`)
      : h('p', { class: 'empty' }, 'Ta lista jest pusta.'),
    h('ol', { class: 'wishes' }, items.map((it) => guestItem(it, marks[it.id], preview))),
    items.length && !preview ? h('p', { class: 'hint', style: 'margin-top:18px' },
      taken === items.length ? 'Wszystko już zarezerwowane ✦' : `Zarezerwowane: ${taken} z ${items.length}`) : null,
    !preview && items.length ? h('section', { class: 'panel' + (mineCount ? ' attention' : '') },
      h('h2', null, 'Daj znać innym'),
      h('p', null, `Twoje rezerwacje widzisz tylko Ty. Wyślij ten link pozostałym gościom — zobaczą, co już jest zajęte. Nie wysyłaj go osobie, której to lista${L.owner ? ` (${L.owner})` : ''} — to byłby spoiler.`),
      fileWarning(),
      linkBox(() => forwardLink(entry), { shareTitle: `${L.title} — rezerwacje` })) : null,
    !preview ? h('div', { class: 'footer-links' },
      h('button', { type: 'button', class: 'btn-link', onclick: removeReceived }, 'Usuń z tego urządzenia'),
      h('a', { class: 'btn-link', href: '#/' }, 'Stwórz własną listę')) : null,
  ];
}

function guestItem(it, m, preview) {
  const bought = m?.s === 'b';
  let claim;
  if (preview) {
    claim = h('div', { class: 'claim' }, h('button', { type: 'button', class: 'btn btn-claim btn-small', disabled: true }, 'Kupię to'));
  } else if (!m) {
    claim = h('div', { class: 'claim' }, h('button', { type: 'button', class: 'btn btn-claim btn-small', onclick: () => setMark(it, 'r') }, 'Kupię to'));
  } else if (m.mine) {
    claim = h('div', { class: 'claim' },
      h('span', { class: 'claim-status mine' + (bought ? ' done' : '') }, bought ? 'Prezent gotowy ✓ (Ty)' : 'Rezerwujesz to Ty'),
      h('span', { class: 'claim-actions' },
        bought ? null : h('button', { type: 'button', class: 'btn btn-gold btn-small', title: 'Kupione albo zrobione własnoręcznie', onclick: () => setMark(it, 'b') }, 'Gotowe ✓'),
        h('button', { type: 'button', class: 'btn-link', onclick: () => unmark(it, bought) }, bought ? 'cofnij' : 'zwolnij')));
  } else {
    claim = h('div', { class: 'claim' },
      h('span', { class: 'claim-status' + (bought ? ' done' : '') },
        (bought ? 'Prezent gotowy ✓' : 'Zarezerwowane') + (m.name ? ` · ${m.name}` : '')),
      h('button', { type: 'button', class: 'btn-link', title: 'Jeśli ta rezerwacja jest nieaktualna', onclick: () => clearOther(it) }, 'nieaktualne?'));
  }
  return h('li', { class: 'wish' + (m && !preview ? ' claimed' : '') + (bought && !preview ? ' bought' : '') },
    h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, bought && !preview ? '✓' : '✦'),
    h('div', { class: 'wish-main' },
      h('div', { class: 'wish-title' }, it.title),
      it.note ? h('p', { class: 'wish-note' }, it.note) : null,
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
    const answer = await askName();
    if (answer === null) return;
    store.set('nameAsked', true);
    if (answer) store.set('name', answer);
  }
  updateReceived((e) => { e.marks[it.id] = { s, mine: true }; });
  toast(s === 'b' ? 'Prezent gotowy! ✦' : 'Zarezerwowane ✦ Wyślij link dalej, żeby inni wiedzieli.');
}

async function unmark(it, bought) {
  if (bought && !(await confirmModal('Cofnąć?', 'Prezent wróci na listę jako wolny.', 'Cofnij'))) return;
  updateReceived((e) => { delete e.marks[it.id]; });
  toast('Zwolnione');
}

async function clearOther(it) {
  if (!(await confirmModal('Rezerwacja nieaktualna?', 'Usuń ją tylko, jeśli wiesz, że ta osoba jednak tego nie kupi. Zmiana będzie tylko u Ciebie i w linkach, które wyślesz.', 'Usuń rezerwację'))) return;
  updateReceived((e) => { delete e.marks[it.id]; });
}

async function removeReceived() {
  if (!(await confirmModal('Usunąć z tego urządzenia?', 'Lista i Twoje rezerwacje znikną z tej przeglądarki. Możesz ją potem otworzyć z linku jeszcze raz.', 'Usuń'))) return;
  deleteReceived(state.id);
  go('#/');
}

// Another tab changed the data (e.g. a link opened elsewhere): refresh.
addEventListener('storage', (e) => {
  if (!e.key || !e.key.startsWith('marzenia.') || state.editing) return;
  if (state.view === 'mine') renderMine();
  else if (state.view === 'received') renderReceived();
  else if (state.view === 'home') showHome();
});

// ---------- tree & music ----------

$('#tree').innerHTML = window.MarzeniaTree.treeSVG();

const music = window.MarzeniaMusic;
const musicBtn = $('#music-toggle');
function syncMusic() {
  musicBtn.setAttribute('aria-pressed', String(music.enabled));
  musicBtn.classList.toggle('playing', music.playing);
  musicBtn.title = music.enabled ? 'Wycisz muzykę' : 'Włącz muzykę';
}
musicBtn.addEventListener('click', () => { music.toggle(); syncMusic(); });
music.onChange(syncMusic);
syncMusic();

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
  toast('Zainstalowano ✦');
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
  const shareIcon = h('span', { class: 'ios-share-icon', 'aria-label': 'ikona Udostępnij' });
  shareIcon.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3v12M12 3l-4 4M12 3l4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return modal((done) => h('form', { onsubmit: (e) => { e.preventDefault(); done(true); } },
    h('h2', null, 'Dodaj do ekranu początkowego'),
    h('ol', { class: 'ios-steps' },
      h('li', null, 'Stuknij ', shareIcon, ' „Udostępnij” w Safari.'),
      h('li', null, 'Wybierz „Do ekranu początkowego”.'),
      h('li', null, 'Stuknij „Dodaj”.')),
    h('p', null, 'Aplikacja na iPhonie ma osobną pamięć. Swoją listę przeniesiesz do niej linkiem „Przenieś na inne urządzenie”, wklejonym na stronie głównej.'),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-primary' }, 'Rozumiem'))));
}

// Offline support + updates (only when served over http/https).
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let updateRequested = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updateRequested) location.reload();
  });

  const offerUpdate = (worker) => {
    if (!worker || !navigator.serviceWorker.controller || $('.update-bar')) return;
    document.body.append(h('div', { class: 'update-bar', role: 'status' },
      'Jest nowa wersja aplikacji',
      h('button', {
        type: 'button', class: 'btn btn-primary',
        onclick: () => { updateRequested = true; worker.postMessage('skip-waiting'); },
      }, 'Odśwież')));
  };

  addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      offerUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => { if (w.state === 'installed') offerUpdate(w); });
      });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    } catch (e) {
      console.warn('Service worker:', e);
    }
  });
}

route();
})();
