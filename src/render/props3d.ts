/* ================= 3D 小物件：石柱、石頭、箱子、墓碑（docs/11-30討論.md 第五章） =================
   以前這些是「一張圖立起來」的紙片：圖裡同時畫了正面、頂面、腳下的地，立起來之後頂面也站著、整張像紙往旁邊倒。
   現在做成真的 3D（跟房子、懸崖一樣），貼圖直接從原本的 2D 圖切出來，不另外畫：
   · 石柱：底座 + 柱身 + 柱頭三塊方塊。側面 = 原圖的正面，頂面 = 用原圖的顏色畫一塊從上往下看的石板
   · 箱子：一個方塊，每一面都是原圖的正面（木板 + X 撐條）
   · 墓碑：方形碑身 + 半圓碑頭的厚石板，正面、背面貼原圖，側邊用石頭的顏色
   · 石頭：有切面的石塊，原圖「從鏡頭的方向」投影上去：從鏡頭看跟原圖一樣，但每個切面有自己的明暗，影子也是真的
   大小：高度挑「從鏡頭看大約跟原圖一樣高」，但不讓比例離譜（墓碑不會比主角高）
   只是畫面：碰撞、遊戲邏輯都不變 */
import * as THREE from 'three';
import { TA } from '../world/gen';
import { propArt } from '../world/tileArt';
import { mulberry32 } from '../core/util';

const PITCH = 54 * Math.PI / 180, CP = Math.cos(PITCH), SP = Math.sin(PITCH);
export const isPropKey = (k: string) => k[0] === 'P' || k[0] === 'R' || k[0] === 'C' || k[0] === 'G';
export type Prop = { geo: THREE.BufferGeometry; mats: THREE.Material[] };
/** three3d.ts 傳進來：畫布 → 材質（像素取樣、depthBias 跟角色一樣，前後關係才對） */
export type MkMat = (c: HTMLCanvasElement, cutout: boolean) => THREE.Material;
const cache = new Map<string, Prop>();

/* ---------- 小工具 ---------- */
const cv = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function crop(src: HTMLCanvasElement, x: number, y: number, w: number, h: number) { const c = cv(w, h); c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, w, h); return c; }
/** 區域裡所有不透明的顏色，照亮度排好（暗 → 亮） */
function colorsOf(src: HTMLCanvasElement, x: number, y: number, w: number, h: number): number[][] {
  const d = src.getContext('2d').getImageData(x, y, w, h).data, out: number[][] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) out.push([d[i], d[i + 1], d[i + 2]]);
  return out.sort((a, b) => (a[0] * 3 + a[1] * 6 + a[2]) - (b[0] * 3 + b[1] * 6 + b[2]));
}
const css = (c: number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;
/** 從上往下看的石板：中間用原圖的中間色混一點雜點，邊框最暗，西、南兩邊被太陽照亮（太陽在西南） */
function slabTop(cols: number[][], n: number, seed: number) {
  const c = cv(n, n), g = c.getContext('2d'), R = mulberry32(seed), L = cols.length;
  const at = (t: number) => css(cols[Math.max(0, Math.min(L - 1, Math.floor(t * L)))]);
  g.fillStyle = at(.02); g.fillRect(0, 0, n, n);
  g.fillStyle = at(.5); g.fillRect(1, 1, n - 2, n - 2);
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const r = R(); if (r < .22) { g.fillStyle = at(r < .11 ? .3 : .7); g.fillRect(x, y, 1, 1); } }
  g.fillStyle = at(.25); for (let k = 0; k < 2; k++) { const x = 3 + R() * (n - 10) | 0, y = 3 + R() * (n - 10) | 0; g.fillRect(x, y, 4 + R() * 6 | 0, 1); g.fillRect(x, y, 1, 3 + R() * 5 | 0); }   // 裂縫
  g.fillStyle = at(.9); g.fillRect(1, n - 2, n - 2, 1); g.fillRect(1, 1, 1, n - 2);
  return c;
}
/** 透明的像素補上旁邊的顏色（貼圖投影到石塊上，邊緣不會露出黑洞）。
    先剝掉貼著透明的那圈近黑外框：3D 的石塊有自己的輪廓，外框投上去會變成石頭底部一圈黑 */
