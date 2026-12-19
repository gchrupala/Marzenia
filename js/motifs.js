(function () {
'use strict';

// Faint "printed" pictures in the background of the sheet, one per occasion:
//   xmas     — a Christmas tree whose lights come on one by one and twinkle
//   mikolaj  — a boot full of gifts (St Nicholas Day) in gently falling snow
//   nowruz   — sabzeh growing in a bowl, almond blossom, an apple and a goldfish
//   bday     — a birthday cake whose candles light up, balloons and confetti
// Static markup only — no user data goes in here.

const f = (x) => x.toFixed(1);
// Pseudo-random but stable, so each picture looks the same on every visit.
const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function star(cx, cy, r1, r2) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? r2 : r1;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${f(cx + r * Math.cos(a))},${f(cy + r * Math.sin(a))}`);
  }
  return pts.join(' ');
}

function glows(colors, prefix) {
  return colors.map((c, i) =>
    `<radialGradient id="${prefix}-${i}"><stop offset="0" stop-color="${c}" stop-opacity=".55"/>` +
    `<stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('');
}

const svg = (body) => `<svg viewBox="0 0 400 540" xmlns="http://www.w3.org/2000/svg" role="presentation">${body}</svg>`;
const vars = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';');

// ---------- Christmas: tree with lights ----------

const CX = 200;
const TIERS = [
  // apex y, base y, half-width at base
  { top: 250, bottom: 470, w: 148 },
  { top: 140, bottom: 322, w: 108 },
  { top: 58, bottom: 192, w: 72 },
];
// Garlands as quadratic béziers [x0,y0, cx,cy, x1,y1, number of lights]
const GARLANDS = [
  [166, 150, 200, 186, 240, 168, 5],
  [148, 240, 205, 292, 262, 266, 7],
  [118, 300, 205, 338, 287, 310, 8],
  [124, 382, 205, 432, 296, 404, 10],
  [86, 440, 200, 487, 322, 452, 12],
];
const TREE_COLORS = ['#c0202c', '#d9a920', '#fff1c4', '#c0202c', '#e6b93a'];

function tierPath({ top, bottom, w }) {
  const h = bottom - top;
  const sc = 7; // scallops along the bottom edge
  let d = `M ${CX} ${top} Q ${CX + w * 0.5} ${top + h * 0.62} ${CX + w} ${bottom}`;
  for (let i = 0; i < sc; i++) {
    const x0 = CX + w - (2 * w * i) / sc;
    const x1 = CX + w - (2 * w * (i + 1)) / sc;
    d += ` Q ${(x0 + x1) / 2} ${bottom + 11} ${x1} ${bottom}`;
  }
  return d + ` Q ${CX - w * 0.5} ${top + h * 0.62} ${CX} ${top} Z`;
}

function bez(g, t) {
  const [x0, y0, cx, cy, x1, y1] = g;
  const u = 1 - t;
  return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1];
}

function xmas() {
  const rnd = rng(7);
  const tiers = TIERS.map((t) => `<path d="${tierPath(t)}"/>`).join('');
  const garlands = GARLANDS.map(([x0, y0, cx, cy, x1, y1]) => `<path d="M ${x0} ${y0} Q ${cx} ${cy} ${x1} ${y1}"/>`).join('');
  let lights = '';
  let n = 0;
  for (const g of GARLANDS) {
    for (let i = 0; i < g[6]; i++) {
      const [x, y] = bez(g, (i + 0.5) / g[6]);
      const k = n % TREE_COLORS.length;
      const style = vars({ d: (0.6 + n * 0.11 + rnd() * 0.3).toFixed(2) + 's', tw: (1.8 + rnd() * 2.2).toFixed(2) + 's', o: (0.42 + rnd() * 0.25).toFixed(2) });
      lights += `<g class="m-light" style="${style}"><circle cx="${f(x)}" cy="${f(y)}" r="11" fill="url(#gx-${k})"/>` +
        `<circle cx="${f(x)}" cy="${f(y)}" r="3.6" fill="${TREE_COLORS[k]}"/></g>`;
      n++;
    }
  }
  return svg(`<defs>${glows(TREE_COLORS, 'gx')}</defs>
  <g class="m-body">
    <g fill="#0d3a2a" stroke="#0d3a2a" stroke-width="2" stroke-linejoin="round">${tiers}</g>
    <rect x="183" y="474" width="34" height="44" rx="3" fill="#5a3b22"/>
    <path d="M150 518 h100" stroke="#0d3a2a" stroke-width="3" stroke-linecap="round"/>
  </g>
  <g fill="none" stroke="#c9a227" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round" opacity=".35">${garlands}</g>
  ${lights}
  <polygon class="m-star" style="--d:.2s" points="${star(CX, 42, 20, 8.5)}" fill="#d4af37"/>`);
}

