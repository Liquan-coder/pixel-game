/* 3D 懸崖變岩壁（docs/11-29討論.md 第二章 A + B）
   2.5D 只是畫面，碰撞還是一格一格，所以：
   - 貼地那圈最多偏 2.5 世界像素（縮太多會撞空氣牆、凸太多會擋腳）
   - 上面可以自由變形：牆往上內收、凸角削斜、凹角補一點、頂邊高低不平
   每條格子邊切成 3 段，切點用「全世界的 1/3 格座標」算雜湊（不用亂數），相鄰區塊的邊界一定對得起來。
   只有懸崖附近的格子會走這條路；殘垣（RWALL）、平地照舊用方正的合併四邊形。 */
import * as THREE from 'three';
import { CLIFF, LAVA, MH, MW, RWALL, TS, WATER, map } from '../world/map';
import { AR, TA } from '../world/gen';
import { FACE_H, FACE_W, cliffFaceArt, tileAvgColor } from '../world/tileArt';

export const cliffOpt = { rough: new URLSearchParams(location.search).get('cliff') !== 'flat' };   // ?cliff=flat = 舊的方正懸崖
const PX = 1 / TS;                                                        // 1 世界像素 = 幾個 3D 單位（1 格 = 1）
/* 岩壁圖（tileArt 的 cliffFaceArt）：寬 FACE_W 美術像素 = 幾格，高：1 世界像素 = 3 美術像素 */
export const FACE_TILES = FACE_W / TA, FACE_V = AR / FACE_H;
const faceMats = new Map<number, THREE.MeshLambertMaterial>();
/** 地區 r 的岩壁材質（共用，不要 dispose）。tex = 貼圖設定（three3d 的 px3d） */
export function faceMat(r: number, tex: (t: THREE.CanvasTexture) => THREE.Texture): THREE.MeshLambertMaterial {
  let m = faceMats.get(r); if (m) return m;
  const t = new THREE.CanvasTexture(cliffFaceArt(r)); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  faceMats.set(r, m = new THREE.MeshLambertMaterial({ map: tex(t) }));
  return m;
}

let hf: (i: number) => number = () => 0;                                  // 每格高度（世界像素），由 three3d.ts 傳進來
const ht = (tx: number, tz: number) => tx < 0 || tz < 0 || tx >= MW || tz >= MH ? 0 : hf(tz * MW + tx);
const isC = (tx: number, tz: number) => tx >= 0 && tz >= 0 && tx < MW && tz < MH && map[tz * MW + tx] === CLIFF;
function hsh(x: number, z: number, s: number) {                          // 0~1，同一個座標永遠一樣
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}

/* 一個切點（X, Z 是 1/3 格座標）周圍的格子：角上 4 格、邊上 2 格 */
const aH = [0, 0, 0, 0], aX = [0, 0, 0, 0], aZ = [0, 0, 0, 0]; let aC = false, aW = false;
function around(X: number, Z: number): number {
  let n = 0; aC = false; aW = false;
  const put = (tx: number, tz: number) => { aH[n] = ht(tx, tz); aX[n] = tx + .5; aZ[n] = tz + .5; if (isC(tx, tz)) aC = true; else if (tx >= 0 && tz >= 0 && tx < MW && tz < MH && map[tz * MW + tx] === RWALL) aW = true; n++; };
  if (X % 3 === 0 && Z % 3 === 0) { const tx = X / 3, tz = Z / 3; put(tx - 1, tz - 1); put(tx, tz - 1); put(tx - 1, tz); put(tx, tz); }
  else if (X % 3 === 0) { const tz = Math.floor(Z / 3); put(X / 3 - 1, tz); put(X / 3, tz); }
  else { const tx = Math.floor(X / 3); put(tx, Z / 3 - 1); put(tx, Z / 3); }
  return n;
}
/** 切點是不是在懸崖的邊上（周圍有懸崖、而且高度不一樣） */
function edgy(X: number, Z: number) {
  const n = around(X, Z); if (!aC || aW) return false;               // 碰到殘垣的點不動：人造的要保持方正
  return levels(n) === 2;
}
/** 周圍有幾種高度。3 種以上（懸崖＋地面＋水）的角不動：兩層的推移方向不同，加起來會讓面翻過來 */
function levels(n: number) {
  let a = aH[0], b = a, c = 1;
  for (let k = 1; k < n; k++) { const h = aH[k]; if (h === a || h === b) continue; if (b === a) { b = h; c = 2; } else return 3; }
  return c;
}
/* 「高的那一邊」在哪個方向：周圍格子中心 − 切點，高的加、低的減，正規化。k = 高的有幾格 */
let gX = 0, gZ = 0, gK = 0;
function grad(n: number, px: number, pz: number, test: (h: number) => boolean) {
  gX = 0; gZ = 0; gK = 0;
  for (let k = 0; k < n; k++) { const s = test(aH[k]) ? 1 : -1; if (s > 0) gK++; gX += (aX[k] - px) * s; gZ += (aZ[k] - pz) * s; }
  const l = Math.hypot(gX, gZ); if (l < 1e-6) { gX = gZ = 0; } else { gX /= l; gZ /= l; }
}

