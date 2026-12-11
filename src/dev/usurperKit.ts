/* 蝕星篡奪者：兩個階段共用的東西（圖、水晶、離手的斷杖、時間工具、打中判定）。招式在 usurper.ts（一階段）、usurperP2.ts（變身、二階段、倒下） */
import { G } from '../core/state';
import { TAU, clamp, pick, rr } from '../core/util';
import { HK, ctx, snapF } from '../core/canvas';
import { ANIM, BOX, DATA, DT, PAL, TIP } from '../art/usurperArt';
import { DG } from '../data/items';
import { hurtPlayer } from '../game/combat';
import { hitSpark } from '../game/worldUpdate';
import { moveEnt } from '../game/collision';
import { keepIn } from '../world/regionBoss';
import { ground } from '../render/groundAt';

export const ID = 'usurper';
export const COL = ['#6a34a4', '#ac6ce8', '#e6c8fa'], GOLD = '#f2d686';
export type Act = keyof typeof ANIM;

/* ---------- 圖：解壓縮一次，每張第一次用到才變成畫布（整張像素一次貼上） ---------- */
let raw: Uint8Array | null = null;
export const ready = () => !!raw;
export async function load() {
  const z = Uint8Array.from(atob(DATA), c => c.charCodeAt(0));
  raw = new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
}
const rgba = (c: number) => (255 << 24 | (c & 255) << 16 | (c >> 8 & 255) << 8 | c >> 16) >>> 0;
const RGBA = PAL.map(rgba), INK = PAL.length - 1, imgs = new Map<number, HTMLCanvasElement>();
export const SC = 2;                                                            // 圖放大幾倍（原圖 76 格高，跟女巫差不多，沒有 Boss 的樣子）
function big(k: number) {                                                 // 放大兩倍：斜邊補圓（Scale2x），黑框再削回 1 格細，像素粗細跟女巫一樣
  const [, , w, h, o0] = BOX[k], s = raw!, at = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h ? 255 : s[o0 + y * w + x], W = w * 2, H = h * 2, o = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const E = at(x, y), U = at(x, y - 1), L = at(x - 1, y), R = at(x + 1, y), B = at(x, y + 1), c = U !== B && L !== R, i = y * 2 * W + x * 2;
    o[i] = c && L === U ? L : E; o[i + 1] = c && U === R ? R : E; o[i + W] = c && L === B ? L : E; o[i + W + 1] = c && B === R ? R : E; }
  const r = o.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (o[i] === INK && (x === 0 || y === 0 || x === W - 1 || y === H - 1 || o[i - 1] === 255 || o[i + 1] === 255 || o[i - W] === 255 || o[i + W] === 255)) r[i] = 255; }
  return r;
}
function image(k: number, white: boolean) {               // white = 被打到閃白（黑邊留著，跟 GIF 一樣）
  const id = k * 2 + (white ? 1 : 0); let c = imgs.get(id); if (c) return c;
  const w = BOX[k][2] * SC, h = BOX[k][3] * SC, s = big(k); c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!, im = g.createImageData(w, h), d = new Uint32Array(im.data.buffer), W = rgba(0xfff6ff);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) { const v = s[o]; if (v !== 255) d[y * w + x] = white && v !== INK ? W : RGBA[v]; }
  g.putImageData(im, 0, 0); imgs.set(id, c); return c;
}
/* ---------- 水晶：32 個角度 × 幾種大小 × 一般 / 發白光，全部放同一張圖（3D 只要一次繪圖） ---------- */
const NA = 32, CELL = 64, GEMS = [[10.8, 4.6], [14, 4.6], [17, 6], [21, 6.6], [28, 8]];   // 0、1 = 立在頭後面的光環；2、3 = 飛出去的刀刃、晶彈；4 = 從天上掉下來的
let atlas: HTMLCanvasElement | null = null;
function gemAtlas() {
  const c = document.createElement('canvas'); c.width = NA * CELL; c.height = GEMS.length * 2 * CELL;
  const g = c.getContext('2d')!, im = g.createImageData(c.width, c.height), d = new Uint32Array(im.data.buffer), [k2, k3, k4] = COL.map(s => rgba(parseInt(s.slice(1), 16))), ink = rgba(0x0a0610), wh = rgba(0xffffff);
  for (let s = 0; s < GEMS.length; s++) for (let hot = 0; hot < 2; hot++) for (let i = 0; i < NA; i++) {
    const [L, w] = GEMS[s], a = i / NA * TAU, ca = Math.cos(a), sa = Math.sin(a), up = ca >= 0 ? 1 : -1, ox = i * CELL, oy = (s * 2 + hot) * CELL;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const X = x + .5 - CELL / 2, Y = y + .5 - CELL / 2, u = X * ca + Y * sa, v = (-X * sa + Y * ca) * up;   // 亮面永遠朝上
      if (Math.abs(u) / L + Math.abs(v) / w <= 1) d[(oy + y) * c.width + ox + x] = hot ? wh : v < -w * .15 ? k4 : u > 0 ? k3 : k2;
      else if (Math.abs(u) / (L + 1.5) + Math.abs(v) / (w + 1.2) <= 1) d[(oy + y) * c.width + ox + x] = ink; } }
  g.putImageData(im, 0, 0); return c;
}
export function gem(x: number, y: number, a: number, size: number, hot = false, k = 1) {   // k = 縮小（水晶碎掉、縮進地裡）
  const i = ((Math.round(a / TAU * NA) % NA) + NA) % NA, s = CELL * HK * k;
  ctx.drawImage(atlas ??= gemAtlas(), i * CELL, (size * 2 + (hot ? 1 : 0)) * CELL, CELL, CELL, snapF(x - s / 2), snapF(y - s / 2), s, s);
}
export function star(x: number, y: number, r: number, col = COL[2]) {             // 十字閃光（r = 美術格）
  const q = HK, X = snapF(x), Y = snapF(y); ctx.fillStyle = col; ctx.fillRect(X - r * q, Y, (2 * r + 1) * q, q); ctx.fillRect(X, Y - r * q, q, (2 * r + 1) * q);
  const m = Math.max(1, Math.round(r * .5)); ctx.fillStyle = '#ffffff'; ctx.fillRect(X - m * q, Y, (2 * m + 1) * q, q); ctx.fillRect(X, Y - m * q, q, (2 * m + 1) * q); ctx.fillRect(X - q, Y - q, 3 * q, 3 * q);
}
/* 整張身體：e 在 (x, y)、第 k 張。朝左時翻面畫（圖只存朝右的） */
export function body(k: number, x: number, y: number, flip: boolean, white = false, shade = false) {
  const [bx, by, w, h] = BOX[k], q = HK * SC, im = image(k, white), W = w * q, H = h * q, X = snapF(x + (flip ? -(bx + w) : bx) * q), Y = snapF(y + 2 + by * q);
  if (shade) { if (flip) ground.shade(im, X + W, Y, -W, H); else ground.shade(im, X, Y, W, H); }   // 照太陽方向躺在地上的影子（3D 才有，跟樹一樣）
  if (!flip) { ctx.drawImage(im, X, Y, W, H); return; }
  ctx.save(); ctx.translate(X + W, 0); ctx.scale(-1, 1); ctx.drawImage(im, 0, Y, W, H); ctx.restore();
}
/* ---------- 離手的斷杖：32 個角度 × 一般 / 發白光。格子中間離杖尖 SPT、離手 15（放大後的像素） ---------- */
const SPC = 112, SPT = TIP.stick[0] * SC - 15; let spAtlas: HTMLCanvasElement | null = null;
function spearAtlas() {
  const c = document.createElement('canvas'); c.width = NA * SPC; c.height = 2 * SPC; const g = c.getContext('2d')!, im = g.createImageData(c.width, c.height), d = new Uint32Array(im.data.buffer);
  for (let hot = 0; hot < 2; hot++) { const k = ANIM.stick[hot], [bx, by, w, h] = BOX[k], s = big(k), W = w * SC, H = h * SC;
    for (let i = 0; i < NA; i++) { const ca = Math.cos(i / NA * TAU), sa = Math.sin(i / NA * TAU);
      for (let y = 0; y < SPC; y++) for (let x = 0; x < SPC; x++) { const X = x + .5 - SPC / 2, Y = y + .5 - SPC / 2, u = Math.floor(X * ca + Y * sa + 15 - bx * SC), v = Math.floor(-X * sa + Y * ca - by * SC);
        if (u >= 0 && v >= 0 && u < W && v < H) { const q = s[v * W + u]; if (q !== 255) d[(hot * SPC + y) * c.width + i * SPC + x] = RGBA[q]; } } } }
  g.putImageData(im, 0, 0); return c;
}
export function spear(x: number, y: number, a: number, hot = false, floor = 1e9) {   // (x, y) = 杖尖在畫面哪裡；floor = 這條線以下埋在地裡，不畫
  const i = ((Math.round(a / TAU * NA) % NA) + NA) % NA, A = i / NA * TAU, s = SPC * HK, X = snapF(x - Math.cos(A) * SPT * HK - s / 2), Y = snapF(y - Math.sin(A) * SPT * HK - s / 2), h = clamp(Math.round((floor - Y) / HK), 1, SPC);
  ctx.drawImage(spAtlas ??= spearAtlas(), i * SPC, hot ? SPC : 0, SPC, h, X, Y, s, h * HK);
}
/** 第一次要用之前先畫好，開打時才不會卡一下 */
export function warmUp() { atlas ??= gemAtlas(); spAtlas ??= spearAtlas(); }

