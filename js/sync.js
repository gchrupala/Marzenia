// Sharing without accounts and without a server of our own: notes on public Nostr relays
// (independent servers that anyone may use to pass notes on).
//
// - Reservations: each guest's device publishes its own reservations for a list as one
//   note; every device reads everyone's notes and works out who has what (the earliest
//   reservation of a wish wins).
// - The list itself: the owner publishes each new version, signed with the list's own
//   key; guests take only versions signed with that key.
//
// Everything is encrypted with a key made from the list's id, which only the links carry
// (every link, old ones too), so the relays see noise.
(function () {
'use strict';

const RELAYS = [
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.nostr.net',
  'wss://nostr.mom',
  'wss://offchain.pub',
  'wss://relay.snort.social',
];
const KIND = 30078; // NIP-78 app data: relays keep only the newest note per author and label

const secp = window.nobleSecp256k1;
const te = new TextEncoder();
const td = new TextDecoder();
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));
const b64 = {
  enc: (u8) => { let s = ''; for (const c of u8) s += String.fromCharCode(c); return btoa(s); },
  dec: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
};
const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const HEX64 = /^[0-9a-f]{64}$/;

const enabled = () => !!(secp && window.WebSocket && window.crypto && crypto.subtle);

// ---------- keys ----------

// This device's identity for reservations: a random key, nothing to do with the person.
function deviceKey() {
  let h = localStorage.getItem('marzenia.nostrKey');
  if (!HEX64.test(h || '')) {
    h = hex(secp.utils.randomSecretKey());
    localStorage.setItem('marzenia.nostrKey', h);
  }
  return h;
}
const pubCache = new Map();
function pubOf(sk) {
  if (!pubCache.has(sk)) pubCache.set(sk, hex(secp.schnorr.getPublicKey(unhex(sk))));
  return pubCache.get(sk);
}
const me = () => pubOf(deviceKey());
const newListKey = () => hex(secp.utils.randomSecretKey());

// From the list's id: public labels for its notes and the secret key for their contents.
// The id is short, so the key is made slowly on purpose (PBKDF2): guessing ids from the
// labels on the relays would take far too long.
const keyCache = new Map();
function listKeys(id) {
  if (!keyCache.has(id)) {
    keyCache.set(id, (async () => {
      const base = await crypto.subtle.importKey('raw', te.encode(id), 'PBKDF2', false, ['deriveBits']);
      const k = hex(new Uint8Array(await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('marzenia/reservations/v1'), iterations: 300000 }, base, 256)));
      return {
        rd: hex(await sha256(te.encode('marzenia/d/' + k))), // reservations
        ld: hex(await sha256(te.encode('marzenia/list/' + k))), // the list
        aes: await crypto.subtle.importKey('raw', await sha256(te.encode('marzenia/aes/' + k)), 'AES-GCM', false, ['encrypt', 'decrypt']),
      };
    })());
  }
  return keyCache.get(id);
}

async function seal(aes, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, te.encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64.enc(out);
}

async function unseal(aes, text) {
  const raw = b64.dec(text);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, aes, raw.slice(12));
  return JSON.parse(td.decode(pt));
}

const idOf = async (ev) => hex(await sha256(te.encode(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]))));

async function sign(sk, d, content) {
  const pubkey = pubOf(sk);
  // A newer note must have a later time, even within one second.
  const atKey = pubkey === me() ? 'marzenia.nostrAt' : 'marzenia.nostrAt.' + pubkey.slice(0, 16);
  const last = Number(localStorage.getItem(atKey)) || 0;
  const ev = { pubkey, created_at: Math.max(Math.floor(Date.now() / 1000), last + 1), kind: KIND, tags: [['d', d]], content };
  localStorage.setItem(atKey, String(ev.created_at));
  ev.id = await idOf(ev);
  ev.sig = hex(await secp.schnorr.signAsync(unhex(ev.id), unhex(sk)));
  return ev;
}

async function verify(ev) {
  try {
    return HEX64.test(ev.pubkey) && typeof ev.sig === 'string' && ev.id === (await idOf(ev)) &&
      (await secp.schnorr.verifyAsync(unhex(ev.sig), unhex(ev.id), unhex(ev.pubkey)));
  } catch { return false; }
}

