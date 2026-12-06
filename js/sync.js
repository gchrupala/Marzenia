// Shared reservations, with no account and no server of our own.
//
// Each guest's device publishes its own reservations for a list as one small note to a
// few public Nostr relays: independent servers that anyone may use to pass notes on.
// The note is encrypted with a key made from the list's id, which only the links carry
// (every link, old ones too), so the relays see noise. Every device reads everyone's
// notes and works out who has what: the earliest reservation of a wish wins.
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
const KIND = 30078; // NIP-78 app data: relays keep only the newest note per device and list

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

const enabled = () => !!(secp && window.WebSocket && window.crypto && crypto.subtle);

// This device's identity on the relays: a random key, nothing to do with the person.
function secretKey() {
  let h = localStorage.getItem('marzenia.nostrKey');
  if (!/^[0-9a-f]{64}$/.test(h || '')) {
    h = hex(secp.utils.randomSecretKey());
    localStorage.setItem('marzenia.nostrKey', h);
  }
  return unhex(h);
}
let pub = null;
const me = () => pub || (pub = hex(secp.schnorr.getPublicKey(secretKey())));

// From the list's id: a public label for its notes and the secret key for their contents.
// The id is short, so the key is made slowly on purpose (PBKDF2): guessing ids from the
// labels on the relays would take far too long.
const keyCache = new Map();
async function listKeys(id) {
  if (!keyCache.has(id)) {
    keyCache.set(id, (async () => {
      const base = await crypto.subtle.importKey('raw', te.encode(id), 'PBKDF2', false, ['deriveBits']);
      const k = hex(new Uint8Array(await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('marzenia/reservations/v1'), iterations: 300000 }, base, 256)));
      const d = hex(await sha256(te.encode('marzenia/d/' + k)));
      const aes = await crypto.subtle.importKey('raw', await sha256(te.encode('marzenia/aes/' + k)), 'AES-GCM', false, ['encrypt', 'decrypt']);
      return { d, aes };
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

async function sign(d, content) {
  // A newer note must have a later time, even within one second.
  const last = Number(localStorage.getItem('marzenia.nostrAt')) || 0;
  const ev = { pubkey: me(), created_at: Math.max(Math.floor(Date.now() / 1000), last + 1), kind: KIND, tags: [['d', d]], content };
  localStorage.setItem('marzenia.nostrAt', String(ev.created_at));
  ev.id = hex(await sha256(te.encode(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]))));
  ev.sig = hex(await secp.schnorr.signAsync(unhex(ev.id), secretKey()));
  return ev;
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

// ---------- following one list ----------

let session = null;

// Follow the reservations of the list with id k. own() gives this device's state;
// onChange({ best, ok }) runs whenever something changes (ok: a relay answers);
// firstSync(note) once the relays have answered, with this device's last note on them.
async function watch(k, own, onChange, firstSync) {
  stop();
  const s = session = { k, own, onChange, firstSync, notes: new Map(), mineSeen: 0, mine: null, sockets: [], ok: null, checked: false, waiters: [] };
  Object.assign(s, await listKeys(k));
  if (session !== s) return;
  for (const url of RELAYS) connect(s, url, 0);
  setTimeout(() => { if (session === s && s.ok === null) { s.ok = false; emit(s); } }, 8000);
}

function stop() {
  if (!session) return;
  const s = session;
  session = null;
  const close = () => { for (const sock of s.sockets) { sock.closed = true; try { sock.ws.close(); } catch { /* already closed */ } } };
  // A note still on its way is delivered first (or given up after the usual wait).
  if (s.waiters.length) s.waiters.push(close);
  else close();
}

function emit(s) {
  if (session === s) s.onChange({ best: merge(s.notes, clean(s.own())), ok: s.ok });
}

function updateOk(s) {
  const ok = s.sockets.some((x) => x.open && x.synced);
  if (ok !== s.ok && (ok || s.sockets.every((x) => !x.open || x.synced))) { s.ok = ok; emit(s); }
}

function connect(s, url, tries) {
  let ws;
  try { ws = new WebSocket(url); } catch { return; }
  const sock = { url, ws, open: false, synced: false, myAt: 0 };
  s.sockets.push(sock);
  ws.onopen = () => {
    sock.open = true;
    ws.send(JSON.stringify(['REQ', 'm', { kinds: [KIND], '#d': [s.d] }]));
  };
  ws.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg[0] === 'EVENT' && msg[2]) receive(s, sock, msg[2]);
    else if (msg[0] === 'EOSE') { sock.synced = true; tries = 0; updateOk(s); afterSync(s, sock); }
    else if (msg[0] === 'OK' && msg[2] === true && s.mine && msg[1] === s.mine.id) {
      sock.myAt = s.mine.created_at;
      settle(s, true);
    }
  };
  ws.onclose = () => {
    sock.open = false;
    s.sockets = s.sockets.filter((x) => x !== sock);
    if (!s.sockets.length) settle(s, false); // nobody left to take the note
    updateOk(s);
    if (sock.closed || session !== s) return;
    // Try again later, less and less often.
    setTimeout(() => { if (session === s) connect(s, url, tries + 1); }, Math.min(120000, 4000 * 2 ** tries) + Math.random() * 2000);
  };
  ws.onerror = () => { /* onclose follows */ };
}

async function receive(s, sock, ev) {
  if (ev.kind !== KIND || typeof ev.pubkey !== 'string' || !Array.isArray(ev.tags)) return;
  if (!ev.tags.some((t) => t[0] === 'd' && t[1] === s.d)) return;
  if (ev.pubkey === me()) {
    sock.myAt = Math.max(sock.myAt, ev.created_at);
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
    if (sock.myAt < s.mine.created_at) send(sock, s.mine);
    return;
  }
  if (s.checked) return;
  s.checked = true;
  // First relay to answer: if the relays do not have what this device has, publish it.
  await new Promise((ok) => setTimeout(ok, 1200)); // let the others answer too
  if (session !== s || s.mine) return;
  if (s.firstSync) s.firstSync(s.mineData || null);
  emit(s);
  const own = clean(s.own());
  const empty = !Object.keys(own.m).length && !Object.keys(own.x).length;
  const have = s.mineData;
  if (have ? JSON.stringify(have) !== JSON.stringify(own) : !empty) save(s.k);
}

function send(sock, ev) {
  if (sock.open) sock.ws.send(JSON.stringify(['EVENT', ev]));
}

// Publish this device's state for the list being followed; true once any relay has it
// (relays still connecting get it as soon as they have answered, see afterSync).
async function save(k) {
  const s = session;
  if (!s || s.k !== k) return false;
  const ev = await sign(s.d, await seal(s.aes, clean(s.own())));
  if (session !== s) return false;
  s.mine = ev;
  emit(s);
  // Saves still waiting are answered with this newer note, which includes their changes.
  const ok = await new Promise((resolve) => {
    if (!s.sockets.length) return resolve(false);
    s.waiters.push(resolve);
    clearTimeout(s.timer);
    s.timer = setTimeout(() => settle(s, false), 8000);
    for (const sock of s.sockets) if (sock.synced) send(sock, ev);
  });
  if (!ok && s.mine === ev) { s.mine = null; s.checked = false; } // check again once relays answer
  return ok;
}

function settle(s, ok) {
  clearTimeout(s.timer);
  for (const resolve of s.waiters.splice(0)) resolve(ok);
}

const refresh = () => { if (session) emit(session); };

window.MarzeniaSync = { enabled, me, watch, stop, save, refresh };
})();
