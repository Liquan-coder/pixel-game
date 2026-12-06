/* 新制星飾（4 套裝 × 4 部位 ＋ 4 虹光 ＝ 20 款）的 48×48 高精細暗黑奇幻像素圖（風格 B，詳見 docs/12-06星飾與UI美術風格.md）
   · 48×48 畫布，色相偏移 6 階金屬／寶石色盤 ＋ 距離場立體法線 ＋ 有色暗邊（sel-out，無死黑粗框）
   · 遵循效能鐵則：每張圖第一次用到才畫並快取；單次 Uint32Array + putImageData 寫出，絕不逐像素 fillRect */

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

/* 色相偏移 6 階材質色盤（暗部偏冷深靛／暗褐、亮部偏暖象牙／冰白） */
const RAMP = {
  bone:   makeRamp(['#3c3234', '#655754', '#948578', '#c4b6a1', '#e6dac5', '#f7f1e3']),
  copper: makeRamp(['#2e1618', '#5b2a1e', '#8e4526', '#c26c38', '#e89d5d', '#ffd294']),
  ember:  makeRamp(['#4a0e14', '#9a1f1b', '#e54d26', '#ff8c38', '#ffe17a', '#fffbe0']),
  silver: makeRamp(['#272d44', '#465170', '#6d7b9e', '#9daac9', '#cdd7ee', '#f3f7ff']),
  gold:   makeRamp(['#3e2714', '#754e1d', '#b3802f', '#e5b54c', '#ffe182', '#fff7d0']),
  starB:  makeRamp(['#101b44', '#1f3e8f', '#3874d6', '#6eb4ff', '#b8e2ff', '#f2faff']),
  tealM:  makeRamp(['#16242d', '#2b4752', '#47707a', '#729fa6', '#a4cdd0', '#d8f0f0']),
  jade:   makeRamp(['#0d2e33', '#155c5c', '#22998e', '#4fd9c2', '#9ef5e2', '#e6fff9']),
  glass:  makeRamp(['#182d3e', '#2c536e', '#4f85a6', '#85bad6', '#c4ebfc', '#f2fcff']),
  iron:   makeRamp(['#171424', '#2c263e', '#494061', '#6e6388', '#988eb3', '#c7c0dc']),
  blight: makeRamp(['#220938', '#4d1878', '#8532c7', '#be62f5', '#e4abff', '#fae6ff']),
  toxic:  makeRamp(['#123220', '#236636', '#45a84d', '#7ee06a', '#c4fa9e', '#eeffe0']),
  prism:  makeRamp(['#2d225c', '#5446a8', '#5992e8', '#7cd8f5', '#f0d8ff', '#fff7d6']),
  frost:  makeRamp(['#1b2a4a', '#325282', '#5584b8', '#8ebce8', '#cde8ff', '#f5fbff']),
};

interface PixLayer {
  test: (x: number, y: number) => boolean;
  ramp: RGB[];
  grp: number;
  bevel?: number;   // 邊緣導角強度
  tex?: number;     // 骨質／鍛鐵微紋理
  rim?: RGB;        // 右下環境反光色
  bias?: number;    // 整體明暗微調
}

interface PostApi {
  set: (x: number, y: number, hex: string) => void;
  blend: (x: number, y: number, hex: string, a: number) => void;
  line: (x0: number, y0: number, x1: number, y1: number, hex: string) => void;
  star: (cx: number, cy: number, r: number, mid: string, core?: string) => void;
  glow: (cx: number, cy: number, r: number, hex: string, peak: number) => void;
  has: (x: number, y: number) => boolean;
}

/** 點在多邊形內 */
function inPoly(pts: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 橢圓判斷 */
const inEll = (cx: number, cy: number, rx: number, ry: number, x: number, y: number) =>
  ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

/** 線段距離（畫環、鏈條、爪、彎角用） */
function segDist(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp(((x - x1) * dx + (y - y1) * dy) / l2, 0, 1) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

/** 確定性微紋理雜訊 */
const hash2 = (x: number, y: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/* 預配複用暫存緩衝（避免畫 20 張圖時反覆配置記憶體） */
const W = 48, H = 48, N = W * H;
const _grp = new Int16Array(N);
const _lay = new Int16Array(N);
const _mask = new Uint8Array(N);
const _dist = new Float32Array(N);
const _r = new Uint8Array(N);
const _g = new Uint8Array(N);
const _b = new Uint8Array(N);
const _a = new Uint8Array(N);
const OX = [-1, 1, 0, 0], OY = [0, 0, -1, 1];

/** 48×48 高精細暗黑奇幻像素繪製器（色相偏移階調 ＋ 有色暗邊 sel-out ＋ 單次 putImageData） */
function hd48(layers: PixLayer[], post?: (a: PostApi) => void): HTMLCanvasElement {
  _grp.fill(0); _lay.fill(-1); _mask.fill(0); _dist.fill(0);
  _r.fill(0); _g.fill(0); _b.fill(0); _a.fill(0);

  // 1. 畫層覆蓋（由下往上）
  for (let li = 0; li < layers.length; li++) {
    const L = layers[li];
    for (let y = 0; y < H; y++) {
      const row = y * W, sy = y + 0.5;
      for (let x = 0; x < W; x++) {
        if (L.test(x + 0.5, sy)) {
          const i = row + x;
          _grp[i] = L.grp; _lay[i] = li; _mask[i] = 1;
        }
      }
    }
  }

  // 2. 計算各組到邊界的距離（導出浮雕法線）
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

  // 3. 左上主光立體著色 ＋ 色相偏移色盤映射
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

  // 4. 有色暗邊（sel-out）：依鄰近材質色壓暗＋冷靛偏移，不包死黑粗框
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

  // 5. 手工精雕細節（切面高光、裂縫餘燼、星芒、光暈）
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
    if (oa === 0) {
      _r[i] = rgb[0]; _g[i] = rgb[1]; _b[i] = rgb[2]; _a[i] = Math.round(clamp(a, 0, 1) * 255);
      return;
    }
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
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < r) blend(x, y, hex, peak * (1 - d / r) * (1 - d / r));
      }
    }
  };
  const has = (x: number, y: number) => {
    const ix = Math.round(x), iy = Math.round(y);
    return ix >= 0 && ix < W && iy >= 0 && iy < H && _mask[iy * W + ix] === 1;
  };
  if (post) post({ set, blend, line, star, glow, has });

  // 6. 整張一次 putImageData 寫出
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(W, H);
  const u32 = new Uint32Array(img.data.buffer);
  for (let i = 0; i < N; i++) u32[i] = _a[i] ? pack(_r[i], _g[i], _b[i], _a[i]) : 0;
  g.putImageData(img, 0, 0);
  return cv;
}

