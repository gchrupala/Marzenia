// Shared reservations: who is buying what, kept in Firebase Firestore so that every
// guest sees it at once. Only reservations are stored, never the list itself, under
// a random key that is in the list's link: without the link there is no way to them.
(function () {
'use strict';

const cfg = window.MarzeniaConfig || {};
const enabled = () => !!cfg.firebaseProject;
const BASE = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(cfg.firebaseProject || '-') +
  '/databases/(default)/documents/r/';
const docId = (wish) => 'w' + wish; // never a reserved Firestore name

async function call(method, path, query, body) {
  const params = [query, cfg.firebaseApiKey ? 'key=' + encodeURIComponent(cfg.firebaseApiKey) : ''].filter(Boolean).join('&');
  return fetch(BASE + path + (params ? '?' + params : ''), {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
  });
}

// Every reservation of a list: { wishId: { s, n, g } }
async function load(key) {
  const out = {};
  let page = '';
  do {
    const res = await call('GET', key + '/i', 'pageSize=300' + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    for (const d of data.documents || []) {
      const id = String(d.name).split('/').pop();
      const f = d.fields || {};
      if (id[0] !== 'w' || !f.s) continue;
      out[id.slice(1)] = { s: f.s.stringValue === 'b' ? 'b' : 'r', n: f.n?.stringValue || '', g: f.g?.stringValue || '' };
    }
    page = data.nextPageToken || '';
  } while (page);
  return out;
}

// Save a reservation { s, n, g }. fresh: only if nobody has the wish yet; resolves
// to false if someone was quicker.
async function put(key, wish, m, fresh) {
  const body = { fields: {
    s: { stringValue: m.s }, n: { stringValue: m.n || '' }, g: { stringValue: m.g || '' },
    t: { integerValue: String(Date.now()) },
  } };
  const res = await call('PATCH', key + '/i/' + docId(wish), fresh ? 'currentDocument.exists=false' : '', body);
  if (res.ok) return true;
  if (fresh && (res.status === 400 || res.status === 403 || res.status === 409)) {
    const now = await load(key).catch(() => null);
    if (now && now[wish] && now[wish].g !== m.g) return false;
  }
  throw new Error('HTTP ' + res.status);
}

async function remove(key, wish) {
  const res = await call('DELETE', key + '/i/' + docId(wish));
  if (!res.ok && res.status !== 404) throw new Error('HTTP ' + res.status);
}

window.MarzeniaSync = { enabled, load, put, remove };
})();
