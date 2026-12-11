// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import { ECO, isTouch, SCALE, cv } from '../../core/canvas';
import * as THREE from 'three';
import { ground } from '../groundAt';
import { rockMat } from '../cliff3d';
import { HERO, POSEC } from '../../art/hero';
import { G } from '../../core/state';
import { curRP } from './draw';
import { FOV, PITCH } from './consts';
import { ENT_BIAS, OBJ_BIAS, depthBias, setSU } from './materials';
import { groundAt, groundFlat, groundUp } from './project';
import { footGeo, footMat, inst, quadGeo, standGeo } from './bills';
import { WHITE, entMat, gfxMat, groundShade, texFor, texOf } from './entCapture';
import { chimneyMat, winGlowMat } from './houses';
export const wantRS = () => {
  if (ECO || isTouch) return 3;                                          // 手機一律 1:1：2× 超採樣要算 4 倍的像素，又燙又耗電，小螢幕也看不出差別
  const phys = Math.round(SCALE * Math.max(1, Math.min(3, window.devicePixelRatio || 1)));
  return phys >= 6 ? 6 : 3;
};
export const CR = new THREE.Vector3(), CU = new THREE.Vector3(), CB = new THREE.Vector3();   // 鏡頭的右、上、後方向
export function snapV(v: THREE.Vector3) { const r = Math.round(v.dot(CR) / curRP) * curRP, u = Math.round(v.dot(CU) / curRP) * curRP, b = v.dot(CB); return v.copy(CR).multiplyScalar(r).addScaledVector(CU, u).addScaledVector(CB, b); }
export let renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera;
/* 3D 場景先畫在暫存圖 rt（1 世界像素 = curRS 個 3D 像素），再用 upMat 銳利放大到螢幕原生解析度。
   以前是交給瀏覽器用「最近像素」放大：倍數不是整數（例如 8/3）時每個 3D 像素輪流變 2 格、3 格寬，
   一走路樹和懸崖的邊就跟著一直變形 */
export let rt: THREE.WebGLRenderTarget, upMat: THREE.ShaderMaterial, upScene: THREE.Scene, upCam: THREE.OrthographicCamera;
export let sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight;
export const pts: THREE.PointLight[] = [];
const warmKeep: THREE.Material[] = [];                                   // 預編譯用的材質不 dispose，讓 three.js 保留對應的 WebGLProgram 不被刪掉
export let ready = false;

/* 各地區強烈的 3D 光影與霧氣分區（切換地區時平滑過渡） */
type BiomeLight = { sunCol: number; sunInt: number; sunOff: [number, number, number]; skyCol: number; gndCol: number; hemiInt: number; fogCol: number; fogN: number; fogF: number; ptBoost: number; lantern: number };
export const BIOME_3D: Record<string, BiomeLight> = {
  plains:  { sunCol: 0xfff0cc, sunInt: 2.35, sunOff: [-14, 25, 10], skyCol: 0xc2e2ff, gndCol: 0x4b5c34, hemiInt: 1.55, fogCol: 0xb6cde0, fogN: 46, fogF: 94, ptBoost: 1.0, lantern: 0 },
  forest:  { sunCol: 0x8ec4b8, sunInt: 1.15, sunOff: [-12, 22, 12], skyCol: 0x527a74, gndCol: 0x1c2c20, hemiInt: 0.85, fogCol: 0x263f3c, fogN: 34, fogF: 68, ptBoost: 2.2, lantern: .8 },
  wastes:  { sunCol: 0xffb874, sunInt: 2.25, sunOff: [-20, 18, 12], skyCol: 0xe4b888, gndCol: 0x5a3e28, hemiInt: 1.15, fogCol: 0x9c7c5c, fogN: 42, fogF: 84, ptBoost: 1.3, lantern: 0 },
  lava:    { sunCol: 0xff8848, sunInt: 1.35, sunOff: [-16, 20, 8],  skyCol: 0x58241e, gndCol: 0x8a2810, hemiInt: 0.95, fogCol: 0x3a1814, fogN: 34, fogF: 70, ptBoost: 2.1, lantern: .7 },
  den:     { sunCol: 0x9aa4e8, sunInt: 0.75, sunOff: [-10, 24, 14], skyCol: 0x2a2444, gndCol: 0x141020, hemiInt: 0.52, fogCol: 0x161224, fogN: 32, fogF: 64, ptBoost: 2.6, lantern: 1.2 },
  snow:    { sunCol: 0xdceeff, sunInt: 2.15, sunOff: [-15, 22, 12], skyCol: 0xcce0ff, gndCol: 0x546888, hemiInt: 1.55, fogCol: 0xc2d6ee, fogN: 40, fogF: 82, ptBoost: 1.4, lantern: 0 },
  swamp:   { sunCol: 0x88b472, sunInt: 1.05, sunOff: [-12, 20, 10], skyCol: 0x4c6848, gndCol: 0x182616, hemiInt: 0.78, fogCol: 0x243422, fogN: 33, fogF: 66, ptBoost: 2.2, lantern: .9 },
  dungeon: { sunCol: 0x706898, sunInt: 0.32, sunOff: [-8,  26, 8],  skyCol: 0x1c182c, gndCol: 0x0a0812, hemiInt: 0.34, fogCol: 0x0b0914, fogN: 46, fogF: 92, ptBoost: 3.1, lantern: 5.5 },   // 提燈跟火把差不多亮：2D 主角身邊那一圈光會把大半個房間照亮
  elf:     { sunCol: 0xb8d4ff, sunInt: 1.65, sunOff: [-16, 24, 14], skyCol: 0x88a8e0, gndCol: 0x283654, hemiInt: 1.22, fogCol: 0x506894, fogN: 38, fogF: 78, ptBoost: 1.7, lantern: .5 },
};
/** 3D 光照大概的亮度（天光 + 太陽，0~1 左右） */
export function lum3(sky: THREE.Color, hi: number, sc: THREE.Color, si: number) { const l = (c: THREE.Color) => .3 * c.r + .59 * c.g + .11 * c.b; return (hi * l(sky) + si * l(sc) * .6) / Math.PI; }
export const PLAINS_K = (() => { const P = BIOME_3D.plains; return lum3(new THREE.Color(P.skyCol), P.hemiInt, new THREE.Color(P.sunCol), P.sunInt) / (1 - .06); })();   // 平原（2D amb .06）的亮度當基準
export const curL = {
  sunCol: new THREE.Color(0xfff0cc), skyCol: new THREE.Color(0xc2e2ff), gndCol: new THREE.Color(0x4b5c34), fogCol: new THREE.Color(0xb6cde0),
  sunInt: 2.35, hemiInt: 1.55, fogN: 46, fogF: 94, ptBoost: 1, lantern: 0, sx: -14, sy: 25, sz: 10, init: false,
};
export const tgtCol = new THREE.Color();