/** 切點 (X, Z) 在高度 L（世界像素）那一層的位置 → out = [x, y, z]（3D 單位） */
function pos(X: number, Z: number, L: number, out: number[], o: number) {
  const n = around(X, Z), px = X / 3, pz = Z / 3;
  let x = px, z = pz, y = L;
  let mn = aH[0]; for (let k = 1; k < n; k++) if (aH[k] < mn) mn = aH[k];
  if (aC && !aW && levels(n) === 2) {
    // 1. 貼地那圈：整根柱子一起偏一點點（紅線：≤ 2.5 世界像素）
    grad(n, px, pz, h => h > mn);
    let amt: number;
    if (n === 4) amt = gK === 1 ? 1.5 : gK === 3 ? -1.5 : hsh(X, Z, 1) * 4 - 2;   // 凸角往裡削、凹角往外補、直的邊隨機
    else { amt = hsh(X, Z, 1) * 5 - 2.5; const sl = (hsh(X, Z, 2) - .5) * PX; x += -gZ * sl; z += gX * sl; }   // 邊上的切點也沿著邊滑一點，間距才不會太整齊（最多 0.5）
    x += gX * amt * PX; z += gZ * amt * PX;
    // 2. 比這層低的鄰居 → 牆往上內收、頂邊高低不平
    if (L > mn) {
      let lower = mn; for (let k = 0; k < n; k++) if (aH[k] < L && aH[k] > lower) lower = aH[k];
      const s = Math.min(1, (L - lower) / 12);                          // 矮的台階收少一點，不然會變成斜坡
      grad(n, px, pz, h => h >= L);
      let ins: number, dy: number;
      if (n === 4 && gK === 1) { ins = 4.4; dy = -3 - hsh(X, Z, L + 3) * 2; }            // 凸角：削成斜角、頂也圓下去
      else if (n === 4 && gK === 3) { ins = 1.5; dy = -hsh(X, Z, L + 3) * 1.5; }       // 凹角：補一點
      else { ins = 2 + hsh(X, Z, L + 4) * 2.5; dy = hsh(X, Z, L + 3) * 5 - 3.5; }    // 直的邊
      x += gX * ins * s * PX; z += gZ * ins * s * PX;
      // 往高的那邊最多推多少：凸角 5（斜的），其他 3.5。
      // 邊上的切點離角 5.33±0.5 像素，往裡推得比這個還深，從格子中心看就會「追過」角，三角形翻面變黑洞（roughCheck 會抓）；一格寬的山脊兩邊也不會在中間交叉
      const d = (x - px) * gX + (z - pz) * gZ - (n === 4 && gK === 1 ? 5 : 3.5) * PX;
      if (d > 0) { x -= gX * d; z -= gZ * d; }
      y = Math.max(L + dy * s, lower + 2);
    }
  }
  out[o] = x; out[o + 1] = y * PX; out[o + 2] = z;
}

/** 這一格要不要走「不規則」的路（12 個切點裡有任何一個在懸崖邊上） */
export function roughTile(tx: number, tz: number, hOf: (i: number) => number): boolean {
  if (!cliffOpt.rough) return false;
  hf = hOf;
  let near = false;
  for (let dz = -1; dz <= 1 && !near; dz++) for (let dx = -1; dx <= 1; dx++) if (isC(tx + dx, tz + dz)) { near = true; break; }
  if (!near) return false;
  const X0 = tx * 3, Z0 = tz * 3;
  for (let k = 0; k < 4; k++) if (edgy(X0 + k, Z0) || edgy(X0 + k, Z0 + 3) || edgy(X0, Z0 + k) || edgy(X0 + 3, Z0 + k)) return true;
  return false;
}

