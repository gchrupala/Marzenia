(function () {
'use strict';

// Faint "printed" Christmas tree with lights that appear one by one and twinkle.
// Static markup only — no user data goes in here.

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

const COLORS = ['#c0202c', '#d9a920', '#fff1c4', '#c0202c', '#e6b93a'];

function tierPath({ top, bottom, w }) {
  const h = bottom - top;
  const sc = 7; // scallops along the bottom edge
  let d = `M ${CX} ${top} Q ${CX + w * 0.5} ${top + h * 0.62} ${CX + w} ${bottom}`;
  for (let i = 0; i < sc; i++) {
    const x0 = CX + w - (2 * w * i) / sc;
    const x1 = CX + w - (2 * w * (i + 1)) / sc;
    d += ` Q ${(x0 + x1) / 2} ${bottom + 11} ${x1} ${bottom}`;
  }
  d += ` Q ${CX - w * 0.5} ${top + h * 0.62} ${CX} ${top} Z`;
  return d;
}

function bez(g, t) {
  const [x0, y0, cx, cy, x1, y1] = g;
  const u = 1 - t;
  return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1];
}

function star(cx, cy, r1, r2) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? r2 : r1;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function treeSVG() {
  // Pseudo-random but stable, so the tree looks the same on every visit.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  const tiers = TIERS.map((t) => `<path d="${tierPath(t)}"/>`).join('');
  const garlands = GARLANDS.map(([x0, y0, cx, cy, x1, y1]) =>
    `<path d="M ${x0} ${y0} Q ${cx} ${cy} ${x1} ${y1}"/>`).join('');

  let lights = '';
  let n = 0;
  GARLANDS.forEach((g) => {
    const count = g[6];
    for (let i = 0; i < count; i++) {
      const [x, y] = bez(g, (i + 0.5) / count);
      const color = COLORS[n % COLORS.length];
      const delay = (0.6 + n * 0.11 + rnd() * 0.3).toFixed(2);
      const tw = (1.8 + rnd() * 2.2).toFixed(2);
      const op = (0.42 + rnd() * 0.25).toFixed(2);
      lights += `<g class="tree-light" style="--d:${delay}s;--tw:${tw}s;--o:${op}">` +
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="url(#glow-${n % COLORS.length})"/>` +
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${color}"/></g>`;
      n++;
    }
  });

  const glows = COLORS.map((c, i) =>
    `<radialGradient id="glow-${i}"><stop offset="0" stop-color="${c}" stop-opacity=".55"/>` +
    `<stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('');

  return `<svg viewBox="0 0 400 540" xmlns="http://www.w3.org/2000/svg" role="presentation">
  <defs>${glows}</defs>
  <g class="tree-body">
    <g fill="#0d3a2a" stroke="#0d3a2a" stroke-width="2" stroke-linejoin="round">${tiers}</g>
    <rect x="183" y="474" width="34" height="44" rx="3" fill="#5a3b22"/>
    <path d="M150 518 h100" stroke="#0d3a2a" stroke-width="3" stroke-linecap="round"/>
  </g>
  <g fill="none" stroke="#c9a227" stroke-width="1.6" stroke-dasharray="1 5" stroke-linecap="round" opacity=".35">${garlands}</g>
  ${lights}
  <polygon class="tree-star" style="--d:.2s" points="${star(CX, 42, 20, 8.5)}" fill="#d4af37"/>
</svg>`;
}

window.MarzeniaTree = { treeSVG };
})();
