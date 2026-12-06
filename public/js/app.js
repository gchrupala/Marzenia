import { treeSVG } from './tree.js';
import { music } from './music.js';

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

// ---------- local memory (this device) ----------

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem('marzenia.' + key)) ?? fallback; } catch { return fallback; }
  },
  set(key, v) { localStorage.setItem('marzenia.' + key, JSON.stringify(v)); },
};

function randomToken() {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}
function guestToken() {
  let t = store.get('guest', null);
  if (!t) { t = randomToken(); store.set('guest', t); }
  return t;
}

const owned = () => store.get('owned', {});     // id -> { key, title }
const visited = () => store.get('visited', {}); // id -> { title, owner, at }

function saveOwned(id, key, title) {
  const all = owned();
  all[id] = { key, title: title ?? all[id]?.title ?? '' };
  store.set('owned', all);
}
function forgetOwned(id) {
  const all = owned();
  delete all[id];
  store.set('owned', all);
}
function rememberVisited(list) {
  const all = visited();
  all[list.id] = { title: list.title, owner: list.owner, at: Date.now() };
  store.set('visited', all);
}
function forgetVisited(id) {
  const all = visited();
  delete all[id];
  store.set('visited', all);
}

// ---------- API ----------

let lastFromCache = false; // true when the service worker answered from its offline copy

async function api(method, path, body, key) {
  const headers = { 'X-Guest-Token': guestToken() };
  if (key) headers['X-Edit-Key'] = key;
  if (body) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('Brak połączenia z serwerem');
  }
  lastFromCache = res.headers.get('X-From-Cache') === '1';
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Coś poszło nie tak'), { status: res.status });
  return data;
}

// Calls on the currently open list; keeps "reveal" so the answer matches what is shown.
function listApi(method, sub, body) {
  const q = state.reveal ? '?reveal=1' : '';
  return api(method, `/lists/${state.id}${sub}${q}`, body, state.key);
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

function confirmModal(title, text, ok, cancel = 'Anuluj') {
  return modal((done) => h('form', { onsubmit: (e) => { e.preventDefault(); done(true); } },
    h('h2', null, title),
    h('p', null, text),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => done(false) }, cancel),
      h('button', { type: 'submit', class: 'btn btn-primary' }, ok))));
}

function askName() {
  return modal((done) => {
    const input = h('input', { class: 'text-input', name: 'name', maxlength: '60', placeholder: 'np. Ania', autocomplete: 'given-name' });
    return h('form', { onsubmit: (e) => { e.preventDefault(); done(input.value.trim()); } },
      h('h2', null, 'Jak masz na imię?'),
      h('p', null, 'Inni goście zobaczą, kto zarezerwował prezent, żebyście nie kupili dwa razy tego samego. Właściciel listy tego nie zobaczy.'),
      input,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => done(null) }, 'Anuluj'),
        h('button', { type: 'submit', class: 'btn btn-primary' }, 'Rezerwuję')));
  });
}

async function copy(text, input) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Skopiowano ✦');
  } catch {
    if (input) { input.focus(); input.select(); }
    toast('Zaznaczono — skopiuj (Ctrl+C)');
  }
}

function copyRow(value) {
  const input = h('input', { class: 'text-input', value, readonly: true, onfocus: (e) => e.target.select() });
  return h('div', { class: 'copy-row' }, input,
    h('button', { type: 'button', class: 'btn btn-gold', onclick: () => copy(value, input) }, 'Kopiuj'));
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

// Put nodes on the page; nested arrays are flattened, null/false skipped.
function mount(...nodes) {
  app.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false));
}

function autosize(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}

// ---------- routing ----------

function route() {
  const m = location.pathname.match(/^\/l\/([A-Za-z0-9_-]+)\/?$/);
  if (m) showList(m[1]);
  else showHome();
}

function navigate(path) {
  history.pushState(null, '', path);
  route();
  scrollTo(0, 0);
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.origin !== location.origin) return;
  e.preventDefault();
  navigate(a.pathname);
});
addEventListener('popstate', route);

// ---------- home ----------