function bleed(c: HTMLCanvasElement) {
  const g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data, W = c.width, H = c.height;
  for (let pass = 0; pass < 2; pass++) {
    const src = new Uint8ClampedArray(d);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (src[i + 3] < 200 || src[i] * 3 + src[i + 1] * 6 + src[i + 2] > 700) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || src[((yy * W + xx) * 4) + 3] < 200) { d[i + 3] = 0; break; } } }
  }
  for (let pass = 0; pass < 12; pass++) {
    const src = new Uint8ClampedArray(d); let any = false;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (src[i + 3] > 200) continue;
      let r = 0, gg = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = (yy * W + xx) * 4; if (src[j + 3] > 200) { r += src[j]; gg += src[j + 1]; b += src[j + 2]; n++; } }
      if (n) { d[i] = r / n; d[i + 1] = gg / n; d[i + 2] = b / n; d[i + 3] = 255; any = true; } }
    if (!any) break;
  }
  g.putImageData(im, 0, 0); return c;
}
function opaqueBox(c: HTMLCanvasElement) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/* ---------- 組幾何：照材質分組的三角形（每個面自己的法線 = 有稜有角的切面） ---------- */
type V3 = [number, number, number]; type V2 = [number, number];
class Mesher {
  g: { p: number[]; n: number[]; uv: number[] }[] = [];
  tri(m: number, a: V3, b: V3, c: V3, ua: V2, ub: V2, uc: V2) {
    const G = this.g[m] ??= { p: [], n: [], uv: [] };
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    G.p.push(...a, ...b, ...c); G.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz); G.uv.push(...ua, ...ub, ...uc);
  }
  /** 四邊形 a b c d（從外面看逆時針），貼圖的 u0..u1、v0..v1 */
  quad(m: number, a: V3, b: V3, c: V3, d: V3, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.tri(m, a, b, c, [u0, v0], [u1, v0], [u1, v1]); this.tri(m, a, c, d, [u0, v0], [u1, v1], [u0, v1]);
  }
  /** 方塊：中心 (x, z)、底 y0、寬 w（東西）、深 dp（南北）、高 h；四個側面用 side，頂面用 top（底面看不到，不做） */
  box(side: number, top: number, x: number, y0: number, z: number, w: number, dp: number, h: number) {
    const a = x - w / 2, b = x + w / 2, n = z - dp / 2, s = z + dp / 2, t = y0 + h;
    this.quad(side, [a, y0, s], [b, y0, s], [b, t, s], [a, t, s]);   // 南（正對鏡頭）
    this.quad(side, [b, y0, n], [a, y0, n], [a, t, n], [b, t, n]);   // 北
    this.quad(side, [b, y0, s], [b, y0, n], [b, t, n], [b, t, s]);   // 東
    this.quad(side, [a, y0, n], [a, y0, s], [a, t, s], [a, t, n]);   // 西
    this.quad(top, [a, t, s], [b, t, s], [b, t, n], [a, t, n]);      // 頂（v 往北 = 圖的上方）
  }
  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry(), P: number[] = [], N: number[] = [], UV: number[] = [];
    this.g.forEach((G, m) => { if (!G) return; geo.addGroup(P.length / 3, G.p.length / 3, m); P.push(...G.p); N.push(...G.n); UV.push(...G.uv); });
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.computeBoundingSphere();
    return geo;
  }
}