/* ================= 20 款星飾 48×48 高精細暗黑像素圖 ================= */
export const TRINKET_ART: Record<string, () => HTMLCanvasElement> = {};
const SPRITES = TRINKET_ART;

/* ---- 1. 【星詠】套裝（觀星銀白 ＋ 深靛星藍 ＋ 星金細釘與十字星芒） ---- */
SPRITES.star_ring = () => hd48([
  { grp: 1, ramp: RAMP.silver, bevel: 1.5, rim: [130, 180, 255],
    test: (x, y) => inEll(24, 29.5, 16.5, 12.2, x, y) && !inEll(24, 29.8, 10.6, 7.2, x, y) },
  { grp: 2, ramp: RAMP.gold, bevel: 1.4,
    test: (x, y) => inPoly([[24, 5], [33, 15.5], [24, 25.5], [15, 15.5]], x, y) },
  { grp: 3, ramp: RAMP.starB, bevel: 1.5,
    test: (x, y) => inPoly([[24, 7.5], [30.5, 15.5], [24, 23], [17.5, 15.5]], x, y) },
], a => {
  a.glow(24, 15.5, 10, '#6db8ff', 0.25);
  a.set(12, 26, '#ffe594'); a.set(36, 26, '#ffe594');
  a.line(13, 23, 16, 20, '#e5b54c'); a.line(35, 23, 32, 20, '#e5b54c');
  a.line(24, 8, 20, 15, '#bfe6ff'); a.line(24, 8, 28, 15, '#8ac8ff');
  a.line(24, 22, 28, 16, '#1a367d');
  a.star(24, 15, 5, '#b8e2ff', '#ffffff');
  a.set(16, 15, '#fff0b5'); a.set(32, 15, '#fff0b5');
});

SPRITES.star_pendant = () => hd48([
  // 頂部吊扣
  { grp: 1, ramp: RAMP.gold, bevel: 1.3,
    test: (x, y) => inPoly([[24, 9.5], [27.5, 13.5], [24, 17], [20.5, 13.5]], x, y) },
  // 銀白外星盤圓環
  { grp: 2, ramp: RAMP.silver, bevel: 1.45, rim: [130, 180, 255],
    test: (x, y) => inEll(24, 29, 14.2, 14.2, x, y) },
  // 內側金框
  { grp: 3, ramp: RAMP.gold, bevel: 1.3,
    test: (x, y) => inEll(24, 29, 11.4, 11.4, x, y) && !inEll(24, 29, 9.4, 9.4, x, y) },
  // 深靛星藍夜空盤面
  { grp: 4, ramp: RAMP.starB, bevel: 1.2, bias: -0.08,
    test: (x, y) => inEll(24, 29, 9.5, 9.5, x, y) },
], a => {
  // V 形銀鏈
  a.line(9, 4, 22, 12, '#6d7b9e'); a.line(39, 4, 26, 12, '#6d7b9e');
  a.line(10, 4, 22, 11, '#cdd7ee'); a.line(38, 4, 26, 11, '#cdd7ee');
  a.glow(24, 29, 11, '#6db8ff', 0.22);
  // 四向金星刻度
  a.set(24, 17, '#ffe182'); a.set(24, 41, '#ffe182'); a.set(12, 29, '#ffe182'); a.set(36, 29, '#ffe182');
  a.set(24, 18, '#fff7d0'); a.set(13, 29, '#fff7d0');
  // 指向雲層之上的斜金指針
  a.line(19, 34, 29, 24, '#e5b54c'); a.line(20, 33, 28, 25, '#fff7d0');
  // 盤心星芒與微星
  a.star(24, 29, 4, '#b8e2ff', '#ffffff');
  a.set(20, 24, '#b8e2ff'); a.set(28, 34, '#6eb4ff');
});

