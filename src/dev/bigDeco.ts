/* ================= 開發用：?big 原型的「路上的東西」 =================
   讓 2D 俯視角走久了不會膩，分五層（src/dev/bigmap.ts 生成地形時呼叫，只在 ?big 模式）：
   1. 每 5 秒：會動的草、靠近會飛走的鳥、蝴蝶、跳出水面的魚、煙                     → DECO.draw
   2. 每 20~30 秒：路邊的小景點（翻倒的馬車、倒下的騎士、巨菇環……每區 6~8 種）       → placeVignettes + DECO.bake
   3. 每 1~2 分鐘：同一區裡分三種小地形（森林：密林 / 巨菇林 / 焦林……）              → subAt + 植物密度 + 地上的小東西
   4. 路的形狀：小溪橫過路（自動變橋）、荒地 / 熔岩 / 雪原 / 岬角的路有峽谷段          → carveStreams / carveGorges
   5. 看遠方：雲的影子、巨鳥飛過的影子、畫面外的大地標在畫面邊緣發光                   → DECO.screen
   圖都是用方塊畫的佔位圖（風格照主角：1 美術像素黑框、3~4 階陰影），之後可以換成照參考圖描的版本。 */
import { G } from '../core/state';
import { BRIDGE, CLIFF, GROUND, LAVA, MW, PILLAR, PROPS, RFLOOR, ROAD, ROCK, RWALL, TREE, TS, WATER, WH, braziers, glows, map } from '../world/map';
import { DECO } from '../world/deco';

export type Biome = 'green' | 'forest' | 'wastes' | 'lava' | 'snow' | 'swamp' | 'isle' | '';
const OL = '#07060b';
/** 2026-12-01 使用者：草、地上的小點（花、石子、草叢…）、動物（鳥、蝴蝶、魚、羊兔、巨鳥影子）、路邊小景點、小地形的擺設（巨菇、晶簇、白骨…）都不要，只留地形和地點。
    這些是照舊的 2D 俯視畫法畫的，跟 3D 的視角不合，之後照新視角重新加 */
export const PLAIN = true;