/* 一格的外圈 12 個切點，從左下角開始、從上面看是逆時針（跟 three3d 的頂面四邊形同方向，面朝上） */
const RING: [number, number][] = [[0, 3], [1, 3], [2, 3], [3, 3], [3, 2], [3, 1], [3, 0], [2, 0], [1, 0], [0, 0], [0, 1], [0, 2]];
/* 四條邊在 RING 裡從哪裡開始，和那條邊外面的鄰居 */
const EDGES: { at: number; dx: number; dz: number }[] = [{ at: 0, dx: 0, dz: 1 }, { at: 3, dx: 1, dz: 0 }, { at: 6, dx: 0, dz: -1 }, { at: 9, dx: -1, dz: 0 }];

export type Sink = { P: number[]; N: number[]; UV: number[]; I: number[]; WI?: number[] };   // WI = 岩壁的三角形（另一個材質：岩壁圖，見 tileArt 的 cliffFaceArt）
const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0];
const ring = new Array(36).fill(0);
/** 平面著色的三角形：每個三角形自己的頂點和法線 */
function tri(S: Sink, a: number[], ao: number, b: number[], bo: number, c: number[], co: number, ua: number[], ub: number[], uc: number[]) {
  const ux = b[bo] - a[ao], uy = b[bo + 1] - a[ao + 1], uz = b[bo + 2] - a[ao + 2];
  const vx = c[co] - a[ao], vy = c[co + 1] - a[ao + 1], vz = c[co + 2] - a[ao + 2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  const o = S.P.length / 3;
  S.P.push(a[ao], a[ao + 1], a[ao + 2], b[bo], b[bo + 1], b[bo + 2], c[co], c[co + 1], c[co + 2]);
  S.N.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  S.UV.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
  S.I.push(o, o + 1, o + 2);
}

/** 不規則的一格：頂面用 12 個切點圍成扇形，比鄰居高的邊補上內收的岩壁 */
export function roughTileGeo(S: Sink, tx: number, tz: number, gx: number, gy: number, CH: number, hOf: (i: number) => number) {
  hf = hOf;
  const L = ht(tx, tz), X0 = tx * 3, Z0 = tz * 3, ox = gx * CH, oz = gy * CH;
  const uvOf = (x: number, z: number) => [(x - ox) / CH, 1 - (z - oz) / CH];
  for (let k = 0; k < 12; k++) pos(X0 + RING[k][0], Z0 + RING[k][1], L, ring, k * 3);
  // 頂面：從格子中心拉 12 個三角形
  C[0] = tx + .5; C[1] = L * PX; C[2] = tz + .5;
  const uc = uvOf(C[0], C[2]);
  for (let k = 0; k < 12; k++) {
    const k2 = (k + 1) % 12;
    tri(S, C, 0, ring, k * 3, ring, k2 * 3, uc, uvOf(ring[k * 3], ring[k * 3 + 2]), uvOf(ring[k2 * 3], ring[k2 * 3 + 2]));
  }
  // 岩壁：外面的鄰居比較低的邊。貼岩壁圖（docs/11-30討論.md：細節畫在朝南那面），
  // 橫的照世界座標接（4 格一循環，相鄰的牆接得起來）、直的從懸崖頂往下量（上緣是草皮 / 岩唇）
  const W: Sink = S.WI ? { P: S.P, N: S.N, UV: S.UV, I: S.WI } : S;
  for (const e of EDGES) {
    const hn = ht(tx + e.dx, tz + e.dz); if (hn >= L) continue;
    for (let s = 0; s < 3; s++) {
      const ka = e.at + s, kb = (e.at + s + 1) % 12;
      pos(X0 + RING[ka][0], Z0 + RING[ka][1], hn, A, 0);
      pos(X0 + RING[kb][0], Z0 + RING[kb][1], hn, B, 0);
      const ta = ring.slice(ka * 3, ka * 3 + 3), tb = ring.slice(kb * 3, kb * 3 + 3);
      const fu = (p: number[]) => (e.dz ? p[0] : p[2]) / FACE_TILES;
      const vt = (y: number) => 1 - (L - y / PX) * FACE_V;
      tri(W, A, 0, B, 0, tb, 0, [fu(A), vt(A[1])], [fu(B), vt(B[1])], [fu(tb), vt(tb[1])]);
      tri(W, A, 0, tb, 0, ta, 0, [fu(A), vt(A[1])], [fu(tb), vt(tb[1])], [fu(ta), vt(ta[1])]);
    }
  }
}

/* ---------- B. 散落的低多邊形石塊：每個區塊合成一個網格（1 次繪圖），只在上架時算一次 ---------- */
const SHAPES: [number, number, number][] = [[1, .55, 1], [1.1, .8, .8], [.8, 1.25, .8], [1.25, .42, .9], [1, .7, 1.15], [.9, .95, .9], [1.2, .6, .7]];
const PROTOS: Float32Array[] = SHAPES.map(([sx, sy, sz], k) => {          // 每種石頭：二十面體，頂點隨機推一推再壓扁 / 拉高
  const g = k % 2 ? new THREE.IcosahedronGeometry(1, 0) : new THREE.DodecahedronGeometry(1, 0);
  const p = g.attributes.position.array as Float32Array, out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const key = Math.round(p[i] * 97) * 7919 + Math.round(p[i + 1] * 97) * 104729 + Math.round(p[i + 2] * 97);   // 同一個角的頂點推一樣多，面才不會裂
    const j = .72 + hsh(key, k, 9) * .5;
    out[i] = p[i] * j * sx; out[i + 1] = p[i + 1] * j * sy + sy * .25; out[i + 2] = p[i + 2] * j * sz;   // 往上抬一點：埋進地面約 3/4
  }
  g.dispose(); return out;
});
export const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true });