SPRITES.star_crest = () => hd48([
  // 銀白銳角菱形紋章外盾
  { grp: 1, ramp: RAMP.silver, bevel: 1.45, rim: [130, 180, 255],
    test: (x, y) => inPoly([[24, 4], [40, 24], [24, 44], [8, 24]], x, y) },
  // 內側金邊框
  { grp: 2, ramp: RAMP.gold, bevel: 1.35,
    test: (x, y) => inPoly([[24, 8], [36, 24], [24, 40], [12, 24]], x, y) },
  // 深靛星藍琺瑯面
  { grp: 3, ramp: RAMP.starB, bevel: 1.4, bias: -0.05,
    test: (x, y) => inPoly([[24, 10.5], [33.5, 24], [24, 37.5], [14.5, 24]], x, y) },
], a => {
  a.glow(24, 24, 13, '#6eb4ff', 0.25);
  // 琺瑯四象斜光面
  a.line(24, 11, 16, 24, '#6eb4ff'); a.line(24, 11, 32, 24, '#3874d6');
  // 中心大十字星芒（加長星芒拉出標誌性四角星輝）
  a.star(24, 24, 9, '#d0edff', '#ffffff');
  a.set(23, 23, '#d0edff'); a.set(25, 23, '#d0edff'); a.set(23, 25, '#d0edff'); a.set(25, 25, '#d0edff');
  a.set(24, 22, '#ffffff'); a.set(24, 26, '#ffffff'); a.set(22, 24, '#ffffff'); a.set(26, 24, '#ffffff');
  // 四頂角不暗的金星釘
  a.star(24, 7, 1, '#e5b54c', '#fff7d0');
  a.star(24, 41, 1, '#e5b54c', '#fff7d0');
  a.star(11, 24, 1, '#e5b54c', '#fff7d0');
  a.star(37, 24, 1, '#e5b54c', '#fff7d0');
});

SPRITES.star_relic = () => hd48([
  // 古金基座與頂針
  { grp: 1, ramp: RAMP.gold, bevel: 1.35,
    test: (x, y) => inPoly([[16, 43], [32, 43], [29, 39], [19, 39]], x, y) || (Math.abs(x - 24) <= 1.5 && ((y >= 4 && y <= 11) || (y >= 35 && y <= 40))) },
  // 外圈垂直黃金子午環
  { grp: 2, ramp: RAMP.gold, bevel: 1.4,
    test: (x, y) => { const d = Math.hypot(x - 24, y - 23.5); return d <= 14.2 && d >= 11.4; } },
  // 傾斜交錯的銀白黃道軌環
  { grp: 3, ramp: RAMP.silver, bevel: 1.35,
    test: (x, y) => {
      const dx = x - 24, dy = y - 23.5;
      const c1 = Math.cos(0.45), s1 = Math.sin(0.45);
      const rx1 = dx * c1 - dy * s1, ry1 = dx * s1 + dy * c1;
      const e1 = Math.abs((rx1 / 14.5) ** 2 + (ry1 / 5.6) ** 2 - 1) < 0.28;
      const rx2 = dx * c1 + dy * s1, ry2 = -dx * s1 + dy * c1;
      const e2 = Math.abs((rx2 / 12.2) ** 2 + (ry2 / 4.4) ** 2 - 1) < 0.30;
      return e1 || e2;
    } },
  // 中央懸浮星藍天球核
  { grp: 4, ramp: RAMP.starB, bevel: 1.55,
    test: (x, y) => inEll(24, 23.5, 5.4, 5.4, x, y) },
], a => {
  a.glow(24, 23.5, 11, '#6eb4ff', 0.28);
  a.star(24, 23.5, 4, '#b8e2ff', '#ffffff');
  a.set(24, 4, '#fff7d0'); a.set(24, 5, '#ffe182');
  // 軌道上運行的兩顆小星
  a.set(13, 18, '#ffffff'); a.set(14, 18, '#b8e2ff');
  a.set(35, 29, '#ffe182'); a.set(34, 29, '#fff7d0');
});

/* ---- 2. 【疾影】套裝（黑青銅鎖托 ＋ 銳利翡翠月刃／風翼 ＋ 冰白刃光） ---- */
SPRITES.shadow_ring = () => hd48([
  // 破風流線黑青銅戒身
  { grp: 1, ramp: RAMP.tealM, bevel: 1.45, rim: [160, 240, 235],
    test: (x, y) => inEll(24, 29.5, 16.5, 12.2, x, y) && !inEll(24, 30, 10.6, 7.2, x, y) && !(y < 21 && Math.abs(x - 24) < 5.5) },
  // 戒冠左右向內鉤抓的風爪刃
  { grp: 2, ramp: RAMP.tealM, bevel: 1.4,
    test: (x, y) => inPoly([[10, 22], [17.5, 10], [20.5, 13.5], [16.5, 22]], x, y) || inPoly([[38, 22], [30.5, 10], [27.5, 13.5], [31.5, 22]], x, y) },
  // 爪間夾持的發光翡翠小月刃
  { grp: 3, ramp: RAMP.jade, bevel: 1.5,
    test: (x, y) => Math.hypot(x - 24, y - 15.5) <= 6.8 && Math.hypot(x - 27.6, y - 13.5) >= 5.2 },
], a => {
  a.glow(23, 16, 9, '#4fd9c2', 0.28);
  a.line(18, 15, 20, 19, '#e6fff9'); a.set(19, 14, '#ffffff');
  a.star(26, 14, 3, '#9ef5e2', '#ffffff');
  a.set(13, 18, '#a4cdd0'); a.set(35, 18, '#a4cdd0');
});