/* ---------- 雜訊 / 亂數（不用格子表，地圖多大都可以） ---------- */
export const h32 = (x: number, y: number, s = 0) => { let h = Math.imul(x * 374761393 + y * 668265263 + s * 982451653, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
export function vnoise(x: number, y: number, cell: number, seed: number) {
  const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = h32(ix, iy, seed), b = h32(ix + 1, iy, seed), c = h32(ix, iy + 1, seed), d = h32(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function rng(a: number) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------- 3. 小地形：每一區分三種（0 一般、1、2），一塊大約 2~4 分鐘的路 ---------- */
export const subAt = (x: number, y: number) => { const v = vnoise(x, y, 110, 7) * .75 + vnoise(x, y, 37, 8) * .25; return v < .4 ? 1 : v > .6 ? 2 : 0; };
export const SUB_NAMES: Record<string, string[]> = {
  green: ['原野', '花田', '碎石坡'], forest: ['密林', '巨菇林', '焦林'], wastes: ['荒原', '沙海', '白骨原'], lava: ['玄武岩地', '黑曜石原', '灰燼原'],
  snow: ['雪原', '雪松林', '冰晶原'], swamp: ['腐沼', '枯木林', '血沼'], isle: ['白森林', '月光花原', '古代遺跡'],
};
/** 樹的門檻要加多少（正 = 樹變少） */
export const TREE_ADJ: Record<string, number[]> = { green: [0, .12, .04], forest: [0, .16, .5], wastes: [0, 0, 0], lava: [0, 0, 0], snow: [0, -.16, .3], swamp: [0, -.12, .1], isle: [0, .2, .1] };

/* ---------- 世界資料（bigmap 給） ---------- */
let AREA: Uint8Array, BIOME: Biome[], F = 1;
const I = (x: number, y: number) => y * MW + x;
const inF = (x: number, y: number) => x >= 0 && y >= 0 && x < MW && y < WH;
const biomeAt = (x: number, y: number): Biome => inF(x, y) ? BIOME[AREA[I(x, y)]] : '';
export function initDeco(area: Uint8Array, biome: Biome[], f: number) { AREA = area; BIOME = biome; F = f; }
/** 地點（村子、哨站……，src/dev/bigSites.ts）佔的格子：小景點、雜樹、小地形的東西都不放進來 */
export const SITE = new Uint8Array(MW * WH);

/* =====================================================================
   圖：在烤區塊的畫布上畫。單位 u = 3 美術像素（= 1 世界像素），黑框 2 美術像素。
   每張圖的原點 = 底部中間（站在地上的那一點）
   ===================================================================== */
const U = 3, OW = 2;                                                   // OW = 黑框幾個美術像素
let g: CanvasRenderingContext2D, bx = 0, by = 0, rnd: () => number = Math.random;
const R = (x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(bx + x * U), Math.round(by + y * U), Math.max(1, Math.round(w * U)), Math.max(1, Math.round(h * U))); };
const O = (x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = OL; g.fillRect(Math.round(bx + x * U) - OW, Math.round(by + y * U) - OW, Math.max(1, Math.round(w * U)) + OW * 2, Math.max(1, Math.round(h * U)) + OW * 2); R(x, y, w, h, c); };
const disc = (cx: number, cy: number, rx: number, ry: number, c: string) => { const st = 1 / U; for (let dy = -ry; dy <= ry; dy += st) { const w = rx * Math.sqrt(Math.max(0, 1 - (dy / (ry + .2)) ** 2)); R(cx - w, cy + dy, w * 2, st, c); } };
const Odisc = (cx: number, cy: number, rx: number, ry: number, c: string) => { disc(cx, cy, rx + OW / U, ry + OW / U, OL); disc(cx, cy, rx, ry, c); };
const tri = (cx: number, base: number, h: number, w: number, c: string) => { const st = 1 / U; for (let i = 0; i < h; i += st) { const ww = w / 2 * (i + st) / h; R(cx - ww, base - h + i, ww * 2, st, c); } };
const Otri = (cx: number, base: number, h: number, w: number, c: string) => { const o = OW / U; tri(cx, base + o, h + o * 2.5, w + o * 3, OL); tri(cx, base, h, w, c); };
const shadow = (rx: number, ry: number) => { g.globalAlpha = .26; disc(0, 0, rx, ry, '#000'); g.globalAlpha = 1; };

const STONE = ['#5a566a', '#8a869a', '#a6a2c0', '#c8c4d6'], WOOD = ['#3a2416', '#5a3a22', '#7a5232', '#9a7048'], BONE = ['#a89c84', '#d8ceb6', '#efe6d2'];
type Paint = (o: any) => void;
const SP: Record<string, Paint> = {
  bones: (o) => { const b = o.bone || BONE; shadow(10, 2); O(-9, -2, 7, 1.5, b[1]); O(2, -3, 8, 1.5, b[2]); O(-3, -1, 6, 1.5, b[1]); Odisc(6, -5, 3, 2.5, b[2]); R(5, -6, 1, 1, OL); R(7, -6, 1, 1, OL); },
  skull: (o) => { const b = o.bone || BONE; Odisc(0, -3, 3, 2.5, b[2]); R(-1.5, -4, 1, 1, OL); R(.5, -4, 1, 1, OL); R(-1, -1.5, 2, .5, b[0]); },
  skulls: (o) => { shadow(9, 2); for (const [x, y] of [[-5, 0], [0, -1], [5, 0], [-2, -4], [3, -4], [0, -7]]) { bx0(x, y, () => SP.skull(o)); } },
  skeleton: (o) => { const b = o.bone || BONE; shadow(15, 2.5); Odisc(-11, -4, 3, 2.5, b[2]); R(-12, -5, 1, 1, OL); R(-10, -5, 1, 1, OL); O(-8, -4, 12, 1, b[1]);
    for (let k = 0; k < 4; k++) O(-6 + k * 2.5, -7, 1, 6, b[2]); O(4, -6, 4, 4, b[1]); O(8, -6, 8, 1, b[2]); O(8, -3, 7, 1, b[1]); O(-7, -1, 7, 1, b[1]); },
  sword: (o) => { const bl = o.blade || ['#6a6684', '#c8c4d6', '#f0ecff'], gd = o.guard || '#b08a3a'; shadow(4, 1); R(-3, -1, 6, 1, '#3a3050');
    O(-1, -20, 2.5, 19, bl[1]); R(-1, -20, 1, 19, bl[2]); R(.8, -20, .7, 19, bl[0]); O(-5, -22, 10.5, 2, gd); O(-.5, -27, 1.5, 5, '#4a2e1a'); O(-1, -29, 2.5, 2, '#e0c060'); },
  banner: (o) => { const c = o.cloth || ['#4a1820', '#7a2a30', '#a8404a']; O(-1, -38, 2, 38, WOOD[1]); O(-1.5, -40, 3, 2, '#b08a3a');
    O(1, -36, 12, 17, c[1]); R(1, -36, 12, 2, c[2]); R(9, -34, 4, 15, c[0]); R(4, -20, 3, 1.5, OL); R(10, -21, 3, 2, OL); if (o.sigil) { R(5, -31, 3, 3, o.sigil); R(6, -33, 1, 7, o.sigil); } },
  statueHead: (o) => { const s = o.stone || STONE; shadow(22, 4); Odisc(0, -15, 18, 13, s[2]); disc(0, -8, 16, 6, s[1]); disc(-5, -20, 8, 5, s[3]);   // 半埋在地上的巨大石頭臉
    R(-10, -20, 6, 1.5, OL); R(4, -20, 6, 1.5, OL); O(-1.5, -18, 3, 7, s[3]); R(-5, -9, 10, 1.5, OL); R(10, -26, 1.5, 8, s[0]); R(-15, -6, 8, 3, '#5a8a4a'); R(-13, -5, 5, 1.5, '#7aa858'); R(-18, -2, 36, 1.5, s[0]); },
  statue: (o) => { const s = o.stone || STONE; shadow(10, 2.5); O(-9, -6, 18, 6, s[1]); R(-9, -6, 18, 1, s[3]);
    O(-6, -30, 12, 24, s[2]); R(2, -30, 4, 24, s[1]); R(-6, -30, 2, 24, s[3]); for (let y = -26; y < -6; y += 4) R(-4, y, 8, .5, s[1]);
    O(-9, -27, 3, 11, s[2]); O(6, -27, 3, 11, s[1]); Odisc(0, -34, 4, 4, s[2]); disc(1, -33, 3, 3, s[1]); if (o.star) { O(-1.5, -42, 3, 3, '#f2c14e'); R(-.5, -43, 1, 5, '#fff0a8'); } if (o.moss) { R(-6, -10, 6, 3, '#5a8a4a'); R(-9, -6, 5, 2, '#5a8a4a'); } },
  ashes: (o) => { shadow(9, 2.5); Odisc(0, -3, 8, 3, o.ash || '#3a3438'); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; O(Math.cos(a) * 8.5 - 1, -3 + Math.sin(a) * 3.2 - 1, 2, 1.5, STONE[1]); }
    O(-6, -5, 12, 1.5, '#2a1a14'); O(-1, -7, 1.5, 6, '#2a1a14'); if (!o.cold) { R(-1, -4, 1, .5, '#e8743b'); R(2, -3, 1, .5, '#f2c14e'); R(-3, -3, 1, .5, '#e8743b'); } else R(-4, -5, 8, 1, '#f0f5ff'); },
  tent: (o) => { const c = o.cloth || ['#5a4430', '#8a6a48', '#b08a60']; shadow(17, 3); Otri(0, 0, 20, 32, c[1]); for (let i = 0; i < 20; i += .5) { const ww = 16 * (i + .5) / 20; R(0, -20 + i, ww, .5, c[0]); }
    tri(-1, 0, 11, 9, OL); R(-14, -1, 4, 1, c[2]); O(-.5, -22, 1, 3, WOOD[1]); R(9, -6, 4, 1, OL); if (o.snow) { tri(0, -12, 8, 13, '#f0f5ff'); } },
  barrel: (o) => { shadow(5, 1.5); O(-4, -12, 8, 12, WOOD[2]); R(-4, -12, 2, 12, WOOD[3]); R(2, -12, 2, 12, WOOD[1]); R(-4, -10, 8, 1, '#2a1a14'); R(-4, -4, 8, 1, '#2a1a14'); O(-4, -13, 8, 1.5, WOOD[1]); },
  crate: () => { shadow(6, 1.5); O(-5, -10, 10, 10, WOOD[3]); R(-5, -10, 10, 1, '#b08a5a'); for (let i = 0; i < 10; i++) { R(-5 + i, -10 + i, 1, 1, WOOD[1]); R(4 - i, -10 + i, 1, 1, WOOD[1]); } },
  cart: (o) => { const w = o.wood || WOOD; shadow(20, 3); O(-24, -5, 9, 1.5, w[2]); O(-16, -12, 26, 10, w[2]); R(-16, -12, 26, 1.5, w[3]); R(-16, -9, 26, .7, w[1]); R(-16, -6, 26, .7, w[1]);
    Odisc(12, -9, 6, 6, w[1]); disc(12, -9, 4, 4, w[2]); R(12, -15, 1, 12, w[0]); R(6, -9, 12, 1, w[0]); O(11, -10, 2, 2, '#b08a5a'); Odisc(-12, -2, 5, 1.5, w[1]); if (o.snow) { R(-16, -13, 26, 1.5, '#f0f5ff'); R(7, -15, 8, 1, '#f0f5ff'); } },
  well: () => { shadow(12, 3); O(-10, -8, 20, 8, STONE[1]); R(-10, -8, 20, 1, STONE[3]); for (let k = 0; k < 5; k++) R(-10 + k * 5, -8, .5, 8, STONE[0]);
    Odisc(0, -9, 8, 2, '#1a2a4a'); O(-10, -22, 2, 14, WOOD[1]); O(8, -22, 2, 14, WOOD[1]); Otri(0, -21, 6, 26, '#7a2a20'); tri(0, -21, 6, 26, '#9a3a2a'); R(0, -20, .5, 9, '#c8a070'); O(-1, -12, 3, 3, WOOD[2]); },
  sign: () => { O(-1, -20, 2, 20, WOOD[1]); O(-8, -19, 10, 3, WOOD[3]); R(2, -18.5, 2, 2, WOOD[3]); O(-1, -14, 9, 3, WOOD[2]); R(-7, -18, 6, .5, WOOD[0]); R(0, -13, 6, .5, WOOD[0]); },
  flowers: (o) => { const cs = o.cols || ['#f2c14e', '#e8dcff', '#c0503a', '#c8a8ff']; for (let i = 0; i < (o.n || 9); i++) { const x = rnd() * 18 - 9, y = -rnd() * 6;
    R(x, y - 2, .5, 2, o.stem || '#3a7a3a'); O(x - .5, y - 3, 1.5, 1.5, cs[Math.floor(rnd() * cs.length)]); } },
  mushrooms: (o) => { const cap = o.cap || ['#9a2a2a', '#c0503a']; for (const [x, h, s] of [[-5, 4, 1], [0, 6, 1.3], [4, 3, .9], [7, 5, 1.1]]) { O(x - .8, -h, 1.6, h, '#e8dcc8'); O(x - 3 * s, -h - 2, 6 * s, 2.5, cap[1]); R(x - 3 * s, -h - .5, 6 * s, .5, cap[0]); R(x - 1.5 * s, -h - 2, 1, 1, '#fff0e0'); } },
  bigShroom: (o) => { const cap = o.cap || ['#7a2a3a', '#a84a5a', '#c87080']; shadow(14, 3); O(-4, -26, 8, 26, '#e8dcc8'); R(-4, -26, 2, 26, '#fff8f0'); R(2, -26, 2, 26, '#c8b8a0');
    Odisc(0, -29, 18, 8, cap[1]); disc(-4, -31, 10, 4, cap[2]); R(-17, -24, 34, 2, cap[0]); for (const [x, y] of [[-10, -30], [3, -33], [9, -28], [-3, -27]]) disc(x, y, 1.6, 1.2, '#fff0e0'); },
  crystal: (o) => { const c = o.cols || ['#3b2e66', '#6a4ad0', '#c8a8ff']; shadow(9, 2); for (const [x, h, w] of [[-5, 14, 5], [1, 22, 7], [6, 11, 5]]) { Otri(x, 0, h, w, c[1]); tri(x - w * .18, 0, h * .85, w * .3, c[2]); tri(x + w * .22, 0, h * .7, w * .25, c[0]); } },
  rib: (o) => { const b = o.bone || BONE, s = o.flip ? -1 : 1; shadow(5, 1.5); const P: number[][] = []; for (let k = 0; k <= 20; k++) { const a = k / 20; P.push([s * Math.sin(a * Math.PI * .95) * 10, -a * 34]); }   // 一根彎彎的大肋骨
    for (const [x, y] of P) O(x - 1.6, y - 1.6, 3.2, 3.2, b[1]); for (const [x, y] of P) { R(x - 1.6, y - 1.6, 3.2, 3.2, b[1]); R(x - 1.6, y - 1.6, 1.2, 3.2, b[2]); } Odisc(0, -1, 3, 1.5, b[1]); },
  vessel: () => { shadow(8, 2); disc(5, 0, 6, 1.5, '#4a7a2a'); O(-6, -20, 12, 18, '#6a8a9a'); R(-5, -19, 10, 16, '#7a9aaa'); R(-4, -18, 1, 12, '#c8f0ff'); R(-5, -8, 10, 5, '#6a9a3a'); R(-5, -8, 10, .7, '#9aca5a');
    R(-6, -20, 4, 2, OL); R(1, -21, 3, 2.5, OL); O(-7, -3, 14, 3, '#3a3a48'); R(-7, -3, 14, .7, '#5a5a6a'); },
  iceMan: () => { shadow(9, 2); O(-8, -28, 16, 28, '#7aa8d8'); R(-7, -27, 14, 26, '#a8d4f4'); g.globalAlpha = .7; disc(0, -21, 2.5, 2.5, '#3a3a6a'); R(-3, -18, 6, 11, '#3a3a6a'); R(-4, -16, 1.5, 7, '#3a3a6a'); R(2.5, -17, 1.5, 6, '#3a3a6a'); g.globalAlpha = 1;
    R(-6, -26, 1, 10, '#f0f8ff'); R(4, -12, 1, 6, '#f0f8ff'); R(-8, -29, 16, 1.5, '#ffffff'); },
  cage: (o) => { shadow(8, 2); O(-7, -2, 14, 2, '#3a3438'); O(-7, -18, 14, 2, '#3a3438'); for (let k = 0; k < 5; k++) R(-6 + k * 3, -16, 1, 14, '#5a5468'); O(-1, -21, 2, 3, '#5a5468'); if (!o.empty) { R(-3, -4, 5, 1, BONE[2]); Odisc(2, -4.5, 1.5, 1.2, BONE[2]); } },
  totem: (o) => { const c = o.col || '#c0503a'; shadow(5, 1.5); O(-3, -30, 6, 30, WOOD[1]); R(-3, -30, 1.5, 30, WOOD[2]); for (const y of [-27, -19, -11]) { R(-2, y, 1, 1, c); R(1, y, 1, 1, c); R(-2, y + 3, 4, .7, OL); }
    O(-8, -31, 5, 2, c); O(3, -31, 5, 2, c); R(-.5, -35, 1, 4, '#efe6d2'); },
  log: (o) => { shadow(22, 2); O(-20, -6, 40, 6, WOOD[1]); R(-20, -6, 40, 1.2, WOOD[2]); for (const x of [-14, -4, 8]) R(x, -4, 5, .5, WOOD[0]); Odisc(20, -3, 2, 3, '#b08a5a'); disc(20, -3, 1, 1.5, WOOD[2]);
    if (o.moss !== false) { R(-10, -7, 9, 1.2, '#4a7a3a'); R(4, -7, 5, 1, '#5a8a4a'); } },
  stump: () => { shadow(5, 1.5); O(-4, -5, 8, 5, '#1e1612'); Odisc(0, -5.5, 4, 1.5, '#2e221a'); R(-2, -6, 2, .5, '#4a3a2a'); R(1, -2, 1, .5, '#e8743b'); },
  runes: (o) => { const c = o.col || '#c8a8ff'; g.globalAlpha = .85; for (let k = 0; k < 28; k++) { const a = k / 28 * 6.283; R(Math.cos(a) * 16 - .5, -6 + Math.sin(a) * 6 - .25, 1, .7, c); }
    for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; R(Math.cos(a) * 10 - 1, -6 + Math.sin(a) * 3.8 - .5, 2, 1, c); } R(-7, -6.2, 14, .5, c); R(-.25, -10, .5, 8, c); disc(0, -6, 2, 1, o.core || '#fff0a8'); g.globalAlpha = 1; },
  cross: () => { disc(0, -.5, 6, 1.5, '#4a3a2a'); O(-1, -14, 2, 14, WOOD[1]); O(-4, -11, 8, 2, WOOD[1]); R(-4, -11, 8, .7, WOOD[2]); },
  tomb: (o) => { const s = o.stone || STONE; shadow(6, 1.5); O(-4, -12, 8, 12, s[1]); Odisc(0, -12, 4, 1.5, s[1]); R(-4, -12, 2, 12, s[2]); R(-.5, -10, 1, 5, s[0]); R(-2, -9, 4, 1, s[0]); R(-4, -2, 4, 1.5, '#4a7a3a'); },
  anvil: () => { shadow(9, 2); O(-5, -2, 10, 2, '#2a2a38'); O(-3, -5, 6, 3, '#2a2a38'); O(-6, -8, 12, 3, '#3a3a48'); R(-6, -8, 12, .7, '#6a6a7a'); O(-9, -8, 3, 2, '#3a3a48'); O(4, -1.5, 7, 1.2, WOOD[1]); O(9, -3, 3, 3, '#5a5a6a'); },
  cairn: (o) => { const s = o.stone || STONE; shadow(7, 2); Odisc(0, -2, 6, 2, s[1]); Odisc(0, -6, 5, 2, s[2]); Odisc(1, -10, 3.5, 1.8, s[2]); Odisc(0, -13, 2.5, 1.4, s[3]); if (o.snow) { R(-2, -15, 4, .7, '#ffffff'); R(-4, -8, 3, .7, '#ffffff'); } },
  candles: () => { for (const [x, h] of [[-4, 4], [-1, 6], [2, 3], [4, 5], [0, 2]]) { O(x - .5, -h, 1.2, h, '#efe6d2'); R(x - .2, -h - 1.5, .7, 1.2, '#f2c14e'); R(x - .1, -h - 1, .4, .5, '#fff0a8'); } },
  blood: () => { disc(0, -2, 11, 3, '#4a0a12'); disc(-2, -2, 8, 2, '#6a1420'); R(-5, -3, 3, .5, '#a8303a'); },
  pillar: (o) => { const s = o.stone || STONE; shadow(6, 1.5); O(-4, -18, 8, 18, s[2]); R(-4, -19, 3, 1, s[2]); R(1, -18.5, 3, .5, OL); R(-2, -17, .5, 16, s[1]); R(1, -17, .5, 16, s[1]); R(2, -18, 2, 18, s[1]); O(5, -2, 3, 2, s[1]); O(-8, -1.5, 3, 1.5, s[2]); },
  obelisk: (o) => { const c = o.col || '#c8a8ff'; shadow(7, 2); O(-4, -34, 8, 34, '#3a3450'); R(-4, -34, 2, 34, '#4e4668'); Otri(0, -34, 5, 8, '#3a3450'); for (const y of [-29, -23, -17, -11]) R(-1, y, 2, 2, c); },
  tuft: (o) => { const c = o.col || '#4a8a3a'; R(-2, -3, .5, 3, c); R(-1, -4, .5, 4, c); R(0, -3, .5, 3, c); R(1, -2, .5, 2, c); },
  hay: () => { shadow(9, 2); Odisc(0, -5, 8, 5, '#c8a040'); disc(-2, -7, 5, 3, '#e8c860'); for (const x of [-5, -1, 3]) R(x, -9, .7, 6, '#a88028'); R(-8, -2, 16, 1, '#a88028'); },
  crops: (o) => { const c = o.c || ['#3a6a2a', '#5a9a3a', '#c8a040']; R(-12, -1, 24, 1, '#5a3a22'); for (let x = -11; x <= 11; x += 2.5) { R(x, -5, .7, 5, c[0]); R(x - 1, -6, 2.5, 2, c[1]); if (o.ripe) R(x - .5, -7, 1.5, 1.2, c[2]); } },
  scarecrow: () => { shadow(5, 1.5); O(-.7, -24, 1.4, 24, WOOD[1]); O(-9, -19, 18, 1.4, WOOD[1]); O(-4, -18, 8, 9, '#7a5a3a'); R(-4, -18, 8, 1.5, '#9a7a4a'); Odisc(0, -21, 3, 3, '#c8a060'); R(-1.5, -22, 1, 1, OL); R(.5, -22, 1, 1, OL);
    Otri(0, -23, 4, 10, '#4a3a2a'); R(-9, -19, 3, 3, '#c8a040'); R(6, -19, 3, 3, '#c8a040'); },
  fence: (o) => { const n = o.n || 3; for (let k = 0; k <= n; k++) O(-n * 4 + k * 8 - .7, -9, 1.6, 9, WOOD[1]); O(-n * 4, -7.5, n * 8, 1.2, WOOD[2]); O(-n * 4, -4, n * 8, 1.2, WOOD[2]); if (o.broken) R(-1, -7.5, 3, 1.2, OL); },
  letter: () => { shadow(4, 1); Odisc(-3, -1.5, 2, 1.2, STONE[1]); O(-2, -4, 6, 4, '#e8dcc8'); R(-2, -4, 6, .7, '#fff8e8'); R(-1, -2.5, 4, .4, '#8a7a5a'); R(-1, -1.5, 3, .4, '#8a7a5a'); R(3, -4.5, 1, 1, '#c0503a'); },   // 留下的信：石頭壓著的一張紙
  sack: () => { shadow(5, 1.5); Odisc(0, -4, 4, 4, '#a8946e'); R(-1, -9, 2, 2, '#a8946e'); R(-1.5, -9.5, 3, .7, '#5a4a32'); R(-3, -5, 2, 1, '#c8b088'); },
};
const bx0 = (x: number, y: number, fn: () => void) => { const ox = bx, oy = by; bx += x * U; by += y * U; fn(); bx = ox; by = oy; };

/* ---------- 小景點的清單：位置（世界像素，底部中間）+ 哪張圖 ---------- */
type Dec = { x: number; y: number; k: string; o: any; seed: number };
const BUCKET = new Map<string, Dec[]>();
/** 從別的檔案放一張圖（tx / ty 是格子，可以有小數）：bigSites 用 */
export function putDec(tx: number, ty: number, k: string, o: any = {}) { addDec({ x: tx * TS + 8, y: ty * TS + 12, k, o, seed: Math.floor(h32(Math.round(tx * 10), Math.round(ty * 10), 91) * 1e9) }); }
const CHUNK = 16 * TS;
function addDec(d: Dec) { const gx = Math.floor(d.x / CHUNK), gy = Math.floor(d.y / CHUNK);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (gx + dx) + ',' + (gy + dy); let a = BUCKET.get(k); if (!a) BUCKET.set(k, a = []); a.push(d); } }
export const SMOKE: { x: number; y: number; big?: boolean }[] = [];