// ---------- St Nicholas: a boot of gifts in falling snow ----------

function flake(x, y, r) {
  let d = '';
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    const ex = x + r * Math.cos(a), ey = y + r * Math.sin(a);
    d += `M${f(x)} ${f(y)}L${f(ex)} ${f(ey)}`;
    if (r > 6) { // little branches on the bigger flakes
      const bx = x + r * 0.55 * Math.cos(a), by = y + r * 0.55 * Math.sin(a);
      for (const s of [-1, 1]) {
        const b = a + s * 0.8;
        d += `M${f(bx)} ${f(by)}L${f(bx + r * 0.32 * Math.cos(b))} ${f(by + r * 0.32 * Math.sin(b))}`;
      }
    }
  }
  return d;
}

function mikolaj() {
  const rnd = rng(11);
  let snow = '';
  for (let i = 0; i < 28; i++) {
    const x = 18 + rnd() * 364, y = 8 + rnd() * 480, r = 4 + rnd() * 6;
    const style = vars({ d: (rnd() * 9).toFixed(2) + 's', fd: (8 + rnd() * 7).toFixed(2) + 's', o: (0.4 + rnd() * 0.3).toFixed(2) });
    snow += `<path class="m-fall" style="${style}" d="${flake(x, y, r)}"/>`;
  }
  let stars = '';
  [[60, 70, 9], [342, 52, 7], [300, 170, 6], [92, 190, 6]].forEach(([x, y, r], i) => {
    stars += `<polygon class="m-light" style="${vars({ d: (0.5 + i * 0.4).toFixed(2) + 's', tw: (2.4 + i * 0.5) + 's', o: 0.45 })}" points="${star(x, y, r, r * 0.42)}" fill="#d9b44a"/>`;
  });
  const cane = 'M262 240 V122 Q262 94 288 94 Q314 94 314 120';
  return svg(`
  <g class="m-body" fill="#0f2142">
    <path d="${cane}" fill="none" stroke="#0f2142" stroke-width="13" stroke-linecap="round"/>
    <g transform="rotate(9 238 206)"><rect x="214" y="180" width="50" height="52" rx="3"/><path d="M239 180 V232 M214 204 H264" stroke="#fff" stroke-width="5"/></g>
    <g transform="rotate(-8 190 200)"><rect x="156" y="164" width="66" height="68" rx="3"/><path d="M189 164 V232 M156 196 H222" stroke="#fff" stroke-width="6"/></g>
    <path d="M158 262 V455 Q158 500 205 500 H300 Q332 500 332 470 Q332 442 300 436 Q262 428 252 404 V262 Z"/>
    <path d="M168 486 H324" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
    <rect x="144" y="226" width="122" height="42" rx="15" stroke="#fff" stroke-width="5"/>
    <path d="M146 520 H346" stroke="#0f2142" stroke-width="3" stroke-linecap="round"/>
  </g>
  <g class="m-fade" style="--d:.4s;--o:.32">
    <path d="${cane}" fill="none" stroke="#b3202c" stroke-width="13" stroke-dasharray="7 10"/>
    <g transform="rotate(-8 190 200)" fill="none" stroke="#b3202c" stroke-width="4" stroke-linejoin="round">
      <path d="M189 164 C172 142 156 160 189 164 C222 160 206 142 189 164 Z"/>
    </g>
    <path d="M150 248 h110" stroke="#b3202c" stroke-width="3" stroke-dasharray="2 9" stroke-linecap="round"/>
  </g>
  <g fill="none" stroke="#7fa6cc" stroke-width="1.7" stroke-linecap="round">${snow}</g>
  ${stars}`);
}

// ---------- Nowruz: sabzeh, almond blossom, apple, goldfish ----------

function blossom(x, y, s, color, rot) {
  let petals = '';
  for (let i = 0; i < 5; i++) {
    const a = rot + (i * 2 * Math.PI) / 5;
    petals += `<circle cx="${f(x + s * 0.62 * Math.cos(a))}" cy="${f(y + s * 0.62 * Math.sin(a))}" r="${f(s * 0.55)}"/>`;
  }
  return `<g fill="${color}">${petals}</g><circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.3)}" fill="#d9a920"/>`;
}

