// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import * as THREE from 'three';
import { HOUSE_ROOFS, houseWallArt } from '../../world/tileArt';
import { HOUSES } from '../../world/map';
import { TA } from '../../world/gen';
import { px3d } from './materials';
import { pts, scene } from './scene';

/* ---------- 實心 3D 建築（房子不再是扁紙片：實心牆面 + 斜屋頂 + 煙囪 + 暗處會發光的暖黃窗） ---------- */
export const houseMeshes = new Map<number, THREE.Group>();
const houseFadeState = new Map<number, { faded: boolean; orig: THREE.Material[]; ghost?: THREE.Material[] }>();
/** 房子遮擋切換：首次被主角走到背後才懶建該棟專屬半透明材質（不污染其他共用材質的房子） */
export function setHouseFaded(idx: number, grp: THREE.Group, fade: boolean) {
  let st = houseFadeState.get(idx);
  if (!st) {
    if (!fade) return;
    const orig: THREE.Material[] = [];
    grp.traverse(o => { if ((o as THREE.Mesh).isMesh) orig.push((o as THREE.Mesh).material as THREE.Material); });
    houseFadeState.set(idx, st = { faded: false, orig });
  }
  if (st.faded === fade) return;
  st.faded = fade;
  if (fade && !st.ghost) {
    st.ghost = st.orig.map(m => { const c = m.clone() as THREE.MeshLambertMaterial; c.transparent = true; c.opacity = .36; c.depthWrite = false; return c; });
  }
  let mi = 0;
  grp.traverse(o => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).material = fade ? st.ghost[mi++] : st.orig[mi++]; } });
}
const sideMatCache = new Map<string, THREE.MeshLambertMaterial>();
const gableMatCache = new Map<string, THREE.MeshLambertMaterial>();
const roofMatCache = new Map<string, THREE.MeshLambertMaterial>();
const houseFrontMatCache = new Map<HTMLCanvasElement, THREE.MeshLambertMaterial>();
export const winGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd678 });
export const chimneyMat = new THREE.MeshLambertMaterial({ color: 0x723e32 });