const hasLabel = (ev, d) => ev && ev.kind === KIND && Array.isArray(ev.tags) && ev.tags.some((t) => t[0] === 'd' && t[1] === d);

// ---------- connections to the relays (shared by everything) ----------

const socks = new Map(); // url → { ws, open, synced: Set(subscription id) }
const subs = new Map(); // id → { filter, onEvent(ev, sock), onEose(sock) }
const outbox = new Map(); // note id → { ev, done(ok) }
const listeners = new Set(); // told when connections change
let subCount = 0;

const busy = () => subs.size > 0 || outbox.size > 0;
const changed = () => { for (const f of listeners) f(); };
const anyOpen = () => [...socks.values()].some((x) => x.open);

function connectAll() {
  for (const url of RELAYS) if (!socks.has(url)) connect(url, 0);
}

function connect(url, tries) {
  let ws;
  try { ws = new WebSocket(url); } catch { return; }
  const sock = { url, ws, open: false, synced: new Set() };
  socks.set(url, sock);
  ws.onopen = () => {
    sock.open = true;
    for (const [id, sub] of subs) ws.send(JSON.stringify(['REQ', id, sub.filter]));
    for (const o of outbox.values()) ws.send(JSON.stringify(['EVENT', o.ev]));
    changed();
  };
  ws.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (!Array.isArray(msg)) return;
    const sub = subs.get(msg[1]);
    if (msg[0] === 'EVENT' && sub && msg[2]) sub.onEvent(msg[2], sock);
    else if (msg[0] === 'EOSE' && sub) { tries = 0; sock.synced.add(msg[1]); sub.onEose(sock); changed(); }
    else if (msg[0] === 'OK' && msg[2] === true) outbox.get(msg[1])?.done(true);
  };
  ws.onclose = () => {
    sock.open = false;
    if (socks.get(url) === sock) socks.delete(url);
    if (!socks.size) for (const o of [...outbox.values()]) o.done(false); // nobody left to take them
    changed();
    if (sock.closing) return;
    // Try again later, less and less often, while there is something to do.
    setTimeout(() => { if (busy() && !socks.has(url)) connect(url, tries + 1); }, Math.min(120000, 4000 * 2 ** tries) + Math.random() * 2000);
  };
  ws.onerror = () => { /* onclose follows */ };
}

// Close the connections a little after the last thing using them ends.
function idle() {
  setTimeout(() => {
    if (busy()) return;
    for (const sock of socks.values()) { sock.closing = true; try { sock.ws.close(); } catch { /* closed */ } }
    socks.clear();
  }, 3000);
}

function subscribe(filter, onEvent, onEose) {
  const id = 'm' + (++subCount);
  subs.set(id, { filter, onEvent, onEose });
  connectAll();
  for (const sock of socks.values()) if (sock.open) sock.ws.send(JSON.stringify(['REQ', id, filter]));
  return {
    synced: () => [...socks.values()].some((x) => x.open && x.synced.has(id)),
    close() {
      subs.delete(id);
      for (const sock of socks.values()) {
        sock.synced.delete(id);
        if (sock.open) sock.ws.send(JSON.stringify(['CLOSE', id]));
      }
      idle();
    },
  };
}

// Resolves to true once any relay has the note (relays still connecting get it too),
// false if none has it within 8 seconds.
function publish(ev) {
  return new Promise((resolve) => {
    const o = {
      ev,
      done(ok) {
        if (outbox.get(ev.id) !== o) return;
        outbox.delete(ev.id);
        clearTimeout(o.timer);
        resolve(ok);
        idle();
      },
    };
    outbox.set(ev.id, o);
    o.timer = setTimeout(() => o.done(false), 8000);
    connectAll();
    for (const sock of socks.values()) if (sock.open) sock.ws.send(JSON.stringify(['EVENT', ev]));
  });
}

const sendTo = (sock, ev) => { if (sock.open) sock.ws.send(JSON.stringify(['EVENT', ev])); };

// ---------- reservations ----------

