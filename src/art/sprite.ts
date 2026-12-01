import { HK, ctx, snapF } from '../core/canvas';
import { artWho, perf } from '../render/isoState';

/* ================= SPRITES ================= */
export const OL = '#0e0b14';
/* 調色盤的顏色字串 → [r, g, b, a]（用 1×1 畫布讓瀏覽器自己解析，什麼 CSS 顏色寫法都吃）。同一個顏色只解析一次 */
const RGBA = new Map<string, Uint8ClampedArray>();
let rgbaG: CanvasRenderingContext2D | null = null;
function rgba(col: string) {
  let v = RGBA.get(col); if (v) return v;
  if (!rgbaG) { const c = document.createElement('canvas'); c.width = c.height = 1; rgbaG = c.getContext('2d', { willReadFrequently: true }); }
  rgbaG.clearRect(0, 0, 1, 1); rgbaG.fillStyle = col; rgbaG.fillRect(0, 0, 1, 1);
  v = rgbaG.getImageData(0, 0, 1, 1).data; RGBA.set(col, v); return v;
}
export type Sprite = { w: number; h: number; n: HTMLCanvasElement; f: HTMLCanvasElement; wn: HTMLCanvasElement; wf: HTMLCanvasElement; gn: HTMLCanvasElement; gf: HTMLCanvasElement; pn: HTMLCanvasElement; pf: HTMLCanvasElement; rn: HTMLCanvasElement; rf: HTMLCanvasElement };
/* 一張圖 10 個版本（正常 / 翻面 × 一般、受傷白、金邊、紫剪影、紅邊）。
   · 用到才畫：大部分的圖只會用到一般和翻面；以前 10 張全部當場畫好，角色第一次擺出新姿勢、第一次騎狼時卡 15~100ms
   · 整張算好像素再一次貼上（putImageData），不是一格一格 fillRect */
export function makeSprite(rows, pal, s = 1): Sprite {
  const h = rows.length, w = Math.max(...rows.map(r => r.length)), W = w * s, H = h * s;
  const mk = (flip: boolean, solid?: string) => {
    const t0 = performance.now();                                       // 卡頓記錄器：第一次畫這張圖花多久（perf.art）
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), img = g.createImageData(W, H), d = img.data, sc = solid ? rgba(solid) : null;
    for (let y = 0; y < h; y++) { const row = rows[y];
      for (let x = 0; x < row.length; x++) { const col = pal[row[x]]; if (!col) continue;
        const v = sc || rgba(col), px = (flip ? w - 1 - x : x) * s;
        for (let yy = y * s; yy < y * s + s; yy++) for (let xx = px; xx < px + s; xx++) { const o = (yy * W + xx) * 4; d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2]; d[o + 3] = v[3]; } } }
    g.putImageData(img, 0, 0);
    const dt = performance.now() - t0; perf.art += dt; artWho(W, H, dt);
    return c;
  };
  const sp: any = { w: W, h: H };
  const lazy = (k: string, flip: boolean, solid?: string) => Object.defineProperty(sp, k, { configurable: true, enumerable: true,
    get() { const c = mk(flip, solid); Object.defineProperty(sp, k, { value: c, writable: true, enumerable: true, configurable: true }); return c; },
    set(v) { Object.defineProperty(sp, k, { value: v, writable: true, enumerable: true, configurable: true }); } });
  lazy('n', false); lazy('f', true); lazy('wn', false, '#ffffff'); lazy('wf', true, '#ffffff'); lazy('gn', false, '#f2c14e'); lazy('gf', true, '#f2c14e');
  lazy('pn', false, '#9a7cff'); lazy('pf', true, '#9a7cff'); lazy('rn', false, '#ff3a3a'); lazy('rf', true, '#ff3a3a');
  ALL_SPRITES.push(sp);
  return sp as Sprite;
}
/* 空閒時先畫好：主角每個姿勢、怪物的一般 / 翻面 / 受傷閃白 / 紫剪影。
   以前要等第一次用到才畫，第一次攻擊、翻滾、打中怪的那一幀會多花 15~30ms（卡頓記錄器量到的）。
   金邊、紅邊（只有精英怪、特殊狀況用）照舊用到才畫，省記憶體 */