export function init() {
  const c3 = document.createElement('canvas'); c3.id = 'cv3';
  c3.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';   // 畫布 = 螢幕原生解析度，瀏覽器不用再放大
  cv.parentElement.insertBefore(c3, cv);                                 // 3D 在下面，2D 畫布（預警圈、刀光、數字）疊在上面
  // 手機關掉沒用到的 stencil 緩衝並要求低功耗模式，省 Tile-Based GPU 頻寬與發熱
  // 畫布本身只畫「銳利放大」那一張全螢幕的圖，不用 MSAA；MSAA 開在 3D 場景的暫存圖（rt）上
  renderer = new THREE.WebGLRenderer({ canvas: c3, antialias: false,
    stencil: false, powerPreference: isTouch ? 'low-power' : 'default' });
  renderer.setPixelRatio(1);
  // 電腦開 MSAA（省電模式也開：暫存圖只有 3D 像素那麼大，很便宜）：懸崖、石頭、房子的邊不會一格一格閃；手機先不開（省電，之後量過再決定）
  rt = new THREE.WebGLRenderTarget(4, 4, { samples: isTouch ? 0 : 4, depthBuffer: true, stencilBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, colorSpace: THREE.NoColorSpace });
  upMat = new THREE.ShaderMaterial({
    uniforms: { src: { value: rt.texture }, srcPx: { value: new THREE.Vector2(4, 4) }, area: { value: new THREE.Vector2(2, 2) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy * 2.0, 0.0, 1.0 ); }',
    /* 銳利放大（sharp-bilinear）：跟貼圖的「像素抗鋸齒取樣」同一招。
       p = 這個螢幕像素在暫存圖上的位置（3D 像素為單位）；吸到最近的像素中心，只在像素交界那 1 個螢幕像素裡混色。
       所以每個 3D 像素在螢幕上都一樣寬（例如 2.67 格 = 2 格實心 + 兩邊各一點點混色），不會 2 格、3 格輪流 */
    fragmentShader: `uniform sampler2D src; uniform vec2 srcPx, area; varying vec2 vUv;
      void main() {
        vec2 p = 1.0 + vUv * area, c = floor( p + 0.5 );               // 1.0 = 暫存圖四邊多開的那 1 個 3D 像素
        p = c + clamp( ( p - c ) / max( fwidth( p ), vec2( 1e-4 ) ), -0.5, 0.5 );
        gl_FragColor = vec4( texture2D( src, p / srcPx ).rgb, 1.0 );
      }`,
    depthTest: false, depthWrite: false });
  upScene = new THREE.Scene(); const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), upMat); q.frustumCulled = false; upScene.add(q);
  upCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.BasicShadowMap;   // 硬邊影子：跟像素風比較搭，也比較省
  renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;        // 陰影改成按需更新：太陽格點移動或新建築上架才重畫，原地打怪 0 陰影算圖
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;                // 不做色彩空間轉換：2D 畫布 → 貼圖可以在顯示卡裡直接複製（轉 sRGB 會讓 Chrome 繞回 CPU，一幀多 26ms）
  THREE.ColorManagement.enabled = false;
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xb6cde0, 46, 94);
  cam = new THREE.PerspectiveCamera(FOV, 16 / 9, 1, 200);
  cam.position.set(0, Math.sin(PITCH), Math.cos(PITCH)); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();   // 在南邊（+Z）上方往北看
  CR.set(1, 0, 0).applyQuaternion(cam.quaternion); CU.set(0, 1, 0).applyQuaternion(cam.quaternion); CB.set(0, 0, 1).applyQuaternion(cam.quaternion);
  setSU();
  ground.at = groundAt; ground.up = groundUp; ground.flat = groundFlat; ground.shade = groundShade;
  hemi = new THREE.HemisphereLight(0xc2e2ff, 0x4b5c34, 1.55); scene.add(hemi);
  sun = new THREE.DirectionalLight(0xfff0cc, 2.35); sun.castShadow = true;
  const shSize = isTouch ? 512 : 1024;                                   // 手機陰影貼圖 512×512：硬邊像素影反而更復古，GPU 陰影面積降為 1/4
  shTex = 48 / shSize; sun.shadow.mapSize.set(shSize, shSize); const sc = sun.shadow.camera; sc.left = sc.bottom = -24; sc.right = sc.top = 24; sc.near = 1; sc.far = 120; sun.shadow.bias = -.0018;
  sun.position.set(-14, 25, 10); sun.target.position.set(0, 0, 0);
  scene.add(sun); scene.add(sun.target);
  const maxPts = isTouch ? 3 : 6;                                        // 手機點光源減至 3 盞，像素著色器光照迴圈直接少一半
  for (let i = 0; i < maxPts; i++) { const p = new THREE.PointLight(0xffa050, 0, 8, 1.4); scene.add(p); pts.push(p); }   // 固定燈數（電腦 6 / 手機 3），shader 不用重編
  // 預先編譯所有會用到的 3D 主通道與陰影深度 Shader：
  // · 每個假物件的 receiveShadow / castShadow / 頂點色維度（3 vs 4）/ InstancedMesh 必須跟實際物件完全一致，three.js 才不會另外生一份新 Shader
  // · 假材質要留在 warmKeep 不能 dispose()：three.js 在材質 dispose 且沒有其他使用者時會直接刪掉對應的 WebGLProgram，等於白編
  const gCol4 = quadGeo.clone(); gCol4.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16), 4));   // 角色／殘影用 4 通道頂點色（USE_COLOR_ALPHA）
  const gCol3 = quadGeo.clone(); gCol3.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3));   // 懸崖石塊用 3 通道頂點色（USE_COLOR）
  const wTex = new THREE.MeshLambertMaterial({ map: WHITE });
  const wFade = new THREE.MeshLambertMaterial({ map: WHITE, transparent: true, opacity: .36, depthWrite: false });
  const wChimFade = new THREE.MeshLambertMaterial({ color: 0x723e32, transparent: true, opacity: .36, depthWrite: false });
  const wWinFade = new THREE.MeshBasicMaterial({ color: 0xffd678, transparent: true, opacity: .36, depthWrite: false });
  const wBill = depthBias(new THREE.MeshLambertMaterial({ map: WHITE, transparent: true, alphaTest: .5, premultipliedAlpha: true, shadowSide: THREE.DoubleSide }), OBJ_BIAS, true, true);
  const wBillFade = depthBias(new THREE.MeshLambertMaterial({ map: WHITE, transparent: true, opacity: .36, alphaTest: .05, depthWrite: false, premultipliedAlpha: true, shadowSide: THREE.DoubleSide }), OBJ_BIAS, true, true);
  const wProp = depthBias(new THREE.MeshLambertMaterial({ map: WHITE, alphaTest: 0, premultipliedAlpha: true, side: THREE.FrontSide, shadowSide: THREE.FrontSide }), ENT_BIAS);
  const wPropCut = depthBias(new THREE.MeshLambertMaterial({ map: WHITE, alphaTest: .5, premultipliedAlpha: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }), ENT_BIAS);
  warmKeep.push(wTex, wFade, wChimFade, wWinFade, wBill, wBillFade, wProp, wPropCut);
  const addW = (m: THREE.Mesh, cast: boolean, recv: boolean) => { m.position.set(0, -999, 0); m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = recv; scene.add(m); return m; };
  const addWI = (geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean, recv: boolean) => {
    const im = new THREE.InstancedMesh(geo, mat, 1); im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -999, 0)); return addW(im, cast, recv) as THREE.InstancedMesh;
  };
  const warmObjs: THREE.Mesh[] = [
    addW(new THREE.Mesh(gCol4, entMat(WHITE, false)), false, false),     // 角色／怪／殘影／粒子（不接影、不投影、RGBA 頂點色）
    addW(new THREE.Mesh(gCol4, entMat(WHITE, true)), false, false),      // 發光（Additive）角色特效
    addW(new THREE.Mesh(gCol4, gfxMat()), false, false),                 // 貼地的特效（蓄力圈、魔法陣，不受光照）
    addW(new THREE.Mesh(quadGeo, wTex), true, true),                     // 地形、岩壁、房子牆／屋頂／山牆、石造地標（接影＋投影）
    addW(new THREE.Mesh(quadGeo, chimneyMat), true, true),               // 煙囪、純色地標（接影＋投影）
    addW(new THREE.Mesh(quadGeo, chimneyMat), false, false),             // 風車葉片等不接影純色物件
    addW(new THREE.Mesh(gCol3, rockMat), false, true),                   // 懸崖落石（RGB 頂點色、接影）
    addW(new THREE.Mesh(quadGeo, winGlowMat), false, false),             // 房子發光窗、地標發光塊
    addW(new THREE.Mesh(quadGeo, wFade), true, true),                    // 房子遮擋半透明（有貼圖的牆／屋頂）
    addW(new THREE.Mesh(quadGeo, wChimFade), false, true),               // 房子遮擋半透明（煙囪）
    addW(new THREE.Mesh(quadGeo, wWinFade), false, false),               // 房子遮擋半透明（發光窗）
    addW(new THREE.Mesh(standGeo, wBillFade), true, false),              // 遮擋半透明的樹（立牌、投影、不接影）
    addWI(standGeo, wBill, true, false),                                 // 樹立牌合批（InstancedMesh、alphaTest 投影、不接影）
    addWI(quadGeo, wProp, true, true),                                   // 3D 小物件實心面（石柱／石頭／箱子，InstancedMesh 投影＋接影）
    addWI(quadGeo, wPropCut, true, true),                                // 3D 小物件挖空面（墓碑正面，InstancedMesh alphaTest 投影＋接影）
    addWI(footGeo, footMat, false, false),                               // 樹腳下的接觸影子（躺平的半透明貼片，InstancedMesh、不受光）
  ];
  renderer.compile(scene, cam); renderer.compile(upScene, upCam);
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);   // 真的跑一次主通道＋陰影通道，把所有影子用深度 Shader 也一次編完
  for (const m of warmObjs) { scene.remove(m); if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose(); }
  gCol4.dispose(); gCol3.dispose();
  renderer.shadowMap.needsUpdate = true;
  ready = true;
  if (location.search.includes('lab')) (window as any).__t3 = { scene, renderer, sun, inst, cam };   // ?lab 除錯用
}