/* ---------- 各種物件（座標單位 = 格，原點 = 這一格的正中央、地面） ---------- */
function pillar(A: HTMLCanvasElement, mk: MkMat, seed: number): Prop {
  // 原圖 42×96（tileArt.ts 的 hdPillar）：柱頭 y 1~13、柱身 x 9~33、底座 y 83~95；每塊方塊上面 4~6 列是頂面，下面才是正面
  const W = A.width, H = A.height, mid = W >> 1;
  const shaft = crop(A, mid - 12, 14, 24, H - 28), capS = crop(A, 2, 5, W - 4, 9), baseS = crop(A, 2, H - 9, W - 4, 9);
  const top = slabTop(colorsOf(A, 2, 1, W - 4, 4).concat(colorsOf(A, mid - 12, 20, 24, 40)), 40, seed);
  const M = new Mesher(), cw = (W - 4) / TA, sw = 24 / TA, sh = 1.95, bh = .16;
  M.box(2, 3, 0, 0, 0, cw, cw, bh);                                  // 底座
  M.box(0, 3, 0, bh, 0, sw, sw, sh);                                 // 柱身
  M.box(1, 3, 0, bh + sh, 0, cw, cw, bh);                            // 柱頭
  return { geo: M.build(), mats: [mk(shaft, false), mk(capS, false), mk(baseS, false), mk(top, false)] };
}
function crate(A: HTMLCanvasElement, mk: MkMat): Prop {
  // 原圖 44×42（hdCrate）：x 2~42，y 3~10 是頂面、11~41 是正面
  const face = crop(A, 2, 11, 40, 31);
  const M = new Mesher(); M.box(0, 0, 0, 0, 0, .76, .72, .62);
  return { geo: M.build(), mats: [mk(face, false)] };
}
function grave(A: HTMLCanvasElement, mk: MkMat, seed: number): Prop {
  // 原圖 34×46（hdGrave）：碑身 x 6~28、y 14~41；碑頭是圓心 (17, 11)、半徑 11 的半圓（y 2~13）
  const fx0 = 6, fy0 = 2, fw = 23, fh = 40, face = crop(A, fx0, fy0, fw, fh);
  const stone = slabTop(colorsOf(A, 8, 16, 18, 22), 16, seed);
  const w = fw / TA * 1.05, H = 1.0, th = .16, R = w / 2, bodyH = H - R, zs = th / 2, zn = -th / 2;
  // 正面的圖：碑的高度 H 對到原圖 fh 列（碑頭的半圓也照比例）
  const uvOf = (x: number, y: number): V2 => [(x + w / 2) / w, y / H];
  const M = new Mesher(), seg = 10;
  const ring: [number, number][] = [[-R, 0], [R, 0]];
  for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI; ring.push([Math.cos(a) * R, bodyH + Math.sin(a) * R]); }
  // 正面（南）、背面（北）：一圈多邊形用扇形填
  const cx = 0, cy = bodyH * .5;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    M.tri(0, [cx, cy, zs], [p[0], p[1], zs], [q[0], q[1], zs], uvOf(cx, cy), uvOf(p[0], p[1]), uvOf(q[0], q[1]));
    M.tri(0, [cx, cy, zn], [q[0], q[1], zn], [p[0], p[1], zn], [1 - uvOf(cx, cy)[0], uvOf(cx, cy)[1]], [1 - uvOf(q[0], q[1])[0], uvOf(q[0], q[1])[1]], [1 - uvOf(p[0], p[1])[0], uvOf(p[0], p[1])[1]]);
  }
  // 側邊：沿著外圈（底邊不做）
  for (let i = 1; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    M.quad(1, [p[0], p[1], zs], [p[0], p[1], zn], [q[0], q[1], zn], [q[0], q[1], zs]);
  }
  return { geo: M.build(), mats: [mk(face, true), mk(stone, false)] };
}
function rock(A: HTMLCanvasElement, mk: MkMat, seed: number): Prop {
  // 有切面的石塊：橢圓的底，往上縮成幾圈，每個點隨機抖一點 → 一塊塊的切面。原圖從鏡頭的方向投影上去
  const bb = opaqueBox(A), R = mulberry32(seed);
  const wid = (bb.x1 - bb.x0) / TA, rx = wid / 2, rz = Math.min(.42, rx * .8);
  const sh = (bb.y1 - bb.y0) / TA, hgt = Math.max(.22, Math.min(.5, (sh - 2 * rz * SP) / CP));   // 從鏡頭看的高度 ≈ 原圖的高度
  const n = 9, rings: V3[][] = [];
  for (const [ry, rs] of [[0, 1], [.45, .96], [.82, .72], [1, .34]] as const) {
    const ring: V3[] = [];
    for (let i = 0; i < n; i++) { const a = (i + (ry ? R() * .4 - .2 : 0)) / n * Math.PI * 2, j = ry === 0 ? 1 : .86 + R() * .22;
      ring.push([Math.cos(a) * rx * rs * j, hgt * ry * (ry && ry < 1 ? .9 + R() * .2 : 1), Math.sin(a) * rz * rs * j]); }
    rings.push(ring);
  }
  const tex = bleed(crop(A, bb.x0, bb.y0, bb.x1 - bb.x0, bb.y1 - bb.y0));
  // 投影：鏡頭的「上」方向是 (0, cos54°, -sin54°)，從鏡頭看每個點的高度 = y·cos54° - z·sin54°
  const sy = (p: V3) => p[1] * CP - p[2] * SP, all = rings.flat();
  const lo = Math.min(...all.map(sy)), hi = Math.max(...all.map(sy));
  const uv = (p: V3): V2 => [(p[0] + rx) / (2 * rx), (sy(p) - lo) / (hi - lo)];
  const M = new Mesher();
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) {
    const a = rings[r][i], b = rings[r][(i + 1) % n], c = rings[r + 1][(i + 1) % n], d = rings[r + 1][i];
    M.tri(0, a, d, c, uv(a), uv(d), uv(c)); M.tri(0, a, c, b, uv(a), uv(c), uv(b));
  }
  const top = rings[rings.length - 1], tc: V3 = [top.reduce((s, p) => s + p[0], 0) / n, hgt * 1.04, top.reduce((s, p) => s + p[2], 0) / n];
  for (let i = 0; i < n; i++) { const a = top[i], b = top[(i + 1) % n]; M.tri(0, a, tc, b, uv(a), uv(tc), uv(b)); }
  return { geo: M.build(), mats: [mk(tex, false)] };
}

/** objectKey（tileArt.ts）→ 3D 物件；同一種只做一次 */
export function propOf(key: string, mk: MkMat): Prop | null {
  let p = cache.get(key); if (p) return p;
  const A = propArt(key); if (!A) return null;
  const seed = [...key].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 7) >>> 0;
  p = key[0] === 'P' ? pillar(A, mk, seed) : key[0] === 'C' ? crate(A, mk) : key[0] === 'G' ? grave(A, mk, seed) : rock(A, mk, seed);
  cache.set(key, p); return p;
}