const ALL_SPRITES: any[] = [];
const WARM_KEYS = ['n', 'f', 'wn', 'wf', 'pn', 'pf'];
let warmI = 0, warmK = 0;
/** 每幀呼叫：最多花 budget 毫秒畫還沒畫的圖。全部畫完回傳 true（之後新做的圖也會接著畫） */
export function warmSprites(budget: number): boolean {
  const t0 = performance.now();
  while (warmI < ALL_SPRITES.length) {
    const sp = ALL_SPRITES[warmI], k = WARM_KEYS[warmK];
    if (++warmK >= WARM_KEYS.length) { warmK = 0; warmI++; }
    const d = Object.getOwnPropertyDescriptor(sp, k);
    if (d && d.get) { sp[k]; if (performance.now() - t0 > budget) return false; }   // 還是 getter = 還沒畫，讀一次就畫好
  }
  return true;
}
export function drawSprite(sp, x, y, flip, white, gold: boolean | 'red') {   // gold：外框（true = 金色，'red' = 紅色，精英怪用）
  if (sp.hd) {                                                          // 高解析怪物：用細像素畫，再縮放到世界大小
    const w = sp.w, h = sp.h, X = snapF(x - w / 2), Y = snapF(y - h);
    if (gold) { const gi = gold === 'red' ? (flip ? sp.rf : sp.rn) : flip ? sp.gf : sp.gn, o = HK * 2; for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o]]) ctx.drawImage(gi, X + dx, Y + dy, w, h); }
    ctx.drawImage(white ? (flip ? sp.wf : sp.wn) : (flip ? sp.f : sp.n), X, Y, w, h); return;
  }
  const X = Math.round(x - sp.w / 2), Y = Math.round(y - sp.h);
  if (gold) { const gi = gold === 'red' ? (flip ? sp.rf : sp.rn) : flip ? sp.gf : sp.gn; ctx.drawImage(gi, X - 1, Y); ctx.drawImage(gi, X + 1, Y); ctx.drawImage(gi, X, Y - 1); ctx.drawImage(gi, X, Y + 1); }
  ctx.drawImage(white ? (flip ? sp.wf : sp.wn) : (flip ? sp.f : sp.n), X, Y);
}
/* ---- heroine (traced from the reference art) + weapons ---- */
function outline(rows) {
  const h = rows.length + 2, w = Math.max(...rows.map(r => r.length)) + 2;
  const g = []; for (let y = 0; y < h; y++) g.push(Array(w).fill('.'));
  rows.forEach((r, y) => [...r].forEach((ch, x) => { g[y + 1][x + 1] = ch; }));
  const out = g.map(r => r.slice());
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] === '.')
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) { const c = (g[y+dy] || [])[x+dx]; if (c && c !== '.' && c !== 'o') { out[y][x] = 'o'; break; } }
  return out.map(r => r.join(''));
}
// Scale2x on a char grid (used 3x = 8x before rotating, so diagonals stay clean)
function epx(G) {
  const h = G.length, w = G[0].length, O = [];
  for (let y = 0; y < h * 2; y++) O.push(Array(w * 2));
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? '.' : G[y][x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const P = G[y][x], A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
    O[y*2][x*2] = (C === A && C !== D && A !== B) ? A : P;
    O[y*2][x*2+1] = (A === B && A !== C && B !== D) ? B : P;
    O[y*2+1][x*2] = (D === C && D !== B && C !== A) ? C : P;
    O[y*2+1][x*2+1] = (B === D && B !== A && D !== C) ? D : P;
  }
  return O;
}
const EPXC = new Map();
// rotate weapon art so its tip (drawn pointing at angle `base`) points at `ang`; outline is added after rotating
export function rotGrid(rows, grip, ang, mirror, base = -Math.PI / 2) {
  const w = Math.max(...rows.map(r => r.length)), h = rows.length;
  let cache = EPXC.get(rows); if (!cache) EPXC.set(rows, cache = []);
  let B = cache[mirror ? 1 : 0];
  if (!B) { const G = rows.map(r => { const a = [...r.padEnd(w, '.')]; return mirror ? a.reverse() : a; }); B = cache[mirror ? 1 : 0] = epx(epx(epx(G))); }
  if (mirror) base = Math.PI - base;
  const gx = (mirror ? w - 1 - grip[0] : grip[0]) + .5, gy = grip[1] + .5;
  const th = ang - base, co = Math.cos(th), si = Math.sin(th);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [cx, cy] of [[0,0],[w,0],[0,h],[w,h]]) { const dx = cx - gx, dy = cy - gy;
    const X = dx * co - dy * si, Y = dx * si + dy * co; x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y); }
  x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.ceil(x1); y1 = Math.ceil(y1);
  const out = [];
  for (let Y = y0; Y < y1; Y++) { let row = '';
    for (let X = x0; X < x1; X++) { const px = X + .5, py = Y + .5;
      const sx = px * co + py * si + gx, sy = -px * si + py * co + gy;
      const bx = Math.floor(sx * 8), by = Math.floor(sy * 8);
      row += (by >= 0 && by < h * 8 && bx >= 0 && bx < w * 8) ? B[by][bx] : '.'; }
    out.push(row); }
  return { rows: outline(out), ox: -x0 + 1, oy: -y0 + 1 };
}