/* ---------- 分幀貼圖預熱：只在空閒幀靜靜預熱主角各姿勢（每幀最多 1 張），避免翻滾／白閃時首次上傳微頓 ---------- */
let warmQueue: HTMLCanvasElement[] | null = null, warmIdx = 0;
function buildWarmQueue(): HTMLCanvasElement[] {
  const q: HTMLCanvasElement[] = [], seen = new Set<HTMLCanvasElement>();
  const add = (img: any) => { if (img && img.width && img.height && !seen.has(img) && !texOf.has(img)) { seen.add(img); q.push(img); } };
  const addSp = (sp: any) => { if (!sp) return; add(sp.n); add(sp.f); add(sp.wn); add(sp.wf); add(sp.pn); add(sp.pf); };
  for (const fr of (HERO.walk || [])) addSp(fr);
  for (const fr of (HERO.roll || [])) addSp(fr);
  for (const k in POSEC) addSp(POSEC[k]);                               // 攻擊、施法等姿勢（art/hero.ts 的 heroPose）：以前沒預熱，第一次攻擊才上傳
  return q;
}
export function warmupTick() {
  if (!G.spritesWarm) return;                                           // 等圖都在空閒時畫好再建清單：不然建清單那一幀會把所有圖一次畫出來
  if (!warmQueue) warmQueue = buildWarmQueue();
  while (warmIdx < warmQueue.length) {
    const img = warmQueue[warmIdx++];
    if (!img || texOf.has(img)) continue;
    renderer.initTexture(texFor(img));
    break;
  }
}
export let shTex = 48 / 1024;                                                  // 一格陰影像素在地上多寬（格）
