// Generates the app icons (SVG + PNG) from one drawing.
// Needs Playwright with Chromium:  node tools/make-icons.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', 'public', 'icons');

function star(cx, cy, r1, r2) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? r2 : r1;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function tier(top, bottom, w) {
  const h = bottom - top;
  let d = `M 50 ${top} Q ${50 + w * 0.5} ${top + h * 0.62} ${50 + w} ${bottom}`;
  const sc = 4;
  for (let i = 0; i < sc; i++) {
    const x0 = 50 + w - (2 * w * i) / sc;
    const x1 = 50 + w - (2 * w * (i + 1)) / sc;
    d += ` Q ${(x0 + x1) / 2} ${bottom + 2.6} ${x1} ${bottom}`;
  }
  return d + ` Q ${50 - w * 0.5} ${top + h * 0.62} 50 ${top} Z`;
}

// The tree, drawn in a 100×100 box.
const ART = `
  <rect x="45.5" y="76" width="9" height="8" rx="1" fill="#d4af37"/>
  <path d="${tier(46, 78, 27)}" fill="#f7f3e8"/>
  <path d="${tier(34, 61, 20.5)}" fill="#f7f3e8"/>
  <path d="${tier(23, 45, 14)}" fill="#f7f3e8"/>
  <g fill="#b3202a">
    <circle cx="44" cy="39" r="2"/><circle cx="57" cy="53" r="2.2"/>
    <circle cx="38" cy="68" r="2.3"/><circle cx="63" cy="72" r="2.3"/>
  </g>
  <g fill="#d4af37">
    <circle cx="55" cy="36" r="1.7"/><circle cx="41" cy="54" r="1.9"/>
    <circle cx="51" cy="66" r="2"/><circle cx="31" cy="76" r="1.8"/><circle cx="69" cy="62" r="1.6"/>
  </g>
  <polygon points="${star(50, 16, 8.5, 3.6)}" fill="#d4af37"/>`;

const BG = `
  <defs><radialGradient id="bg" cx="50%" cy="20%" r="85%">
    <stop offset="0" stop-color="#1b5c41"/><stop offset=".6" stop-color="#0d3a2a"/><stop offset="1" stop-color="#082a1e"/>
  </radialGradient></defs>`;

// scale: how much of the canvas the drawing takes; round: corner radius (0 = full bleed)
function icon({ scale, round }) {
  const t = 50 - 50 * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${BG}
  <rect width="100" height="100" rx="${round}" fill="url(#bg)"/>
  <g transform="translate(${t} ${t}) scale(${scale})">${ART}</g>
</svg>
`;
}

const VARIANTS = {
  'icon.svg': { scale: 0.94, round: 22 },          // "any": rounded square
  'maskable.svg': { scale: 0.72, round: 0 },       // Android masks: art inside the safe zone
  'apple.svg': { scale: 0.86, round: 0 },          // iOS rounds the corners itself
};

const PNGS = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['maskable.svg', 'maskable-192.png', 192],
  ['maskable.svg', 'maskable-512.png', 512],
  ['apple.svg', 'apple-touch-icon.png', 180],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, v] of Object.entries(VARIANTS)) fs.writeFileSync(path.join(OUT, name), icon(v));
  fs.copyFileSync(path.join(OUT, 'icon.svg'), path.join(OUT, '..', 'favicon.svg'));

  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [src, out, size] of PNGS) {
    const svg = fs.readFileSync(path.join(OUT, src), 'utf8');
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await page.screenshot({ path: path.join(OUT, out), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    console.log('✓', out);
  }
  await browser.close();
})();
