// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import * as THREE from 'three';
import { MW, MH, map, ROAD, HOUSE } from '../../world/map';
import { px3d } from './materials';
import { mergeGeos } from './houses';
import { scene } from './scene';

/* ---------- 遠景高聳 3D 地標（不改地圖碰撞、純 3D 場景結構，讓探索有明確的視覺焦點） ---------- */
type LandmarkSpec = { id: string; tx: number; ty: number; kind: 'sword' | 'arch' | 'windmill' | 'tower' | 'obelisk' | 'ribs' | 'spire'; col?: number; glow?: number };
export const LANDMARK_SPECS: LandmarkSpec[] = [
  { id: 'start_sword', tx: 113, ty: 561, kind: 'sword',    glow: 0xc8a4ff },   // 起始之丘北側路旁：巨劍碑，剛開局往前走幾步就看得到
  { id: 'old_bridge',  tx: 122, ty: 494, kind: 'arch',     col: 0x868294 },    // 古橋：橫跨道路的風化石拱門
  { id: 'windmill',    tx: 204, ty: 530, kind: 'windmill', col: 0x9c8c78 },    // 風車丘：高聳風車塔＋緩慢轉動的葉片
  { id: 'watchtower',  tx: 185, ty: 478, kind: 'tower',    col: 0x767286, glow: 0xffb858 }, // 古哨堡斷塔
  { id: 'dawn_bell',   tx: 55,  ty: 339, kind: 'tower',    col: 0x8a8298, glow: 0xffd278 }, // 晨風鎮鐘樓
  { id: 'mist_obelisk',tx: 372, ty: 248, kind: 'obelisk',  col: 0x445860, glow: 0x6ef0e0 }, // 霧之學塔方尖碑
  { id: 'beast_ribs',  tx: 118, ty: 248, kind: 'ribs',     col: 0xd8cdb8 },    // 巨獸骸骨巨型肋骨拱門
  { id: 'lava_forge',  tx: 382, ty: 148, kind: 'tower',    col: 0x3e3236, glow: 0xff6a2a }, // 古代熔爐高塔
  { id: 'frost_spire', tx: 596, ty: 42,  kind: 'spire',    col: 0x98b4d4, glow: 0xb8e4ff }, // 霜頂冰尖塔
  { id: 'elf_spire',   tx: 366, ty: 432, kind: 'spire',    col: 0xd0dcec, glow: 0xa8d4ff }, // 精靈王城月光尖塔
];
export const landmarkMeshes = new Map<string, { g: THREE.Group; spin?: THREE.Object3D; tx: number; ty: number }>();
let stonePixTex: THREE.Texture | null = null;
function stoneTex() {
  if (stonePixTex) return stonePixTex;
  const c = document.createElement('canvas'); c.width = 32; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#888498'; g.fillRect(0, 0, 32, 32);
  for (let y = 0; y < 32; y += 8) {
    const off = (y & 8) ? 8 : 0;
    for (let x = -8; x < 32; x += 16) {
      g.fillStyle = ((x + y) & 16) ? '#9894a8' : '#7a768a'; g.fillRect(x + off + 1, y + 1, 14, 6);
      g.fillStyle = '#b4b0c4'; g.fillRect(x + off + 1, y + 1, 14, 1);
      g.fillStyle = '#4a4658'; g.fillRect(x + off, y + 7, 16, 1); g.fillRect(x + off, y, 1, 8);
    }
  }
  return stonePixTex = px3d(new THREE.CanvasTexture(c));
}
function safeSpot(tx: number, ty: number, onRoadOk = false): [number, number] {
  if (onRoadOk) return [tx, ty];
  const ok = (x: number, y: number) => x > 1 && y > 1 && x < MW - 2 && y < MH - 2 && map[y * MW + x] !== ROAD && map[y * MW + x] !== HOUSE;
  if (ok(tx, ty)) return [tx, ty];
  for (let r = 1; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (ok(tx + dx, ty + dy)) return [tx + dx, ty + dy];
  return [tx, ty];
}
export function buildLandmark(sp: LandmarkSpec) {
  const g = new THREE.Group();
  const [sx, sy] = safeSpot(sp.tx, sp.ty, sp.kind === 'arch');
  const stMat = new THREE.MeshLambertMaterial({ map: stoneTex(), color: sp.col ?? 0x9a96aa });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x343040 });
  const glowMat = sp.glow ? new THREE.MeshBasicMaterial({ color: sp.glow }) : null;
  let spin: THREE.Object3D | undefined;
  // 同材質的靜態零件全部合併成單一 Mesh，減少地標 draw call（巨獸肋骨 12 → 1、古橋 8 → 2、巨劍碑 8 → 4）
  const matGeos = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const mTmp = new THREE.Matrix4(), qTmp = new THREE.Quaternion(), eTmp = new THREE.Euler(), vTmp = new THREE.Vector3(), sOne = new THREE.Vector3(1, 1, 1);
  const pushGeo = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, parent?: THREE.Matrix4) => {
    eTmp.set(rx, ry, rz); qTmp.setFromEuler(eTmp); vTmp.set(x, y, z); mTmp.compose(vTmp, qTmp, sOne);
    if (parent) mTmp.premultiply(parent);
    geo.applyMatrix4(mTmp);
    let arr = matGeos.get(mat); if (!arr) matGeos.set(mat, arr = []);
    arr.push(geo);
  };
  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx = 0, ry = 0, rz = 0, parent?: THREE.Matrix4) => {
    pushGeo(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz, parent);
  };
  if (sp.kind === 'sword') {                                             // 巨劍碑：石堆底座＋斜插地面的五格高暗鐵巨劍＋微亮星符
    addBox(2.0, .55, 2.0, 0, .27, 0, stMat, 0, .2, 0);
    addBox(1.3, .45, 1.3, .1, .72, -.1, stMat, 0, -.3, 0);
    const swM = new THREE.Matrix4().compose(new THREE.Vector3(0, .7, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(-.08, .35, .14)), sOne);
    const bladeM = new THREE.MeshLambertMaterial({ color: 0x565a70 }), edgeM = new THREE.MeshLambertMaterial({ color: 0x9ea6c2 });
    addBox(.52, 3.6, .16, 0, 1.8, 0, bladeM, 0, 0, 0, swM);
    addBox(.64, 3.4, .06, 0, 1.75, 0, edgeM, 0, 0, 0, swM);
    addBox(1.75, .28, .32, 0, 3.65, 0, darkMat, 0, 0, 0, swM);
    addBox(.22, 1.0, .22, 0, 4.25, 0, darkMat, 0, 0, 0, swM);
    addBox(.42, .42, .42, 0, 4.82, 0, edgeM, .4, .7, .3, swM);
    if (glowMat) addBox(.24, .24, .36, 0, 3.65, 0, glowMat, 0, 0, 0, swM);
  } else if (sp.kind === 'arch') {                                       // 古橋石拱門：兩座厚石墩跨過道路，玩家可直接從下面穿過
    addBox(.85, 3.3, .85, -2.1, 1.65, 0, stMat); addBox(.85, 3.3, .85, 2.1, 1.65, 0, stMat);
    addBox(1.1, .35, 1.1, -2.1, .18, 0, darkMat); addBox(1.1, .35, 1.1, 2.1, .18, 0, darkMat);
    addBox(5.2, .65, .95, 0, 3.45, 0, stMat); addBox(4.4, .35, 1.1, 0, 3.9, 0, stMat);
    addBox(.45, .45, .45, -2.1, 4.1, 0, stMat); addBox(.45, .65, .45, 2.1, 4.2, 0, stMat);
  } else if (sp.kind === 'windmill') {                                   // 風車高塔：石造塔身＋木頭尖頂＋緩慢旋轉的大葉片
    addBox(2.2, 2.6, 2.2, 0, 1.3, 0, stMat);
    addBox(1.8, 2.2, 1.8, 0, 3.6, 0, stMat);
    const roofM = new THREE.MeshLambertMaterial({ color: 0x7c362c });
    pushGeo(new THREE.ConeGeometry(1.55, 1.6, 4), roofM, 0, 5.5, 0, 0, Math.PI / 4, 0);
    const hub = new THREE.Group(); hub.position.set(0, 4.1, 1.05);
    const sailM = new THREE.MeshLambertMaterial({ color: 0xe6d8b4 }), sparM = new THREE.MeshLambertMaterial({ color: 0x5c3e24 });
    const sparGeos: THREE.BufferGeometry[] = [], sailGeos: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 4; k++) {
      const ang = k * Math.PI / 2, rotM = new THREE.Matrix4().makeRotationZ(ang);
      const sg = new THREE.BoxGeometry(.16, 2.8, .12); sg.translate(0, 1.4, 0); sg.applyMatrix4(rotM); sparGeos.push(sg);
      const sl = new THREE.BoxGeometry(.65, 2.1, .06); sl.translate(.38, 1.65, .02); sl.applyMatrix4(rotM); sailGeos.push(sl);
    }
    // 葉片不投影：會轉的東西投影 = 陰影每幾幀就要整張重畫，手機會一直發燙
    hub.add(new THREE.Mesh(mergeGeos(sparGeos), sparM), new THREE.Mesh(mergeGeos(sailGeos), sailM));
    g.add(hub); spin = hub;
  } else if (sp.kind === 'tower') {                                      // 斷塔／鐘樓：6 格高石塔＋殘缺垛口＋發光烽火
    addBox(2.2, 4.8, 2.2, 0, 2.4, 0, stMat);
    addBox(2.5, .4, 2.5, 0, 4.95, 0, darkMat);
    addBox(.55, .9, .55, -.85, 5.55, -.85, stMat); addBox(.55, .6, .55, .85, 5.4, -.85, stMat);
    addBox(.55, 1.1, .55, -.85, 5.65, .85, stMat); addBox(.55, .45, .55, .85, 5.32, .85, stMat);
    if (glowMat) addBox(.65, .65, .65, 0, 5.45, 0, glowMat);
  } else if (sp.kind === 'obelisk') {                                    // 迷霧方尖碑：高聳細長碑身＋發光符文環
    addBox(1.8, .6, 1.8, 0, .3, 0, darkMat);
    addBox(1.1, 5.2, 1.1, 0, 3.1, 0, stMat);
    pushGeo(new THREE.ConeGeometry(.78, 1.2, 4), stMat, 0, 6.3, 0, 0, Math.PI / 4, 0);
    if (glowMat) { addBox(1.22, .16, 1.22, 0, 2.5, 0, glowMat); addBox(1.22, .16, 1.22, 0, 4.3, 0, glowMat); }
  } else if (sp.kind === 'ribs') {                                       // 巨獸肋骨拱門：兩排巨大的弧形白骨
    for (let k = -1; k <= 1; k++) {
      const z = k * 1.9;
      addBox(.45, 2.6, .45, -1.7, 1.2, z, stMat, 0, 0, -.25); addBox(.4, 2.2, .4, -1.0, 3.3, z, stMat, 0, 0, -.75);
      addBox(.45, 2.6, .45, 1.7, 1.2, z, stMat, 0, 0, .25);   addBox(.4, 2.2, .4, 1.0, 3.3, z, stMat, 0, 0, .75);
    }
  } else if (sp.kind === 'spire') {                                      // 冰尖塔／精靈月光尖塔
    addBox(2.0, 1.0, 2.0, 0, .5, 0, stMat);
    pushGeo(new THREE.ConeGeometry(1.15, 6.2, 6), stMat, 0, 4.1, 0);
    if (glowMat) addBox(.45, .8, .45, 0, 7.35, 0, glowMat, 0, .4, 0);
  }
  for (const [mat, geos] of matGeos) {
    const m = new THREE.Mesh(mergeGeos(geos), mat);
    m.castShadow = m.receiveShadow = mat !== glowMat;
    g.add(m);
  }
  g.position.set(sx + .5, 0, sy + .5);
  scene.add(g);
  const entry = { g, spin, tx: sx, ty: sy };
  landmarkMeshes.set(sp.id, entry);
  return entry;
}
