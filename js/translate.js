// Automatic translation of other people's wishes into the language of the app.
// Done by Google Translate (the free service behind the browser's own page
// translation); only the texts of the wishes are sent, never the link.
// Translations are kept on this device, so a list once translated reads offline.
(function () {
'use strict';

const KEY = 'marzenia.tr';
const MAX = 600; // remembered translations; the oldest are forgotten first
let cache = null;

function load() {
  if (!cache) {
    try { cache = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { cache = {}; }
  }
  return cache;
}

function save() {
  const keys = Object.keys(cache);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete cache[k];
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* full: keep them in memory */ }
}

const key = (text, target) => target + '|' + text;

// [translation, source language] if this text was translated before, else undefined.
function lookup(text, target) {
  return load()[key(text, target)];
}

async function google(text, target) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=auto' +
    '&tl=' + encodeURIComponent(target) + '&q=' + encodeURIComponent(text);
  const res = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  const out = (Array.isArray(data[0]) ? data[0] : []).map((s) => (Array.isArray(s) && typeof s[0] === 'string' ? s[0] : '')).join('');
  if (!out) throw new Error('no translation');
  return [out.slice(0, 2000), typeof data[2] === 'string' ? data[2].slice(0, 12) : ''];
}

// One text at a time; a text already on its way is not asked for twice.
const pending = new Map();
function one(text, target) {
  const k = key(text, target);
  if (!pending.has(k)) {
    pending.set(k, google(text, target)
      .then((r) => { cache[k] = r; })
      .finally(() => pending.delete(k)));
  }
  return pending.get(k);
}

// Translate every text not translated before; resolves to the number that failed.
async function translate(texts, target) {
  load();
  const todo = [...new Set(texts)].filter((s) => !cache[key(s, target)]);
  let next = 0;
  let failed = 0;
  async function worker() {
    while (next < todo.length) {
      const s = todo[next++];
      try { await one(s, target); } catch { failed++; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, worker));
  if (todo.length > failed) save();
  return failed;
}

window.MarzeniaTranslate = { lookup, translate };
})();