/* ---------- 每一區的小景點（位置是「格」，相對中心） ---------- */
type Ctx = { tx: number; ty: number; R: () => number };
type Recipe = { name: string; fn: (c: Ctx) => void };
let CUR: Ctx;
const dec = (dx: number, dy: number, k: string, o: any = {}) => addDec({ x: (CUR.tx + dx) * TS + 8, y: (CUR.ty + dy) * TS + 12, k, o, seed: Math.floor(CUR.R() * 1e9) });
const prop = (dx: number, dy: number, r: number) => PROPS.push({ x: (CUR.tx + dx) * TS + 8, y: (CUR.ty + dy) * TS + 10, r });
const fire = (dx: number, dy: number) => braziers.push({ x: (CUR.tx + dx) * TS + 8, y: (CUR.ty + dy) * TS + 12 });
const glow = (dx: number, dy: number, elf = false) => glows.push({ tx: CUR.tx + Math.round(dx), ty: CUR.ty + Math.round(dy), x: (CUR.tx + dx) * TS + 8, y: (CUR.ty + dy) * TS + 8, ph: CUR.R() * 10, elf } as any);
const smoke = (dx: number, dy: number, big = false) => SMOKE.push({ x: (CUR.tx + dx) * TS + 8, y: (CUR.ty + dy) * TS + 6, big });
const setT = (dx: number, dy: number, t: number) => { const x = CUR.tx + dx, y = CUR.ty + dy; if (inF(x, y) && map[I(x, y)] !== ROAD && map[I(x, y)] !== BRIDGE) map[I(x, y)] = t; };
const pool = (r: number, t = WATER) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + .5) setT(dx, dy, t); };
const ring = (r: number, n: number, fn: (dx: number, dy: number, i: number) => void) => { for (let i = 0; i < n; i++) { const a = i / n * 6.283; fn(Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r * .8), i); } };
const SNOWC = ['#8aa0c0', '#c8d8f0', '#f0f5ff'], BLUEC = { cloth: ['#1e3a5a', '#2e5a8a', '#4a7ab4'] }, ICE = ['#3f78b8', '#7ab4e4', '#e4f4ff'], OBSID = ['#120c18', '#3a2a4a', '#8a5ad0'];

