/* 48×48 高精細暗黑奇幻像素圖示（風格 B，詳見 docs/12-06星飾與UI美術風格.md）：
   · 防具（3）：輕甲法袍 robe、中甲皮甲 leather、重甲鎖甲 mail
   · 消耗品（3）：回復藥水 potion、重生水滴 tear、強化藥水 potUp
   · 武器（3）：細劍 rapier、精靈細劍 elfrapier、精靈雙刀 elfblades
   （其餘武器與刻印維持原版；每張圖第一次用到才畫並快取，單次 Uint32Array + putImageData 輸出） */

type RGB = readonly [number, number, number];
const hex2rgb = (h: string): RGB => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const IS_LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const pack = (r: number, g: number, b: number, a = 255) =>
  IS_LE
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const makeRamp = (hexes: string[]): RGB[] => hexes.map(hex2rgb);

const RAMP = {
  silver:    makeRamp(['#272d44', '#465170', '#6d7b9e', '#9daac9', '#cdd7ee', '#f3f7ff']),
  steel:     makeRamp(['#1f2232', '#393e56', '#5c6482', '#8a94b4', '#bdc6e0', '#eef3ff']),
  iron:      makeRamp(['#171424', '#2c263e', '#494061', '#6e6388', '#988eb3', '#c7c0dc']),
  gold:      makeRamp(['#3e2714', '#754e1d', '#b3802f', '#e5b54c', '#ffe182', '#fff7d0']),
  copper:    makeRamp(['#2e1618', '#5b2a1e', '#8e4526', '#c26c38', '#e89d5d', '#ffd294']),
  leather:   makeRamp(['#241612', '#472a1d', '#6e422b', '#98603e', '#c0875a', '#e3b68a']),
  wood:      makeRamp(['#211510', '#42291c', '#69442c', '#916341', '#b88960', '#dbb58c']),
  robe:      makeRamp(['#1b1433', '#312559', '#4d3c85', '#715bb5', '#9d88de', '#cfc2f5']),
  crimson:   makeRamp(['#3d0b16', '#7d1828', '#bf2c3e', '#ec5462', '#ff989e', '#ffe4e6']),
  starB:     makeRamp(['#101b44', '#1f3e8f', '#3874d6', '#6eb4ff', '#b8e2ff', '#f2faff']),
  moon:      makeRamp(['#0e1b3a', '#1b3d70', '#2d76a8', '#5ec4e6', '#b8f0ff', '#f2fdff']),
  glass:     makeRamp(['#182d3e', '#2c536e', '#4f85a6', '#85bad6', '#c4ebfc', '#f2fcff']),
  leaf:      makeRamp(['#0f2a1a', '#1d4f2c', '#2f7d3f', '#55b45a', '#9be38a', '#e2ffd2']),
  elfSilver: makeRamp(['#2a3640', '#4a5e6a', '#7590a0', '#a8c4d0', '#d8ecf2', '#f6fdff']),
};

interface PixLayer {
  test: (x: number, y: number) => boolean;
  ramp: RGB[];
  grp: number;
  bevel?: number;
  tex?: number;
  rim?: RGB;
  bias?: number;
}
interface PostApi {
  set: (x: number, y: number, hex: string) => void;
  blend: (x: number, y: number, hex: string, a: number) => void;
  line: (x0: number, y0: number, x1: number, y1: number, hex: string) => void;
  star: (cx: number, cy: number, r: number, mid: string, core?: string) => void;
  glow: (cx: number, cy: number, r: number, hex: string, peak: number) => void;
}

