/* 新制飾品（星戒 / 星墜 / 星印 / 星燈）的 26 張像素圖：照《飾品設計與視覺總覽》的雕塑器定義搬過來（24 × 28，朝右、1px 近黑外框）
   每張圖第一次用到才畫（data/stars.ts 的 starIcon），畫好就快取成圖示網址 */
import { sculpt, SH } from './monsters';

/* 總覽用的 a.star（十字小星芒）遊戲的雕塑器沒有，這裡補上 */
type Api = any;
const sc = (w: number, h: number, parts: any[], post?: (a: Api) => void) => sculpt(w, h, parts, post && ((a: Api) => {
  a.star = (cx: number, cy: number, r: number, c: string, hi = '#ffffff') => { a.line(cx - r, cy, cx + r, cy, c); a.line(cx, cy - r, cx, cy + r, c); a.set(cx, cy, hi); };
  post(a); }));

const PAL: Record<string, string[]> = {
  silver: ['#363e54', '#636f90', '#9eaac8', '#dce5f7', '#ffffff'],
  gold:   ['#6e4314', '#b67d24', '#f0bf4d', '#fff0a6'],
  starB:  ['#13265a', '#2658ba', '#5aaeff', '#bfe6ff', '#ffffff'],
  tealM:  ['#1b353c', '#35606b', '#5e96a0', '#96cbd0'],
  jade:   ['#0d4240', '#1d8a80', '#4ce0cf', '#c4fff7'],
  bone:   ['#584c40', '#8d7f6d', '#c5b8a4', '#ebe2d2', '#fffbf0'],
  copper: ['#4d1e12', '#8f3a1e', '#d66b32', '#ffad66'],
  magma:  ['#6a1010', '#c4261c', '#ff642e', '#ffe074'],
  iron:   ['#1e1a28', '#3a324a', '#5f5476', '#8b7fa4'],
  blight: ['#2e0c48', '#68249e', '#b658f5', '#eab8ff'],
  toxic:  ['#143c22', '#2d8242', '#6ee06c', '#d8ffc8'],
  glass:  ['#244052', '#4c7a94', '#8cc2dc', '#daf5ff'],
  prism:  ['#3c2c82', '#6a5cff', '#66e3ff', '#ffe994', '#ffffff'],
};

/* ================= 26 款飾品像素圖定義 ================= */
export const TRINKET_ART: Record<string, () => HTMLCanvasElement> = {};
const SPRITES = TRINKET_ART;

/* ---- 1. 【星詠】套裝（銀白金屬＋深靛星藍＋四角星芒） ---- */
SPRITES.star_ring = () => sc(24, 28, [
  { sh: SH.ell(12, 17, 8.5, 7, (x, y) => ((x - 12) / 5.2) ** 2 + ((y - 17.5) / 3.8) ** 2 > 1), ramp: PAL.silver, grp: 1 },
  { sh: SH.poly([[12, 4], [16.5, 9.5], [12, 14.5], [7.5, 9.5]]), ramp: PAL.starB, grp: 2 },
], a => {
  a.star(12, 9, 2, '#bfe6ff', '#ffffff');
  a.set(7, 15, '#dce5f7'); a.set(17, 15, '#dce5f7');
});

SPRITES.star_pendant = () => sc(24, 28, [
  { sh: SH.ell(12, 17.5, 8.5, 8.5), ramp: PAL.silver, grp: 1 },
  { sh: SH.ell(12, 17.5, 5.8, 5.8), ramp: PAL.starB, grp: 2 },
], a => {
  a.line(4, 2, 10, 9, '#9eaac8'); a.line(20, 2, 14, 9, '#9eaac8');
  a.line(5, 2, 10, 8, '#dce5f7'); a.line(19, 2, 14, 8, '#dce5f7');
  a.star(12, 17, 3, '#bfe6ff', '#ffffff');
  a.set(12, 11, '#f0bf4d'); a.set(12, 24, '#f0bf4d'); a.set(5, 17, '#f0bf4d'); a.set(19, 17, '#f0bf4d');
});

SPRITES.star_crest = () => sc(24, 28, [
  { sh: SH.poly([[12, 2], [21, 14], [12, 26], [3, 14]]), ramp: PAL.silver, grp: 1 },
  { sh: SH.poly([[12, 6], [17.5, 14], [12, 22], [6.5, 14]]), ramp: PAL.starB, grp: 2 },
], a => {
  a.star(12, 14, 4, '#bfe6ff', '#ffffff');
  a.set(12, 4, '#f0bf4d'); a.set(12, 24, '#f0bf4d');
  a.set(5, 14, '#f0bf4d'); a.set(19, 14, '#f0bf4d');
});

