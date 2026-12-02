// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import * as THREE from 'three';
import { LW, LH, ctx, F } from '../../core/canvas';
import { three, iso } from '../isoState';
import { RectPath, fxOpt } from '../groundAt';
import { U } from './consts';
import { cam, ready } from './scene';
import { spanH, spanW } from './draw';
import { WHITE, cssColor, ctxP, fxBatches, getBatch } from './entCapture';
import { SU } from './materials';

/* ---------- 疊在 3D 上面的 2D 畫布：預警圈、刀光、子彈、數字（不用上傳，直接蓋在上面） ----------
   鏡頭有透視，地面到畫面不是固定的變換：
   · 點（數字、箭、可見判斷）：ovX / ovY 用完整的投影算，哪裡都準
   · 整層 2D（刀光、腳下的東西）：ov = 在主角腳下量出來的「斜轉 + 壓扁」，主角附近準
   · 預警圈：groundAt 在每個圈自己的位置重新量一次，離主角遠也貼得準 */
export const ov = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };                // 世界像素 → 畫面（世界像素為單位）的變換
export const tmp = new THREE.Vector3(), rawT = new THREE.Vector3(), camT = new THREE.Vector3();
export function scr(x: number, y: number) { tmp.set(x * U, 0, y * U).project(cam); return [LW / 2 + tmp.x * spanW / 2, LH / 2 - tmp.y * spanH / 2]; }
export const ovM = new THREE.Matrix4();
/** 看得到的地面範圍（格子），threeCam 每幀更新 */
export const view = { x0: 0, x1: 0, z0: 0, z1: 0 };
export const CORNERS: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
/** 一塊格子範圍（tx, ty 起、w × h 格）有沒有在看得到的地面裡；south = 南邊多看幾格（高的東西腳在畫面外，頂端還看得到） */
export function inView(tx: number, ty: number, w: number, h: number, south: number) {
  return tx + w > view.x0 - 2 && tx < view.x1 + 2 && ty + h > view.z0 - 2 && ty < view.z1 + south;
}
/** 房子在畫面上佔的框 [左, 上, 右, 下]（世界像素）：3D 外框的 8 個角投影到畫面 */
const houseBox = new Map<number, THREE.Box3>(), hbOut = [0, 0, 0, 0], hbP = [0, 0];
export function houseScreenBox(k: number, grp: THREE.Object3D) {
  let b = houseBox.get(k); if (!b) houseBox.set(k, b = new THREE.Box3().setFromObject(grp));
  hbOut[0] = hbOut[1] = 1e9; hbOut[2] = hbOut[3] = -1e9;
  for (let i = 0; i < 8; i++) {
    proj3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z, hbP);
    hbOut[0] = Math.min(hbOut[0], hbP[0]); hbOut[1] = Math.min(hbOut[1], hbP[1]); hbOut[2] = Math.max(hbOut[2], hbP[0]); hbOut[3] = Math.max(hbOut[3], hbP[1]);
  }
  return hbOut;
}
/** 3D 一點（3D 單位）投影到畫面（世界像素為單位） */
function proj3(X: number, Y: number, Z: number, out: number[]) {
  const e = ovM.elements, w = e[3] * X + e[7] * Y + e[11] * Z + e[15];
  out[0] = LW / 2 + (e[0] * X + e[4] * Y + e[8] * Z + e[12]) / w * spanW / 2;
  out[1] = LH / 2 - (e[1] * X + e[5] * Y + e[9] * Z + e[13]) / w * spanH / 2;
  return out;
}
const pOut = [0, 0];
/** 地上一點 (x, y)（世界像素）投影到畫面：完整透視，哪裡都準 */
export const ovX = (x: number, y: number) => proj3(x * U, 0, y * U, pOut)[0], ovY = (x: number, y: number) => proj3(x * U, 0, y * U, pOut)[1];
/** 在 (x, y) 附近畫地上的東西（預警圈）：2D 畫布換成「在這一點量出來的」斜轉 + 壓扁，畫完換回主角腳下的 */
export function groundAt(x: number, y: number, fn: () => void) {
  if (!three.on || iso.on || !ready) return fn();
  const k = 8, x0 = ovX(x, y), y0 = ovY(x, y), a = (ovX(x + k, y) - x0) / k, b = (ovY(x + k, y) - y0) / k, c = (ovX(x, y + k) - x0) / k, d = (ovY(x, y + k) - y0) / k;
  ctx.setTransform(F * a, F * b, F * c, F * d, F * (x0 - a * x - c * y), F * (y0 - b * x - d * y));
  try { fn(); } finally { ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); }
}
/** 身體高度的特效（刀光、槍芒、刀尖星）：跟立牌一樣 1:1 畫在腳底 (x, y) 投影的位置（離主角遠的照那裡的遠近縮放）。
    立牌在主角附近看起來跟 2D 原圖一樣大，所以照 2D 的畫法畫，刀光就會貼著立牌上的刀身 */
