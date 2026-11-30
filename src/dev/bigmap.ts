/* ================= 開發用：不對稱大陸的空白原型（網址加 ?big=1 / 1.5 / 2） =================
   照「大陸配置草圖 v2」（~/Documents/pixel game/大陸配置草圖v2.png）生成一張**空的**野外：
   地形、路、橋、營火都有；怪物、寶箱、地城、城鎮、Boss 都沒有。用來感覺「地圖放大幾倍，走起來要多久」。
   · ?big=1   面積跟現在的野外一樣（700×612 格）
   · ?big=1.5 每邊 1.5 倍（1050×918）
   · ?big=2   每邊 2 倍（1400×1224）
   畫面上方有碼錶、現在在哪一區、離起始營火幾格。營火全亮（大地圖點了就能傳送），星狼直接能叫，不會存檔。
   草圖座標是 300×262 一格一格的，這裡 1 格草圖 = F 格地圖。下城的下水道密道先用一條穿過深谷的路代替。 */
import { G } from '../core/state';
import { mulberry32 } from '../core/util';
import { ARENA, BIG, BRIDGE, CAMPS, CLIFF, GROUND, LAVA, MH, MW, OPEN_REGIONS, PILLAR, REGIONS, RFLOOR, ROAD, ROCK, RWALL, SUBS, TOWNS, TREE, TS, WALKABLE, WATER, WH, discovered, explored, map, reg, shade } from '../world/map';
import { RBDEF } from '../world/regionBoss';
import { despeckle, heights, props } from '../world/terrain';
import { redrawMini } from '../world/minimap';
import { buildSites, populateWild, startSites } from './bigSites';
import { type Biome, PLAIN, SITE, SMOKE, SUB_NAMES, TREE_ADJ, VIGS, carveGorges, carveStreams, initDeco, installDeco, placeVignettes, scatterSub, setLandmarks, subAt } from './bigDeco';

const F = 7 / 3 * (BIG || 1);                                          // 1 格草圖 = F 格地圖

