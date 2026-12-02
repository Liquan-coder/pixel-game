// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import { reg, MW, map, RWALL, MH, CLIFF, hgt, WATER, LAVA } from '../../world/map';
import * as THREE from 'three';
import { CH, groundReady } from '../../world/chunks';
import { gpuOK, gpuBake, gpuRelease } from '../gpuGround';
import { roughTile, roughTileGeo, FACE_TILES, FACE_V, faceMat, rockGeo, rockMat, cliffOpt } from '../cliff3d';
import { isTouch } from '../../core/canvas';
import { renderer, scene } from './scene';
import { U } from './consts';
import { basicOf, litOf, px3d } from './materials';

/* ---------- 地形：一塊 16×16 格一個網格（相鄰同高度自動合併成大矩形，平地區塊從 512 三角形降到 2 個） ---------- */
function rwallH(i: number): number {
  if (reg[i] === 7) return 24;                                           // 地城裡維持整齊高牆
  const tx = i % MW, ty = (i / MW) | 0;
  const n = ty > 0 && map[i - MW] === RWALL ? 1 : 0, s = ty + 1 < MH && map[i + MW] === RWALL ? 1 : 0;
  const w = tx > 0 && map[i - 1] === RWALL ? 1 : 0, e = tx + 1 < MW && map[i + 1] === RWALL ? 1 : 0;
  const cnt = n + s + w + e, corner = (n || s) && (w || e);
  const h = (((tx * 73856093) ^ (ty * 19349663)) >>> 0) % 100 / 100;
  if (cnt <= 1) return 10 + Math.round(h * 7);                           // 斷口端點：自然坍塌成低矮殘垣
  if (corner) return 22 + Math.round(h * 7);                             // 轉角：殘存較高的石柱轉角
  return 16 + Math.round(h * 8);                                         // 牆身：高低錯落風化感
}
export const hOf = (i: number) => { const t = map[i]; return t === RWALL ? rwallH(i) : t === CLIFF ? 10 + Math.min(6, hgt[i]) * 5 : t === WATER || t === LAVA ? -3 : 0; };   // 世界像素
export const terr = new Map<number, THREE.Mesh>();
const terrH = new Float32Array(CH * CH), terrUsed = new Uint8Array(CH * CH);
export function terrainChunk(gx: number, gy: number) {
  const key = gy * 1000 + gx; let m = terr.get(key); if (m) return m;
  const tex = groundReady(gx, gy);
  const gpu = !tex && gpuOK(gx, gy) ? gpuBake(renderer, gx, gy, Math.min(4, renderer.capabilities.getMaxAnisotropy())) : null;   // 一般地面：顯示卡當場烤（render/gpuGround.ts）
  if (!tex && !gpu) return null;                                         // 地面還沒烤好：先不畫（groundBake 會一點一點烤）
  const P: number[] = [], N: number[] = [], UV: number[] = [], I: number[] = [], WI: number[] = [];   // WI = 懸崖的岩壁（貼岩壁圖）
  const regN = new Map<number, number>();                                // 這塊裡的懸崖大多是哪個地區（岩壁圖的顏色）
  const quad = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, nx: number, ny: number, nz: number, u0: number, v0: number, u1: number, v1: number) => {
    const o = P.length / 3;
    P.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    N.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    UV.push(u0, v1, u1, v1, u1, v0, u0, v0);
    I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const lxMax = Math.min(CH, MW - gx * CH), lyMax = Math.min(CH, MH - gy * CH);
  terrUsed.fill(0);
  let hasRaised = false;
  // 0. 懸崖附近的格子改成不規則的岩壁（cliff3d.ts），先佔掉，下面的方正合併就會跳過它們
  const S = { P, N, UV, I, WI };
  for (let ly = 0; ly < lyMax; ly++) for (let lx = 0; lx < lxMax; lx++) {
    const tx = gx * CH + lx, ty = gy * CH + ly;
    if (roughTile(tx, ty, hOf)) {
      terrUsed[ly * CH + lx] = 2; roughTileGeo(S, tx, ty, gx, gy, CH, hOf);
      const i = ty * MW + tx; if (map[i] === CLIFF) regN.set(reg[i], (regN.get(reg[i]) || 0) + 1);
    }
  }
  for (let ly = 0; ly < lyMax; ly++) {
    const row = (gy * CH + ly) * MW + gx * CH, dst = ly * CH;
    for (let lx = 0; lx < lxMax; lx++) {
      const h = hOf(row + lx) * U;
      terrH[dst + lx] = h;
      if (h > 0) hasRaised = true;
    }
  }
  // 1. 頂面貪婪合併：平地整塊只要 1 個四邊形（2 三角形），大幅減少頂點與陰影幾何負擔
  for (let ly = 0; ly < lyMax; ly++) for (let lx = 0; lx < lxMax; lx++) {
    const idx0 = ly * CH + lx;
    if (terrUsed[idx0]) continue;
    const h = terrH[idx0];
    let w = 1;
    while (lx + w < lxMax && !terrUsed[idx0 + w] && terrH[idx0 + w] === h) w++;
    let hh = 1;
    outer: while (ly + hh < lyMax) {
      const r0 = (ly + hh) * CH + lx;
      for (let k = 0; k < w; k++) if (terrUsed[r0 + k] || terrH[r0 + k] !== h) break outer;
      hh++;
    }
    for (let dy = 0; dy < hh; dy++) for (let dx = 0; dx < w; dx++) terrUsed[(ly + dy) * CH + lx + dx] = 1;
    const x0 = gx * CH + lx, x1 = x0 + w, z0 = gy * CH + ly, z1 = z0 + hh;
    quad(x0, h, z1, x1, h, z1, x1, h, z0, x0, h, z0, 0, 1, 0, lx / CH, 1 - ly / CH, (lx + w) / CH, 1 - (ly + hh) / CH);
  }
  // 2. 高度落差補側面牆
  for (let ly = 0; ly < lyMax; ly++) {
    const ty = gy * CH + ly;
    for (let lx = 0; lx < lxMax; lx++) {
      if (terrUsed[ly * CH + lx] === 2) continue;                       // 不規則的格子自己有岩壁
      const tx = gx * CH + lx, i = ty * MW + tx, h = terrH[ly * CH + lx];
      const x0 = tx, x1 = tx + 1, z0 = ty, z1 = ty + 1;
      const u0 = lx / CH, u1 = (lx + 1) / CH, v0 = 1 - ly / CH, v1 = 1 - (ly + 1) / CH;
      const isCliff = map[i] === CLIFF;
      if (isCliff) regN.set(reg[i], (regN.get(reg[i]) || 0) + 1);
      const side = (nx: number, nz: number, nb: number, ax: number, az: number, bx: number, bz: number) => {
        const hn = (nb < 0 || nb >= MW * MH ? 0 : hOf(nb)) * U; if (hn >= h) return;
        if (!isCliff) { quad(ax, hn, az, bx, hn, bz, bx, h, bz, ax, h, az, nx, 0, nz, u0, v0, u1, v1); return; }   // 殘垣：照舊把磚牆的圖拉長
        // 懸崖：岩壁圖。橫的照世界座標接，直的從懸崖頂往下量（跟不規則岩壁 cliff3d.ts 一樣）
        const o = P.length / 3, fa = (nz ? ax : az) / FACE_TILES, fb = (nz ? bx : bz) / FACE_TILES, vb = 1 - (h - hn) / U * FACE_V;
        P.push(ax, hn, az, bx, hn, bz, bx, h, bz, ax, h, az);
        N.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
        UV.push(fa, vb, fb, vb, fb, 1, fa, 1);
        WI.push(o, o + 1, o + 2, o, o + 2, o + 3);
      };
      side(0, 1, ty + 1 < MH ? i + MW : -1, x0, z1, x1, z1);
      side(1, 0, tx + 1 < MW ? i + 1 : -1, x1, z1, x1, z0);
      side(0, -1, ty > 0 ? i - MW : -1, x1, z0, x0, z0);
      side(-1, 0, tx > 0 ? i - 1 : -1, x0, z0, x0, z1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I.concat(WI));
  const topMat = new THREE.MeshLambertMaterial({ map: gpu ? gpu.texture : px3d(new THREE.CanvasTexture(tex)) });
  let mat: THREE.Material | THREE.Material[] = topMat;
  if (WI.length) {                                                       // 兩個材質：頂面 / 地面一個，岩壁一個
    let rBest = 0, nBest = -1; for (const [r, n] of regN) if (n > nBest) { nBest = n; rBest = r; }
    if (nBest < 0) rBest = reg[Math.min(MH - 1, gy * CH + (CH >> 1)) * MW + Math.min(MW - 1, gx * CH + (CH >> 1))];
    g.addGroup(0, I.length, 0); g.addGroup(I.length, WI.length, 1);
    mat = [topMat, faceMat(rBest, px3d)];
  }
  m = new THREE.Mesh(g, mat);
  m.castShadow = false; m.receiveShadow = true; m.userData.raised = hasRaised; scene.add(m); terr.set(key, m);
  if (gpu) m.userData.rt = gpu;                                          // 丟掉這塊地形時整個 render target 一起丟
  const rg = hasRaised ? rockGeo(gx, gy, CH, hOf, tex) : null;           // 懸崖腳下和頂上的石頭（跟著這塊地形一起顯示 / 丟掉）
  if (rg) { const rm = new THREE.Mesh(rg, rockMat); rm.receiveShadow = true; m.add(rm); }   // 要不要投影由 drawThree 決定（只有腳邊 3×3 塊），改了才重畫陰影
  return m;
}
/* 3D 地形最多留幾塊（每塊一張 768×768 貼圖＋mipmap ≈ 3MB 顯示卡記憶體，貼圖還抓著原本的畫布）：手機畫面只要 4~9 塊 */
export const tMax = () => isTouch ? 16 : 40, tKeep = () => isTouch ? 12 : 24;   // 用函式：載入順序上 isTouch 可能還沒準備好
export function dropTerr(k: number, m: THREE.Mesh) {
  const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshLambertMaterial;   // [1] 是共用的岩壁材質，不丟
  m.geometry.dispose();
  if (m.userData.rt) gpuRelease(renderer, m.userData.rt, tMax()); else mat.map?.dispose();   // 顯示卡烤的 RT 歸還池子複用，不能把裡面的貼圖 dispose 掉
  mat.dispose(); litOf.get(mat)?.dispose(); basicOf.get(mat)?.dispose(); scene.remove(m); terr.delete(k);
  for (const c of m.children) (c as THREE.Mesh).geometry?.dispose();    // 石頭（材質是共用的，不丟）
}
/** ?lab 切換「懸崖：方正 / 不規則」：所有 3D 地形丟掉重建 */
export function setRoughCliffs(on: boolean) {
  cliffOpt.rough = on;
  for (const [k, m] of [...terr]) dropTerr(k, m);
}