function inPoly(pts: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inEll = (cx: number, cy: number, rx: number, ry: number, x: number, y: number) =>
  ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
function segDist(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp(((x - x1) * dx + (y - y1) * dy) / l2, 0, 1) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}
const hash2 = (x: number, y: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/* 斜向武器局部座標（u 往右上、v 往右下）↔ 畫布座標 */
const S2 = Math.SQRT1_2;
const diagU = (x: number, y: number) => ((x - 24) - (y - 24)) * S2;
const diagV = (x: number, y: number) => ((x - 24) + (y - 24)) * S2;
const ux = (u: number, v: number) => 24 + (u + v) * S2;
const uy = (u: number, v: number) => 24 + (v - u) * S2;
const D = (fn: (u: number, v: number) => boolean) => (x: number, y: number) => fn(diagU(x, y), diagV(x, y));
const DM = (fn: (u: number, v: number) => boolean) => (x: number, y: number) => fn(diagU(48 - x, y), diagV(48 - x, y));
const lineUV = (a: PostApi, u0: number, v0: number, u1: number, v1: number, hex: string) => a.line(ux(u0, v0), uy(u0, v0), ux(u1, v1), uy(u1, v1), hex);
const setUV = (a: PostApi, u: number, v: number, hex: string) => a.set(ux(u, v), uy(u, v), hex);
const starUV = (a: PostApi, u: number, v: number, r: number, mid: string, core = '#ffffff') => a.star(Math.round(ux(u, v)), Math.round(uy(u, v)), r, mid, core);
const glowUV = (a: PostApi, u: number, v: number, r: number, hex: string, p: number) => a.glow(ux(u, v), uy(u, v), r, hex, p);

const W = 48, H = 48, N = W * H;
const _grp = new Int16Array(N), _lay = new Int16Array(N), _mask = new Uint8Array(N), _dist = new Float32Array(N);
const _r = new Uint8Array(N), _g = new Uint8Array(N), _b = new Uint8Array(N), _a = new Uint8Array(N);
const OX = [-1, 1, 0, 0], OY = [0, 0, -1, 1];

function hd48(layers: PixLayer[], post?: (a: PostApi) => void): HTMLCanvasElement {
  _grp.fill(0); _lay.fill(-1); _mask.fill(0); _dist.fill(0);
  _r.fill(0); _g.fill(0); _b.fill(0); _a.fill(0);

  for (let li = 0; li < layers.length; li++) {
    const L = layers[li];
    for (let y = 0; y < H; y++) {
      const row = y * W, sy = y + 0.5;
      for (let x = 0; x < W; x++) if (L.test(x + 0.5, sy)) { const i = row + x; _grp[i] = L.grp; _lay[i] = li; _mask[i] = 1; }
    }
  }
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x, g = _grp[i];
      if (!g) continue;
      let minD = 6;
      for (let dy = -5; dy <= 5; dy++) {
        const ny = y + dy;
        for (let dx = -5; dx <= 5; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= W || ny < 0 || ny >= H || _grp[ny * W + nx] !== g) {
            const d = Math.hypot(dx, dy);
            if (d < minD) minD = d;
          }
        }
      }
      _dist[i] = minD;
    }
  }
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x, li = _lay[i];
      if (li < 0) continue;
      const L = layers[li], g = L.grp, dC = _dist[i];
      const dL = x > 0 && _grp[i - 1] === g ? _dist[i - 1] : 0;
      const dR = x < W - 1 && _grp[i + 1] === g ? _dist[i + 1] : 0;
      const dU = y > 0 && _grp[i - W] === g ? _dist[i - W] : 0;
      const dD = y < H - 1 && _grp[i + W] === g ? _dist[i + W] : 0;
      const bev = L.bevel ?? 1.25;
      const gx = (dL - dR) * bev, gy = (dU - dD) * bev, gz = 1.85;
      const inv = 1 / Math.hypot(gx, gy, gz);
      const nx = gx * inv, ny = gy * inv, nz = gz * inv;
      let lit = (nx * -0.58 + ny * -0.68 + nz * 0.45) * 0.52 + 0.48 + (24 - y) * 0.0055 + (L.bias || 0);
      if (dC < 1.35) lit -= 0.08;
      if (L.tex) lit += (hash2(x, y) - 0.5) * L.tex;
      const ramp = L.ramp;
      const idx = clamp(Math.floor(lit * ramp.length), 0, ramp.length - 1);
      let rr = ramp[idx][0], gg = ramp[idx][1], bb = ramp[idx][2];
      if (L.rim && nx * 0.5 + ny * 0.5 > 0.35 && dC < 1.8) {
        rr = Math.round(rr * 0.72 + L.rim[0] * 0.28);
        gg = Math.round(gg * 0.72 + L.rim[1] * 0.28);
        bb = Math.round(bb * 0.72 + L.rim[2] * 0.28);
      }
      _r[i] = rr; _g[i] = gg; _b[i] = bb; _a[i] = 255;
    }
  }
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      if (_mask[i]) continue;
      let sr = 0, sg = 0, sb = 0, cnt = 0, topLeft = 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + OX[k], ny = y + OY[k];
        if (nx >= 0 && nx < W && ny >= 0 && ny < H) {
          const ni = ny * W + nx;
          if (_mask[ni]) {
            const base = layers[_lay[ni]].ramp[0];
            sr += base[0]; sg += base[1]; sb += base[2]; cnt++;
            if (OX[k] === 1 || OY[k] === 1) topLeft = 1;
          }
        }
      }
      if (cnt) {
        const mul = topLeft ? 0.72 : 0.48;
        _r[i] = clamp(Math.round((sr / cnt) * mul + 5), 10, 90);
        _g[i] = clamp(Math.round((sg / cnt) * mul + 6), 10, 95);
        _b[i] = clamp(Math.round((sb / cnt) * mul + 14), 16, 120);
        _a[i] = 232;
      }
    }
  }
  const set = (x: number, y: number, hex: string) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
    const rgb = hex2rgb(hex), i = iy * W + ix;
    _r[i] = rgb[0]; _g[i] = rgb[1]; _b[i] = rgb[2]; _a[i] = 255;
  };
  const blend = (x: number, y: number, hex: string, a: number) => {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || ix >= W || iy < 0 || iy >= H || a <= 0) return;
    const rgb = hex2rgb(hex), i = iy * W + ix;
    const oa = _a[i] / 255;
    if (oa === 0) { _r[i] = rgb[0]; _g[i] = rgb[1]; _b[i] = rgb[2]; _a[i] = Math.round(clamp(a, 0, 1) * 255); return; }
    const na = a + oa * (1 - a);
    _r[i] = clamp(Math.round((rgb[0] * a + _r[i] * oa * (1 - a)) / na), 0, 255);
    _g[i] = clamp(Math.round((rgb[1] * a + _g[i] * oa * (1 - a)) / na), 0, 255);
    _b[i] = clamp(Math.round((rgb[2] * a + _b[i] * oa * (1 - a)) / na), 0, 255);
    _a[i] = clamp(Math.round(na * 255), 0, 255);
  };
  const line = (x0: number, y0: number, x1: number, y1: number, hex: string) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    if (steps === 0) { set(x0, y0, hex); return; }
    for (let s = 0; s <= steps; s++) set(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, hex);
  };
  const star = (cx: number, cy: number, r: number, mid: string, core = '#ffffff') => {
    for (let k = 1; k <= r; k++) {
      const a = 1 - (k - 1) / (r + 0.6);
      blend(cx - k, cy, mid, a); blend(cx + k, cy, mid, a);
      blend(cx, cy - k, mid, a); blend(cx, cy + k, mid, a);
    }
    set(cx, cy, core);
  };
  const glow = (cx: number, cy: number, r: number, hex: string, peak: number) => {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r) blend(x, y, hex, peak * (1 - d / r) * (1 - d / r));
    }
  };
  if (post) post({ set, blend, line, star, glow });

  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(W, H), u32 = new Uint32Array(img.data.buffer);
  for (let i = 0; i < N; i++) u32[i] = _a[i] ? pack(_r[i], _g[i], _b[i], _a[i]) : 0;
  g.putImageData(img, 0, 0);
  return cv;
}