SPRITES.star_relic = () => sc(24, 28, [
  { sh: SH.ell(12, 15, 9, 9, (x, y) => Math.abs(Math.hypot(x - 12, y - 15) - 7.8) < 1.5), ramp: PAL.gold, grp: 1 },
  { sh: SH.ell(12, 15, 8.2, 4.2, (x, y) => Math.abs(((x - 12) / 7.2) ** 2 + ((y - 15) / 3.2) ** 2 - 1) < 0.45), ramp: PAL.silver, grp: 2 },
  { sh: SH.ell(12, 15, 3.6, 3.6), ramp: PAL.starB, grp: 3 },
], a => {
  a.line(12, 2, 12, 6, '#f0bf4d'); a.set(12, 2, '#fff0a6');
  a.line(9, 25, 15, 25, '#b67d24'); a.line(12, 23, 12, 25, '#f0bf4d');
  a.star(12, 15, 2, '#bfe6ff', '#ffffff');
  a.set(5, 9, '#ffffff'); a.set(19, 20, '#bfe6ff');
});

/* ---- 2. 【疾影】套裝（黑銀青銅＋海青翠綠＋月牙羽翼切角） ---- */
SPRITES.shadow_ring = () => sc(24, 28, [
  { sh: SH.ell(12, 17, 8.5, 6.8, (x, y) => ((x - 12) / 5.3) ** 2 + ((y - 17.5) / 3.8) ** 2 > 1 && !(y < 12 && Math.abs(x - 12) < 3)), ramp: PAL.tealM, grp: 1 },
  { sh: SH.poly([[5, 11], [10, 6], [10, 11]]), ramp: PAL.tealM, grp: 1 },
  { sh: SH.poly([[19, 11], [14, 6], [14, 11]]), ramp: PAL.tealM, grp: 1 },
  { sh: SH.ell(12, 9.5, 4.2, 4.2, (x, y) => Math.hypot(x - 14.2, y - 8.2) > 3.2), ramp: PAL.jade, grp: 2 },
], a => {
  a.set(10, 9, '#ffffff'); a.set(10, 10, '#c4fff7');
});

SPRITES.shadow_pendant = () => sc(24, 28, [
  { sh: SH.ell(12.5, 17, 8.2, 8.2, (x, y) => Math.hypot(x - 16.2, y - 14.2) > 6.3), ramp: PAL.jade, grp: 1 },
  { sh: SH.ell(12, 9.5, 2.6, 2.2), ramp: PAL.tealM, grp: 2 },
], a => {
  a.line(4, 2, 11, 8, '#5e96a0'); a.line(20, 2, 13, 8, '#5e96a0');
  a.set(8, 16, '#ffffff'); a.set(9, 19, '#c4fff7'); a.set(11, 22, '#c4fff7');
  a.set(16, 15, '#c4fff7');
});

SPRITES.shadow_crest = () => sc(24, 28, [
  { sh: SH.poly([[2, 7], [11, 13], [9, 23], [3, 16]]), ramp: PAL.tealM, grp: 1 },
  { sh: SH.poly([[22, 7], [13, 13], [15, 23], [21, 16]]), ramp: PAL.tealM, grp: 2 },
  { sh: SH.poly([[12, 5], [16, 15], [12, 24], [8, 15]]), ramp: PAL.jade, grp: 3 },
], a => {
  a.line(4, 10, 8, 14, '#96cbd0'); a.line(20, 10, 16, 14, '#96cbd0');
  a.line(12, 8, 12, 20, '#c4fff7'); a.set(12, 12, '#ffffff');
});

SPRITES.shadow_relic = () => sc(24, 28, [
  { sh: SH.box(12, 5, 3, 2.5, 3), ramp: PAL.copper, grp: 1 },
  { sh: SH.box(12, 9, 3.6, 2.5, 3), ramp: PAL.tealM, grp: 2 },
  { sh: SH.ell(12, 18.5, 7.6, 7.5), ramp: PAL.glass, grp: 3 },
  { sh: SH.ell(12, 20, 5.5, 4.8), ramp: PAL.jade, grp: 4 },
], a => {
  a.line(8, 19, 15, 17, '#c4fff7');
  a.set(8, 14, '#ffffff'); a.set(9, 13, '#ffffff');
  a.set(14, 15, '#c4fff7'); a.set(11, 21, '#ffffff');
});