SPRITES.shadow_pendant = () => hd48([
  { grp: 1, ramp: RAMP.tealM, bevel: 1.4, test: (x, y) => inPoly([[24, 12], [28, 16.5], [24, 21], [20, 16.5]], x, y) },
  { grp: 2, ramp: RAMP.tealM, bevel: 1.2,
    test: (x, y) => Math.hypot(x - 24.5, y - 28.5) <= 14.5 && Math.hypot(x - 31, y - 25.5) >= 10.6 },
  { grp: 3, ramp: RAMP.jade, bevel: 1.5, rim: [190, 255, 245],
    test: (x, y) => Math.hypot(x - 25, y - 28.5) <= 13.2 && Math.hypot(x - 31.2, y - 25.8) >= 10.2 },
], a => {
  a.line(10, 5, 22, 14, '#5e8b94'); a.line(38, 5, 26, 14, '#5e8b94');
  a.line(11, 5, 22, 13, '#9cd0d6'); a.line(37, 5, 26, 13, '#9cd0d6');
  a.glow(23, 28, 12, '#4ce8ce', 0.2);
  a.line(15, 25, 16, 33, '#e6fff9'); a.line(17, 34, 22, 38, '#9ef5e2');
  a.star(30, 27, 4, '#8af5e0', '#ffffff');
  a.set(24, 16, '#9ef5e2');
});

SPRITES.shadow_crest = () => hd48([
  // 左側三層展開青銅風翼
  { grp: 1, ramp: RAMP.tealM, bevel: 1.35,
    test: (x, y) => inPoly([[4, 11], [21, 20], [18, 25], [6, 20]], x, y)
      || inPoly([[6, 21.5], [21, 24.5], [18.5, 30], [9.5, 28.5]], x, y)
      || inPoly([[10.5, 30], [20.5, 30.5], [18, 37.5], [13.5, 35.5]], x, y) },
  // 右側對稱風翼
  { grp: 2, ramp: RAMP.tealM, bevel: 1.35,
    test: (x, y) => inPoly([[44, 11], [27, 20], [30, 25], [42, 20]], x, y)
      || inPoly([[42, 21.5], [27, 24.5], [29.5, 30], [38.5, 28.5]], x, y)
      || inPoly([[37.5, 30], [27.5, 30.5], [30, 37.5], [34.5, 35.5]], x, y) },
  // 中央修長切面翡翠風晶
  { grp: 3, ramp: RAMP.jade, bevel: 1.55, rim: [190, 255, 245],
    test: (x, y) => inPoly([[24, 7], [30.5, 24], [24, 42], [17.5, 24]], x, y) },
], a => {
  a.glow(24, 24, 11, '#4fd9c2', 0.25);
  // 羽翼上緣刃光
  a.line(6, 13, 18, 20, '#d8f0f0'); a.line(42, 13, 30, 20, '#a4cdd0');
  // 翡翠中軸冰白光稜
  a.line(24, 10, 24, 38, '#9ef5e2'); a.line(24, 14, 24, 28, '#e6fff9');
  a.star(24, 20, 4, '#9ef5e2', '#ffffff');
});

SPRITES.shadow_relic = () => hd48([
  // 古銅軟木封塞
  { grp: 1, ramp: RAMP.copper, bevel: 1.3,
    test: (x, y) => x >= 20 && x <= 28 && y >= 5 && y <= 10.5 },
  // 青銅細瓶頸與環扣
  { grp: 2, ramp: RAMP.tealM, bevel: 1.4,
    test: (x, y) => (x >= 18.5 && x <= 29.5 && y >= 10 && y <= 13) || (x >= 19.5 && x <= 28.5 && y >= 13 && y <= 17.5) },
  // 冰藍琉璃厚圓瓶腹
  { grp: 3, ramp: RAMP.glass, bevel: 1.45, rim: [180, 235, 255],
    test: (x, y) => inEll(24, 30, 14.2, 13.5, x, y) },
  // 瓶內翻湧的翡翠潮霧
  { grp: 4, ramp: RAMP.jade, bevel: 1.3,
    test: (x, y) => inEll(24, 32, 10.8, 9.6, x, y) && y >= 26.5 + Math.sin((x - 14) * 0.38) * 2.2 },
], a => {
  a.glow(24, 32, 12, '#4fd9c2', 0.24);
  // 瓶腹左右青銅護帶
  a.line(11, 29, 14, 30, '#47707a'); a.line(37, 29, 34, 30, '#47707a');
  // 霧潮亮波與氣泡星點
  a.line(16, 29, 23, 27, '#e6fff9'); a.line(24, 27, 31, 29, '#9ef5e2');
  a.star(22, 33, 2, '#9ef5e2', '#ffffff');
  a.set(28, 31, '#e6fff9'); a.set(25, 23, '#9ef5e2'); a.set(22, 20, '#c4ebfc');
  // 琉璃左肩弧形高光
  a.line(15, 22, 13, 26, '#ffffff'); a.line(16, 21, 14, 25, '#c4ebfc');
});