function nowruz() {
  const rnd = rng(5);
  // Sabzeh: wheat grass standing in the bowl; it grows when the page opens.
  let blades = '';
  const N = 44;
  for (let i = 0; i < N; i++) {
    const x0 = 112 + (176 * (i + rnd() * 0.9)) / N;
    const lean = (x0 - 200) * 0.38 + (rnd() - 0.5) * 34;
    const yt = 292 + rnd() * 46 + Math.abs(x0 - 200) * 0.32;
    const xt = x0 + lean, xc = x0 + lean * 0.22, yc = (446 + yt) / 2;
    const w = 2.3 + rnd() * 1.3;
    const color = ['#3f8f4e', '#5aa65a', '#2f7a45', '#6bb35f'][i % 4];
    const style = vars({ d: (0.2 + rnd() * 0.9).toFixed(2) + 's', sw: (3 + rnd() * 3).toFixed(2) + 's', sa: ((rnd() - 0.5) * 5).toFixed(1) + 'deg' }) +
      `;transform-origin:${f(x0)}px 446px`;
    blades += `<path class="m-grow" style="${style}" fill="${color}" d="M${f(x0 - w)} 446 Q${f(xc - w * 0.5)} ${f(yc)} ${f(xt)} ${f(yt)} Q${f(xc + w * 0.5)} ${f(yc)} ${f(x0 + w)} 446 Z"/>`;
  }
  // An almond branch in bloom across the top.
  const branch = 'M-6 150 C60 120 110 76 196 70 C262 66 318 52 406 82';
  const twigs = ['M92 104 C100 86 112 74 128 64', 'M150 80 C150 102 160 116 176 124', 'M238 66 C250 46 266 38 286 32',
    'M298 58 C310 74 328 84 352 88', 'M40 133 C36 113 42 99 54 88'];
  const flowers = [[54, 86, 11], [128, 62, 12], [176, 126, 10], [286, 30, 11], [352, 90, 12], [108, 90, 9], [198, 68, 12],
    [250, 62, 9], [326, 62, 10], [74, 126, 10], [158, 100, 8], [226, 52, 8], [384, 76, 10], [18, 144, 9], [140, 72, 7]];
  const PINKS = ['#f2b8c6', '#e994ac', '#f7d3dc'];
  let bloom = '';
  flowers.forEach(([x, y, s], i) => {
    const style = vars({ d: (0.5 + i * 0.16 + rnd() * 0.2).toFixed(2) + 's', tw: (3 + rnd() * 2.5).toFixed(2) + 's', o: (0.55 + rnd() * 0.2).toFixed(2) });
    bloom += `<g class="m-light" style="${style}">${blossom(x, y, s, PINKS[i % 3], rnd() * 6.28)}</g>`;
  });
  let petals = '';
  for (let i = 0; i < 11; i++) {
    const x = 20 + rnd() * 330, y = 60 + rnd() * 120;
    const style = vars({ d: (1.5 + rnd() * 10).toFixed(2) + 's', fd: (10 + rnd() * 6).toFixed(2) + 's', o: (0.45 + rnd() * 0.25).toFixed(2) });
    petals += `<ellipse class="m-drift" style="${style}" cx="${f(x)}" cy="${f(y)}" rx="4" ry="2.4" fill="${PINKS[i % 3]}"/>`;
  }
  return svg(`
  <g class="m-body" fill="#0a4a4c">
    <path d="M96 446 H304 Q298 502 200 506 Q102 502 96 446 Z"/>
    <path d="M112 468 q11 -8 22 0 t22 0 t22 0 t22 0 t22 0 t22 0 t22 0 t22 0" fill="none" stroke="#fff" stroke-width="2.5"/>
    <circle cx="345" cy="478" r="30"/>
    <path d="M320 462 q12.5 -5 25 0 t25 0" fill="none" stroke="#fff" stroke-width="2.5"/>
    <path d="M330 450 H360" stroke="#fff" stroke-width="4"/>
    <path d="M40 520 H370" stroke="#0a4a4c" stroke-width="3" stroke-linecap="round"/>
  </g>
  <g fill="none" stroke="#6b4a3a" stroke-linecap="round" opacity=".16">
    <path d="${branch}" stroke-width="4.5"/>${twigs.map((d) => `<path d="${d}" stroke-width="2.6"/>`).join('')}
  </g>
  ${bloom}
  ${petals}
  <g opacity=".34">${blades}</g>
  <g class="m-fade" style="--d:1.5s;--o:.42" fill="#c0392b">
    <path d="M124 426 Q200 440 276 426 L276 436 Q200 450 124 436 Z"/>
    <path d="M200 440 C184 422 170 440 200 440 C230 440 216 422 200 440 Z M200 440 L188 464 L196 462 Z M200 440 L212 464 L204 462 Z"/>
  </g>
  <g class="m-fade" style="--d:.8s;--o:.36">
    <circle cx="62" cy="486" r="20" fill="#c63c3c"/>
    <path d="M62 467 q2 -8 7 -11" fill="none" stroke="#6b4a3a" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M64 462 q10 -9 18 -3 q-8 8 -18 3 Z" fill="#5aa65a"/>
  </g>
  <g class="m-fade" style="--d:1.1s;--o:.5"><g class="m-swim">
    <path d="M333 482 Q345 471 357 482 Q345 493 333 482 Z M332 482 L322 475 L322 489 Z" fill="#e8772e"/>
  </g></g>`);
}