// A note's contents: { n: name, m: { wish: [status 'r'|'b', time] }, x: { wish: time } }
// (x: "the reservations of this wish made until then are out of date").
function clean(data) {
  const out = { n: '', m: {}, x: {} };
  if (!data || typeof data !== 'object') return out;
  if (typeof data.n === 'string') out.n = data.n.slice(0, 60);
  for (const [w, v] of Object.entries(data.m || {}).slice(0, 300)) {
    if (Array.isArray(v) && (v[0] === 'r' || v[0] === 'b') && Number.isFinite(v[1])) out.m[w] = [v[0], v[1]];
  }
  for (const [w, v] of Object.entries(data.x || {}).slice(0, 300)) {
    if (Number.isFinite(v)) out.x[w] = v;
  }
  return out;
}

// Who has each wish, from everyone's notes (this device's own state counts as its note).
function merge(notes, own) {
  const all = new Map(notes);
  all.set(me(), own);
  const stale = {};
  for (const data of all.values()) {
    for (const [w, t] of Object.entries(data.x)) stale[w] = Math.max(stale[w] || 0, t);
  }
  const best = {};
  for (const [p, data] of all) {
    for (const [w, [s, t]] of Object.entries(data.m)) {
      if (t <= (stale[w] || 0)) continue;
      const b = best[w];
      if (!b || t < b.t || (t === b.t && p < b.p)) best[w] = { p, s, t, n: data.n };
    }
  }
  return best;
}

let res = null; // the list whose reservations are followed

// Follow the reservations of list `id`. own() gives this device's state; onChange({ best,
// ok }) runs whenever something changes (ok: a relay answers); firstSync(note) once the
// relays have answered, with this device's last note on them.
async function watch(id, own, onChange, firstSync) {
  stop();
  const s = res = { id, own, onChange, firstSync, notes: new Map(), mineSeen: 0, mineData: null, mine: null, seenBy: new Map(), ok: null, checked: false };
  const keys = await listKeys(id);
  if (res !== s) return;
  s.d = keys.rd;
  s.aes = keys.aes;
  s.onConn = () => updateOk(s);
  listeners.add(s.onConn);
  s.sub = subscribe({ kinds: [KIND], '#d': [s.d] }, (ev, sock) => receive(s, sock, ev), (sock) => afterSync(s, sock));
  setTimeout(() => { if (res === s && s.ok === null) { s.ok = false; emit(s); } }, 8000);
}

// Stop following (a note still on its way is delivered all the same).
function stop() {
  if (!res) return;
  const s = res;
  res = null;
  listeners.delete(s.onConn);
  if (s.sub) s.sub.close();
}

function emit(s) {
  if (res === s) s.onChange({ best: merge(s.notes, clean(s.own())), ok: s.ok });
}

function updateOk(s) {
  if (!s.sub) return;
  if (s.sub.synced()) {
    if (s.ok !== true) { s.ok = true; emit(s); }
  } else if (s.ok !== false && !anyOpen() && (s.ok === true || !socks.size)) {
    s.ok = false;
    emit(s);
  }
}

async function receive(s, sock, ev) {
  if (typeof ev.pubkey !== 'string' || !hasLabel(ev, s.d)) return;
  if (ev.pubkey === me()) {
    s.seenBy.set(sock, Math.max(s.seenBy.get(sock) || 0, ev.created_at));
    if (ev.created_at > s.mineSeen) {
      s.mineSeen = ev.created_at;
      try { s.mineData = clean(await unseal(s.aes, ev.content)); } catch { /* not ours */ }
    }
    return;
  }
  const prev = s.notes.get(ev.pubkey);
  if (prev && prev.at >= ev.created_at) return;
  let data;
  try { data = clean(await unseal(s.aes, ev.content)); } catch { return; } // not made with this list's key
  const now = s.notes.get(ev.pubkey);
  if (now && now.at >= ev.created_at) return;
  s.notes.set(ev.pubkey, Object.assign(data, { at: ev.created_at }));
  emit(s);
}

// Once a relay has sent what it has: make sure it also has this device's newest note.
async function afterSync(s, sock) {
  if (s.mine) {
    if ((s.seenBy.get(sock) || 0) < s.mine.created_at) sendTo(sock, s.mine);
    return;
  }
  if (s.checked) return;
  s.checked = true;
  // First relay to answer: if the relays do not have what this device has, publish it.
  await new Promise((ok) => setTimeout(ok, 1200)); // let the others answer too
  if (res !== s || s.mine) return;
  if (s.firstSync) s.firstSync(s.mineData || null);
  emit(s);
  const own = clean(s.own());
  const empty = !Object.keys(own.m).length && !Object.keys(own.x).length;
  if (s.mineData ? JSON.stringify(s.mineData) !== JSON.stringify(own) : !empty) save(s.id);
}