const RECIPES: Record<string, Recipe[]> = {
  green: [
    { name: '廢棄營地', fn: () => { dec(-2, 0, 'tent'); dec(1.5, 1, 'ashes'); smoke(1.5, .6); dec(3, -.5, 'barrel'); dec(3.6, .6, 'crate'); prop(-2, -.3, 12); } },
    { name: '翻倒的馬車', fn: () => { dec(0, 0, 'cart'); dec(-3, 1, 'crate'); dec(3, .8, 'crate'); dec(-3.4, -.6, 'barrel'); dec(1, 2, 'bones'); dec(-5, 2, 'sign'); prop(0, -.3, 14); } },
    { name: '路旁小祠', fn: () => { dec(0, -.6, 'statue', { star: true, moss: true }); dec(-2, .8, 'flowers'); dec(2, .8, 'flowers'); dec(1.2, .2, 'candles'); glow(1.2, -.2); prop(0, -.8, 9); } },
    { name: '古井', fn: () => { dec(0, 0, 'well'); dec(2.8, 1, 'sign'); dec(-2.5, 1, 'flowers'); dec(-1.5, -2, 'barrel'); prop(0, -.3, 13); } },
    { name: '倒下的騎士', fn: () => { dec(0, 0, 'skeleton'); dec(2.2, -.2, 'sword'); dec(-2.4, -.6, 'banner', { cloth: ['#1e2a5a', '#2e3e8a', '#4a5ab4'], sigil: '#f2c14e' }); dec(1, 1.5, 'flowers', { n: 4 }); } },
    { name: '石圈', fn: () => { ring(3, 7, (dx, dy) => setT(dx, dy, PILLAR)); dec(0, 0, 'runes'); glow(0, -.4); } },
    { name: '小墓園', fn: () => { for (const [x, y] of [[-2, -1], [0, -1.2], [2, -1], [-1, 1], [1, 1.1]]) dec(x, y, CUR.R() < .5 ? 'cross' : 'tomb'); dec(3, 1.5, 'flowers', { cols: ['#e8dcff', '#ffffff'] }); } },
    { name: '花田小池', fn: () => { pool(2); dec(-3.5, 1, 'flowers'); dec(3.5, 0, 'flowers'); dec(0, 3.2, 'flowers'); dec(-1, -3.2, 'log'); prop(-1, -3.4, 12); } },
  ],
  forest: [
    { name: '巨菇環', fn: () => { ring(4, 6, (dx, dy) => { dec(dx, dy, 'bigShroom'); prop(dx, dy - .3, 10); }); dec(0, 0, 'mushrooms'); glow(-1, 0); glow(1, .5); glow(0, -1); } },
    { name: '獵人營地', fn: () => { dec(-2, 0, 'tent', { cloth: ['#2a3a24', '#3e5434', '#5a7048'] }); dec(1.5, 1, 'ashes'); smoke(1.5, .6); dec(3.5, -.6, 'cage'); dec(3.3, 1.5, 'bones'); prop(-2, -.3, 12); prop(3.5, -.8, 8); } },
    { name: '倒下的巨木', fn: () => { dec(0, 0, 'log'); dec(.5, 1.6, 'log', { moss: true }); dec(-1, -.6, 'mushrooms', { cap: ['#c8a030', '#f2c14e'] }); prop(-1, -.2, 12); prop(1.5, .8, 12); } },
    { name: '女巫祭壇', fn: () => { dec(0, -.8, 'totem', { col: '#9a5ad0' }); dec(0, .6, 'runes', { col: '#9a5ad0', core: '#d8ff7a' }); dec(-2, 0, 'candles'); dec(2, 0, 'candles'); dec(2.5, 1.6, 'bones'); fire(-2.5, -1.2); prop(0, -1, 6); } },
    { name: '被藤蔓吞沒的雕像', fn: () => { dec(0, -.5, 'statue', { moss: true }); dec(-1.5, .8, 'flowers', { cols: ['#c8a8ff', '#9a5ad0'] }); dec(1.6, .8, 'mushrooms'); ring(3, 6, (dx, dy) => setT(dx, dy, TREE)); prop(0, -.8, 9); } },
    { name: '螢火空地', fn: () => { for (let i = 0; i < 9; i++) glow(CUR.R() * 6 - 3, CUR.R() * 4 - 2); dec(-1, 1, 'flowers', { cols: ['#d8ff7a', '#fff4b0'] }); dec(1.5, -1, 'flowers', { cols: ['#d8ff7a', '#fff4b0'] }); dec(0, 0, 'stump'); } },
    { name: '狼骨堆', fn: () => { dec(0, 0, 'skulls'); dec(-2.5, 1, 'bones'); dec(2.5, .8, 'bones'); dec(-1, -1.6, 'banner', { cloth: ['#3a3a3a', '#5a5a5a', '#7a7a7a'] }); } },
  ],
  wastes: [
    { name: '巨獸肋骨拱門', fn: () => { for (let k = 0; k < 5; k++) { dec(-6 + k * 3, -2.2, 'rib'); dec(-6 + k * 3, 2.4, 'rib', { flip: true }); prop(-6 + k * 3, -2.4, 5); prop(-6 + k * 3, 2.2, 5); } dec(7.5, 0, 'skulls'); } },
    { name: '半埋的王像', fn: () => { dec(0, 0, 'statueHead', { stone: ['#7a6a52', '#a8946e', '#c8b088', '#e2c894'] }); dec(4.5, -1, 'pillar', { stone: ['#7a6a52', '#a8946e', '#c8b088', '#e2c894'] }); dec(-4.5, 1, 'pillar', { stone: ['#7a6a52', '#a8946e', '#c8b088', '#e2c894'] }); prop(0, -.8, 20); prop(4.5, -1.2, 6); } },
    { name: '沉沒的商隊', fn: () => { dec(0, 0, 'cart'); dec(-3.5, .8, 'skeleton'); dec(3, 1, 'crate'); dec(3.6, -.5, 'barrel'); dec(-1, 2.4, 'bones'); prop(0, -.3, 14); } },
    { name: '劍塚', fn: () => { for (let i = 0; i < 9; i++) dec(CUR.R() * 7 - 3.5, CUR.R() * 5 - 2.5, 'sword', { blade: ['#5a5466', '#8a8498', '#b8b2c8'], guard: '#7a6a4a' }); dec(0, -3.2, 'banner'); dec(0, 0, 'skulls'); } },
    { name: '荒墳', fn: () => { for (const [x, y] of [[-3, -1], [-1, -1.3], [1, -1], [3, -1.2], [-2, 1.2], [0, 1], [2, 1.3]]) dec(x, y, 'tomb', { stone: ['#7a6a52', '#a8946e', '#c8b088', '#e2c894'] }); dec(4.5, .5, 'skull'); } },
    { name: '方尖碑', fn: () => { dec(0, -.5, 'obelisk', { col: '#f2c14e' }); dec(0, 1.6, 'runes', { col: '#f2c14e' }); glow(0, -1); prop(0, -.6, 8); } },
    { name: '風蝕石柱', fn: () => { ring(3, 5, (dx, dy) => { setT(dx, dy, PILLAR); setT(dx + 1, dy, PILLAR); }); dec(0, 0, 'cairn', { stone: ['#7a6a52', '#a8946e', '#c8b088', '#e2c894'] }); } },
  ],
  lava: [
    { name: '失敗的容器', fn: () => { for (const [x, y] of [[-3, 0], [0, -1], [3, .2], [1.5, 2]]) { dec(x, y, 'vessel'); prop(x, y - .3, 7); } } },
    { name: '黑曜晶簇', fn: () => { dec(-2.5, 0, 'crystal', { cols: OBSID }); dec(2, -1, 'crystal', { cols: OBSID }); dec(.5, 2, 'crystal', { cols: OBSID }); glow(0, 0); prop(-2.5, -.3, 8); prop(2, -1.3, 8); } },
    { name: '焦黑的旅人', fn: () => { dec(0, 0, 'skeleton', { bone: ['#2a2024', '#4a3a3a', '#6a5650'] }); dec(2.2, -.3, 'sword', { blade: ['#2a2024', '#4a3a3a', '#7a5a50'], guard: '#5a3a2a' }); dec(-3, 1, 'ashes'); smoke(-3, .6); } },
    { name: '廢棄鍛爐', fn: () => { dec(0, 0, 'anvil'); fire(-2.5, -.8); dec(2.5, .5, 'crate'); dec(3, -1, 'barrel'); dec(-1, 2, 'sword', { blade: ['#5a3a2a', '#c0503a', '#f2a040'], guard: '#3a3a48' }); smoke(-2.5, -1.6, true); prop(0, -.2, 8); } },
    { name: '熔岩小池', fn: () => { pool(2, LAVA); ring(3, 7, (dx, dy) => setT(dx, dy, PILLAR)); smoke(0, 0, true); } },
    { name: '女王的旗幟', fn: () => { dec(-2, 0, 'banner', { cloth: ['#7a2410', '#b03c18', '#f07a32'], sigil: '#ffd27a' }); dec(2, 0, 'banner', { cloth: ['#7a2410', '#b03c18', '#f07a32'], sigil: '#ffd27a' }); dec(0, -.8, 'obelisk', { col: '#f07a32' }); prop(0, -.9, 8); } },
  ],
  snow: [
    { name: '冰封的旅人', fn: () => { dec(0, 0, 'iceMan'); dec(-3.5, 1, 'cart', { snow: true }); dec(3, 1.2, 'bones'); prop(0, -.3, 8); prop(-3.5, .7, 14); } },
    { name: '冰晶尖塔', fn: () => { dec(-2, 0, 'crystal', { cols: ICE }); dec(2, -1, 'crystal', { cols: ICE }); dec(0, 2, 'crystal', { cols: ICE }); glow(0, 0, true); prop(-2, -.3, 8); prop(2, -1.3, 8); } },
    { name: '凍結的營地', fn: () => { dec(-2, 0, 'tent', { cloth: ['#3a4a6a', '#5a6a8a', '#8a9ab8'], snow: true }); dec(1.5, 1, 'ashes', { cold: true }); dec(3, -.4, 'barrel'); prop(-2, -.3, 12); } },
    { name: '石堆路標', fn: () => { dec(-1.5, 0, 'cairn', { snow: true }); dec(1.5, .5, 'cairn', { snow: true }); dec(0, -1.6, 'banner', BLUEC); } },
    { name: '凍湖', fn: () => { pool(3); dec(0, 4, 'iceMan'); dec(-4, 0, 'crystal', { cols: ICE }); prop(0, 3.7, 8); } },
    { name: '雪狼的骨', fn: () => { dec(0, 0, 'skulls', { bone: SNOWC }); dec(-2.5, 1, 'bones'); dec(2.4, -.3, 'sword'); } },
  ],
  swamp: [
    { name: '血燭祭壇', fn: () => { dec(0, 0, 'blood'); dec(0, -1.4, 'totem'); dec(-2, .5, 'candles'); dec(2, .5, 'candles'); dec(0, 1.8, 'candles'); fire(-2.6, -1); glow(2, .2); prop(0, -1.6, 6); } },
    { name: '沉沒的雕像', fn: () => { pool(3); dec(0, 4, 'statueHead', { stone: ['#3a4a3a', '#5a6a54', '#7a8a6a', '#9aa884'] }); dec(-3.5, 3, 'candles'); prop(0, 3.2, 20); } },
    { name: '吊籠', fn: () => { dec(-2, 0, 'cage'); dec(2, -.5, 'cage', { empty: true }); dec(0, 1.6, 'skeleton'); dec(-3.5, 2, 'bones'); prop(-2, -.2, 8); prop(2, -.7, 8); } },
    { name: '毒菇叢', fn: () => { dec(0, -.5, 'bigShroom', { cap: ['#3a5a2a', '#5a8a3a', '#9aca5a'] }); dec(-3, 1, 'mushrooms', { cap: ['#3a2e52', '#6a4ad0'] }); dec(3, 1, 'mushrooms', { cap: ['#3a5a2a', '#9aca5a'] }); glow(-2, 0); glow(2, 1); prop(0, -.8, 10); } },
    { name: '腐朽的木橋', fn: () => { for (let dy = -3; dy <= 3; dy++) for (let dx = -2; dx <= 2; dx++) setT(dx, dy, dx === 0 ? BRIDGE : WATER); dec(-3.5, -2, 'log'); dec(3, 2, 'stump'); } },
    { name: '骨堆', fn: () => { dec(0, 0, 'skulls'); dec(-1, 1.5, 'blood'); dec(2.6, -.6, 'bones'); dec(-3, -.4, 'candles'); } },
  ],
  isle: [
    { name: '月光晶簇', fn: () => { dec(-2, 0, 'crystal', { cols: ['#5a5a8a', '#b4b4e0', '#ffffff'] }); dec(2, -.8, 'crystal', { cols: ['#5a5a8a', '#b4b4e0', '#ffffff'] }); glow(0, 0, true); glow(1, 1, true); prop(-2, -.3, 8); prop(2, -1.1, 8); } },
    { name: '白石像', fn: () => { dec(0, -.5, 'statue', { stone: ['#8a8aa8', '#c4c4dc', '#e8e8f4', '#ffffff'], star: true }); dec(-2, .8, 'flowers', { cols: ['#ffffff', '#c8c8f0', '#b4d4ff'] }); dec(2, .8, 'flowers', { cols: ['#ffffff', '#c8c8f0', '#b4d4ff'] }); prop(0, -.8, 9); } },
    { name: '符文圈', fn: () => { ring(3, 6, (dx, dy) => setT(dx, dy, PILLAR)); dec(0, 0, 'runes', { col: '#b4d4ff', core: '#ffffff' }); glow(0, -.4, true); } },
    { name: '銀葉花田', fn: () => { for (let i = 0; i < 5; i++) dec(CUR.R() * 6 - 3, CUR.R() * 4 - 2, 'flowers', { cols: ['#ffffff', '#c8c8f0', '#b4d4ff'], stem: '#8a8ab0' }); glow(-1, 0, true); glow(1.5, 1, true); } },
  ],
};