/* ---- 3. 【巨骸】套裝（古骨象牙白 ＋ 古銅裂甲 ＋ 深暗餘燼熔火） ---- */
SPRITES.bone_ring = () => hd48([
  // 粗獷指節獸骨戒環（外廓帶骨節稜角）
  { grp: 1, ramp: RAMP.bone, tex: 0.16, bevel: 1.45, rim: [120, 140, 190],
    test: (x, y) => {
      const a = Math.atan2(y - 28.5, x - 24);
      const bulge = 1 + 0.08 * Math.cos(a * 6);
      const o = ((x - 24) / (16.2 * bulge)) ** 2 + ((y - 28.5) / (13 * bulge)) ** 2;
      const n = ((x - 24) / 8.8) ** 2 + ((y - 29.2) / 6.8) ** 2;
      return o <= 1 && n >= 1;
    } },
  // 戒冠古銅重甲座
  { grp: 2, ramp: RAMP.copper, bevel: 1.4,
    test: (x, y) => inPoly([[14, 15], [24, 9.5], [34, 15], [32, 24], [16, 24]], x, y) },
  // 鑲嵌在甲座裡的餘燼熔核
  { grp: 3, ramp: RAMP.ember, bevel: 1.5,
    test: (x, y) => inPoly([[24, 12.5], [29, 17.5], [24, 22], [19, 17.5]], x, y) },
], a => {
  a.glow(24, 17.5, 9, '#ff6a2e', 0.3);
  // 骨節裂紋
  a.line(10, 27, 14, 28, '#4a3d3a'); a.line(38, 27, 34, 28, '#4a3d3a');
  a.line(18, 39, 19, 41, '#4a3d3a'); a.line(30, 39, 29, 41, '#4a3d3a');
  // 古銅鉚釘與熔核亮心
  a.set(16, 17, '#ffd294'); a.set(32, 17, '#ffd294');
  a.star(24, 17, 2, '#ffe17a', '#fffbe0');
});

SPRITES.bone_pendant = () => hd48([
  // 古銅鉚釘箍托
  { grp: 1, ramp: RAMP.copper, bevel: 1.4,
    test: (x, y) => inPoly([[15, 13], [33, 13], [31, 20.5], [17, 20.5]], x, y) },
  // 銳利微彎巨獸獠牙（略向右彎出野獸獠牙弧度）
  { grp: 2, ramp: RAMP.bone, tex: 0.14, bevel: 1.45, rim: [130, 145, 195],
    test: (x, y) => inPoly([[17, 19.5], [30.5, 19.5], [29.5, 28], [28, 36], [26.5, 43.5], [21.5, 38], [18, 29]], x, y) },
], a => {
  // 雙股暗銅鍊
  a.line(10, 4, 19, 13, '#8e4526'); a.line(38, 4, 29, 13, '#8e4526');
  a.line(11, 4, 20, 12, '#e89d5d'); a.line(37, 4, 28, 12, '#e89d5d');
  // 箍托鉚釘
  a.set(18, 16, '#ffd294'); a.set(24, 16, '#ffd294'); a.set(30, 16, '#ffd294');
  // 骨牙內部三百年未熄的熔火斜裂紋
  a.glow(24, 28, 8, '#ff5e26', 0.35);
  a.line(21, 22, 26, 28, '#5b2016'); a.line(26, 28, 22, 34, '#5b2016');
  a.line(21, 23, 25, 28, '#ff6e2e'); a.line(25, 28, 22, 33, '#ff8c38');
  a.set(24, 27, '#ffe17a'); a.set(25, 28, '#fffbe0');
  // 牙緣骨高光
  a.line(19, 22, 19, 33, '#f7f1e3');
});

SPRITES.bone_crest = () => hd48([
  { grp: 1, ramp: RAMP.iron, bevel: 0.9,
    test: (x, y) => inPoly([[12, 13], [24, 8], [36, 13], [34, 33], [24, 43], [14, 33]], x, y) },
  { grp: 2, ramp: RAMP.copper, bevel: 1.4,
    test: (x, y) => inPoly([[8, 6], [12, 7], [13.5, 13], [18, 17], [16, 21.5], [10.5, 18.5], [7.5, 12.5]], x, y) },
  { grp: 3, ramp: RAMP.copper, bevel: 1.4,
    test: (x, y) => inPoly([[40, 6], [36, 7], [34.5, 13], [30, 17], [32, 21.5], [37.5, 18.5], [40.5, 12.5]], x, y) },
  { grp: 4, ramp: RAMP.bone, tex: 0.12, bevel: 1.35, rim: [120, 150, 210],
    test: (x, y) => inPoly([[24, 11], [17, 13], [13.5, 18.5], [13.5, 24], [12, 26], [15.5, 30.5], [16.8, 36], [19.5, 40], [28.5, 40], [31.2, 36], [32.5, 30.5], [36, 26], [34.5, 24], [34.5, 18.5], [31, 13]], x, y) },
], a => {
  a.line(9, 10, 12, 11, '#3b1a14'); a.line(10, 14, 14, 15, '#3b1a14');
  a.line(39, 10, 36, 11, '#3b1a14'); a.line(38, 14, 34, 15, '#3b1a14');
  a.line(25, 12, 23, 17, '#342626'); a.line(23, 17, 25, 20, '#342626'); a.line(25, 20, 23, 23, '#342626');
  a.set(24, 16, '#e55c2e'); a.set(24, 19, '#ff9c4a');
  for (let y = 22; y <= 27; y++) {
    for (let x = 15; x <= 22; x++) if (inPoly([[15.5, 22], [22, 24], [20.8, 27.5], [16, 26.2]], x + 0.5, y + 0.5)) a.set(x, y, '#140c12');
    for (let x = 26; x <= 33; x++) if (inPoly([[32.5, 22], [26, 24], [27.2, 27.5], [32, 26.2]], x + 0.5, y + 0.5)) a.set(x, y, '#140c12');
  }
  a.glow(19, 25, 4.2, '#ff5926', 0.42);
  a.glow(29, 25, 4.2, '#ff5926', 0.42);
  a.set(18, 25, '#d8361c'); a.set(19, 25, '#ff8e3c'); a.set(20, 25, '#fff3b8');
  a.set(30, 25, '#d8361c'); a.set(29, 25, '#ff8e3c'); a.set(28, 25, '#fff3b8');
  a.line(24, 28, 23, 31, '#181016'); a.line(24, 28, 25, 31, '#181016'); a.set(24, 30, '#181016');
  a.line(18, 34, 30, 34, '#4c3e3a');
  a.line(20, 34, 20, 39, '#261d1e'); a.line(23, 34, 23, 39, '#261d1e');
  a.line(25, 34, 25, 39, '#261d1e'); a.line(28, 34, 28, 39, '#261d1e');
  a.line(19, 13, 23, 12, '#fff9eb'); a.set(16, 17, '#f7f1e3');
});

