// Marzenia — serwer list życzeń. Bez zależności: Node 18+.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'lists.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 32 * 1024;
const MAX_ITEMS = 300;

// ---------- storage ----------

let db = { lists: {} };
try {
  db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}

let writing = Promise.resolve();
function save() {
  // Serialize writes; write to temp file then rename (atomic on POSIX).
  writing = writing.then(async () => {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(db));
    await fsp.rename(tmp, DATA_FILE);
  }).catch((e) => console.error('Zapis nieudany:', e));
  return writing;
}

// ---------- helpers ----------

const id = (bytes) => crypto.randomBytes(bytes).toString('base64url');

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function str(v, max) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function text(v, max) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\r\n?/g, '\n').trim().slice(0, max);
}

function cleanUrl(v) {
  const s = str(v, 2000);
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href;
  } catch {
    return null;
  }
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Za dużo danych')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'Niepoprawny JSON')); }
    });
    req.on('error', reject);
  });
}

function getList(listId) {
  const list = Object.prototype.hasOwnProperty.call(db.lists, listId) ? db.lists[listId] : null;
  if (!list) throw new HttpError(404, 'Nie ma takiej listy');
  return list;
}

function isOwner(req, list) {
  return safeEqual(req.headers['x-edit-key'], list.editKey);
}

function requireOwner(req, list) {
  if (!isOwner(req, list)) throw new HttpError(403, 'Brak uprawnień do edycji');
}

function getItem(list, itemId) {
  const item = list.items.find((i) => i.id === itemId);
  if (!item) throw new HttpError(404, 'Nie ma takiego życzenia');
  return item;
}

// Public representation of a list. Claim tokens never leave the server.
// The owner does not see claims unless they explicitly ask (spoilers!).
function view(req, list, url) {
  const owner = isOwner(req, list);
  const reveal = owner && url.searchParams.get('reveal') === '1';
  const guestToken = req.headers['x-guest-token'];
  return {
    id: list.id,
    title: list.title,
    owner: list.owner,
    createdAt: list.createdAt,
    isOwner: owner,
    items: list.items.map((i) => {
      const out = {
        id: i.id, title: i.title, url: i.url, note: i.note,
        createdAt: i.createdAt, updatedAt: i.updatedAt,
      };
      if (!owner || reveal) {
        out.claim = i.claim
          ? {
              status: i.claim.status,
              name: i.claim.name,
              at: i.claim.at,
              mine: !owner && !!guestToken && safeEqual(guestToken, i.claim.token),
            }
          : null;
      }
      return out;
    }),
  };
}

function itemFields(body, partial) {
  const out = {};
  if (!partial || 'title' in body) {
    out.title = str(body.title, 200);
    if (!out.title) throw new HttpError(400, 'Życzenie musi mieć nazwę');
  }
  if (!partial || 'url' in body) {
    const u = cleanUrl(body.url);
    if (u === null) throw new HttpError(400, 'Niepoprawny link');
    out.url = u;
  }
  if (!partial || 'note' in body) out.note = text(body.note, 1000);
  return out;
}