function showHome() {
  stopPolling();
  state.id = null;
  document.title = 'Marzenia — listy życzeń na Święta';
  const mine = Object.entries(owned());
  const others = Object.entries(visited())
    .filter(([id]) => !owned()[id])
    .sort((a, b) => b[1].at - a[1].at);

  const name = h('input', { class: 'text-input', name: 'owner', maxlength: '60', value: store.get('name', ''), placeholder: 'np. Ania', autocomplete: 'given-name' });
  const title = h('input', { class: 'text-input', name: 'title', maxlength: '120', placeholder: 'Moja lista życzeń' });

  async function create(e) {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      const owner = name.value.trim();
      if (owner) store.set('name', owner);
      const res = await api('POST', '/lists', { owner, title: title.value.trim() });
      saveOwned(res.id, res.editKey, title.value.trim());
      state.focusNew = true;
      navigate(`/l/${res.id}`);
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
    }
  }

  mount(
    h('p', { class: 'eyebrow' }, `Boże Narodzenie ${new Date().getFullYear()}`),
    h('h1', { class: 'home-title' }, 'Marzenia'),
    h('p', { class: 'home-sub' }, 'Listy życzeń pod choinkę. Zapisz, czego pragniesz, wyślij link bliskim — a oni po cichu zarezerwują prezenty.'),
    ornament(),
    h('form', { class: 'create-form', onsubmit: create },
      h('label', { class: 'field' }, h('span', null, 'Twoje imię'), name),
      h('label', { class: 'field' }, h('span', null, 'Nazwa listy'), title),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-primary' }, 'Stwórz listę ✦'))),
    h('h2', { class: 'section-title' }, 'Masz link do listy?'),
    openLinkForm(),
    mine.length ? [
      h('h2', { class: 'section-title' }, 'Twoje listy'),
      h('ul', { class: 'my-lists' }, mine.map(([id, v]) =>
        h('li', null, h('a', { href: `/l/${id}`, 'data-link': true }, v.title || 'Moja lista życzeń'), h('span', { class: 'who' }, 'edycja'))))
    ] : null,
    others.length ? [
      h('h2', { class: 'section-title' }, 'Listy bliskich'),
      h('ul', { class: 'my-lists' }, others.map(([id, v]) =>
        h('li', null, h('a', { href: `/l/${id}`, 'data-link': true }, v.title || 'Lista życzeń'), v.owner ? h('span', { class: 'who' }, v.owner) : null)))
    ] : null,
  );
}

// Open a list from a pasted link (handy in the installed app, which has no address bar).
function parseListLink(text) {
  const t = text.trim();
  if (/^[A-Za-z0-9_-]{8,16}$/.test(t)) return { id: t, key: null };
  try {
    const u = new URL(t, location.origin);
    const m = u.pathname.match(/^\/l\/([A-Za-z0-9_-]+)\/?$/);
    if (!m) return null;
    return { id: m[1], key: new URLSearchParams(u.hash.slice(1)).get('k') };
  } catch {
    return null;
  }
}

function openLinkForm() {
  const input = h('input', { class: 'text-input', inputmode: 'url', autocomplete: 'off', placeholder: 'Wklej link od bliskiej osoby albo swój link do edycji', 'aria-label': 'Link do listy' });
  return h('form', {
    class: 'open-link',
    onsubmit: (e) => {
      e.preventDefault();
      const link = parseListLink(input.value);
      if (!link) { toast('To nie wygląda na link do listy'); return; }
      navigate(`/l/${link.id}` + (link.key ? `#k=${link.key}` : ''));
    },
  }, input, h('button', { type: 'submit', class: 'btn btn-gold' }, 'Otwórz'));
}

// ---------- list page ----------

const state = {
  id: null, key: null, list: null,
  editing: null, reveal: false, preview: false,
  focusNew: false, poll: null, offline: false,
};

async function showList(id) {
  stopPolling();
  const hashKey = new URLSearchParams(location.hash.slice(1)).get('k');
  if (hashKey) {
    saveOwned(id, hashKey);
    // Keep the secret out of the address bar, so it isn't shared by accident.
    history.replaceState(null, '', location.pathname);
  }
  Object.assign(state, { id, key: owned()[id]?.key || null, list: null, editing: null, reveal: false, preview: false });
  mount(h('p', { class: 'loading' }, 'Wczytuję listę…'));
  try {
    await load();
  } catch (e) {
    renderError(e);
    return;
  }
  startPolling();
}

async function load() {
  const list = await listApi('GET', '');
  const fromCache = lastFromCache;
  if (state.id !== list.id) return; // user navigated away meanwhile
  if (state.key && !list.isOwner && !fromCache) { forgetOwned(list.id); state.key = null; }
  setList(list, fromCache);
}

function setList(list, fromCache = false) {
  state.list = list;
  state.offline = fromCache;
  if (list.isOwner) saveOwned(list.id, state.key, list.title);
  else rememberVisited(list);
  document.title = `${list.title} — Marzenia`;
  render();
}