/* ---------- 4. 路的形狀 ---------- */
/** 小溪：草圖座標的折線，加一點彎曲；碰到路的地方，之後鋪路時會自動變成橋 */
export function carveStreams(lines: number[][][], skip: (i: number) => boolean) {
  const rad = Math.max(1, F * .32);
  for (const pts of lines) for (let s = 0; s < pts.length - 1; s++) { const [ax, ay] = pts[s], [bx, by] = pts[s + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) * F * 2);
    const nx = -(by - ay), ny = bx - ax, nl = Math.hypot(nx, ny) || 1;
    for (let k = 0; k <= n; k++) { const t = k / n, wob = Math.sin(t * 9 + s * 2) * F * 1.2 + (vnoise(k, s, 7, 3) - .5) * F * 1.5;
      const cx = (ax + (bx - ax) * t) * F + nx / nl * wob, cy = (ay + (by - ay) * t) * F + ny / nl * wob;
      for (let dy = -Math.ceil(rad); dy <= Math.ceil(rad); dy++) for (let dx = -Math.ceil(rad); dx <= Math.ceil(rad); dx++) { if (dx * dx + dy * dy > rad * rad + .5) continue;
        const x = Math.round(cx + dx), y = Math.round(cy + dy); if (!inF(x, y)) continue; const i = I(x, y); if (skip(i)) continue; const t0 = map[i]; if (t0 === GROUND || t0 === TREE || t0 === ROCK) map[i] = WATER; } } }
}
/** 峽谷段：走在路上，每隔一段，路的兩側立起岩壁 */
export function carveGorges(roads: number[][][], avoid: (x: number, y: number) => boolean) {
  const OK: Record<string, boolean> = { wastes: true, lava: true, snow: true, green: true };
  let walked = 0, left = 0, n = 0;
  for (const pts of roads) for (let s = 0; s < pts.length - 1; s++) { const ax = pts[s][0] * F, ay = pts[s][1] * F, bx = pts[s + 1][0] * F, by = pts[s + 1][1] * F, L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    for (let d = 0; d < L; d++) { const x = ax + ux * d, y = ay + uy * d; walked++;
      if (left <= 0 && walked > 230 && OK[biomeAt(Math.round(x), Math.round(y))] && !avoid(Math.round(x), Math.round(y)) && h32(Math.round(x), Math.round(y), 5) < .3) { left = 24 + Math.floor(h32(n++, 9) * 18); walked = 0; }
      if (left > 0) { left--; if (avoid(Math.round(x), Math.round(y))) { left = 0; continue; }
        for (const side of [-1, 1]) for (let off = 4; off <= 6 + (left % 5 === 0 ? 1 : 0); off++) { const tx = Math.round(x - uy * off * side), ty = Math.round(y + ux * off * side); if (!inF(tx, ty)) continue;
          const t = map[I(tx, ty)]; if (t === GROUND || t === TREE || t === ROCK) map[I(tx, ty)] = CLIFF; } } } }
}