export function groundUp(x: number, y: number, fn: () => void) {
  if (!three.on || iso.on || !ready) return fn();
  const ox = ovX(x, y), oy = ovY(x, y), s = (ovX(x + 8, y) - ox) / 8;
  ctx.setTransform(F * s, 0, 0, F * s, F * (ox - s * x), F * (oy - s * y));
  try { fn(); } finally { ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); }
}
/* ---------- 貼地的特效（蓄力圈、魔法陣、地震波、光圈）：真的躺在 3D 地面上 ----------
   以前畫在 2D 疊圖上：永遠蓋在角色上面，而且 2D 自己壓扁一次（0.55）、鏡頭再壓一次（0.81）。
   現在 fn 照 2D 的畫法畫（世界像素；fxOpt.syK 把圈上下拉高、抵掉鏡頭的壓扁，畫面上跟 2D 一樣扁），fillRect / rect + fill / RectPath 全部換成地上的四邊形，
   跟角色同一批、一起比深度 → 北邊那半圈被角色擋住，南邊那半圈蓋在腳上。
   h = 離地多高：特效的 y 已經減掉 h（2D 的畫法），這裡挪回腳底那一點，再沿著立牌的「上」抬 h，畫面上的高度跟角色身上那一點一樣 */
const gPath: number[] = [];
let gH = 0, gInv: DOMMatrix = null, g2d = false, gLay = 0;
function gEmit(r: number[]) {
  const c = typeof ctx.fillStyle === 'string' ? cssColor(ctx.fillStyle) : null; if (!c || !r.length) return;
  const a = c[3] * ctx.globalAlpha; if (a <= .01) return;
  const m = gInv.multiply(ctx.getTransform());                           // 目前的畫布變換 → 世界像素（扣掉 groundAt 的那層）
  const B = getBatch(WHITE, false, true), cr = c[0], cg = c[1], cb = c[2];   // 顏色不先乘透明度：premultipliedAlpha 的 shader 自己會乘（先乘的話半透明會變成 a² 那麼暗）
  const ox = SU.x * U * gH, oy = SU.y * U * gH + gLay++ * .002, oz = gH * U + SU.z * U * gH;   // 後畫的一層（白芯）稍微高一點，同一平面才不會互相閃
  for (let i = 0; i < r.length; i += 4) {
    const x0 = r[i], y0 = r[i + 1], x1 = x0 + r[i + 2], y1 = y0 + r[i + 3];
    B.pos.push((m.a * x0 + m.c * y0 + m.e) * U + ox, oy, (m.b * x0 + m.d * y0 + m.f) * U + oz,
      (m.a * x1 + m.c * y0 + m.e) * U + ox, oy, (m.b * x1 + m.d * y0 + m.f) * U + oz,
      (m.a * x1 + m.c * y1 + m.e) * U + ox, oy, (m.b * x1 + m.d * y1 + m.f) * U + oz,
      (m.a * x0 + m.c * y1 + m.e) * U + ox, oy, (m.b * x0 + m.d * y1 + m.f) * U + oz);
    B.uv.push(0, 1, 1, 1, 1, 0, 0, 0);
    B.col.push(cr, cg, cb, a, cr, cg, cb, a, cr, cg, cb, a, cr, cg, cb, a);
    B.n++;
  }
}
const gShim = {
  fillRect(x: number, y: number, w: number, h: number) { gEmit([x, y, w, h]); },
  beginPath() { gPath.length = 0; },
  rect(x: number, y: number, w: number, h: number) { gPath.push(x, y, w, h); },
  fill(p?: any) {
    if (p instanceof RectPath) gEmit(p.r);
    else if (p === undefined || typeof p === 'string') gEmit(gPath);
    else { g2d = true; (ctxP.fill as any).call(ctx, p); }                 // 真的 Path2D（不該出現）：照常畫在 2D 疊圖
  },
  stroke(...a: any[]) { g2d = true; (ctxP.stroke as any).apply(ctx, a); },
  drawImage(...a: any[]) { g2d = true; (ctxP.drawImage as any).apply(ctx, a); },
};
/** playtest 用：這一幀貼在 3D 地上的特效有幾個四邊形 */
export function fxGroundQuads() { let n = 0; for (const B of fxBatches.values()) n += B.n; return n; }
export function groundFlat(x: number, y: number, fn: () => void, h = 0): boolean {
  if (!three.on || iso.on || !ready) { fn(); return true; }
  return groundAt(x, y + h, () => {                                       // 2D 疊圖的後備（stroke 之類）照舊貼在地上
    gInv = ctx.getTransform().invertSelf(); gH = h; g2d = false; gLay = 0;
    const cAny = ctx as any; Object.assign(cAny, gShim); fxOpt.rec = true;
    fxOpt.syK = (ovX(x + 8, y + h) - ovX(x, y + h)) / Math.max(1e-3, ovY(x, y + h + 8) - ovY(x, y + h));   // 這一點左右 8 像素 ÷ 南北 8 像素在畫面上的長度（約 1 / 0.81）
    try { fn(); } finally { for (const k in gShim) delete cAny[k]; fxOpt.syK = 1; fxOpt.rec = false; }
  }), g2d;
}
