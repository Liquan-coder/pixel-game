// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import * as THREE from 'three';
import { map, MW, BIGT } from '../../world/map';
import { TA, AR } from '../../world/gen';
import { bakeObjectHD } from '../../world/tileArt';
import { type MkMat } from '../props3d';
import { ENT_BIAS, LEAN_Q, OBJ_BIAS, SU, depthBias, px, px3d } from './materials';
import { PITCH, U, stand } from './consts';
import { CR, cam, snapV } from './scene';
import { p3, sc3 } from './draw';

/* ---------- 樹、石頭、大樹：紙片（含主角背後遮擋半透明） ---------- */
type Bill = { tex: THREE.Texture; mat: THREE.MeshLambertMaterial; fadeMat?: THREE.MeshLambertMaterial; w: number; h: number; fx: number; fy: number };   // fx, fy = 圖上「腳底」的位置（美術像素）
export const bills = new Map<string, Bill>();
export function objBill(tx: number, ty: number, key: string): Bill {
  let b = bills.get(key); if (b) return b;
  const t = map[ty * MW + tx];
  const cw = t === BIGT ? 7 * TA : 3 * TA, chh = t === BIGT ? 9 * TA : 4 * TA;
  const ox = (cw - TA) / 2, oy = chh - TA;                               // 這一格的左上角畫在圖上的哪裡
  const c = document.createElement('canvas'); c.width = cw; c.height = chh;
  bakeObjectHD(c.getContext('2d'), tx, ty, ox, oy, true);              // true = 不畫腳下的黑橢圓：影子改由 3D 投出來（往東北落）
  const tex = px(new THREE.CanvasTexture(c));
  const mat = depthBias(new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: .5, premultipliedAlpha: true, shadowSide: THREE.DoubleSide }), OBJ_BIAS, true, true);   // shadowSide：three.js 預設只用背面投影，紙片只有一面會完全沒影子
  b = { tex, mat, w: cw, h: chh, fx: ox + TA / 2, fy: oy + TA }; bills.set(key, b);
  return b;
}
/** 3D 小物件（props3d.ts）的材質：像素取樣、depthBias 跟角色一樣（主角跟石柱的前後關係才對） */
export const propMat: MkMat = (c, cutout) => depthBias(new THREE.MeshLambertMaterial({ map: px3d(new THREE.CanvasTexture(c)), alphaTest: cutout ? .5 : 0, premultipliedAlpha: true,
  side: cutout ? THREE.DoubleSide : THREE.FrontSide, shadowSide: cutout ? THREE.DoubleSide : THREE.FrontSide }), ENT_BIAS);
export function billFadeMat(b: Bill) {
  if (!b.fadeMat) b.fadeMat = depthBias(new THREE.MeshLambertMaterial({ map: b.tex, transparent: true, opacity: .36, alphaTest: .05, depthWrite: false, premultipliedAlpha: true, shadowSide: THREE.DoubleSide }), OBJ_BIAS, true, true);
  return b.fadeMat;
}
export const inst = new Map<string, { m: THREE.InstancedMesh; cap: number; prop?: boolean }>();
export const occPool: THREE.Mesh[] = [];
export const occSet = new Set<number>();
export const quadGeo = new THREE.PlaneGeometry(1, 1);
/* 直立的立牌用：法線不朝南，而是跟面向鏡頭時一樣（CB），太陽照起來的亮度才不會因為切換而變暗 */
export const standGeo = (() => { const g = new THREE.PlaneGeometry(1, 1), n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, Math.sin(PITCH), Math.cos(PITCH));
  return g; })();
export const billGeo = () => stand.mode === 'cam' ? quadGeo : standGeo;
/** 物件立牌的中心、旋轉、大小：腳底 (fx, fy)（世界像素）釘在地上 */
export function billPose(b: Bill, fx: number, fy: number) {
  const s = U / AR, ox = (b.w / 2 - b.fx) * s, oy = (b.fy - b.h / 2) * s;
  snapV(p3.set(fx * U, 0, fy * U).addScaledVector(CR, ox).addScaledVector(SU, oy));
  sc3.set(b.w * s, b.h * s * SU.length(), 1);
  return stand.mode === 'cam' ? cam.quaternion : LEAN_Q;
}
