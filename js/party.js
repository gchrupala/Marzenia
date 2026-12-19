(function () {
'use strict';

// On the day itself, something falls over the whole page for a few seconds:
// confetti on a birthday, snow at Christmas and on St Nicholas Day, blossom petals at Nowruz.
// A canvas on top of everything that lets every click through.

const KINDS = {
  bday: { shape: 'confetti', colors: ['#e05a8a', '#f0b429', '#2bb3a8', '#8e5cc2', '#f07b4f'], burst: 160, rate: 40, seconds: 6 },
  xmas: { shape: 'snow', colors: ['#ffffff', '#fff6d8', '#f1e2a8'], burst: 70, rate: 16, seconds: 9 },
  mikolaj: { shape: 'snow', colors: ['#ffffff', '#e3eef8', '#cddff0'], burst: 80, rate: 18, seconds: 9 },
  nowruz: { shape: 'petal', colors: ['#f2b8c6', '#e994ac', '#f7d3dc', '#f4a6bb'], burst: 55, rate: 10, seconds: 9 },
};
const MAX = 420;

let canvas = null, ctx = null, W = 0, H = 0;
let parts = [], raf = 0, last = 0, until = 0, kind = null, owed = 0;

function size() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth;
  H = innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const rand = (a, b) => a + Math.random() * (b - a);

function spawn(k, y) {
  const c = k.colors[Math.floor(Math.random() * k.colors.length)];
  const p = { shape: k.shape, c, x: rand(0, W), y, rot: rand(0, 6.28), phase: rand(0, 6.28) };
  if (k.shape === 'confetti') Object.assign(p, { w: rand(6, 11), h: rand(3, 6), vx: rand(-40, 40), vy: rand(120, 260), vr: rand(-7, 7), sway: rand(20, 60), sf: rand(2, 5) });
  else if (k.shape === 'snow') Object.assign(p, { r: rand(1.4, 4.2), vx: rand(-10, 10), vy: rand(35, 90), vr: 0, sway: rand(10, 30), sf: rand(0.6, 1.6) });
  else Object.assign(p, { w: rand(7, 11), h: rand(4, 6), vx: rand(10, 40), vy: rand(45, 95), vr: rand(-2.5, 2.5), sway: rand(20, 45), sf: rand(0.8, 1.8) });
  parts.push(p);
}

function draw(p) {
  ctx.fillStyle = p.c;
  if (p.shape === 'snow') {
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, 6.283);
    ctx.fill();
    ctx.stroke(); // a faint rim, so the snow shows on the white sheet too
    return;
  }
  ctx.globalAlpha = 0.95;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  if (p.shape === 'confetti') {
    ctx.scale(1, Math.cos(p.phase * 2)); // tumbling
    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
  } else {
    ctx.beginPath();
    ctx.ellipse(0, 0, p.w / 2, p.h / 2, 0, 0, 6.283);
    ctx.fill();
  }
  ctx.restore();
}

function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  if (now < until && kind) {
    owed += kind.rate * dt; // rate: new pieces a second
    while (owed >= 1 && parts.length < MAX) { spawn(kind, -12); owed -= 1; }
  }
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(90, 120, 160, .35)';
  ctx.lineWidth = 0.8;
  parts = parts.filter((p) => p.y < H + 20);
  for (const p of parts) {
    p.phase += p.sf * dt;
    p.x += (p.vx + Math.sin(p.phase) * p.sway) * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    draw(p);
  }
  ctx.globalAlpha = 1;
  if (parts.length || now < until) raf = requestAnimationFrame(tick);
  else { raf = 0; canvas.hidden = true; }
}

function start(occ) {
  const k = KINDS[occ];
  if (!k || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'party';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    ctx = canvas.getContext('2d');
    addEventListener('resize', size);
  }
  canvas.hidden = false;
  size();
  kind = k;
  until = performance.now() + k.seconds * 1000;
  // A first handful already on its way down, spread over the top of the screen.
  for (let i = 0; i < k.burst && parts.length < MAX; i++) spawn(k, rand(-H * 0.9, -10));
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
}

window.MarzeniaParty = { start };
})();