function renderError(e) {
  if (e.status === 404) forgetVisited(state.id);
  mount(
    h('p', { class: 'eyebrow' }, 'Ups'),
    h('h1', { class: 'title' }, e.status === 404 ? 'Nie ma takiej listy' : 'Nie udało się wczytać listy'),
    h('p', { class: 'byline' }, e.status === 404 ? 'Może link jest niepełny albo lista została usunięta.'
      : !e.status ? 'Brak internetu, a tej listy nie ma jeszcze w pamięci tego urządzenia.' : e.message),
    ornament(),
    h('a', { class: 'btn btn-primary', href: '/', 'data-link': true }, 'Na stronę główną'));
}

function render() {
  const L = state.list;
  const active = document.activeElement;
  const keepNewFocus = (active && active.id === 'new-wish-input') || state.focusNew;
  const draft = $('#new-wish-input')?.value || '';
  mount(
    state.offline ? h('div', { class: 'banner offline' }, 'Brak internetu — to ostatnio zapisana wersja listy. Zmiany zapiszesz, gdy wróci połączenie.') : null,
    L.isOwner && !state.preview ? ownerView(L) : guestView(L));
  document.querySelectorAll('.title-input').forEach(autosize);
  const input = $('#new-wish-input');
  if (input) {
    input.value = draft;
    if (keepNewFocus) input.focus();
  }
  state.focusNew = false;
  const ed = $('.editor input[name="title"]');
  if (ed && !ed.dataset.focused) { ed.dataset.focused = '1'; ed.focus(); ed.select(); }
}

// ---- owner ----

function ownerView(L) {
  const shareUrl = `${location.origin}/l/${L.id}`;
  const editUrl = `${shareUrl}#k=${state.key}`;

  const title = h('textarea', {
    class: 'title-input', rows: '1', maxlength: '120', 'aria-label': 'Nazwa listy', value: L.title,
    oninput: (e) => autosize(e.target),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } },
    onchange: (e) => patchList({ title: e.target.value }),
  });
  const owner = h('input', {
    class: 'byline-input', maxlength: '60', placeholder: 'Twoje imię', 'aria-label': 'Twoje imię', value: L.owner,
    size: String(Math.max(8, L.owner.length + 1)),
    oninput: (e) => { e.target.size = Math.max(8, e.target.value.length + 1); },
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    onchange: (e) => patchList({ owner: e.target.value }),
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
    h('section', { class: 'panel' },
      h('h2', null, 'Wyślij bliskim'),
      h('p', null, 'Pod tym linkiem rodzina zobaczy listę i zarezerwuje prezenty. Ty nie zobaczysz, kto co kupuje — niespodzianka zostaje niespodzianką.'),
      copyRow(shareUrl),
      navigator.share ? h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => navigator.share({ title: L.title, text: `${L.title} 🎄`, url: shareUrl }).catch(() => {}) }, 'Udostępnij…')) : null),
    h('details', { class: 'panel secret' },
      h('summary', null, 'Twój prywatny link do edycji'),
      h('p', { style: 'margin-top:8px' }, 'Tylko dla Ciebie. Zachowaj go (np. wyślij sobie mailem), żeby edytować listę na innym urządzeniu. Nie wysyłaj go innym.'),
      copyRow(editUrl)),
    h('div', { class: 'footer-links' },
      h('button', { type: 'button', class: 'btn-link', onclick: () => { state.preview = true; state.editing = null; render(); scrollTo(0, 0); } }, 'Zobacz, jak widzą to goście'),
      h('button', { type: 'button', class: 'btn-link', onclick: toggleReveal }, state.reveal ? 'Ukryj rezerwacje' : 'Pokaż rezerwacje (spoiler!)'),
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
  const c = state.reveal ? it.claim : null;
  const tool = (label, title, onclick, opts = {}) =>
    h('button', { type: 'button', class: 'icon-btn' + (opts.danger ? ' danger' : ''), title, 'aria-label': title, disabled: !!opts.disabled, onclick }, label);
  return h('li', { class: 'wish' + (c ? ' claimed' : '') + (c?.status === 'bought' ? ' bought' : '') },
    h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, '✦'),
    h('div', {
      class: 'wish-main',
      onclick: (e) => { if (!e.target.closest('a')) { state.editing = it.id; render(); } },
    },
      h('div', { class: 'wish-title' }, it.title),
      it.note ? h('p', { class: 'wish-note' }, it.note) : null,
      itemMeta(it, false),
      state.reveal ? h('div', { class: 'claim-status' + (c?.status === 'bought' ? ' done' : '') },
        !c ? 'jeszcze wolne'
          : (c.status === 'bought' ? 'Prezent gotowy ✓' : 'Zarezerwowane') + (c.name ? ` · ${c.name}` : '')) : null),
    h('div', { class: 'wish-tools' },
      tool('↑', 'Przesuń wyżej', () => move(i, -1), { disabled: i === 0 }),
      tool('↓', 'Przesuń niżej', () => move(i, 1), { disabled: i === n - 1 }),
      tool('✎', 'Edytuj', () => { state.editing = it.id; render(); }),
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

  async function save(e) {
    e.preventDefault();
    try {
      const list = await listApi('PATCH', `/items/${it.id}`, {
        title: title.value, url: kind === 'link' ? url.value : '', note: note.value,
      });
      state.editing = null;
      state.focusNew = true;
      setList(list);
    } catch (err) {
      toast(err.message);
    }
  }
  const cancel = () => { state.editing = null; render(); };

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
  async function add(input) {
    const text = input.value.trim();
    if (!text) return;
    const m = text.match(URL_RE);
    const rest = m ? text.replace(m[0], '').replace(/\s+/g, ' ').replace(/^[\s,:–—-]+|[\s,:–—-]+$/g, '') : text;
    const guessed = !!m && !rest;
    const body = { title: rest || titleFromUrl(m[0]), url: m ? m[0] : '' };
    input.disabled = true;
    try {
      const list = await listApi('POST', '/items', body);
      input.value = '';
      if (guessed) {
        // Name guessed from the link — open the editor so it can be corrected.
        state.editing = list.items[list.items.length - 1].id;
        toast('Dodano — popraw nazwę, jeśli trzeba');
      } else {
        state.focusNew = true;
      }
      setList(list);
    } catch (err) {
      toast(err.message);
    } finally {
      input.disabled = false;
      if (!state.editing) input.focus();
    }
  }
  return [
    h('div', { class: 'new-wish' },
      h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, '+'),
      h('input', {
        id: 'new-wish-input', maxlength: '2000', autocomplete: 'off', 'aria-label': 'Nowe życzenie',
        placeholder: 'Napisz życzenie albo wklej link…',
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add(e.target); } },
      })),
    h('p', { class: 'new-wish-help' }, 'Enter dodaje. Kliknij życzenie, żeby dopisać szczegóły.'),
  ];
}