/* ---- 3. 【巨骸】套裝（象牙白骨＋暗紅熔銅＋尖齒裂紋） ---- */
SPRITES.bone_ring = () => sc(24, 28, [
  { sh: SH.ell(12, 16.5, 9.2, 7.8, (x, y) => ((x - 12) / 4.4) ** 2 + ((y - 17) / 3.5) ** 2 > 1), ramp: PAL.bone, tex: .18, grp: 1 },
  { sh: SH.box(12, 9.5, 5.5, 3.4, 2.4), ramp: PAL.copper, grp: 2 },
  { sh: SH.ell(12, 9.5, 2.5, 2.2), ramp: PAL.magma, grp: 3 },
], a => {
  a.line(5, 16, 7, 17, '#584c40'); a.line(17, 16, 19, 17, '#584c40');
  a.set(12, 9, '#ffe074');
});

SPRITES.bone_pendant = () => sc(24, 28, [
  { sh: SH.box(12, 10, 5.4, 3.2, 2.5), ramp: PAL.copper, grp: 1 },
  { sh: SH.poly([[7.5, 11], [16.5, 11], [15, 21], [10.5, 26], [8, 19]]), ramp: PAL.bone, tex: .16, grp: 2 },
], a => {
  a.line(4, 2, 9, 8, '#8f3a1e'); a.line(20, 2, 15, 8, '#8f3a1e');
  a.line(10, 14, 13, 18, '#ff642e'); a.set(12, 16, '#ffe074');
  a.set(9, 10, '#ffad66'); a.set(15, 10, '#ffad66');
});

SPRITES.bone_crest = () => sc(24, 28, [
  { sh: SH.poly([[4, 4], [8, 10], [5, 12]]), ramp: PAL.copper, grp: 1 },
  { sh: SH.poly([[20, 4], [16, 10], [19, 12]]), ramp: PAL.copper, grp: 2 },
  { sh: SH.ell(12, 14, 7.6, 7.2), ramp: PAL.bone, tex: .18, grp: 3 },
  { sh: SH.box(12, 22, 4.8, 3.5, 2.6), ramp: PAL.bone, grp: 3 },
], a => {
  a.rect(8, 13, 3, 2, '#c4261c'); a.set(9, 13, '#ffe074');
  a.rect(13, 13, 3, 2, '#c4261c'); a.set(14, 13, '#ffe074');
  a.line(12, 8, 11, 12, '#584c40');
  a.line(9, 21, 9, 24, '#584c40'); a.line(12, 21, 12, 24, '#584c40'); a.line(15, 21, 15, 24, '#584c40');
});

SPRITES.bone_relic = () => sc(24, 28, [
  { sh: SH.poly([[12, 4], [20, 10], [19, 20], [12, 26], [5, 20], [4, 10]]), ramp: PAL.copper, tex: .28, grp: 1 },
  { sh: SH.ell(12, 15, 5.6, 6.2), ramp: PAL.bone, tex: .22, grp: 2 },
], a => {
  a.line(12, 9, 10, 15, '#ff642e'); a.line(10, 15, 14, 19, '#ff642e'); a.line(12, 15, 16, 13, '#c4261c');
  a.set(11, 14, '#ffe074'); a.set(12, 15, '#ffffff');
  a.set(13, 18, '#ffe074');
});

/* ---- 4. 【蝕星】套裝（黯黑鑄鐵＋螢光毒紫＋棘刺液滴） ---- */
SPRITES.blight_ring = () => sc(24, 28, [
  { sh: SH.ell(12, 17, 8.6, 7.2, (x, y) => ((x - 12) / 5) ** 2 + ((y - 17.5) / 3.8) ** 2 > 1), ramp: PAL.iron, grp: 1 },
  { sh: SH.spiky(12, 10, 5.2, 5.2, 6, 0.32, 0.3), ramp: PAL.iron, grp: 1 },
  { sh: SH.ell(12, 10, 3.3, 3.3), ramp: PAL.blight, grp: 2 },
], a => {
  a.set(11, 9, '#ffffff'); a.set(13, 11, '#6ee06c');
  a.set(4, 16, '#8b7fa4'); a.set(20, 16, '#8b7fa4');
});

SPRITES.blight_pendant = () => sc(24, 28, [
  { sh: SH.poly([[12, 7], [19, 14], [12, 26], [5, 14]]), ramp: PAL.iron, grp: 1 },
  { sh: SH.poly([[12, 9.5], [16.5, 14.5], [12, 23], [7.5, 14.5]]), ramp: PAL.blight, grp: 2 },
], a => {
  a.line(4, 2, 11, 8, '#5f5476'); a.line(20, 2, 13, 8, '#5f5476');
  a.set(10, 14, '#ffffff'); a.set(11, 16, '#eab8ff');
  a.set(12, 26, '#6ee06c'); a.set(12, 27, '#2d8242');
});

