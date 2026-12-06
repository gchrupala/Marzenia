(function () {
'use strict';

// Quiet music box playing "Cicha noc" (Franz Gruber, 1818 — public domain),
// synthesised with the Web Audio API, so there is no audio file to license.

const VOLUME = 0.05;        // deliberately quiet
const EIGHTH = 0.4;         // seconds per eighth note (6/8 time)
const LOOP_GAP = 4;         // seconds of silence between repeats
const PREF_KEY = 'marzenia.music';

// [note, eighths]; one measure = 6 eighths
const MELODY = [
  ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6],
  ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6],
  ['D5', 4], ['D5', 2], ['B4', 6],
  ['C5', 4], ['C5', 2], ['G4', 6],
  ['A4', 4], ['A4', 2], ['C5', 3], ['B4', 1], ['A4', 2],
  ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6],
  ['A4', 4], ['A4', 2], ['C5', 3], ['B4', 1], ['A4', 2],
  ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 6],
  ['D5', 4], ['D5', 2], ['F5', 3], ['D5', 1], ['B4', 2],
  ['C5', 6], ['E5', 6],
  ['C5', 3], ['G4', 1], ['E4', 2], ['G4', 3], ['F4', 1], ['D4', 2],
  ['C4', 6], [null, 6],
];
// One chord root per measure (C, G, F) for a soft waltz-like bass.
const CHORDS = 'CCCCGGCCFFCCFFCCGGCCCGCC';
const BASS = { C: ['C3', 'G3'], G: ['G2', 'D3'], F: ['F2', 'C3'] };

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function freq(name, transpose = 12) {
  const midi = 12 * (Number(name.slice(-1)) + 1) + PC[name[0]] + transpose;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const SONG = (() => {
  const notes = [];
  let t = 0;
  for (const [n, len] of MELODY) {
    if (n) notes.push({ t: t * EIGHTH, f: freq(n), dur: 2.4, gain: 1 });
    t += len;
  }
  [...CHORDS].forEach((c, m) => {
    const [root, fifth] = BASS[c];
    notes.push({ t: m * 6 * EIGHTH, f: freq(root), dur: 3, gain: 0.45 });
    notes.push({ t: (m * 6 + 3) * EIGHTH, f: freq(fifth), dur: 2.2, gain: 0.25 });
  });
  notes.sort((a, b) => a.t - b.t);
  return { notes, length: t * EIGHTH + LOOP_GAP };
})();

let ctx = null;
let master = null;
let timer = null;
let loopStart = 0;
let nextIndex = 0;
let playing = false;
const listeners = new Set();

function setup() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = 0;
  // A little echo for a warm, room-like sound.
  const delay = ctx.createDelay();
  delay.delayTime.value = 0.31;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.28;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2400;
  master.connect(ctx.destination);
  master.connect(delay);
  delay.connect(tone);
  tone.connect(feedback);
  feedback.connect(delay);
  tone.connect(ctx.destination);
}

function pluck(n, when) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(n.gain, when + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0008, when + n.dur);
  g.connect(master);
  // fundamental + a faint bright partial = music-box tine
  [[1, 1, 'sine'], [3.98, 0.06, 'sine'], [2, 0.12, 'triangle']].forEach(([mul, amp, type]) => {
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = type;
    o.frequency.value = n.f * mul;
    og.gain.value = amp;
    o.connect(og).connect(g);
    o.start(when);
    o.stop(when + n.dur + 0.05);
  });
}

function schedule() {
  const ahead = ctx.currentTime + 1.2;
  for (;;) {
    if (nextIndex >= SONG.notes.length) {
      loopStart += SONG.length;
      nextIndex = 0;
    }
    const n = SONG.notes[nextIndex];
    const when = loopStart + n.t;
    if (when > ahead) break;
    if (when >= ctx.currentTime - 0.05) pluck(n, Math.max(when, ctx.currentTime));
    nextIndex++;
  }
}

function emit() { listeners.forEach((fn) => fn(playing)); }

const music = {
  get enabled() { return localStorage.getItem(PREF_KEY) !== 'off'; },
  get playing() { return playing; },
  onChange(fn) { listeners.add(fn); },

  start() {
    if (playing) return;
    if (!ctx) setup();
    ctx.resume();
    playing = true;
    loopStart = ctx.currentTime + 0.3;
    nextIndex = 0;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.linearRampToValueAtTime(VOLUME, ctx.currentTime + 2);
    schedule();
    timer = setInterval(schedule, 250);
    emit();
  },

  stop() {
    if (!playing) return;
    playing = false;
    clearInterval(timer);
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(0, now + 0.6);
    setTimeout(() => { if (!playing) ctx.suspend(); }, 700);
    emit();
  },

  toggle() {
    if (this.enabled) {
      localStorage.setItem(PREF_KEY, 'off');
      this.stop();
    } else {
      localStorage.setItem(PREF_KEY, 'on');
      this.start();
    }
  },
};

// Browsers only allow sound after the first interaction with the page.
function firstGesture(e) {
  removeEventListener('pointerdown', firstGesture, true);
  removeEventListener('keydown', firstGesture, true);
  if (e.target.closest && e.target.closest('#music-toggle')) return; // the toggle handles itself
  if (music.enabled) music.start();
}
addEventListener('pointerdown', firstGesture, true);
addEventListener('keydown', firstGesture, true);

// Be polite: pause when the tab is hidden, resume when it is back.
let pausedByVisibility = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) { pausedByVisibility = true; music.stop(); }
  else if (!document.hidden && pausedByVisibility) { pausedByVisibility = false; music.start(); }
});

window.MarzeniaMusic = music;
})();