async function patchList(body) {
  try { setList(await listApi('PATCH', '', body)); toast('Zapisano'); } catch (e) { toast(e.message); }
}

async function move(i, d) {
  const ids = state.list.items.map((x) => x.id);
  [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
  try { setList(await listApi('PUT', '/order', { order: ids })); } catch (e) { toast(e.message); }
}

async function removeItem(it) {
  if (!(await confirmModal('Usunąć życzenie?', `„${it.title}” zniknie z listy.`, 'Usuń'))) return;
  try { setList(await listApi('DELETE', `/items/${it.id}`)); toast('Usunięto'); } catch (e) { toast(e.message); }
}

async function toggleReveal() {
  if (!state.reveal && !(await confirmModal('Na pewno?', 'Zobaczysz, które prezenty ktoś już zarezerwował. Niespodzianka może być mniejsza!', 'Pokaż', 'Nie, wolę niespodziankę'))) return;
  state.reveal = !state.reveal;
  try { await load(); } catch (e) { toast(e.message); }
}

async function deleteList() {
  if (!(await confirmModal('Usunąć całą listę?', 'Lista zniknie na zawsze, także dla osób, którym ją wysłano.', 'Usuń listę'))) return;
  try {
    await listApi('DELETE', '');
    forgetOwned(state.id);
    toast('Lista usunięta');
    navigate('/');
  } catch (e) { toast(e.message); }
}

// ---- guest ----

function guestView(L) {
  const preview = L.isOwner;
  const items = L.items;
  const taken = items.filter((i) => i.claim).length;
  const who = L.owner || 'autor listy';
  return [
    preview ? h('div', { class: 'banner' },
      'Tak widzą Twoją listę goście (rezerwacje są ukryte). ',
      h('button', { type: 'button', class: 'btn-link', onclick: () => { state.preview = false; render(); } }, 'Wróć do edycji')) : null,
    h('p', { class: 'eyebrow' }, 'Lista życzeń'),
    h('h1', { class: 'title' }, L.title),
    L.owner ? h('p', { class: 'byline' }, 'od ', L.owner) : null,
    ornament(),
    items.length
      ? h('p', { class: 'hint' }, `Kliknij „Kupię to”, żeby zarezerwować prezent. Inni zobaczą, że jest zajęty, a ${who} się nie dowie.`)
      : h('p', { class: 'empty' }, 'Ta lista jest jeszcze pusta — zajrzyj później.'),
    h('ol', { class: 'wishes' }, items.map((it) => guestItem(it, preview))),
    items.length && !preview ? h('p', { class: 'hint', style: 'margin-top:18px' },
      taken === items.length ? 'Wszystko już zarezerwowane ✦' : `Zarezerwowane: ${taken} z ${items.length}`) : null,
    h('div', { class: 'footer-links' },
      h('a', { class: 'btn-link', href: '/', 'data-link': true }, 'Stwórz własną listę')),
  ];
}

function guestItem(it, preview) {
  const c = it.claim;
  const bought = c?.status === 'bought';
  let claim;
  if (preview) {
    claim = h('div', { class: 'claim' }, h('button', { type: 'button', class: 'btn btn-claim btn-small', disabled: true }, 'Kupię to'));
  } else if (!c) {
    claim = h('div', { class: 'claim' }, h('button', { type: 'button', class: 'btn btn-claim btn-small', onclick: () => setClaim(it, 'reserved') }, 'Kupię to'));
  } else if (c.mine) {
    claim = h('div', { class: 'claim' },
      h('span', { class: 'claim-status mine' + (bought ? ' done' : '') }, bought ? 'Prezent gotowy ✓ (Ty)' : 'Rezerwujesz to Ty'),
      h('span', { class: 'claim-actions' },
        bought ? null : h('button', { type: 'button', class: 'btn btn-gold btn-small', title: 'Kupione albo zrobione własnoręcznie', onclick: () => setClaim(it, 'bought') }, 'Gotowe ✓'),
        h('button', { type: 'button', class: 'btn-link', onclick: () => unclaim(it, bought) }, bought ? 'cofnij' : 'zwolnij')));
  } else {
    claim = h('div', { class: 'claim' },
      h('span', { class: 'claim-status' + (bought ? ' done' : '') },
        (bought ? 'Prezent gotowy ✓' : 'Zarezerwowane') + (c.name ? ` · ${c.name}` : '')));
  }
  return h('li', { class: 'wish' + (c ? ' claimed' : '') + (bought ? ' bought' : '') },
    h('span', { class: 'wish-bullet', 'aria-hidden': 'true' }, bought ? '✓' : '✦'),
    h('div', { class: 'wish-main' },
      h('div', { class: 'wish-title' }, it.title),
      it.note ? h('p', { class: 'wish-note' }, it.note) : null,
      itemMeta(it, true)),
    claim);
}

async function setClaim(it, status) {
  let name = store.get('name', '');
  if (status === 'reserved' && !name && !store.get('nameAsked', false)) {
    const answer = await askName();
    if (answer === null) return;
    name = answer;
    store.set('nameAsked', true);
    if (name) store.set('name', name);
  }
  try {
    setList(await listApi('POST', `/items/${it.id}/claim`, { status, name }));
    toast(status === 'bought' ? 'Prezent gotowy! ✦' : 'Zarezerwowane — dziękujemy! ✦');
  } catch (e) {
    toast(e.message);
    if (e.status === 409) load().catch(() => {});
  }
}

async function unclaim(it, bought) {
  if (bought && !(await confirmModal('Cofnąć?', 'Prezent wróci na listę jako wolny.', 'Cofnij'))) return;
  try {
    setList(await listApi('DELETE', `/items/${it.id}/claim`));
    toast('Zwolnione');
  } catch (e) { toast(e.message); }
}

// ---------- keep guests' view fresh ----------

function startPolling() {
  stopPolling();
  state.poll = setInterval(refresh, 20000);
}
function stopPolling() {
  clearInterval(state.poll);
  state.poll = null;
}
function refresh() {
  if (!state.id || !state.list || document.hidden || state.editing || $('#modal').open) return;
  if (state.list.isOwner && !state.reveal) return; // nothing changes for the owner unless revealed
  const a = document.activeElement;
  if (a && a.matches('input, textarea') && a.closest('#app')) return;
  load().catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

// ---------- start ----------

$('#tree').innerHTML = treeSVG();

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
if (iOS && !standalone()) installBtn.hidden = false;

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
    h('p', null, 'Aplikacja na iPhonie ma osobną pamięć. Swoją listę otworzysz w niej, wklejając prywatny link do edycji na stronie głównej.'),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn-primary' }, 'Rozumiem'))));
}

// Offline support + updates.
if ('serviceWorker' in navigator) {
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
      const reg = await navigator.serviceWorker.register('/sw.js');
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

addEventListener('offline', () => toast('Brak internetu'));
addEventListener('online', () => {
  if (state.id && state.list && !state.editing) load().catch(() => {});
});

route();