SPRITES.blight_crest = () => sc(24, 28, [
  { sh: SH.spiky(12, 14, 9.2, 9.6, 8, 0.24, 0.2), ramp: PAL.iron, grp: 1 },
  { sh: SH.ell(12, 14, 6.2, 4.2), ramp: PAL.blight, grp: 2 },
], a => {
  a.line(12, 11, 12, 17, '#140820');
  a.set(11, 13, '#ffffff'); a.set(14, 14, '#6ee06c');
  a.set(8, 22, '#b658f5'); a.set(16, 23, '#6ee06c');
});

SPRITES.blight_relic = () => sc(24, 28, [
  { sh: SH.box(12, 8, 3.2, 2.5, 3), ramp: PAL.iron, grp: 1 },
  { sh: SH.ell(12, 18, 7.5, 7.6), ramp: PAL.iron, tex: .18, grp: 2 },
  { sh: SH.ell(12, 18.5, 4.8, 5), ramp: PAL.blight, grp: 3 },
], a => {
  a.line(8, 14, 16, 22, '#3a324a'); a.line(16, 14, 8, 22, '#3a324a');
  a.set(11, 17, '#ffffff'); a.set(13, 19, '#6ee06c');
  a.set(10, 4, '#b658f5'); a.set(13, 2, '#eab8ff'); a.set(14, 5, '#6ee06c');
});

/* ---- 5. 探索地牢「獨特飾品」（6 款專屬造型） ---- */
SPRITES.uq_shadowbell = () => sc(24, 28, [
  { sh: SH.ell(12, 6, 4.5, 3.5, (x, y) => Math.hypot(x - 13.5, y - 5) > 2.6), ramp: PAL.jade, grp: 1 },
  { sh: SH.poly([[7, 10], [17, 10], [20, 22], [4, 22]]), ramp: PAL.silver, grp: 2 },
  { sh: SH.ell(12, 23, 2.6, 2.4), ramp: PAL.gold, grp: 3 },
], a => {
  a.line(5, 21, 19, 21, '#4ce0cf');
  a.set(9, 14, '#ffffff'); a.set(9, 15, '#dce5f7');
});

SPRITES.uq_barrowlamp = () => sc(24, 28, [
  { sh: SH.ell(12, 5, 4, 3, (x, y) => Math.hypot(x - 12, y - 5) > 2.2), ramp: PAL.iron, grp: 1 },
  { sh: SH.box(12, 9, 6.2, 2, 3), ramp: PAL.iron, grp: 1 },
  { sh: SH.box(12, 17, 5.4, 6.4, 3), ramp: PAL.magma, grp: 2 },
  { sh: SH.box(12, 24.5, 6.4, 2, 3), ramp: PAL.iron, grp: 3 },
], a => {
  a.line(8, 11, 8, 23, '#3a324a'); a.line(16, 11, 16, 23, '#3a324a');
  a.rect(11, 15, 2, 4, '#ffe074'); a.set(12, 16, '#ffffff');
});

SPRITES.uq_giantheart = () => sc(24, 28, [
  { sh: SH.ell(8.5, 11, 5.5, 5.5), ramp: PAL.iron, tex: .25, grp: 1 },
  { sh: SH.ell(15.5, 11, 5.5, 5.5), ramp: PAL.iron, tex: .25, grp: 1 },
  { sh: SH.poly([[3.5, 12], [20.5, 12], [12, 26]]), ramp: PAL.iron, tex: .25, grp: 1 },
], a => {
  a.line(9, 10, 12, 16, '#ff642e'); a.line(15, 11, 12, 16, '#ff642e'); a.line(12, 16, 12, 22, '#c4261c');
  a.set(12, 15, '#ffe074'); a.set(12, 16, '#ffffff');
});

SPRITES.uq_plaguevial = () => sc(24, 28, [
  { sh: SH.box(12, 5, 3, 2.6, 3), ramp: PAL.magma, grp: 1 },
  { sh: SH.box(12, 9, 3.2, 2.2, 3), ramp: PAL.glass, grp: 2 },
  { sh: SH.ell(12, 18.5, 7.8, 7.6), ramp: PAL.glass, grp: 2 },
  { sh: SH.ell(12, 20.5, 5.8, 4.6), ramp: PAL.toxic, grp: 3 },
], a => {
  a.set(10, 19, '#b658f5'); a.set(14, 20, '#eab8ff'); a.set(12, 17, '#d8ffc8');
  a.set(8, 14, '#ffffff'); a.set(8, 15, '#daf5ff');
});