/* ---------- 2. 放小景點：沿著路每 ~120 格一個（約 25 秒的路），再在野外撒一些 ---------- */
export const VIGS: { x: number; y: number; name: string }[] = [];
export function placeVignettes(roads: number[][][], avoid: (x: number, y: number) => boolean) {
  const R = rng(2024), idx: Record<string, number> = {};
  const free = (x: number, y: number) => !avoid(x, y) && !SITE[I(x, y)] && !VIGS.some(v => Math.abs(v.x - x) < 26 && Math.abs(v.y - y) < 26);
  const put = (x: number, y: number) => { const b = biomeAt(x, y), L = RECIPES[b]; if (!L) return false;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const t = inF(x + dx, y + dy) ? map[I(x + dx, y + dy)] : -1; if (t === RWALL || t === RFLOOR || t === LAVA || (t >= 0 && SITE[I(x + dx, y + dy)])) return false; }
    let land = 0; for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (inF(x + dx, y + dy) && map[I(x + dx, y + dy)] !== WATER && map[I(x + dx, y + dy)] !== CLIFF) land++; if (land < 60) return false;
    idx[b] = ((idx[b] ?? Math.floor(R() * L.length)) + 1) % L.length; const rc = L[idx[b]];
    for (let dy = -4; dy <= 4; dy++) for (let dx = -5; dx <= 5; dx++) { if (dx * dx / 25 + dy * dy / 16 > 1 || !inF(x + dx, y + dy)) continue; const i = I(x + dx, y + dy), t = map[i]; if (t === TREE || t === ROCK) map[i] = GROUND; }
    CUR = { tx: x, ty: y, R }; rc.fn(CUR); VIGS.push({ x, y, name: rc.name }); return true; };
  let walked = 60;
  for (const pts of roads) for (let s = 0; s < pts.length - 1; s++) { const ax = pts[s][0] * F, ay = pts[s][1] * F, bx = pts[s + 1][0] * F, by = pts[s + 1][1] * F, L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    for (let d = 0; d < L; d++) { if (++walked < 120) continue; const side = R() < .5 ? -1 : 1, off = 8 + R() * 3, x = Math.round(ax + ux * d - uy * off * side), y = Math.round(ay + uy * d + ux * off * side);
      if (inF(x, y) && free(x, y) && put(x, y)) walked = Math.floor(R() * 30) - 15; } }
  const want = Math.round(MW * WH / 16000);                               // 路以外：大約每 130×130 格一個（給離開路走的人）
  for (let k = 0, tries = 0; k < want && tries < want * 30; tries++) { const x = 8 + Math.floor(R() * (MW - 16)), y = 8 + Math.floor(R() * (WH - 16));
    if (map[I(x, y)] !== GROUND && map[I(x, y)] !== TREE) continue; if (free(x, y) && put(x, y)) k++; }
}
/** 小地形裡的「中型」東西（巨菇、晶簇、白骨、焦樹樁、血池……）：會擋路的加碰撞 */
export function scatterSub() {
  const R = rng(77);
  for (let y = 6; y < WH - 6; y += 2) for (let x = 6; x < MW - 6; x += 2) { if (map[I(x, y)] !== GROUND || SITE[I(x, y)]) continue; const b = biomeAt(x, y); if (!b) continue; const s = subAt(x, y), h = h32(x, y, 31);
    CUR = { tx: x, ty: y, R };
    if (b === 'forest' && s === 1 && h < .02) { dec(0, 0, 'bigShroom', { cap: R() < .5 ? undefined : ['#2a3a6a', '#3a5a9a', '#6a8ad0'] }); prop(0, -.3, 10); if (R() < .5) glow(1, .5); }
    else if (b === 'forest' && s === 2 && h < .05) { dec(0, 0, 'stump'); prop(0, -.2, 5); if (h < .004) smoke(0, -.3); }
    else if (b === 'wastes' && s === 2 && h < .012) dec(0, 0, h < .003 ? 'skulls' : 'bones');
    else if (b === 'wastes' && s === 2 && h < .014) { dec(0, -1, 'rib'); dec(2, 1, 'rib', { flip: true }); prop(0, -1.2, 5); }
    else if (b === 'lava' && s === 1 && h < .012) { dec(0, 0, 'crystal', { cols: OBSID }); prop(0, -.3, 8); if (R() < .3) glow(0, 0); }
    else if (b === 'lava' && s === 2 && h < .006) { smoke(0, 0); dec(0, 0, 'ashes'); }
    else if (b === 'snow' && s === 2 && h < .012) { dec(0, 0, 'crystal', { cols: ICE }); prop(0, -.3, 8); if (R() < .3) glow(0, 0, true); }
    else if (b === 'swamp' && s === 2 && h < .012) { dec(0, 0, 'blood'); if (R() < .3) { dec(0, -.6, 'candles'); glow(0, -.6); } }
    else if (b === 'swamp' && s === 1 && h < .015) { dec(0, 0, 'stump'); prop(0, -.2, 5); }
    else if (b === 'isle' && s === 2 && h < .01) { dec(0, 0, 'pillar', { stone: ['#8a8aa8', '#c4c4dc', '#e8e8f4', '#ffffff'] }); prop(0, -.3, 6); }
    else if (b === 'isle' && s === 1 && h < .02) { dec(0, 0, 'flowers', { cols: ['#ffffff', '#c8c8f0', '#b4d4ff'], stem: '#8a8ab0' }); if (R() < .3) glow(0, 0, true); }
    else if (b === 'green' && s === 2 && h < .01) dec(0, 0, 'cairn');
  }
}