/* ---------- 跟草圖一模一樣的雜訊（草圖座標） ---------- */
function rng(a: number) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function noise(cell: number, seed: number) {
  const r = rng(seed), gw = Math.ceil(340 / cell) + 3, gh = Math.ceil(302 / cell) + 3, v = Float32Array.from({ length: gw * gh }, r);
  return (x: number, y: number) => { x = Math.max(0, x); y = Math.max(0, y); const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = v[iy * gw + ix], b = v[iy * gw + ix + 1], c = v[(iy + 1) * gw + ix], d = v[(iy + 1) * gw + ix + 1]; return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
}
const n1 = noise(16, 11), n2 = noise(6, 23), n3 = noise(2.5, 37), n4 = noise(9, 51), n5 = noise(.9, 71), nT = noise(2, 83);
const fbm = (x: number, y: number) => n1(x, y) * .6 + n2(x, y) * .3 + n3(x, y) * .1;
const hash = (x: number, y: number) => { let h = Math.imul(x * 374761393 + y * 668265263, 1274126177); h ^= h >>> 13; return ((h >>> 0) % 1000) / 1000; };
const tri = (t: number) => Math.abs(((t % 1) + 1) % 1 * 2 - 1);
const ell = (x: number, y: number, [cx, cy, rx, ry]: number[]) => Math.hypot((x - cx) / rx, (y - cy) / ry);

/* ---------- 地區（草圖座標）。g = 遊戲裡的地區編號（決定地面顏色、植物） ---------- */
const AREAS = ['外海', '骸骨荒地', '熔岩高地', '鏡湖水網', '起始原野', '南方邊陲岬角', '迷霧森林', '劇毒地脈', '月蝕外域孤島', '霜寒雪原', '王都', '深谷', '星隕內海'];
const A = Object.fromEntries(AREAS.map((n, i) => [n, i]));
const BIOME: Biome[] = ['', 'wastes', 'lava', 'green', 'green', 'green', 'forest', 'swamp', 'isle', 'snow', '', '', ''];   // 每一區用哪一套小景點 / 小地形（bigDeco.ts）
/* 小溪（草圖座標）：橫過起始原野西邊、迷霧森林、劇毒地脈、岬角的路 */
const STREAMS = [[[128, 150], [124, 172], [118, 192]], [[236, 132], [230, 160], [236, 184]], [[206, 202], [236, 192], [262, 214]], [[126, 206], [150, 214]]];
const REG = [
  { a: A['骸骨荒地'], g: 2, e: [[62, 62, 62, 46], [28, 28, 40, 30], [96, 38, 30, 20], [50, 102, 44, 24]] },
  { a: A['熔岩高地'], g: 3, e: [[238, 72, 48, 36], [268, 38, 36, 28]] },
  { a: A['鏡湖水網'], g: 0, e: [[56, 158, 56, 28]] },
  { a: A['起始原野'], g: 0, e: [[150, 170, 42, 22]] },
  { a: A['南方邊陲岬角'], g: 0, e: [[144, 204, 20, 15], [138, 224, 12, 13]] },
  { a: A['迷霧森林'], g: 1, e: [[240, 154, 56, 28], [252, 124, 38, 14]] },
  { a: A['劇毒地脈'], g: 6, e: [[226, 198, 34, 18], [250, 206, 20, 11]] },
  { a: A['月蝕外域孤島'], g: 8, e: [[268, 242, 30, 13]] },
];
function snowD(x: number, y: number) { const dx = x - 150, u = dx / (dx < 0 ? 84 : 76), v = (y - 28) / 24, th = Math.atan2(v, u);
  const f = .88 + .2 * tri(th * 13 / 6.283 + n1(x, y) * .9) + .26 * Math.exp(-(((th + 2.45) / .26) ** 2)) + .2 * Math.exp(-(((th + .62) / .22) ** 2));
  return Math.hypot(u, v) / f; }
const CX = 150, CY = 92, CRX = 39, CRY = 25;
const oct = (x: number, y: number) => { const a = Math.abs(x - CX) / CRX, b = Math.abs(y - CY) / CRY; return Math.max(a, b, (a + b) / 1.4); };
const INNER = [150, 134, 47, 12];

/* 營火（草圖座標），第一個一定是 start */
const CAMP_PTS: [string, string, number, number][] = [
  ['start', '起始營火', 150, 179], ['pw', '原野西口', 122, 165], ['pe', '原野東口', 178, 162], ['cape', '岬角營火', 142, 199], ['capeS', '岬角南端', 130, 229],
  ['lakeE', '鏡湖東岸', 98, 157], ['dam', '水壩前', 46, 143], ['lakebed', '湖底營火', 76, 166], ['pass', '山路北口', 70, 116], ['dunes', '沙海營火', 24, 66],
  ['bridgeW', '大橋西端', 92, 86], ['outpost', '前哨營火', 66, 46], ['capW', '王都西區', 126, 84], ['capE', '王都東區', 172, 102], ['bridgeN', '巨橋北端', 150, 41],
  ['ice', '冰湖畔', 194, 34], ['freya', '試煉前', 104, 32], ['lavaS', '熔岩南口', 226, 120], ['volc', '火山腳', 236, 82], ['sewer', '密道口', 212, 114],
  ['vessel', '墓園前', 282, 50], ['forest', '林間營火', 214, 150], ['hunt', '獵宮前', 258, 162], ['forestE', '林海東', 286, 150], ['swamp', '沼澤入口', 216, 188],
  ['blood', '血祭壇前', 238, 214], ['isle', '孤島岸', 250, 250],
];
/* 大地圖上的地名（走近就算發現；原型裡一開始全部顯示） */
const PLACES: [string, number, number][] = [
  ['晨風鎮', 150, 160], ['觀星塔', 150, 92], ['星隕內海', 124, 133], ['馬庫斯的大橋', 105, 92], ['北門 · 高峽巨橋', 150, 56], ['山路', 68, 124], ['淹水河谷', 38, 122],
  ['下水道密道', 206, 107], ['芙蕾雅試煉', 104, 21], ['湖底尖帽', 166, 27], ['古王城前哨', 58, 56], ['失敗容器墓園', 286, 20], ['灰燼王后 · 熔爐要塞', 250, 42],
  ['淚湖王女 · 水壩聖堂', 32, 158], ['退水湖底遺跡', 82, 170], ['狼王月嚎獵宮', 266, 140], ['血祭壇', 254, 204], ['古哨堡', 152, 207], ['小地城', 140, 236], ['銀葉城', 260, 246], ['巨獸骸骨', 34, 36],
];
const ROADS = [
  [[150, 179], [150, 160], [150, 148]],
  [[150, 160], [124, 163], [98, 160], [76, 150], [69, 132], [70, 112], [72, 96], [99, 92]],
  [[150, 160], [184, 166], [214, 156], [226, 128], [216, 114], [206, 107]],
  [[214, 156], [222, 186], [244, 204]], [[150, 179], [146, 196], [140, 214], [138, 228]],
  [[76, 150], [54, 152]], [[70, 112], [60, 62], [30, 40]],
  [[226, 128], [242, 76], [250, 58]], [[242, 76], [276, 54], [284, 30]],
  [[150, 46], [118, 30]], [[150, 46], [168, 38]], [[214, 156], [258, 154], [284, 164]],
];

export const area = new Uint8Array(MW * WH);                           // 每一格在哪一區（碼錶旁邊顯示用）
const I = (x: number, y: number) => y * MW + x;
const inF = (x: number, y: number) => x >= 0 && y >= 0 && x < MW && y < WH;
/* 沿著一條草圖座標的折線蓋章：半徑 rad 格（地圖格） */
function stamp(pts: number[][], rad: number, fn: (i: number, k: number) => void) {
  for (let s = 0; s < pts.length - 1; s++) { const [ax, ay] = pts[s], [bx, by] = pts[s + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) * F * 2);
    for (let k = 0; k <= n; k++) { const t = k / n, cx = (ax + (bx - ax) * t) * F, cy = (ay + (by - ay) * t) * F;
      for (let dy = -Math.ceil(rad); dy <= Math.ceil(rad); dy++) for (let dx = -Math.ceil(rad); dx <= Math.ceil(rad); dx++) { if (dx * dx + dy * dy > rad * rad + .5) continue;
        const x = Math.round(cx + dx), y = Math.round(cy + dy); if (inF(x, y)) fn(I(x, y), (s + t) / (pts.length - 1)); } } } }