const leafBlade = (silver: boolean) => (u: number, v: number) => {
  if (u < -9 || u > 18) return false;
  const off = Math.sin((u + 9) / 27 * Math.PI) * 2.4, hw = 3.2 * Math.sin(Math.PI * (u + 9.6) / 28.2);
  if (Math.abs(v - off) > hw) return false;
  return silver ? v >= off : v < off;
};
const elfGrip = (u: number, v: number) => u >= -18 && u <= -9 && Math.abs(v) <= 1.5;
const elfGuard = (u: number, v: number) => Math.abs(u + 9) <= 1.2 && Math.abs(v) <= 4.2;

export const GEAR_ART: Record<string, () => HTMLCanvasElement> = {
  /* ---- 防具（輕甲法袍 ／ 中甲皮甲 ／ 重甲鎖甲） ---- */
  robe: () => hd48([
    { grp: 1, ramp: RAMP.robe, tex: 0.08, bevel: 1.35, rim: [130, 165, 240], test: (x, y) => inPoly([[16, 13], [32, 13], [37, 43], [11, 43]], x, y) },
    { grp: 2, ramp: RAMP.robe, bevel: 1.4, test: (x, y) => inPoly([[16, 14], [7, 29], [12, 34], [17, 23]], x, y) || inPoly([[32, 14], [41, 29], [36, 34], [31, 23]], x, y) },
    { grp: 3, ramp: RAMP.robe, bevel: 1.5, bias: 0.06, test: (x, y) => inPoly([[15, 8], [24, 6], [33, 8], [35, 17], [24, 22], [13, 17]], x, y) },
    { grp: 4, ramp: RAMP.gold, bevel: 1.4, test: (x, y) => (Math.abs(x - 24) <= 1.8 && y >= 17 && y <= 43) || (y >= 40.5 && y <= 43 && x >= 11.5 && x <= 36.5) },
  ], a => {
    for (let y = 8; y <= 14; y++) for (let x = 19; x <= 29; x++) if (inEll(24, 11, 4.8, 3.2, x + 0.5, y + 0.5)) a.set(x, y, '#100c1e');
    a.line(14, 17, 24, 21, '#e5b54c'); a.line(34, 17, 24, 21, '#b3802f');
    a.line(18, 25, 16, 40, '#241a44'); a.line(30, 25, 32, 40, '#241a44');
    a.glow(24, 21, 5, '#ffe182', 0.3); a.star(24, 21, 3, '#ffe182', '#ffffff');
  }),

  leather: () => hd48([
    { grp: 1, ramp: RAMP.leather, tex: 0.14, bevel: 1.4, test: (x, y) => inPoly([[14, 12], [34, 12], [35, 25], [32, 33], [35, 42], [24, 44], [13, 42], [16, 33], [13, 25]], x, y) },
    { grp: 2, ramp: RAMP.leather, tex: 0.1, bevel: 1.5, bias: 0.05, test: (x, y) => inEll(11.5, 16.5, 6.2, 5.5, x, y) || inEll(36.5, 16.5, 6.2, 5.5, x, y) },
    { grp: 3, ramp: RAMP.copper, bevel: 1.35, test: (x, y) => (y >= 30 && y <= 33.8 && x >= 15 && x <= 33) || (segDist(x, y, 16, 13, 32, 31) <= 1.7 && y >= 13 && y <= 31) },
    { grp: 4, ramp: RAMP.gold, bevel: 1.5, test: (x, y) => x >= 21 && x <= 27 && y >= 29.5 && y <= 34.5 },
  ], a => {
    for (let y = 10; y <= 16; y++) for (let x = 19; x <= 29; x++) if (inPoly([[19, 11], [29, 11], [24, 17]], x + 0.5, y + 0.5)) a.set(x, y, '#140c10');
    a.line(24, 17, 24, 29, '#241612'); a.line(24, 35, 24, 43, '#241612');
    for (const y of [19, 23, 27]) { a.set(22, y, '#e3b68a'); a.set(26, y, '#e3b68a'); }
    a.set(24, 32, '#3e2714'); a.set(11, 15, '#ffd294'); a.set(37, 15, '#ffd294');
  }),

  mail: () => hd48([
    { grp: 1, ramp: RAMP.iron, tex: 0.24, bevel: 1.25, test: (x, y) => inPoly([[14, 31], [34, 31], [36, 43], [12, 43]], x, y) },
    { grp: 2, ramp: RAMP.steel, bevel: 1.55, rim: [140, 180, 245], test: (x, y) => inPoly([[14, 11], [34, 11], [36, 22], [32, 32], [24, 35], [16, 32], [12, 22]], x, y) },
    { grp: 3, ramp: RAMP.steel, bevel: 1.6, bias: 0.04, test: (x, y) => inEll(10.5, 16, 6.8, 6.2, x, y) || inEll(37.5, 16, 6.8, 6.2, x, y) },
    { grp: 4, ramp: RAMP.gold, bevel: 1.45, test: (x, y) => (x >= 16 && x <= 32 && y >= 30.5 && y <= 33) || inPoly([[24, 29], [27.5, 32], [24, 35], [20.5, 32]], x, y) },
  ], a => {
    for (let y = 9; y <= 14; y++) for (let x = 19; x <= 29; x++) if (inEll(24, 11, 5, 2.8, x + 0.5, y + 0.5)) a.set(x, y, '#10121e');
    a.line(24, 15, 24, 28, '#eef3ff'); a.line(25, 15, 25, 28, '#465170');
    a.line(15, 22, 23, 25, '#393e56'); a.line(33, 22, 25, 25, '#393e56');
    for (let y = 35; y <= 41; y += 2) for (let x = 15 + (y % 4 ? 1 : 0); x <= 33; x += 3) a.set(x, y, '#988eb3');
    a.set(9, 14, '#eef3ff'); a.set(39, 14, '#bdc6e0'); a.set(24, 32, '#fff7d0');
  }),

  /* ---- 消耗品（回復藥水 ／ 重生水滴 ／ 強化藥水） ---- */
  potion: () => hd48([
    { grp: 1, ramp: RAMP.wood, bevel: 1.35, test: (x, y) => x >= 20 && x <= 28 && y >= 5 && y <= 10.5 },
    { grp: 2, ramp: RAMP.gold, bevel: 1.45, test: (x, y) => (x >= 18 && x <= 30 && y >= 10 && y <= 13) || (x >= 19.5 && x <= 28.5 && y >= 13 && y <= 17) },
    { grp: 3, ramp: RAMP.glass, bevel: 1.45, rim: [255, 160, 175], test: (x, y) => inPoly([[18, 17], [30, 17], [38, 25], [38, 36], [30, 43], [18, 43], [10, 36], [10, 25]], x, y) },
    { grp: 4, ramp: RAMP.crimson, bevel: 1.45, test: (x, y) => inPoly([[13, 25.5], [35, 25.5], [35, 35], [29, 40.5], [19, 40.5], [13, 35]], x, y) },
  ], a => {
    a.glow(24, 33, 12, '#ec5462', 0.34);
    a.line(15, 26, 33, 26, '#ff989e'); a.line(17, 26, 26, 26, '#ffe4e6');
    a.star(24, 33, 3, '#ff989e', '#fff7d0');
    a.set(28, 30, '#ffe4e6'); a.set(21, 36, '#ff989e');
    a.line(14, 21, 12, 27, '#ffffff'); a.line(15, 20, 13, 25, '#c4ebfc');
  }),

  tear: () => hd48([
    { grp: 1, ramp: RAMP.starB, bevel: 1.55, rim: [220, 245, 255],
      test: (x, y) => {
        if (y < 6 || y > 43) return false;
        if (y <= 28) return Math.abs(x - 24) <= 13.5 * Math.pow((y - 6) / 22, 0.85);
        return inEll(24, 29, 13.5, 13.8, x, y);
      } },
    { grp: 2, ramp: RAMP.moon, bevel: 1.5, bias: 0.08, test: (x, y) => inEll(24, 30, 8.2, 8.6, x, y) },
  ], a => {
    a.glow(24, 29, 14, '#6eb4ff', 0.34);
    a.line(17, 21, 14, 28, '#ffffff'); a.line(18, 19, 15, 26, '#e8fbff'); a.line(15, 31, 17, 35, '#b8e2ff');
    a.star(24, 30, 5, '#b8e2ff', '#ffffff'); a.set(24, 9, '#f2faff');
  }),

  potUp: () => hd48([
    { grp: 1, ramp: RAMP.wood, bevel: 1.35, test: (x, y) => x >= 20 && x <= 28 && y >= 3.5 && y <= 9 },
    { grp: 2, ramp: RAMP.gold, bevel: 1.45, test: (x, y) => (x >= 18.5 && x <= 29.5 && y >= 8.5 && y <= 11.5) || (x >= 20 && x <= 28 && y >= 11.5 && y <= 15.5) },
    { grp: 3, ramp: RAMP.gold, bevel: 1.5, rim: [255, 170, 150], test: (x, y) => inEll(24, 29.5, 15, 14.5, x, y) },
    { grp: 4, ramp: RAMP.crimson, bevel: 1.4, test: (x, y) => inEll(24, 30, 11.5, 11, x, y) },
  ], a => {
    a.glow(24, 30, 13, '#ec5462', 0.32);
    for (let y = 24; y <= 36; y++) for (let x = 23; x <= 25; x++) a.set(x, y, x === 23 ? '#ffe4e6' : '#ffffff');
    for (let y = 29; y <= 31; y++) for (let x = 18; x <= 30; x++) a.set(x, y, y === 29 ? '#ffe4e6' : '#ffffff');
    a.line(13, 22, 11, 28, '#fff7d0');
  }),

  /* ---- 武器（細劍系列 rapier / elfrapier ＋ 精靈雙刀 elfblades） ---- */
  rapier: () => hd48([
    { grp: 1, ramp: RAMP.leather, bevel: 1.3, test: D((u, v) => u >= -14 && u <= -6 && Math.abs(v) <= 1.5) },
    { grp: 2, ramp: RAMP.silver, bevel: 1.5, rim: [130, 175, 240], test: D((u, v) => u >= -5.5 && u <= 24 && Math.abs(v) <= (u > 18 ? 1.3 * (1 - (u - 18) / 6.2) : 1.3)) },
    { grp: 3, ramp: RAMP.gold, bevel: 1.4,
      test: D((u, v) => (Math.abs(u + 5.5) <= 1 && Math.abs(v) <= 6) || (Math.abs(Math.hypot(u + 9.5, v - 2.8) - 4.8) <= 0.95 && v >= -0.5) || Math.hypot(u + 15.5, v) <= 2.3) },
  ], a => {
    lineUV(a, -3, -0.6, 22, -0.6, '#ffffff');
    setUV(a, -5.5, 0, '#ec5462'); setUV(a, -15.5, 0, '#ec5462');
    starUV(a, 23.5, 0, 3, '#cdd7ee');
  }),

  elfrapier: () => hd48([
    { grp: 1, ramp: RAMP.leaf, bevel: 1.3, test: D((u, v) => u >= -14 && u <= -6 && Math.abs(v) <= 1.5) },
    { grp: 2, ramp: RAMP.elfSilver, bevel: 1.5, rim: [180, 255, 200], test: D((u, v) => u >= -5.5 && u <= 24 && Math.abs(v) <= (u > 18 ? 1.5 * (1 - (u - 18) / 6.2) : 1.5)) },
    { grp: 3, ramp: RAMP.leaf, bevel: 1.45,
      test: D((u, v) => ((u + 5.5) / 1.8) ** 2 + ((v - 4) / 3.4) ** 2 <= 1 || ((u + 5.5) / 1.8) ** 2 + ((v + 4) / 3.4) ** 2 <= 1 || (Math.abs(Math.hypot(u + 9.5, v - 2.8) - 4.8) <= 0.8 && v >= -0.5) || Math.hypot(u + 15.5, v) <= 2.2) },
  ], a => {
    lineUV(a, -3, 0, 21, 0, '#9be38a'); lineUV(a, -3, -1, 22, -1, '#ffffff');
    glowUV(a, -5.5, 0, 5, '#9be38a', 0.3); setUV(a, -5.5, 0, '#e2ffd2');
    starUV(a, 23.5, 0, 3, '#d8f5e0');
  }),

  elfblades: () => hd48([
    { grp: 1, ramp: RAMP.leaf, bevel: 1.3, test: D(elfGrip) },
    { grp: 2, ramp: RAMP.leaf, bevel: 1.45, test: D(leafBlade(false)) },
    { grp: 3, ramp: RAMP.elfSilver, bevel: 1.55, rim: [180, 255, 210], test: D(leafBlade(true)) },
    { grp: 4, ramp: RAMP.gold, bevel: 1.4, test: D(elfGuard) },
    { grp: 5, ramp: RAMP.leaf, bevel: 1.3, test: DM(elfGrip) },
    { grp: 6, ramp: RAMP.leaf, bevel: 1.45, test: DM(leafBlade(false)) },
    { grp: 7, ramp: RAMP.elfSilver, bevel: 1.55, rim: [180, 255, 210], test: DM(leafBlade(true)) },
    { grp: 8, ramp: RAMP.gold, bevel: 1.4, test: DM(elfGuard) },
  ], a => {
    glowUV(a, 0, 0, 7, '#9be38a', 0.2);
    setUV(a, -9, 0, '#e2ffd2'); a.set(48 - ux(-9, 0), uy(-9, 0), '#e2ffd2');
  }),
};