/** 這一區塊的石頭（沒有就回傳 null）。tex = 這一塊的地面畫布，拿懸崖那一格的平均色當石頭的顏色，換地區自動換色（顯示卡烤的塊沒有畫布 → null，改用 CPU 算那一格） */
export function rockGeo(gx: number, gy: number, CH: number, hOf: (i: number) => number, tex: HTMLCanvasElement | OffscreenCanvas | null): THREE.BufferGeometry | null {
  if (!cliffOpt.rough) return null;
  hf = hOf;
  const P: number[] = [], N: number[] = [], Col: number[] = [];
  let col: number[] | null = null;
  const tileCol = (tx: number, tz: number) => {                          // 只讀一格（48×48）的像素，一個區塊讀一次
    if (!tex) return tileAvgColor(tx, tz);
    try {
      const ctx = (tex as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D; const s = tex.width / CH;
      const d = ctx.getImageData((tx - gx * CH) * s, (tz - gy * CH) * s, s, s).data;
      let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return n ? [r / n / 255, g / n / 255, b / n / 255] : null;
    } catch { return null; }
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), nm = new THREE.Vector3();
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  const rock = (x: number, y: number, z: number, r: number, flat: number, seed: number) => {
    if (!col) col = [.5, .48, .44];
    const proto = PROTOS[Math.floor(hsh(seed, 3, 5) * PROTOS.length)];
    e3.set((hsh(seed, 4, 5) - .5) * .5, hsh(seed, 5, 5) * Math.PI * 2, (hsh(seed, 6, 5) - .5) * .5); q.setFromEuler(e3);
    m4.compose(v.set(x, y, z), q, sc.set(r * PX, r * PX * flat, r * PX));
    const tone = .82 + hsh(seed, 7, 5) * .3;
    for (let i = 0; i < proto.length; i += 9) {
      va.fromArray(proto, i).applyMatrix4(m4); vb.fromArray(proto, i + 3).applyMatrix4(m4); vc.fromArray(proto, i + 6).applyMatrix4(m4);
      nm.subVectors(vc, vb).cross(t1.subVectors(vb, va)).normalize();       // 三個點的順序 → 面朝外的法線（複用向量，避免每個三角形 clone）
      if (nm.dot(t2.subVectors(va, v)) < 0) nm.negate();
      const up = nm.y > .55 ? 1.12 : 1;                                   // 朝上的面亮一點（3~4 階明暗靠打光 + 這個）
      P.push(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z);
      for (let k = 0; k < 3; k++) { N.push(nm.x, nm.y, nm.z); Col.push(col[0] * tone * up, col[1] * tone * up, col[2] * tone * up); }
    }
  };
  for (let lz = 0; lz < CH; lz++) for (let lx = 0; lx < CH; lx++) {
    const tx = gx * CH + lx, tz = gy * CH + lz; if (tx >= MW || tz >= MH) continue;
    const i = tz * MW + tx, L = hf(i), seed = tz * MW + tx;
    if (isC(tx, tz)) {
      // 懸崖腳下：半埋在岩壁裡的落石，往外最多凸 2 像素（紅線）
      for (const e of EDGES) {
        const hn = ht(tx + e.dx, tz + e.dz); if (hn >= L - 4 || hsh(seed, e.at, 11) > .42) continue;
        if (!col) col = tileCol(tx, tz);
        const r = 2.5 + hsh(seed, e.at, 12) * 2.2, t = .2 + hsh(seed, e.at, 13) * .6, d = (r - 2) * PX;
        const ex = e.dx ? tx + (e.dx > 0 ? 1 : 0) - e.dx * d : tx + t, ez = e.dz ? tz + (e.dz > 0 ? 1 : 0) - e.dz * d : tz + t;
        rock(ex, hn * PX, ez, r, .8 + hsh(seed, e.at, 14) * .5, seed * 4 + e.at);
      }
      // 懸崖頂上：偶爾一顆大石頭（站不上去的格子才放大的）
      if (hsh(seed, 0, 15) < .14 && L > 4) {
        if (!col) col = tileCol(tx, tz);
        rock(tx + .3 + hsh(seed, 1, 15) * .4, (L - 1) * PX, tz + .3 + hsh(seed, 2, 15) * .4, 3 + hsh(seed, 3, 15) * 2.5, .7 + hsh(seed, 4, 15) * .5, seed * 4 + 7);
      }
    } else if (L === 0 && map[i] !== WATER && map[i] !== LAVA) {
      // 能走的格子：只放貼地的碎石，靠著懸崖那一邊
      for (const e of EDGES) {
        if (!isC(tx + e.dx, tz + e.dz) || hsh(seed, e.at, 21) > .5) continue;
        const cnt = 1 + (hsh(seed, e.at, 22) > .6 ? 1 : 0);
        for (let c = 0; c < cnt; c++) {
          const r = .9 + hsh(seed, e.at * 3 + c, 23) * 1.1, t = .12 + hsh(seed, e.at * 3 + c, 24) * .76, d = (1 + hsh(seed, e.at * 3 + c, 25) * 2.5) * PX;
          const ex = e.dx ? tx + (e.dx > 0 ? 1 - d : d) : tx + t, ez = e.dz ? tz + (e.dz > 0 ? 1 - d : d) : tz + t;
          rock(ex, 0, ez, r, .45, seed * 8 + e.at * 2 + c + 1);
        }
      }
    }
  }
  if (!P.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Col, 3));
  return g;
}