// ---------- birthday: cake with candles, balloons, confetti ----------

const PARTY = ['#e05a8a', '#f0b429', '#2bb3a8', '#8e5cc2', '#f07b4f'];

function bday() {
  const rnd = rng(3);
  let candles = '', flames = '';
  [150, 175, 200, 225, 250].forEach((x, i) => {
    candles += `<rect x="${x - 4.5}" y="284" width="9" height="44" rx="2" fill="${PARTY[i % PARTY.length]}"/>`;
    const style = vars({ d: (0.8 + i * 0.28).toFixed(2) + 's', tw: (1.6 + rnd() * 1.4).toFixed(2) + 's', o: (0.6 + rnd() * 0.2).toFixed(2) });
    flames += `<g class="m-light" style="${style}"><circle cx="${x}" cy="268" r="15" fill="url(#gb-0)"/>` +
      `<path class="m-flicker" style="--fl:${(0.8 + rnd() * 0.6).toFixed(2)}s" d="M${x} 254 Q${x + 7} 267 ${x} 278 Q${x - 7} 267 ${x} 254 Z" fill="#f5a623"/></g>`;
  });
  let balloons = '';
  [[70, 128, 0], [150, 58, 1], [318, 96, 2], [352, 236, 3], [46, 286, 4]].forEach(([x, y, c], i) => {
    const col = PARTY[c];
    balloons += `<g class="m-bob" style="${vars({ d: (-rnd() * 6).toFixed(2) + 's', bd: (4.5 + rnd() * 3).toFixed(2) + 's' })}">` +
      `<path d="M${x} ${y + 32} q-7 20 0 40 t0 40" fill="none" stroke="${col}" stroke-width="1.5"/>` +
      `<ellipse cx="${x}" cy="${y}" rx="24" ry="30" fill="${col}"/>` +
      `<path d="M${x} ${y + 29} l-5 7 h10 Z" fill="${col}"/>` +
      `<ellipse cx="${x - 8}" cy="${y - 11}" rx="5" ry="8" fill="#fff" opacity=".55" transform="rotate(25 ${x - 8} ${y - 11})"/></g>`;
  });
  let confetti = '';
  for (let n = 0, tries = 0; n < 34 && tries < 400; tries++) {
    const x = 10 + rnd() * 380, y = 10 + rnd() * 510;
    if (x > 66 && x < 334 && y > 236) continue; // not on the cake
    const col = PARTY[n % PARTY.length];
    const style = vars({ d: (0.4 + n * 0.07 + rnd() * 0.4).toFixed(2) + 's', tw: (2 + rnd() * 2.5).toFixed(2) + 's', o: (0.45 + rnd() * 0.3).toFixed(2) });
    confetti += n % 3
      ? `<rect class="m-light" style="${style}" x="${f(x - 1.6)}" y="${f(y - 4)}" width="3.2" height="8" rx="1" fill="${col}" transform="rotate(${Math.round(rnd() * 180)} ${f(x)} ${f(y)})"/>`
      : `<circle class="m-light" style="${style}" cx="${f(x)}" cy="${f(y)}" r="2.6" fill="${col}"/>`;
    n++;
  }
  const dots = [105, 130, 155, 180, 205, 230, 255, 280].map((x) => `<circle cx="${x + 7}" cy="484" r="3" fill="#fff"/>`).join('');
  return svg(`<defs>${glows(['#ffcf5a'], 'gb')}</defs>
  <g class="m-body" fill="#321a52">
    <rect x="124" y="326" width="152" height="80" rx="8"/>
    <rect x="80" y="402" width="240" height="98" rx="8"/>
    <path d="M124 346 q9.5 12 19 0 t19 0 t19 0 t19 0 t19 0 t19 0 t19 0 t19 0" fill="none" stroke="#fff" stroke-width="4"/>
    <path d="M80 424 q10 13 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0" fill="none" stroke="#fff" stroke-width="4"/>
    <path d="M80 462 H320" stroke="#fff" stroke-width="3"/>${dots}
    <path d="M52 508 H348" stroke="#321a52" stroke-width="5" stroke-linecap="round"/>
  </g>
  <g class="m-fade" style="--d:.3s;--o:.4">${candles}</g>
  ${flames}
  <g opacity=".3">${balloons}</g>
  ${confetti}`);
}

const MOTIFS = { xmas, mikolaj, nowruz, bday };
const cache = {};
window.MarzeniaMotifs = {
  svg: (occ) => (cache[occ] ||= (MOTIFS[occ] || xmas)()),
};
})();