function houseFrontMat(c: HTMLCanvasElement) {
  let m = houseFrontMatCache.get(c);
  if (!m) { m = new THREE.MeshLambertMaterial({ map: px3d(new THREE.CanvasTexture(c)) }); houseFrontMatCache.set(c, m); }
  return m;
}
function roofMat(roof: number, snow: boolean): THREE.MeshLambertMaterial {
  const key = roof + '_' + (snow ? 1 : 0);
  let m = roofMatCache.get(key); if (m) return m;
  const c = document.createElement('canvas'); c.width = 64; c.height = 48;
  const g = c.getContext('2d'), R = HOUSE_ROOFS[roof] || HOUSE_ROOFS[0], beam = roof >= 4 ? '#4a5060' : '#4a321c';
  // 乾淨柔和的像素瓦片屋頂（較大瓦格＋低對比分隔線，45° 斜看不會碎成噪點）
  g.fillStyle = R[2]; g.fillRect(0, 0, 64, 48);
  const rh = 8, sw = 12;
  for (let row = 0; row < 5; row++) {
    const y = 4 + row * rh, off = (row & 1) * (sw >> 1);
    for (let x = -sw; x < 64; x += sw) {
      const tone = ((x * 3 + row * 7) & 3) === 0 ? R[3] : ((x + row * 5) & 3) === 1 ? R[1] : R[2];
      g.fillStyle = tone; g.fillRect(x + off, y, sw, rh);
      g.fillStyle = R[1]; g.fillRect(x + off, y + rh - 1, sw, 1); g.fillRect(x + off, y, 1, rh);
    }
  }
  g.fillStyle = R[4]; g.fillRect(0, 0, 64, 3); g.fillStyle = R[1]; g.fillRect(0, 3, 64, 1);   // 屋脊亮邊
  g.fillStyle = beam; g.fillRect(0, 44, 64, 4); g.fillStyle = '#1c1410'; g.fillRect(0, 47, 64, 1);   // 屋簷木板
  if (snow) {                                                            // 雪國房子：屋脊與屋簷積雪
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 5);
    g.fillStyle = '#dce8f8'; g.fillRect(0, 5, 64, 4);
    for (let x = 0; x < 64; x += 4) { const d = 2 + ((x * 5) % 4); g.fillStyle = '#e8f2fc'; g.fillRect(x, 9, 4, d); }
    g.fillStyle = '#ffffff'; g.fillRect(0, 41, 64, 3); g.fillStyle = '#c8dcf2'; g.fillRect(0, 44, 64, 2);
  }
  const tex = px3d(new THREE.CanvasTexture(c));
  tex.wrapS = THREE.RepeatWrapping;
  m = new THREE.MeshLambertMaterial({ map: tex });
  roofMatCache.set(key, m);
  return m;
}
function gableMat(roof: number, snow: boolean): THREE.MeshLambertMaterial {
  const key = roof + '_' + (snow ? 1 : 0);
  let m = gableMatCache.get(key); if (m) return m;
  const c = document.createElement('canvas'); c.width = 48; c.height = 32;
  const g = c.getContext('2d'), elf = roof >= 4;
  const wall = elf ? '#d4dce6' : snow ? '#7a5838' : '#cbbca0', dark = elf ? '#9aa4b4' : snow ? '#4c341e' : '#96846a';
  const beam = elf ? '#4a5060' : '#4a321c';
  g.fillStyle = wall; g.fillRect(0, 0, 48, 32);
  if (snow) for (let y = 0; y < 32; y += 5) { g.fillStyle = '#9a724a'; g.fillRect(0, y, 48, 1); g.fillStyle = dark; g.fillRect(0, y + 4, 48, 1); }
  else { g.fillStyle = beam; g.fillRect(22, 0, 4, 32); g.fillRect(0, 28, 48, 4); }
  // 閣樓小圓窗（暖黃）
  g.fillStyle = beam; g.fillRect(19, 13, 10, 10);
  g.fillStyle = '#f2be58'; g.fillRect(21, 15, 6, 6); g.fillStyle = '#fff0b0'; g.fillRect(21, 15, 3, 2);
  m = new THREE.MeshLambertMaterial({ map: px3d(new THREE.CanvasTexture(c)) });
  gableMatCache.set(key, m);
  return m;
}
function sideWallMat(roof: number, snow: boolean): THREE.MeshLambertMaterial {
  const key = roof + '_' + (snow ? 1 : 0);
  let m = sideMatCache.get(key); if (m) return m;
  const c = document.createElement('canvas'); c.width = 48; c.height = 48;
  const g = c.getContext('2d'), elf = roof >= 4, R = HOUSE_ROOFS[roof] || HOUSE_ROOFS[0];
  const wall = elf ? '#d4dce6' : snow ? '#7a5838' : '#cbbca0', dark = elf ? '#9aa4b4' : snow ? '#4c341e' : '#96846a';
  const beam = elf ? '#4a5060' : '#4a321c', stone = '#5e5a72';
  g.fillStyle = wall; g.fillRect(0, 0, 48, 40);
  if (snow) {                                                            // 原木牆橫條
    for (let y = 0; y < 40; y += 6) { g.fillStyle = '#9a724a'; g.fillRect(0, y, 48, 1); g.fillStyle = dark; g.fillRect(0, y + 5, 48, 1); }
  } else {                                                               // 灰泥斑駁＋木頭框柱
    for (let y = 0; y < 40; y += 4) for (let x = 0; x < 48; x += 6) if (((x * 7 + y * 13) & 7) === 0) { g.fillStyle = dark; g.fillRect(x, y, 3, 2); }
    g.fillStyle = beam; g.fillRect(0, 0, 4, 40); g.fillRect(44, 0, 4, 40); g.fillRect(0, 0, 48, 3); g.fillRect(0, 36, 48, 4);
  }
  // 屋簷陰影 + 石頭地基
  g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(0, 0, 48, 5);
  g.fillStyle = stone; g.fillRect(0, 40, 48, 8);
  g.fillStyle = '#363244'; for (let y = 40; y < 48; y += 4) { g.fillRect(0, y + 3, 48, 1); for (let x = (y & 4) ? 5 : 0; x < 48; x += 10) g.fillRect(x, y, 1, 4); }
  // 側面暖黃小窗＋百葉窗
  g.fillStyle = beam; g.fillRect(16, 13, 16, 16);
  g.fillStyle = R[2]; g.fillRect(11, 14, 4, 14); g.fillRect(33, 14, 4, 14);
  g.fillStyle = '#f2be58'; g.fillRect(18, 15, 12, 12); g.fillStyle = '#ffe69a'; g.fillRect(18, 15, 12, 4);
  g.fillStyle = beam; g.fillRect(23, 15, 2, 12); g.fillRect(18, 20, 12, 2);
  g.fillStyle = snow ? '#eef4ff' : '#5a3a20'; g.fillRect(15, 29, 18, 3);
  m = new THREE.MeshLambertMaterial({ map: px3d(new THREE.CanvasTexture(c)) });
  sideMatCache.set(key, m);
  return m;
}
function makeBoxFace(w: number, h: number, u0: number, v0: number, u1: number, v1: number) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv as THREE.BufferAttribute;
  uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0); uv.needsUpdate = true;
  return g;
}
function makeHippedRoof(lW: number, lD: number, y0: number, y1: number, ovh: number): THREE.BufferGeometry {
  const hx = lW / 2 + ovh, hz = lD / 2 + ovh, rx = Math.max(.2, hx - hz * .68);
  const P: number[] = [], N: number[] = [], UV: number[] = [], I: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const face = (pts: number[][], uvs: number[][]) => {
    const o = P.length / 3;
    a.set(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]);
    b.set(pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]);
    n.crossVectors(a, b).normalize();
    for (let k = 0; k < pts.length; k++) { P.push(...pts[k]); N.push(n.x, n.y, n.z); UV.push(...uvs[k]); }
    if (pts.length === 4) I.push(o, o + 1, o + 2, o, o + 2, o + 3); else I.push(o, o + 1, o + 2);
  };
  const rep = Math.max(1, Math.round(hx));
  // 南坡、北坡（梯形）、東坡、西坡（三角形），逆時針朝外
  face([[-hx, y0, hz], [hx, y0, hz], [rx, y1, 0], [-rx, y1, 0]], [[0, 0], [rep, 0], [rep * .85, 1], [rep * .15, 1]]);
  face([[hx, y0, -hz], [-hx, y0, -hz], [-rx, y1, 0], [rx, y1, 0]], [[0, 0], [rep, 0], [rep * .85, 1], [rep * .15, 1]]);
  face([[hx, y0, hz], [hx, y0, -hz], [rx, y1, 0]], [[0, 0], [1, 0], [.5, 1]]);
  face([[-hx, y0, -hz], [-hx, y0, hz], [-rx, y1, 0]], [[0, 0], [1, 0], [.5, 1]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(I);
  return g;
}
/** 把同材質的多個小幾何體合併成 1 個（減少城鎮房子 draw call，並釋放暫存幾何體） */
export function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vTot = 0, iTot = 0;
  for (const g of geos) { vTot += g.attributes.position.count; iTot += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vTot * 3), nrm = new Float32Array(vTot * 3), uv = new Float32Array(vTot * 2);
  const idx = vTot > 65535 ? new Uint32Array(iTot) : new Uint16Array(iTot);
  let vo = 0, io = 0;
  for (const g of geos) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, vc = p.count;
    pos.set(p.array as Float32Array, vo * 3);
    if (n) nrm.set(n.array as Float32Array, vo * 3);
    if (u) uv.set(u.array as Float32Array, vo * 2);
    if (g.index) { const ia = g.index.array; for (let k = 0; k < ia.length; k++) idx[io++] = ia[k] + vo; }
    else { for (let k = 0; k < vc; k++) idx[io++] = vo + k; }
    vo += vc; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
export function buildHouse3D(idx: number): THREE.Group {
  const h = HOUSES[idx], grp = new THREE.Group();
  const art = houseWallArt(h), frontMat = houseFrontMat(art);            // 3D 只用南面牆（不跑 2D 整棟屋頂／山牆的 sculpt）
  const sideMat = sideWallMat(h.roof, h.snow), gMat = gableMat(h.roof, h.snow), rMat = roofMat(h.roof, h.snow);
  const pad = .08, W = h.w - pad * 2, D = h.h - pad * 2;
  const cx = h.tx + h.w / 2, cz = h.ty + h.h / 2;
  // 大門一律朝南（docs/11-30討論.md）：鏡頭在南邊往北看，只看得到南面，門、窗、招牌都要在這一面
  const faceEast = false;
  const lW = faceEast ? D : W, lD = faceEast ? W : D;                    // 朝東時把局部旋轉 90°，佔地尺寸對調，完全吻合原本格子
  const wallH = 1.5 + ((idx * 7) % 3) * .24;                             // 房子高矮錯落（小屋 ~1.5、高屋 ~1.98）
  const hipped = idx % 3 === 1 && !h.smith;                              // 混搭四坡頂與傳統雙坡頂
  const ridgeH = wallH + Math.min(1.55, Math.max(.9, lD * .46)), ovh = .18;
  // 房子的正面貼圖已經裁好成南面牆（(w·TA − 14) × (h·TA / 2)），直接整張貼滿
  const Wpx = h.w * TA, Hpx = h.h * TA, eavePx = Math.round(Hpx * .5);
  // 1. 正面牆（1 draw call）
  const fGeo = makeBoxFace(lW, wallH, 0, 0, 1, 1); fGeo.translate(0, wallH / 2, lD / 2);
  const fWall = new THREE.Mesh(fGeo, frontMat); fWall.castShadow = fWall.receiveShadow = true; grp.add(fWall);
  // 2. 其餘三面牆合併成 1 個 Mesh（原本 3 個 → 1 個）
  const bGeo = new THREE.PlaneGeometry(lW, wallH); bGeo.rotateY(Math.PI); bGeo.translate(0, wallH / 2, -lD / 2);
  const eGeo = new THREE.PlaneGeometry(lD, wallH); eGeo.rotateY(Math.PI / 2); eGeo.translate(lW / 2, wallH / 2, 0);
  const wGeo = new THREE.PlaneGeometry(lD, wallH); wGeo.rotateY(-Math.PI / 2); wGeo.translate(-lW / 2, wallH / 2, 0);
  const sideWalls = new THREE.Mesh(mergeGeos([bGeo, eGeo, wGeo]), sideMat);
  sideWalls.castShadow = sideWalls.receiveShadow = true; grp.add(sideWalls);
  // 3. 屋頂合併成 1 個 Mesh（雙坡頂原本 2 個 → 1 個）
  if (hipped) {
    const hRoof = new THREE.Mesh(makeHippedRoof(lW, lD, wallH - .08, ridgeH, ovh), rMat);
    hRoof.castShadow = hRoof.receiveShadow = true; grp.add(hRoof);
  } else {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([
      lW / 2, wallH, lD / 2,  lW / 2, wallH, -lD / 2,  lW / 2, ridgeH, 0,
      -lW / 2, wallH, -lD / 2, -lW / 2, wallH, lD / 2, -lW / 2, ridgeH, 0,
    ], 3));
    tri.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, .5, 1, 0, 0, 1, 0, .5, 1], 2));
    const gable = new THREE.Mesh(tri, gMat); gable.receiveShadow = true; grp.add(gable);   // 屋頂已投影，山牆不用重複算陰影
    const rW = lW + ovh * 2, halfD = lD / 2 + ovh, rH = ridgeH - wallH + .08;
    const slopeLen = Math.hypot(halfD, rH), slopeAng = Math.atan2(rH, halfD);
    const sGeo = makeBoxFace(rW, slopeLen, 0, 0, Math.max(1, Math.round(rW / 2)), 1);
    sGeo.rotateX(-(Math.PI / 2 - slopeAng)); sGeo.translate(0, wallH - .08 + rH / 2, halfD / 2);
    const nGeo = makeBoxFace(rW, slopeLen, 0, 0, Math.max(1, Math.round(rW / 2)), 1);
    nGeo.rotateX(-(Math.PI / 2 - slopeAng)); nGeo.rotateY(Math.PI); nGeo.translate(0, wallH - .08 + rH / 2, -halfD / 2);
    const roofM = new THREE.Mesh(mergeGeos([sGeo, nGeo]), rMat);
    roofM.castShadow = roofM.receiveShadow = true; grp.add(roofM);
  }
  // 4. 磚頭煙囪（1 個 Mesh，不重複開陰影）
  const chSide = (idx & 1) ? .24 : -.24;
  const chGeo = new THREE.BoxGeometry(.42, .95, .42); chGeo.translate(lW * chSide, ridgeH + .12, -lD * .12);
  const ch = new THREE.Mesh(chGeo, chimneyMat); ch.receiveShadow = true; grp.add(ch);
  // 5. 所有發光窗片（側面 + 正面全部合併成 1 個 Mesh，原本 3~4 個 → 1 個）
  const winGeos: THREE.BufferGeometry[] = [];
  const swSign = faceEast ? -1 : 1;
  const ewGeo = new THREE.PlaneGeometry(lD * (12 / 48), wallH * (12 / 48));
  ewGeo.rotateY(swSign * Math.PI / 2); ewGeo.translate(swSign * (lW / 2 + .012), wallH * (1 - 21 / 48), 0);
  winGeos.push(ewGeo);
  const dcx = h.w >= 5 ? Math.round(Wpx * .6) : Math.round(Wpx / 2), big = h.w >= 4;
  const wins = big ? [dcx - 46, dcx + 46].concat(h.w >= 5 ? [dcx - 92] : []) : [dcx - 40, dcx + 40];
  const wallPxW = Wpx - 14, wallPxH = Hpx - eavePx, winYc = 16 + 7.5;
  for (const wcx of wins) {
    if (h.smith && wcx > dcx) continue;
    if (wcx - 8 < 17 || wcx + 8 > Wpx - 17) continue;
    const fx = ((wcx - 7) / wallPxW - .5) * lW, fy = (1 - winYc / wallPxH) * wallH;
    const fwGeo = new THREE.PlaneGeometry(14 / wallPxW * lW, 15 / wallPxH * wallH);
    fwGeo.translate(fx, fy, lD / 2 + .012); winGeos.push(fwGeo);
  }
  grp.add(new THREE.Mesh(mergeGeos(winGeos), winGlowMat));
  if (faceEast) grp.rotation.y = Math.PI / 2;
  grp.position.set(cx, 0, cz);
  scene.add(grp); houseMeshes.set(idx, grp);
  return grp;
}