SPRITES.bone_relic = () => hd48([
  // 不規則多稜古銅岩甲外殼
  { grp: 1, ramp: RAMP.copper, tex: 0.22, bevel: 1.35,
    test: (x, y) => inPoly([[24, 6], [38, 15], [40, 29], [31, 41], [17, 41], [8, 29], [10, 15]], x, y) },
  // 內層深色戰損石心殘片（壓暗石心凸顯脈動熔岩裂縫）
  { grp: 2, ramp: RAMP.iron, tex: 0.18, bevel: 1.4, bias: -0.05,
    test: (x, y) => inPoly([[24, 10.5], [33.5, 18], [34, 29.5], [24, 37], [14, 29.5], [14.5, 18]], x, y) },
], a => {
  a.glow(24, 24, 14, '#ff5926', 0.48);
  // 網狀迸裂的脈動熔岩心紋
  a.line(24, 12, 21, 21, '#d63318'); a.line(21, 21, 27, 29, '#d63318'); a.line(27, 29, 22, 36, '#d63318');
  a.line(24, 24, 33, 20, '#d63318'); a.line(24, 24, 15, 28, '#d63318');
  a.line(24, 14, 22, 22, '#ff7d2e'); a.line(22, 22, 26, 28, '#ff7d2e'); a.line(26, 28, 23, 34, '#ff6826');
  a.line(24, 24, 31, 21, '#ff983c'); a.line(24, 24, 17, 27, '#ff983c');
  // 脈動白金炙熱心核
  a.star(24, 24, 5, '#ffe17a', '#fffbe0');
  a.set(23, 23, '#ffe17a'); a.set(25, 23, '#ff983c'); a.set(23, 25, '#ff983c'); a.set(25, 25, '#ffe17a');
});

/* ---- 4. 【蝕星】套裝（暗鑄鐵棘刺 ＋ 蝕星紫晶 ＋ 毒翠微芒） ---- */
SPRITES.blight_ring = () => hd48([
  // 棘刺暗鑄鐵戒身
  { grp: 1, ramp: RAMP.iron, tex: 0.1, bevel: 1.4,
    test: (x, y) => {
      const a = Math.atan2(y - 29, x - 24);
      const thorn = 1 + 0.1 * Math.pow(Math.max(0, Math.cos(a * 8)), 2.5);
      const o = ((x - 24) / (16.2 * thorn)) ** 2 + ((y - 29) / (12.5 * thorn)) ** 2;
      const n = ((x - 24) / 10.2) ** 2 + ((y - 29.5) / 7.2) ** 2;
      return o <= 1 && n >= 1;
    } },
  // 六芒黑鐵荊棘戒冠
  { grp: 2, ramp: RAMP.iron, bevel: 1.35,
    test: (x, y) => {
      const dx = x - 24, dy = y - 16.5, r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      return r <= 7.2 + 3.4 * Math.pow(Math.max(0, Math.cos(ang * 6)), 2.2);
    } },
  // 蝕星紫晶核心
  { grp: 3, ramp: RAMP.blight, bevel: 1.55,
    test: (x, y) => inEll(24, 16.5, 5.8, 5.8, x, y) },
], a => {
  a.glow(24, 16.5, 10, '#be62f5', 0.3);
  a.set(22, 14, '#ffffff'); a.set(23, 14, '#fae6ff'); a.set(22, 15, '#fae6ff');
  a.set(26, 18, '#7ee06a'); a.set(27, 17, '#c4fa9e');
  a.set(10, 29, '#988eb3'); a.set(38, 29, '#988eb3');
});

SPRITES.blight_pendant = () => hd48([
  // 黑鐵尖冠托座
  { grp: 1, ramp: RAMP.iron, bevel: 1.35,
    test: (x, y) => inPoly([[24, 9], [31.5, 16], [28, 20.5], [20, 20.5], [16.5, 16]], x, y) },
  // 紫晶淚滴主體（帶黑鐵細邊）
  { grp: 2, ramp: RAMP.iron, bevel: 1.2,
    test: (x, y) => inPoly([[24, 14], [34, 24], [24, 40], [14, 24]], x, y) },
  { grp: 3, ramp: RAMP.blight, bevel: 1.5, rim: [130, 240, 120],
    test: (x, y) => inPoly([[24, 16.5], [31.5, 24], [24, 37.5], [16.5, 24]], x, y) },
  // 尖端將墜未墜的毒翠液珠
  { grp: 4, ramp: RAMP.toxic, bevel: 1.45,
    test: (x, y) => inPoly([[24, 39.5], [26.8, 43], [24, 46], [21.2, 43]], x, y) },
], a => {
  a.line(10, 4, 21, 12, '#494061'); a.line(38, 4, 27, 12, '#494061');
  a.line(11, 4, 21, 11, '#8b7fa4'); a.line(37, 4, 27, 11, '#8b7fa4');
  a.glow(24, 25, 11, '#be62f5', 0.25);
  a.line(24, 18, 20, 24, '#fae6ff'); a.line(20, 24, 23, 33, '#e4abff');
  a.set(21, 22, '#ffffff'); a.set(24, 42, '#eeffe0');
});