/* ---------- 烤區塊：小景點 + 地上的小東西（每格用雜湊決定，不佔記憶體） ---------- */
const GROUNDBITS: Record<string, ((s: number, h: number) => [string, any] | null)> = {
  green: (s, h) => s === 1 ? (h < .22 ? ['flowers', { n: 3 }] : null) : s === 2 ? (h < .06 ? ['pebble', {}] : h < .1 ? ['tuft', {}] : null) : (h < .05 ? ['tuft', {}] : h < .065 ? ['flowers', { n: 2 }] : null),
  forest: (s, h) => s === 1 ? (h < .07 ? ['mushrooms', { cap: h < .03 ? ['#3a2e52', '#6a4ad0'] : undefined }] : null) : s === 2 ? (h < .12 ? ['ash', {}] : null) : (h < .06 ? ['leaf', {}] : h < .08 ? ['tuft', { col: '#2a5a30' }] : null),
  wastes: (s, h) => s === 1 ? (h < .18 ? ['ripple', {}] : null) : s === 2 ? (h < .06 ? ['bonebit', {}] : null) : (h < .03 ? ['pebble', { c: '#8a6a42' }] : h < .05 ? ['tuft', { col: '#a8835a' }] : null),
  lava: (s, h) => s === 1 ? (h < .05 ? ['shard', {}] : null) : s === 2 ? (h < .2 ? ['ash', { ember: h < .03 }] : null) : (h < .04 ? ['ash', { ember: h < .01 }] : null),
  snow: (s, h) => s === 2 ? (h < .08 ? ['crack', {}] : null) : (h < .03 ? ['pebble', { c: '#8295bc' }] : null),
  swamp: (s, h) => s === 2 ? (h < .1 ? ['drop', {}] : null) : (h < .08 ? ['tuft', { col: '#55583a' }] : h < .1 ? ['mushrooms', { cap: ['#3a5a2a', '#9aca5a'] }] : null),
  isle: (s, h) => s === 1 ? (h < .2 ? ['flowers', { n: 2, cols: ['#ffffff', '#c8c8f0', '#b4d4ff'], stem: '#8a8ab0' }] : null) : (h < .05 ? ['tuft', { col: '#9696b8' }] : null),
};
const BIT: Record<string, Paint> = {
  pebble: (o) => { Odisc(0, -.8, 1.4, .8, o.c || STONE[1]); R(-.8, -1.3, .8, .4, STONE[3]); },
  leaf: () => { R(-1, -1, 2, .8, rnd() < .5 ? '#8a6a2a' : '#6a7a2a'); R(-.2, -1.3, .5, .4, '#3a2a14'); },
  ash: (o) => { R(-1.5, -1, 3, .6, '#2a2024'); R(0, -.4, 1.5, .5, '#3a3438'); if (o.ember) R(.5, -1, .6, .5, '#e8743b'); },
  ripple: () => { R(-5, -1, 10, .5, '#e2c894'); R(-4, -.5, 8, .4, '#a8835a'); },
  bonebit: () => { O(-2, -1, 4, .8, BONE[1]); },
  shard: () => { tri(0, 0, 3, 2, '#3a2a4a'); R(-.3, -2.5, .4, 1.5, '#8a5ad0'); },
  crack: () => { R(-4, -1, 3, .4, '#e4f4ff'); R(-1, -.6, 3, .4, '#e4f4ff'); R(2, -1, 2, .4, '#e4f4ff'); },
  drop: () => { disc(0, -.6, 1.6, .7, '#5a0a14'); },
};
function bake(gg: CanvasRenderingContext2D, tx0: number, ty0: number) {
  g = gg;
  for (let ty = ty0; ty < ty0 + 16 && ty < WH; ty++) for (let tx = tx0; tx < tx0 + 16 && tx < MW; tx++) { if (PLAIN || map[I(tx, ty)] !== GROUND) continue; const b = biomeAt(tx, ty), fn = GROUNDBITS[b]; if (!fn) continue;
    const h = h32(tx, ty, 13), r = fn(subAt(tx, ty), h); if (!r) continue; rnd = rng(Math.floor(h * 1e9));
    bx = (tx - tx0) * 48 + 8 + h32(tx, ty, 14) * 32; by = (ty - ty0) * 48 + 14 + h32(tx, ty, 15) * 30; (BIT[r[0]] || SP[r[0]])(r[1]); }
  const list = BUCKET.get(Math.floor(tx0 / 16) + ',' + Math.floor(ty0 / 16)); if (!list) return;
  for (const d of [...list].sort((a, b) => a.y - b.y)) { bx = (d.x - tx0 * TS) * 3; by = (d.y - ty0 * TS) * 3; if (bx < -240 || by < -40 || bx > 1008 || by > 1008) continue; rnd = rng(d.seed); SP[d.k](d.o); }
}

/* =====================================================================
   1. 每 5 秒：會動的東西（世界座標，每一格畫）
   ===================================================================== */