export function genBig(): Uint8Array {
  map.fill(GROUND);
  for (let i = WH * MW; i < MW * MH; i++) { map[i] = CLIFF; reg[i] = 7; }   // 地城區：原型裡是空的
  /* ---- 1. 地區、海、深谷、王都 ---- */
  for (let y = 0; y < WH; y++) for (let x = 0; x < MW; x++) {
    const u = (x + .5) / F, v = (y + .5) / F, i = I(x, y);
    const nz = (fbm(u, v) - .5) * .5 + (n5(u, v) - .5) * .07;
    let best = 9, br = REG[0];
    for (const [ri, R] of REG.entries()) for (const e of R.e) { const d = ell(u, v, e) + nz + (n1(u + ri * 3, v + ri * 2) - .5) * .6; if (d < best) { best = d; br = R; } }
    const land = best < 1 || ell(u, v, [150, 100, 86, 66]) + nz * .5 < 1;
    let a = land ? br.a : A['外海'], g = land ? br.g : 0, t = land ? GROUND : WATER;
    const ds = snowD(u, v), oc = oct(u, v);
    if (ds < 1) { a = A['霜寒雪原']; g = 5; t = GROUND; }
    else if (land && ds < 1.13 + (n2(u, v) - .5) * .3) { a = A['深谷']; t = CLIFF; }
    if (oc < 1) { a = A['王都']; g = 2; t = capitalTile(u, v, oc); }
    else if (land && (oc < 1.28 + (n2(u, v) - .5) * .3 || (Math.abs(u - 150) < 46 && v > 40 && v < 70 && ds >= 1))) { a = A['深谷']; t = CLIFF; }
    if (oc >= 1 && ell(u, v, INNER) + nz * .6 + (n3(u, v) - .5) * .5 < 1) { a = A['星隕內海']; t = WATER; g = 0; }
    /* 地區裡的水、熔岩、冰 */
    if (t === GROUND) { const w = n2(u, v) * .7 + n3(u, v) * .3;
      if (a === A['鏡湖水網'] && (w > .66 || ell(u, v, [36, 158, 17, 8]) + (n3(u, v) - .5) * .3 < 1) && !(ell(u, v, [80, 170, 13, 6]) + (n3(u, v) - .5) * .3 < 1)) t = WATER;
      if (a === A['熔岩高地'] && (Math.abs(n4(u, v) - .5) < .022 || Math.hypot(u - 250, v - 48) < 2.6)) t = LAVA;
      if (a === A['劇毒地脈'] && w > .6) t = WATER;
      if (a === A['霜寒雪原'] && ell(u, v, [166, 27, 31, 11]) + (n3(u, v) - .5) * .25 < 1) t = WATER;   // 冰封湖（雪原的水畫成冰）
      if (a === A['迷霧森林'] && w > .78) t = WATER; }
    map[i] = t; reg[i] = g; area[i] = a; shade[i] = n4(u * 3, v * 3) > .56 ? 1 : 0;
  }
  initDeco(area, BIOME, F);
  /* ---- 2. 星災峽谷水道：內海西端 → 鏡湖 ---- */
  stamp([[108, 134], [100, 139], [92, 146], [84, 151], [74, 155]], F * 1.1, i => { if (area[i] !== A['王都']) map[i] = WATER; });
  /* ---- 3. 鏡湖 ↔ 荒地的岩脊：山路（開局能走）、淹水河谷（水） ---- */
  { const D = [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]], L = A['鏡湖水網'], W = A['骸骨荒地'], out: [number, number][] = [];
    for (let y = Math.floor(98 * F); y < 152 * F && y < WH; y++) for (let x = 0; x < 112 * F && x < MW; x++) { const i = I(x, y), a = area[i]; if ((a !== L && a !== W) || map[i] !== GROUND) continue;
      const other = a === L ? W : L; let near = false;
      for (const s of [F * 2, F]) for (const [dx, dy] of D) { const xx = Math.round(x + dx * s), yy = Math.round(y + dy * s); if (inF(xx, yy) && area[I(xx, yy)] === other && map[I(xx, yy)] === GROUND) near = true; }
      if (near) out.push([x, y]); }
    for (const [x, y] of out) { const u = x / F; if (u >= 64 && u <= 73) continue; map[I(x, y)] = u >= 33 && u <= 42 ? WATER : CLIFF; } }
  /* ---- 4. 雪峰、火山 ---- */
  const blob = (cx: number, cy: number, r: number, t: number) => { for (let y = Math.floor((cy - r - 1) * F); y <= (cy + r + 1) * F; y++) for (let x = Math.floor((cx - r - 1) * F); x <= (cx + r + 1) * F; x++) {
    if (!inF(x, y)) continue; const u = x / F, v = y / F; if (Math.hypot(u - cx, v - cy) < r + (n3(u * 2, v * 2) - .5) * r * .5 && map[I(x, y)] !== WATER) map[I(x, y)] = t; } };
  for (const [x, y, h, w] of [[78, 20, 9, 12], [88, 16, 12, 13], [98, 22, 7, 10], [70, 26, 6, 9], [206, 20, 11, 12], [216, 24, 8, 10], [196, 14, 7, 9], [226, 28, 5, 8], [120, 12, 5, 8], [112, 18, 4, 7]]) blob(x, y - h * .3, w * .32, CLIFF);
  for (const [x, y, r] of [[250, 46, 9], [228, 64, 5], [288, 68, 4], [272, 82, 3]]) { blob(x, y, r * .75, CLIFF); blob(x, y, r * .22, LAVA); }
  carveStreams(STREAMS, i => area[i] === A['王都'] || area[i] === A['深谷'] || area[i] === A['外海'] || area[i] === A['星隕內海']);
  /* ---- 5. 植物（門檻跟著小地形變：花田樹少、雪松林樹多……） ---- */
  const TD: Record<number, number> = { [A['迷霧森林']]: .45, [A['鏡湖水網']]: .74, [A['起始原野']]: .8, [A['南方邊陲岬角']]: .78, [A['霜寒雪原']]: .7, [A['劇毒地脈']]: .6, [A['月蝕外域孤島']]: .55 };
  for (let y = 0; y < WH; y++) for (let x = 0; x < MW; x++) { const i = I(x, y); if (map[i] !== GROUND) continue; const a = area[i], th = TD[a], u = x / F, v = y / F;
    if (th !== undefined && nT(u, v) * .8 + n5(u, v) * .2 > th + (TREE_ADJ[BIOME[a]]?.[subAt(x, y)] ?? 0) && hash(x, y) < .9) map[i] = TREE;
    else if ((a === A['骸骨荒地'] || a === A['熔岩高地']) && hash(x, y) < .006) map[i] = ROCK; }
  /* ---- 6. 路、橋（路經過水 / 熔岩 / 深谷就變成橋） ---- */
  const pave = (i: number) => { const t = map[i]; if (t === WATER || t === LAVA || t === CLIFF) map[i] = BRIDGE; else if (t !== RWALL && t !== PILLAR && t !== RFLOOR) map[i] = ROAD; };
  for (const r of ROADS) stamp(r, 1, pave);
  stamp([[206, 107], [198, 103], [190, 93]], 1, i => { if (map[i] !== RFLOOR) map[i] = ROAD; });          // 下水道密道（原型：直接一條穿過深谷的路）
  stamp([[95, 92], [114, 92]], 1.5, pave);                                                         // 馬庫斯的大橋
  stamp([[150, 44], [150, 69]], 1.5, pave);                                                        // 北門 · 高峽巨橋
  stamp([[150, 117], [150, 150]], 1.5, (i, k) => { if (k < .3 || k > .7) pave(i); });               // 斷橋：中間斷掉
  const nearCamp = (x: number, y: number, r: number) => CAMP_PTS.some(([, , cx, cy]) => Math.hypot(cx * F - x, cy * F - y) < r);
  const city = (x: number, y: number) => { const a = inF(x, y) ? area[I(x, y)] : 0; return a === A['王都'] || a === A['深谷']; };
  carveGorges(ROADS, (x, y) => nearCamp(x, y, 16) || city(x, y));          // 路的兩側有一段一段的峽谷
  buildSites(F, [150, 179], [150, 160]);                                   // 晨風鎮 + 起始原野的地點（磨坊村、哨站、古哨堡……）
  /* ---- 7. 邊界、營火 ---- */
  for (let y = 0; y < WH; y++) for (let x = 0; x < MW; x++) if ((x < 3 || y < 3 || x >= MW - 3 || y >= WH - 3) && map[I(x, y)] !== WATER) map[I(x, y)] = CLIFF;
  CAMPS.length = 0;
  for (const [id, name, cx, cy] of CAMP_PTS) { const tx = Math.round(cx * F), ty = Math.round(cy * F); CAMPS.push({ id, name, tx, ty, x: tx * TS + 8, y: ty * TS + 10, lit: id === 'start' });
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { if (dx * dx + dy * dy > 18 || !inF(tx + dx, ty + dy)) continue; const i = I(tx + dx, ty + dy), t = map[i];
      if (t !== ROAD && t !== BRIDGE) map[i] = area[i] === A['王都'] ? RFLOOR : GROUND; } }
  despeckle();
  props(mulberry32(4242), (x, y) => SITE[I(x, y)] === 1 || CAMPS.some(c => Math.hypot(c.tx - x, c.ty - y) < 7));
  if (!PLAIN) placeVignettes(ROADS, (x, y) => nearCamp(x, y, 12) || city(x, y));      // 小景點：沿路每 ~25 秒的路一個 + 野外散一些
  if (!PLAIN) scatterSub();                                                            // 小地形裡的巨菇、晶簇、白骨……
  populateWild(area, [A['起始原野'], A['南方邊陲岬角']]);                  // 野外的怪照邏輯出生（先做起始原野、岬角）
  heights();
  const P = (x: number, y: number) => ({ x: Math.round(x * F) * TS + 8, y: Math.round(y * F) * TS + 8 });
  for (const [x, y] of [[250, 40], [228, 60], [288, 66]]) SMOKE.push({ ...P(x, y), big: true });   // 火山的煙
  const far = (x: number, y: number, col: string, name: string, r: number) => ({ ...P(x, y), col, name, range: r * F * TS });
  setLandmarks(P(150, 92), [far(150, 92, '#c8a8ff', '觀星塔', 140), far(250, 46, '#ff7a3a', '火山', 90), far(166, 27, '#a8d4f4', '冰封湖', 70), far(268, 242, '#e0e0ff', '月蝕孤島', 70)]);
  installDeco();
  /* ---- 8. 舊世界的東西搬走：城鎮、地名、區域 Boss、狼王巢穴 ---- */
  TOWNS.length = 0;
  SUBS.length = 0; for (const [name, x, y] of PLACES) SUBS.push({ name, x: Math.round(x * F), y: Math.round(y * F), r: Math.round(6 * F) } as any);
  for (const d of Object.values(RBDEF) as any[]) { d.tx = d.ty = -999; d.x = d.y = -99999; }
  Object.assign(ARENA, { x0: -60, y0: -60, x1: -50, y1: -50 });
  const RN: Record<number, [string, number, number]> = { 0: ['起始原野', 172, 176], 1: ['迷霧森林', 240, 165], 2: ['骸骨荒地', 46, 86], 3: ['熔岩高地', 262, 96], 5: ['霜寒雪原', 150, 12], 6: ['劇毒地脈', 210, 200], 8: ['月蝕外域孤島', 268, 236] };
  for (const k in RN) { const R: any = REGIONS[+k]; R.name = RN[k][0]; R.c = [Math.round(RN[k][1] * F), Math.round(RN[k][2] * F)]; }
  /* ---- 9. 從起始營火走得到哪裡；被林子 / 湖水圍住的營火，開一條小徑接到最近走得到的地方（孤島除外：要傳送） ---- */
  const flood = () => { const reach = new Uint8Array(MW * MH), q = [I(CAMPS[0].tx, CAMPS[0].ty + 1)]; reach[q[0]] = 1;
    for (let h = 0; h < q.length; h++) { const i = q[h], x = i % MW, y = (i / MW) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (!inF(xx, yy)) continue; const j = I(xx, yy); if (!reach[j] && WALKABLE(map[j])) { reach[j] = 1; q.push(j); } } }
    return reach; };
  let reach = flood();
  for (const c of CAMPS) { if (c.id === 'isle' || reach[I(c.tx, c.ty + 1)]) continue;
    for (const wet of [false, true]) {                                  // 先試只穿過樹和石頭；不行才允許搭橋過水
      const from = new Int32Array(MW * WH).fill(-1), s0 = I(c.tx, c.ty + 1), q = [s0]; from[s0] = s0; let hit = -1;
      for (let h = 0; h < q.length && hit < 0; h++) { const i = q[h], x = i % MW, y = (i / MW) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 3 || yy < 3 || xx >= MW - 3 || yy >= WH - 3) continue; const j = I(xx, yy), t = map[j];
          if (from[j] >= 0 || t === RWALL || t === LAVA || area[j] === A['深谷'] || area[j] === A['星隕內海'] || area[j] === A['外海'] || (!wet && t === WATER)) continue;
          from[j] = i; if (reach[j]) { hit = j; break; } q.push(j); } }
      if (hit < 0) continue;
      for (let i = from[hit]; i !== s0; i = from[i]) for (const j of [i, i + 1, i + MW]) if (!WALKABLE(map[j])) map[j] = map[j] === WATER ? BRIDGE : GROUND;
      map[s0] = GROUND; reach = flood(); break; } }
  return reach;
}
/* 王都：八角城塞。外牆（四個城門）→ 外環城區（方格街道 + 一棟一棟的房子）→ 內城牆 → 內城高台，正中央是觀星塔 */
function capitalTile(u: number, v: number, o: number) {
  const gate = Math.abs(u - CX) < 2.2 || Math.abs(v - CY) < 1.8;
  if (o >= .93) return gate ? RFLOOR : RWALL;
  if (o >= .5) { const bx = ((u - CX) % 6 + 6) % 6, by = ((v - CY) % 5 + 5) % 5; return !gate && bx >= 1.3 && bx < 5 && by >= 1.3 && by < 4.2 ? RWALL : RFLOOR; }
  if (o >= .44) return gate ? RFLOOR : RWALL;
  return Math.hypot(u - CX, (v - CY) * 1.3) < 1.6 ? PILLAR : RFLOOR;
}