SPRITES.blight_crest = () => hd48([
  { grp: 1, ramp: RAMP.iron, tex: 0.1, bevel: 1.35,
    test: (x, y) => {
      const dx = x - 24, dy = y - 23.5, r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      return r <= 12.2 + 7.2 * Math.pow(Math.max(0, Math.cos(ang * 8)), 2.4);
    } },
  { grp: 2, ramp: RAMP.iron, bevel: 0.8,
    test: (x, y) => inEll(24, 23.5, 12.2, 7.8, x, y) },
  { grp: 3, ramp: RAMP.blight, bevel: 1.5,
    test: (x, y) => inEll(24, 23.5, 9.8, 6.2, x, y) },
  { grp: 4, ramp: RAMP.toxic, bevel: 1.4,
    test: (x, y) => inPoly([[24, 38], [26.6, 42.5], [24, 45.5], [21.4, 42.5]], x, y) },
], a => {
  a.glow(24, 23.5, 10, '#b654ff', 0.24);
  a.line(24, 18, 24, 29, '#12051d');
  a.line(23, 20, 23, 27, '#1b0829'); a.line(25, 20, 25, 27, '#1b0829');
  a.set(20, 21, '#ffffff'); a.set(21, 21, '#f4d6ff'); a.set(20, 22, '#f4d6ff');
  a.set(27, 25, '#86f072'); a.set(28, 24, '#c4fa9e');
  a.set(24, 41, '#eeffe0');
});

SPRITES.blight_relic = () => hd48([
  // 壺口與細頸
  { grp: 1, ramp: RAMP.iron, bevel: 1.35,
    test: (x, y) => (x >= 18.5 && x <= 29.5 && y >= 11.5 && y <= 14.5) || (x >= 20 && x <= 28 && y >= 14.5 && y <= 18.5) },
  // 圓腹黑鐵壺身
  { grp: 2, ramp: RAMP.iron, tex: 0.14, bevel: 1.4,
    test: (x, y) => inEll(24, 30.5, 13.5, 12.8, x, y) },
  // 壺腹透出的蝕星紫光核心
  { grp: 3, ramp: RAMP.blight, bevel: 1.45,
    test: (x, y) => inEll(24, 31, 8.8, 8.5, x, y) },
  // 交叉護籠鐵帶
  { grp: 4, ramp: RAMP.iron, bevel: 1.1,
    test: (x, y) => inEll(24, 31, 10, 9.5, x, y) && (segDist(x, y, 16, 23, 32, 39) < 1.25 || segDist(x, y, 32, 23, 16, 39) < 1.25) },
], a => {
  a.glow(24, 31, 11, '#be62f5', 0.28);
  // 壺心紫亮與毒翠點
  a.set(21, 28, '#ffffff'); a.set(22, 29, '#fae6ff');
  a.set(27, 33, '#7ee06a'); a.set(26, 34, '#c4fa9e');
  // 壺口不斷升起的蝕星紫煙與毒星
  a.glow(24, 8, 5, '#be62f5', 0.25);
  a.line(23, 10, 21, 7, '#b658f5'); a.set(22, 5, '#e4abff');
  a.line(25, 10, 27, 6, '#8532c7'); a.set(28, 4, '#7ee06a');
  a.set(25, 8, '#fae6ff');
});

/* ---- 5. 1% 虹光神物（4 款終極大獎：流彩稜晶 ＋ 星金軌環 ＋ 白金星芒） ---- */
SPRITES.rb_starcore = () => hd48([
  { grp: 1, ramp: RAMP.gold, bevel: 1.2,
    test: (x, y) => {
      const dx = x - 24, dy = y - 24, c = Math.cos(0.48), s = Math.sin(0.48);
      const rx = dx * c - dy * s, ry = dx * s + dy * c;
      return Math.abs((rx / 19) ** 2 + (ry / 6.8) ** 2 - 1) < 0.24;
    } },
  { grp: 2, ramp: RAMP.prism, bevel: 1.45,
    test: (x, y) => {
      const dx = Math.abs(x - 24), dy = Math.abs(y - 24);
      return (dx * 0.35 + dy <= 18.5 && dy * 0.35 + dx <= 18.5 && (dx + dy) <= 15.5)
        || (dx <= 4.5 && dy <= 19.5 && dx * 2.5 + dy <= 20)
        || (dy <= 4.5 && dx <= 19.5 && dy * 2.5 + dx <= 20);
    } },
  { grp: 3, ramp: RAMP.starB, bevel: 1.5,
    test: (x, y) => inPoly([[24, 11], [32.5, 24], [24, 37], [15.5, 24]], x, y) },
], a => {
  a.glow(24, 24, 15, '#9ce8ff', 0.24);
  a.glow(28, 28, 10, '#e3a6ff', 0.18);
  a.line(24, 12, 18, 24, '#e6f9ff'); a.line(24, 12, 30, 24, '#ffe99e');
  a.line(24, 36, 30, 24, '#d9a4ff');
  a.star(24, 24, 7, '#fff2ba', '#ffffff');
  a.set(23, 23, '#ffffff'); a.set(25, 23, '#ffffff'); a.set(23, 25, '#ffffff'); a.set(25, 25, '#ffffff');
  a.set(11, 13, '#82eeff'); a.set(37, 34, '#ffe896'); a.set(36, 13, '#e5b8ff'); a.set(12, 35, '#9bc6ff');
});