const GRASS: Record<string, string[]> = { green: ['#3f8a3a', '#74bc58', '#a8d880'], forest: ['#1e4428', '#305c38', '#4a7a4a'], isle: ['#7272a0', '#a8a8cc', '#e0e0f4'], swamp: ['#2a3420', '#4a5232', '#6a6a40'], wastes: ['#8a6a42', '#b09060', '#d8bc88'] };
const GRASS_P: Record<string, number> = { green: .45, forest: .2, isle: .35, swamp: .3, wastes: .07 };
const birds = new Map<number, { st: number; t: number; dx: number }>();
let lastT = 0;
function draw(ctx: CanvasRenderingContext2D, vis: (x: number, y: number, m?: number) => boolean, L: unknown[], addLight: (L: unknown[], x: number, y: number, r: number, k: number) => void) {
  const t = G.time, dt = Math.min(.1, Math.max(0, t - lastT)); lastT = t; const q = 1 / 3, me = G.me;
  const x0 = Math.max(0, Math.floor((me.x - 260) / TS)), x1 = Math.min(MW - 1, Math.floor((me.x + 260) / TS)), y0 = Math.max(0, Math.floor((me.y - 170) / TS)), y1 = Math.min(WH - 1, Math.floor((me.y + 170) / TS));
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) { const i = I(tx, ty), tile = map[i];
    if (PLAIN) continue;                                               // 草、鳥、蝴蝶、魚都不畫
    if (tile === GROUND) { const b = BIOME[AREA[i]], cols = GRASS[b]; const h = h32(tx, ty, 21);
      if (cols && h < GRASS_P[b] * (subAt(tx, ty) === 2 && b === 'forest' ? 0 : 1)) {                        // 草：一陣一陣的風吹過去
        const px = tx * TS + 2 + h32(tx, ty, 22) * 12, py = ty * TS + 6 + h32(tx, ty, 23) * 9; if (!vis(px, py, 8)) continue;
        const gust = .5 + .5 * Math.sin(t * 1.3 - tx * .18 - ty * .07), lean = Math.sin(t * 3.1 + tx * .9 + ty * .4) * .5 + gust * 1.3, tall = b === 'swamp' ? 6 : 4;
        for (let k = 0; k < 3; k++) { const bxp = px + k * 1.2, hh = tall - (k === 1 ? 0 : 1); for (let j = 0; j < hh; j++) { ctx.fillStyle = cols[j < 1 ? 0 : j < hh - 1 ? 1 : 2]; ctx.fillRect(Math.round((bxp + lean * j / hh) * 3) * q, py - j, q, 1); } } }
      if ((b === 'green' || b === 'forest' || b === 'wastes' || b === 'isle') && h32(tx, ty, 41) < .0025) bird(ctx, tx, ty, i, b, t, dt, vis);   // 鳥
      if ((b === 'green' || b === 'isle') && subAt(tx, ty) === 1 && h32(tx, ty, 51) < .006) butterfly(ctx, tx, ty, t, vis);                    // 蝴蝶
    } else if (tile === WATER && h32(tx, ty, 61) < .0025) fish(ctx, tx, ty, t, vis);                                                         // 魚
  }
  for (const s of SMOKE) if (vis(s.x, s.y, 140)) for (let k = 0; k < (s.big ? 9 : 5); k++) {                                                   // 煙
    const life = s.big ? 5 : 3.4, p = ((t + k * life / (s.big ? 9 : 5) + s.x * .01) % life) / life, r = (s.big ? 3 : 1.6) + p * (s.big ? 9 : 4);
    ctx.globalAlpha = (1 - p) * (s.big ? .32 : .26); ctx.fillStyle = s.big ? '#4a4048' : '#8a8494';
    const x = s.x + Math.sin(t * .8 + k) * 2 + p * (s.big ? 14 : 8), y = s.y - p * (s.big ? 90 : 40); ctx.fillRect(Math.round(x - r), Math.round(y - r), Math.round(r * 2), Math.round(r * 2)); }
  ctx.globalAlpha = 1;
  if (TOWER && vis(TOWER.x, TOWER.y - 200, 400)) {                       // 觀星塔頂的光柱
    const x = TOWER.x, top = TOWER.y - 40; ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) { ctx.globalAlpha = .07 + .03 * Math.sin(t * 2 + k); ctx.fillStyle = k === 1 ? '#fff0a8' : '#c8a8ff'; const w = 14 - k * 4; ctx.fillRect(x - w / 2, top - 700, w, 700); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; addLight(L, x, top, 90, 2); }
}
function bird(ctx: CanvasRenderingContext2D, tx: number, ty: number, i: number, b: string, t: number, dt: number, vis: (x: number, y: number, m?: number) => boolean) {
  let s = birds.get(i); if (!s) birds.set(i, s = { st: 0, t: 0, dx: 1 });
  const hx = tx * TS + 8, hy = ty * TS + 10, me = G.me, d = Math.hypot(me.x - hx, me.y - hy);
  if (s.st === 0 && d < 46) { s.st = 1; s.t = 0; s.dx = hx >= me.x ? 1 : -1; }
  if (s.st === 1) { s.t += dt; if (s.t > 3) { s.st = 2; s.t = 0; } }
  if (s.st === 2) { s.t += dt; if (s.t > 25 && d > 220) s.st = 0; return; }
  const col = b === 'wastes' ? ['#2a2024', '#4a3a3a'] : b === 'isle' ? ['#c8c8e0', '#ffffff'] : ['#3a2a22', '#7a5a3a'];
  let x = hx, y = hy, flap = 0;
  if (s.st === 1) { const k = s.t; x += s.dx * (k * 70 + k * k * 20); y -= k * 40 + k * k * 12; flap = Math.sin(t * 30) > 0 ? 1 : -1; }
  if (!vis(x, y, 10)) return;
  const q = 1 / 3; ctx.fillStyle = 'rgba(0,0,0,.25)'; if (s.st === 0) ctx.fillRect(x - 2, y + 1, 4, 1);
  ctx.fillStyle = '#07060b'; ctx.fillRect(x - 2 - q, y - 2 - q, 4 + 2 * q, 2 + 2 * q);
  ctx.fillStyle = col[0]; ctx.fillRect(x - 2, y - 2, 4, 2); ctx.fillStyle = col[1]; ctx.fillRect(x - 1, y - 2, 2, 1);
  const peck = s.st === 0 && Math.sin(t * 2 + tx) > .7; ctx.fillStyle = '#07060b'; ctx.fillRect(x + (s.dx > 0 ? 2 : -3), y - (peck ? 1 : 3), 1, 1); ctx.fillStyle = '#e8b040'; ctx.fillRect(x + (s.dx > 0 ? 3 : -3.67), y - (peck ? .67 : 2.67), q * 2, q);
  if (s.st === 1) { ctx.fillStyle = col[0]; ctx.fillRect(x - 3, y - 2 - flap * 2, 2, 1); ctx.fillRect(x + 1, y - 2 - flap * 2, 2, 1); }
}
function butterfly(ctx: CanvasRenderingContext2D, tx: number, ty: number, t: number, vis: (x: number, y: number, m?: number) => boolean) {
  const ph = h32(tx, ty, 52) * 9, x = tx * TS + 8 + Math.sin(t * .9 + ph) * 14 + Math.sin(t * 2.3 + ph) * 3, y = ty * TS + 4 + Math.sin(t * 1.4 + ph) * 7 - 4; if (!vis(x, y, 8)) return;
  const cs = ['#f2c14e', '#e8dcff', '#9ad0ff', '#ffb0c8'], c = cs[Math.floor(ph) % 4], w = Math.sin(t * 18 + ph) > 0 ? 1.34 : .67;
  ctx.fillStyle = c; ctx.fillRect(x - w, y - .67, w, 1); ctx.fillRect(x + 1 / 3, y - .67, w, 1); ctx.fillStyle = '#3a2a22'; ctx.fillRect(x, y - 1, 1 / 3, 1.34);
}
function fish(ctx: CanvasRenderingContext2D, tx: number, ty: number, t: number, vis: (x: number, y: number, m?: number) => boolean) {
  const per = 6 + h32(tx, ty, 62) * 5, p = ((t + h32(tx, ty, 63) * per) % per); const x0 = tx * TS + 8, y0 = ty * TS + 10; if (!vis(x0, y0, 20)) return;
  if (p < .7) { const k = p / .7, x = x0 - 6 + k * 12, y = y0 - Math.sin(k * Math.PI) * 9; ctx.fillStyle = '#07060b'; ctx.fillRect(x - 1.67, y - 1, 3.34, 1.67); ctx.fillStyle = '#c8d8e8'; ctx.fillRect(x - 1.34, y - .67, 2.67, 1); ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, y - .67, 1, 1 / 3); }
  if (p > .55 && p < 1.6) { const k = (p - .55) / 1.05, r = 2 + k * 7; ctx.globalAlpha = 1 - k; ctx.fillStyle = '#d4ecff'; ctx.fillRect(x0 + 6 - r, y0, r * 2, 1 / 3); ctx.fillRect(x0 + 6 - r * .7, y0 - 1, r * 1.4, 1 / 3); ctx.globalAlpha = 1; }
}

/* =====================================================================
   5. 看遠方（畫面座標）：雲的影子、巨鳥的影子、畫面外的大地標在畫面邊緣發光
   ===================================================================== */
let TOWER: { x: number; y: number } | null = null;
let FAR: { x: number; y: number; col: string; name: string; range: number }[] = [];
export function setLandmarks(tower: { x: number; y: number }, far: { x: number; y: number; col: string; name: string; range: number }[]) { TOWER = tower; FAR = far; }
function screen(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  const W = ctx.canvas.width / (ctx.getTransform().a || 1), H = ctx.canvas.height / (ctx.getTransform().d || 1), t = G.time;
  /* 雲影：世界座標固定、跟著風慢慢飄（在 2400 像素的範圍裡循環） */
  const P = 2400;
  for (let i = 0; i < 7; i++) { const wx = (h32(i, 1, 71) * P + t * 9), wy = (h32(i, 2, 71) * P + t * 3);
    let sx = ((wx - cx) % P + P) % P - 500, sy = ((wy - cy) % P + P) % P - 500; if (sx < -260 || sy < -200 || sx > W + 260 || sy > H + 200) continue;
    for (let k = 0; k < 4; k++) { const ox = (h32(i, k, 72) - .5) * 160, oy = (h32(i, k, 73) - .5) * 70, r = 70 + h32(i, k, 74) * 60;
      const gr = ctx.createRadialGradient(sx + ox, sy + oy, r * .2, sx + ox, sy + oy, r); gr.addColorStop(0, 'rgba(8,10,30,.13)'); gr.addColorStop(1, 'rgba(8,10,30,0)'); ctx.fillStyle = gr; ctx.fillRect(sx + ox - r, sy + oy - r, r * 2, r * 2); } }
  /* 巨鳥的影子：每 75 秒飛過一次 */
  if (!PLAIN) { const per = 75, p = (t % per) / 7; if (p < 1) { const k = Math.floor(t / per), x = -120 + p * (W + 240), y = H * (.2 + h32(k, 3, 81) * .6) - p * 60 + 30, fl = Math.sin(t * 2.4) * 10;
      ctx.fillStyle = 'rgba(8,8,20,.2)'; ctx.beginPath(); ctx.ellipse(x, y, 22, 7, -.25, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - 6, y - 2); ctx.lineTo(x - 30, y - 34 - fl); ctx.lineTo(x - 52, y - 30 - fl); ctx.lineTo(x + 6, y + 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x - 4, y + 3); ctx.lineTo(x - 2, y + 40 + fl); ctx.lineTo(x - 22, y + 44 + fl); ctx.lineTo(x + 8, y - 1); ctx.fill(); } }
  /* 畫面外的大地標：在畫面邊緣、朝它的方向發一團光（越近越亮） */
  const mx = G.me.x, my = G.me.y;
  for (const f of FAR) { const dx = f.x - mx, dy = f.y - my, d = Math.hypot(dx, dy);
    if (d > f.range || (Math.abs(dx) < W / 2 + 20 && Math.abs(dy) < H / 2 + 20)) continue;
    const k = Math.min(Math.abs((W / 2 - 6) / (dx || 1e-6)), Math.abs((H / 2 - 6) / (dy || 1e-6))), ex = W / 2 + dx * k, ey = H / 2 + dy * k;
    const a = .38 * (1 - d / f.range) * (.85 + .15 * Math.sin(t * 1.7 + f.x)), r = 70 + 40 * (1 - d / f.range);
    ctx.globalCompositeOperation = 'lighter'; const gr = ctx.createRadialGradient(ex, ey, 0, ex, ey, r); gr.addColorStop(0, f.col + Math.round(a * 255).toString(16).padStart(2, '0')); gr.addColorStop(1, f.col + '00');
    ctx.fillStyle = gr; ctx.fillRect(ex - r, ey - r, r * 2, r * 2); ctx.globalCompositeOperation = 'source-over'; }
}

export function installDeco() { DECO.has = (cx, cy) => !PLAIN || !!BUCKET.get(cx + ',' + cy)?.length; DECO.bake = bake; DECO.draw = draw; DECO.screen = screen; }