/** 自我檢查（playtest 用）：一塊區域裡的不規則格子，頂面三角形都要朝上、岩壁都要朝外，不然就是切點互相穿過、畫面會出現黑洞 */
export function roughCheck(x0: number, z0: number, x1: number, z1: number, hOf: (i: number) => number) {
  let tiles = 0, tris = 0, bad = 0, far = 0; const where: string[] = [];
  for (let tz = z0; tz < z1; tz++) for (let tx = x0; tx < x1; tx++) {
    if (!roughTile(tx, tz, hOf)) continue; tiles++;
    const S: Sink = { P: [], N: [], UV: [], I: [] }; roughTileGeo(S, tx, tz, 0, 0, 16, hOf);
    for (let k = 0; k < S.N.length; k += 9) {
      tris++;
      const ny = S.N[k + 1], nx = S.N[k], nz = S.N[k + 2];
      if (k / 9 < 12) { if (ny <= 0) { bad++; if (where.length < 5) where.push(`頂(${tx},${tz})`); } }   // 前 12 個是頂面
      else {                                                              // 岩壁：水平方向要朝這格外面（三角形重心 − 格子中心）
        const cx = (S.P[k] + S.P[k + 3] + S.P[k + 6]) / 3 - (tx + .5), cz = (S.P[k + 2] + S.P[k + 5] + S.P[k + 8]) / 3 - (tz + .5);
        if (nx * cx + nz * cz < 0 && ny < .9) { bad++; if (where.length < 5) where.push(`壁(${tx},${tz})`); }
      }
    }
    // 紅線：岩壁貼著「能走的地面」那一圈，離格子邊最多 2.5 像素
    let t = 12; const L = ht(tx, tz);
    for (const e of EDGES) {
      const nb = ht(tx + e.dx, tz + e.dz); if (nb >= L) continue;
      const walk = nb === 0 && !isC(tx + e.dx, tz + e.dz);
      for (let k = 0; k < 3; k++, t += 2) {
        if (!walk) continue;
        for (const v of [0, 1]) {
          const o = t * 9 + v * 3, line = e.dx ? tx + (e.dx > 0 ? 1 : 0) : tz + (e.dz > 0 ? 1 : 0);
          const off = Math.abs((e.dx ? S.P[o] : S.P[o + 2]) - line) * TS;
          if (off > 2.51) { far++; if (where.length < 5) where.push(`腳(${tx},${tz}) ${off.toFixed(1)}px`); }
        }
      }
    }
  }
  return { tiles, tris, bad, far, where };
}