SPRITES.uq_lastcrown = () => sc(24, 28, [
  { sh: SH.poly([[4, 11], [7, 17], [12, 9], [17, 17], [20, 11], [19, 23], [5, 23]]), ramp: PAL.gold, grp: 1 },
  { sh: SH.ell(12, 18, 2.8, 2.8), ramp: PAL.starB, grp: 2 },
], a => {
  a.line(4, 2, 9, 11, '#b67d24'); a.line(20, 2, 15, 11, '#b67d24');
  a.set(12, 18, '#ffffff'); a.set(7, 20, '#fff0a6'); a.set(17, 20, '#fff0a6');
});

SPRITES.uq_queenheart = () => sc(24, 28, [
  { sh: SH.poly([[12, 5], [19, 17], [12, 25], [5, 17]]), ramp: PAL.jade, grp: 1 },
  { sh: SH.ell(12, 18, 6.2, 6.2), ramp: PAL.jade, grp: 1 },
], a => {
  a.line(4, 2, 11, 6, '#9eaac8'); a.line(20, 2, 13, 6, '#9eaac8');
  a.set(9, 15, '#ffffff'); a.set(9, 16, '#ffffff'); a.set(10, 14, '#c4fff7');
  a.star(13, 19, 2, '#c4fff7', '#ffffff');
});

/* ---- 6. 1% 虹光追夢神物（4 款終極大獎） ---- */
SPRITES.rb_starcore = () => sc(24, 28, [
  { sh: SH.spiky(12, 14, 9.5, 11, 4, 0.42, 0), ramp: PAL.prism, grp: 1 },
  { sh: SH.poly([[12, 6], [18, 14], [12, 22], [6, 14]]), ramp: PAL.starB, grp: 2 },
], a => {
  a.star(12, 14, 5, '#ffe994', '#ffffff');
  a.set(4, 5, '#66e3ff'); a.set(20, 6, '#eab8ff');
  a.set(5, 23, '#ffe994'); a.set(19, 22, '#66e3ff');
});

SPRITES.rb_twinwolf = () => sc(24, 28, [
  { sh: SH.ell(12, 15, 9.2, 9.2), ramp: PAL.silver, grp: 1 },
  { sh: SH.poly([[5, 7], [9, 11], [6, 14]]), ramp: PAL.silver, grp: 2 },
  { sh: SH.poly([[19, 7], [15, 11], [18, 14]]), ramp: PAL.gold, grp: 3 },
  { sh: SH.poly([[12, 9], [18, 15], [12, 23], [12, 9]]), ramp: PAL.gold, grp: 3 },
], a => {
  a.set(8, 14, '#66e3ff'); a.set(9, 14, '#ffffff');
  a.set(16, 14, '#ffad66'); a.set(15, 14, '#fff0a6');
  a.line(12, 7, 12, 23, '#3c2c82');
  a.star(12, 4, 2, '#eab8ff', '#ffffff');
});

SPRITES.rb_infinitering = () => sc(24, 28, [
  { sh: SH.ell(8.2, 15, 6.2, 6.2, (x, y) => Math.hypot(x - 8.2, y - 15) > 3.1), ramp: PAL.gold, grp: 1 },
  { sh: SH.ell(15.8, 15, 6.2, 6.2, (x, y) => Math.hypot(x - 15.8, y - 15) > 3.1), ramp: PAL.prism, grp: 2 },
], a => {
  a.star(12, 15, 3, '#ffe994', '#ffffff');
  a.set(6, 11, '#fff0a6'); a.set(18, 11, '#ffffff');
  a.set(12, 6, '#66e3ff'); a.set(12, 24, '#eab8ff');
});

SPRITES.rb_echochime = () => sc(24, 28, [
  { sh: SH.box(12, 6, 7.5, 1.8, 3), ramp: PAL.gold, grp: 1 },
  { sh: SH.poly([[7, 10], [9, 10], [8, 22]]), ramp: PAL.starB, grp: 2 },
  { sh: SH.poly([[15, 10], [17, 10], [16, 22]]), ramp: PAL.blight, grp: 3 },
  { sh: SH.poly([[12, 9], [15, 16], [12, 25], [9, 16]]), ramp: PAL.prism, grp: 4 },
], a => {
  a.line(12, 2, 12, 5, '#fff0a6');
  a.star(12, 16, 2, '#ffe994', '#ffffff');
  a.set(8, 24, '#66e3ff'); a.set(16, 24, '#eab8ff');
});