SPRITES.rb_twinwolf = () => hd48([
  // 外圈流彩雙狼星章框
  { grp: 1, ramp: RAMP.prism, bevel: 1.35,
    test: (x, y) => { const d = Math.hypot(x - 24, y - 27); return d <= 15.8 && d >= 12.8; } },
  // 左半：霜狼（冷銀藍，含尖耳與頰毛剪影）
  { grp: 2, ramp: RAMP.frost, bevel: 1.45,
    test: (x, y) => x <= 24 && (
      inEll(24, 27, 13.5, 13.5, x, y)
      || inPoly([[10, 12], [17.5, 17.5], [11.5, 22.5]], x, y)
      || inPoly([[9, 28], [13, 26], [12.5, 32]], x, y)
    ) },
  // 右半：火狼（熾金銅，對稱尖耳與頰毛剪影）
  { grp: 3, ramp: RAMP.gold, bevel: 1.45,
    test: (x, y) => x >= 24 && (
      inEll(24, 27, 13.5, 13.5, x, y)
      || inPoly([[38, 12], [30.5, 17.5], [36.5, 22.5]], x, y)
      || inPoly([[39, 28], [35, 26], [35.5, 32]], x, y)
    ) },
], a => {
  // 墜飾雙色細鍊（左冰銀、右星金）
  a.line(10, 4, 21, 11, '#8ebce8'); a.line(38, 4, 27, 11, '#e5b54c');
  a.glow(17, 26, 7, '#72dcff', 0.26);
  a.glow(31, 26, 7, '#ff9c42', 0.26);
  // 中軸星紫裂隙＋狼鼻吻刻線
  a.line(24, 14, 24, 40, '#2b1e54');
  a.line(13, 30, 20, 35, '#253c66'); a.line(35, 30, 28, 35, '#754e1d');
  // 霜狼冰藍眼、火狼熾金眼
  a.line(15, 25, 19, 26, '#122244'); a.set(17, 25, '#82eeff'); a.set(18, 25, '#ffffff');
  a.line(33, 25, 29, 26, '#4a1c10'); a.set(31, 25, '#ffae4a'); a.set(30, 25, '#fff7d0');
  // 頂端虹光星冠
  a.star(24, 10, 4, '#e5b8ff', '#ffffff');
  a.set(12, 15, '#cde8ff'); a.set(36, 15, '#fff7d0');
});

SPRITES.rb_infinitering = () => hd48([
  // 左環：星金環
  { grp: 1, ramp: RAMP.gold, bevel: 1.5,
    test: (x, y) => { const d = Math.hypot(x - 16.5, y - 24); return d <= 12.2 && d >= 7.2; } },
  // 右環：流彩虹環
  { grp: 2, ramp: RAMP.prism, bevel: 1.5,
    test: (x, y) => { const d = Math.hypot(x - 31.5, y - 24); return d <= 12.2 && d >= 7.2; } },
  // 上半交叉處讓金環壓在虹環上，做出真交扣立體感
  { grp: 3, ramp: RAMP.gold, bevel: 1.5,
    test: (x, y) => y < 24 && Math.abs(x - 24) < 5 && Math.hypot(x - 16.5, y - 24) <= 12.2 && Math.hypot(x - 16.5, y - 24) >= 7.2 },
], a => {
  a.glow(24, 24, 11, '#fff0b5', 0.25);
  a.glow(32, 24, 10, '#86e2ff', 0.18);
  // 中央交會處綻放白金星芒
  a.star(24, 24, 6, '#ffe994', '#ffffff');
  // 環上繞行星點
  a.set(11, 17, '#fff7d0'); a.set(37, 17, '#ffffff');
  a.set(24, 11, '#82eeff'); a.set(24, 37, '#e5b8ff');
});

SPRITES.rb_echochime = () => hd48([
  // 頂端星金懸掛環與橫梁
  { grp: 1, ramp: RAMP.gold, bevel: 1.4,
    test: (x, y) => {
      const topRing = Math.hypot(x - 24, y - 7) <= 3.6 && Math.hypot(x - 24, y - 7) >= 1.6;
      const bar = inPoly([[10, 12], [38, 12], [35, 16], [13, 16]], x, y);
      return topRing || bar;
    } },
  // 左星藍音柱
  { grp: 2, ramp: RAMP.starB, bevel: 1.45,
    test: (x, y) => inPoly([[14, 18], [18, 18], [17.5, 34], [16, 38], [14.5, 34]], x, y) },
  // 右紫晶音柱
  { grp: 3, ramp: RAMP.blight, bevel: 1.45,
    test: (x, y) => inPoly([[30, 18], [34, 18], [33.5, 34], [32, 38], [30.5, 34]], x, y) },
  // 中央主長流彩稜晶柱
  { grp: 4, ramp: RAMP.prism, bevel: 1.55,
    test: (x, y) => inPoly([[24, 16.5], [28.5, 27], [24, 42.5], [19.5, 27]], x, y) },
], a => {
  // 細金吊線
  a.line(16, 15, 16, 18, '#e5b54c'); a.line(32, 15, 32, 18, '#e5b54c'); a.line(24, 15, 24, 17, '#fff7d0');
  a.glow(24, 28, 12, '#a6e8ff', 0.25);
  // 中柱高光與十字星響
  a.line(24, 19, 21, 27, '#e6f9ff'); a.line(24, 19, 27, 27, '#ffe994');
  a.star(24, 27, 5, '#ffe994', '#ffffff');
  // 底部三顆殘響星露
  a.set(16, 40, '#82eeff'); a.set(32, 40, '#e5b8ff'); a.set(24, 44, '#fff7d0');
});