// Publish this device's reservations of list `id` (the one followed); true once a relay
// has them, or a newer note that includes them.
async function save(id) {
  const s = res;
  if (!s || s.id !== id || !s.d) return false;
  const ev = await sign(deviceKey(), s.d, await seal(s.aes, clean(s.own())));
  s.mine = ev;
  emit(s);
  const p = s.lastSave = publish(ev).then((ok) => {
    if (s.lastSave !== p) return ok || s.lastSave; // superseded: the newer note decides
    if (!ok && s.mine === ev) { s.mine = null; s.checked = false; } // check again once relays answer
    return ok;
  });
  return p;
}

const refresh = () => { if (res) emit(res); };

// ---------- the list itself ----------

const listAt = new Map(); // label → time of the last version of that list published here

// Publish a version of a list (owner only: sk is the list's own key); true once a relay has it.
async function publishList(id, sk, data) {
  const { ld, aes } = await listKeys(id);
  const ev = await sign(sk, ld, await seal(aes, data));
  listAt.set(ld, Math.max(listAt.get(ld) || 0, ev.created_at));
  return publish(ev);
}

let lst = null; // the list whose versions are followed

// Follow the versions of list `id` signed by `author` (the list's public key from the link;
// for older links without one, the first author seen is trusted). Versions are told apart
// by data.u (when the list was changed). onReady(data, author, superseded) once relays have
// answered, with the newest version or null; onList(data, author, superseded) for every newer
// version after that (superseded: this device has since published a later note of the list,
// which replaced that version on the relays). onConn(ok) when the connection changes.
async function followList(id, author, onList, onReady, onConn) {
  unfollowList();
  const s = lst = { id, author: HEX64.test(author || '') ? author : '', best: -1, ready: false, ok: null };
  const { ld, aes } = await listKeys(id);
  if (lst !== s) return;
  const filter = { kinds: [KIND], '#d': [ld] };
  if (s.author) filter.authors = [s.author];
  let newest = null;
  let newestAt = 0;
  const version = (data) => (data && Number.isFinite(data.u) ? data.u : 0);
  const status = () => {
    const ok = s.sub.synced() ? true : (!anyOpen() && (s.ok === true || !socks.size) ? false : s.ok);
    if (ok !== s.ok) { s.ok = ok; if (onConn) onConn(ok); }
  };
  s.onConn = () => { if (lst === s) status(); };
  listeners.add(s.onConn);
  const seen = new Set();
  s.sub = subscribe(filter, async (ev) => {
    if (!hasLabel(ev, ld) || (s.author && ev.pubkey !== s.author) || seen.has(ev.id)) return;
    seen.add(ev.id);
    if (!(await verify(ev))) return;
    let data;
    try { data = await unseal(aes, ev.content); } catch { return; }
    if (lst !== s || (s.author && ev.pubkey !== s.author) || !data || typeof data !== 'object' || version(data) <= s.best) return;
    s.author = ev.pubkey;
    s.best = version(data);
    newest = data;
    newestAt = ev.created_at;
    if (s.ready) onList(data, s.author, ev.created_at < (listAt.get(ld) || 0));
  }, () => {
    if (s.ready) return;
    s.ready = true;
    setTimeout(() => { if (lst === s) onReady(newest, s.author, !!newest && newestAt < (listAt.get(ld) || 0)); }, 800); // let the others answer too
  });
  setTimeout(() => { if (lst === s && s.ok === null) { s.ok = false; if (onConn) onConn(false); } }, 8000);
}

function unfollowList() {
  if (!lst) return;
  const s = lst;
  lst = null;
  listeners.delete(s.onConn);
  if (s.sub) s.sub.close();
}

window.MarzeniaSync = { enabled, me, pubOf, newListKey, watch, stop, save, refresh, publishList, followList, unfollowList };
})();