/* ---------- 時間、判定 ---------- */
export const base = 22;                                                         // 一下的基本傷害
export const ease = { io: (t: number) => t * t * (3 - 2 * t), out: (t: number) => 1 - (1 - t) ** 3, in: (t: number) => t ** 3, lin: (t: number) => t };
export function lp(t: number, ks: [number, number, keyof typeof ease][]) { for (let i = 1; i < ks.length; i++) if (t <= ks[i][0]) { const [a, u] = ks[i - 1], [b, v, e] = ks[i]; return u + (v - u) * ease[e](clamp((t - a) / (b - a), 0, 1)); } return ks[ks.length - 1][1]; }
export const dirOf = (e) => e.flip ? -1 : 1;
export function hoverOf(e) { return e.phase === 2 && e.hover > .05 ? e.hover + (e.hover > 1 ? Math.sin(G.time * 22) * 1.1 : 0) : 0; }   // 振翼貼地滑行時離地多高（帶一點翅膀微震）
export function tipOf(e): [number, number] { const a: number[] = TIP[e.an as Act], i = frameNo(e) * 2; return [e.x + dirOf(e) * a[i] * HK * SC, e.y + 2 + a[i + 1] * HK * SC - hoverOf(e)]; }   // 杖頭寶石在世界的哪裡（畫面位置）
const LOOP = new Set(['stand', 'walk', 'stand2', 'walk2']);
export function frameNo(e) { const n = ANIM[e.an as Act].length, i = Math.floor(e.at / DT + 1e-6); return LOOP.has(e.an) ? i % n : Math.min(i, n - 1); }
export function play(e, an: Act, at = 0) { e.an = an; e.at = at; }
export function bits(x: number, y: number, n: number, sp: number, up: number, cols = COL) { for (let i = 0; i < n; i++) { const a = rr(0, TAU), v = rr(sp * .3, sp); G.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .6 - rr(0, up), life: rr(.3, .6), max: .6, col: pick(cols), s: 1, g: 90, drag: 1.5 }); } }
export function gather(x: number, y: number, r: number) { const a = rr(0, TAU); G.parts.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: -Math.cos(a) * r * 3, vy: -Math.sin(a) * r * 3, life: .3, max: .3, col: pick(COL), star: rr(.5, 1.2), drag: 0 }); }   // 光點往杖頭聚
/* 圖只有左右兩面 → 有方向的招只往身體前方打（上下最多偏 TILT），紅色範圍才不會跟他面對的方向對不起來 */
export const TILT = .6;
const wrap = (d: number) => { d %= TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; };
/** 面向玩家那一邊；玩家幾乎在正上方、正下方時不換邊（不然會左右抖） */
export function look(e, dx: number) { if (Math.abs(dx) > 5) e.flip = dx < 0; }
/** 想往 to 打 → 夾在身體前方以內的角度（不換邊） */
export function front(e, to: number, tilt = TILT) { const side = e.flip ? Math.PI : 0; return side + clamp(wrap(to - side), -tilt, tilt); }
/** 玩家在他旁邊（不是在正上方、正下方），打得到 */
export const beside = (dx: number, dy: number, k = .75) => Math.abs(dy) < Math.abs(dx) * k + 5;
/** 從 a 往 to 轉，最多轉 max */
export const turn = (a: number, to: number, max: number) => a + clamp(wrap(to - a), -max, max);
/* 難度的關鍵：打下來前 LOCK 秒才停止瞄準（這點時間用走的離不開紅色，翻滾才行）；前 WARN 秒紅色閃白光、也不再轉身 = 該滾了 */
export const LOCK = .12, WARN = .3;
/** 跟著玩家瞄準：離打下來還有 left 秒；最多一秒轉 sp 弧度。太晚就不轉身（滾到他背後是安全的） */
export function track(e, dx: number, dy: number, left: number, sp: number, dt: number, tilt = TILT, face = WARN) {      // face：剩幾秒就不再轉身
  if (left <= LOCK) return; const f = e.flip; if (left > face) look(e, dx);
  const a = front(e, Math.atan2(dy, dx), tilt); e.aim = f !== e.flip ? a : turn(e.aim, a, sp * dt);
}
/** 蓄力時靠六翼貼地懸浮滑近（gx, gy = 還差多少），一秒最多 sp；有動才觸發浮空、殘影和噴射光屑 */
export function slide(e, gx: number, gy: number, sp: number, dt: number) {
  const q = Math.hypot(gx, gy), m = Math.min(q, sp * dt); if (q < 1.5) return;
  const nx = gx / q, ny = gy / q; moveEnt(e, nx * m, ny * m); keepIn(e, e.def, e.r);
  e.glide = Math.max(e.glide || 0, sp > 110 ? 1 : .78); e.gdx = nx; e.gdy = ny;   // 速度越快浮得越明顯（stab 170 → 滿浮；cleave 70 → 低空掠行）
}
/** 站在從 (x, y) 往 a 方向、長 L、寬 W 的長條裡 */
export const inLane = (pl, x: number, y: number, a: number, L: number, W: number) => { const c = Math.cos(a), s = Math.sin(a), u = (pl.x - x) * c + (pl.y - y) * s, v = (pl.y - y) * c - (pl.x - x) * s; return u > -8 && u < L + pl.r - DG && Math.abs(v) < W / 2 + pl.r - DG; };
/** 站在面前的扇形裡（half = 半邊幾弧度）；貼在身上一定算 */
export const inFan = (pl, x: number, y: number, a: number, r: number, half: number) => { const q = Math.hypot(pl.x - x, pl.y - y); if (q > r + pl.r - DG) return false; let d = (Math.atan2(pl.y - y, pl.x - x) - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return q < 16 || Math.abs(d) < half + .12; };
export const near = (pl, x: number, y: number, r: number) => Math.hypot(pl.x - x, pl.y - y) < r + pl.r - DG;
export function hit(pl, k: number, x: number, y: number, extra?) { if (hurtPlayer(pl, Math.round(base * k), x, y, extra)) { hitSpark(pl.x, pl.y - 8, true, Math.atan2(pl.y - y, pl.x - x)); return true; } return false; }
export function rest(e, t: number) { e.state = 'idle'; e.t = t; e.tele = null; e.mStun = 0; e.glide = 0; e.hover = 0; e.chained = false; play(e, e.phase === 2 ? 'stand2' : 'stand'); }