// ---------- API ----------

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // drop "api"
  const m = req.method;

  // POST /api/lists
  if (parts.length === 1 && parts[0] === 'lists' && m === 'POST') {
    const body = await readBody(req);
    const list = {
      id: id(8),
      editKey: id(18),
      title: str(body.title, 120) || 'Moja lista życzeń',
      owner: str(body.owner, 60),
      createdAt: new Date().toISOString(),
      items: [],
    };
    db.lists[list.id] = list;
    await save();
    return send(res, 201, { id: list.id, editKey: list.editKey });
  }

  if (parts[0] !== 'lists' || !parts[1]) throw new HttpError(404, 'Nie znaleziono');
  const list = getList(parts[1]);

  // /api/lists/:id
  if (parts.length === 2) {
    if (m === 'GET') return send(res, 200, view(req, list, url));
    if (m === 'PATCH') {
      requireOwner(req, list);
      const body = await readBody(req);
      if ('title' in body) list.title = str(body.title, 120) || 'Moja lista życzeń';
      if ('owner' in body) list.owner = str(body.owner, 60);
      await save();
      return send(res, 200, view(req, list, url));
    }
    if (m === 'DELETE') {
      requireOwner(req, list);
      delete db.lists[list.id];
      await save();
      return send(res, 200, { ok: true });
    }
  }

  // /api/lists/:id/items
  if (parts[2] === 'items' && parts.length === 3 && m === 'POST') {
    requireOwner(req, list);
    if (list.items.length >= MAX_ITEMS) throw new HttpError(400, 'Lista jest pełna');
    const body = await readBody(req);
    const now = new Date().toISOString();
    const item = { id: id(6), ...itemFields(body, false), createdAt: now, updatedAt: now, claim: null };
    list.items.push(item);
    await save();
    return send(res, 201, view(req, list, url));
  }

  // /api/lists/:id/order
  if (parts[2] === 'order' && parts.length === 3 && m === 'PUT') {
    requireOwner(req, list);
    const body = await readBody(req);
    const order = Array.isArray(body.order) ? body.order : [];
    const byId = new Map(list.items.map((i) => [i.id, i]));
    const sorted = order.map((x) => byId.get(x)).filter(Boolean);
    if (sorted.length !== list.items.length || new Set(order).size !== order.length) {
      throw new HttpError(400, 'Niepoprawna kolejność');
    }
    list.items = sorted;
    await save();
    return send(res, 200, view(req, list, url));
  }

  // /api/lists/:id/items/:itemId
  if (parts[2] === 'items' && parts.length === 4) {
    const item = getItem(list, parts[3]);
    if (m === 'PATCH') {
      requireOwner(req, list);
      Object.assign(item, itemFields(await readBody(req), true), { updatedAt: new Date().toISOString() });
      await save();
      return send(res, 200, view(req, list, url));
    }
    if (m === 'DELETE') {
      requireOwner(req, list);
      list.items = list.items.filter((i) => i !== item);
      await save();
      return send(res, 200, view(req, list, url));
    }
  }

  // /api/lists/:id/items/:itemId/claim
  if (parts[2] === 'items' && parts[4] === 'claim' && parts.length === 5) {
    const item = getItem(list, parts[3]);
    if (isOwner(req, list)) throw new HttpError(403, 'Nie możesz rezerwować prezentów z własnej listy 🙂');
    const token = str(req.headers['x-guest-token'], 100);
    if (token.length < 16) throw new HttpError(400, 'Brak identyfikatora gościa');
    const mine = item.claim && safeEqual(token, item.claim.token);

    if (m === 'POST') {
      const body = await readBody(req);
      const status = body.status === 'bought' ? 'bought' : 'reserved';
      if (item.claim && !mine) throw new HttpError(409, 'Ktoś już to zarezerwował');
      item.claim = {
        status,
        name: str(body.name, 60) || (item.claim && item.claim.name) || '',
        token,
        at: new Date().toISOString(),
      };
      await save();
      return send(res, 200, view(req, list, url));
    }
    if (m === 'DELETE') {
      if (item.claim && !mine) throw new HttpError(403, 'To nie Twoja rezerwacja');
      item.claim = null;
      await save();
      return send(res, 200, view(req, list, url));
    }
  }

  throw new HttpError(405, 'Niedozwolona metoda');
}

// ---------- static files ----------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

async function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  // Client-side routes all get the app shell.
  if (rel === '/' || rel.startsWith('/l/')) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, 'Nie znaleziono');
  let data;
  try {
    data = await fsp.readFile(file);
  } catch {
    throw new HttpError(404, 'Nie znaleziono');
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

// ---------- server ----------

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Niedozwolona metoda');
    return await serveStatic(req, res, url);
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Błąd serwera' : e.message });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Marzenia działa na http://localhost:${PORT}`));
}

module.exports = { server };