/* ---------- 開始：直接進遊戲 + 碼錶 ---------- */
export async function startBig(startGame: (cont: boolean) => void) {
  const { chartZone, zoneOfReg } = await import('../world/statues');   // 晚一點才載入：gen.ts 會 import 這個檔案，直接 import statues 會繞成一圈
  G.lab = true;                                                         // 不存檔、星狼直接能叫
  startGame(false);
  explored.fill(1); redrawMini();
  for (const k of OPEN_REGIONS) chartZone(zoneOfReg(k));                 // 大地圖：每一區都算點亮了（地名也會寫出來）
  for (const s of SUBS) discovered.add(s.name);
  for (const c of CAMPS) c.lit = true;
  await startSites();                                                      // 地點的寶箱、NPC、巡邏、馬車
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;top:6px;left:50%;transform:translateX(-50%);z-index:50;background:rgba(10,8,18,.85);color:#f1e7d0;font:13px/1.4 "PingFang TC",sans-serif;padding:6px 10px;border:1px solid #3b2e66;border-radius:6px;display:flex;flex-wrap:wrap;justify-content:center;gap:6px 10px;align-items:center;max-width:min(96vw,760px);box-sizing:border-box;text-align:center';   // 會換行：窄的視窗 / 手機上按鈕不會被擠出畫面
  const txt = document.createElement('span'), row = document.createElement('div'), btn = document.createElement('button');
  btn.textContent = '碼錶歸零'; btn.style.cssText = 'font:inherit;background:#3b2e66;color:#fff0a8;border:0;border-radius:4px;padding:3px 10px;cursor:pointer';
  let t0 = performance.now(); btn.onclick = () => { t0 = performance.now(); };
  const nxt = document.createElement('button'); nxt.textContent = '下一個景點 (N)'; nxt.style.cssText = btn.style.cssText.replace('#3b2e66', '#6a4ad0');
  let vi = -1; const jump = () => { if (!VIGS.length) return; vi = (vi + 1) % VIGS.length; const v = VIGS[vi];   // 檢查用：傳送到下一個小景點的南邊一點
    G.me.x = v.x * TS + 8; G.me.y = (v.y + 3) * TS + 8; nxt.textContent = `${v.name}（${vi + 1}/${VIGS.length}）→ 下一個 (N)`; };
  nxt.onclick = jump; window.addEventListener('keydown', e => { if (e.key === 'n' || e.key === 'N') jump(); });
  row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:center'; row.append(...(PLAIN ? [] : [nxt]), btn);   // PLAIN：沒有小景點，不放「下一個景點」
  box.append(txt, row); document.body.append(box);
  const s0 = CAMPS[0];
  setInterval(() => { const tx = Math.floor(G.me.x / TS), ty = Math.floor(G.me.y / TS), s = Math.floor((performance.now() - t0) / 1000);
    const a = inF(tx, ty) ? area[I(tx, ty)] : 0, b = BIOME[a], here = (AREAS[a] || '') + (b ? '·' + SUB_NAMES[b][subAt(tx, ty)] : '');
    const v = VIGS.find(v => Math.abs(v.x - tx) < 9 && Math.abs(v.y - ty) < 7);
    txt.innerHTML = `<b style="color:#c8a8ff">×${BIG}</b> ${MW}×${WH} 格 · 碼錶 <b style="color:#ffe38a;font-size:16px">${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b> · ${here}${v ? ' · <span style="color:#9ad0ff">' + v.name + '</span>' : ''} · 離起始營火 <b>${Math.round(Math.hypot(tx - s0.tx, ty - s0.ty))}</b> 格`; }, 200);
}
