/* three.js 模式（網址加 ?three，或 ?lab 的「3D」按鈕）：遊戲邏輯完全不動，只換掉畫面。
   - 地形：每 16×16 格一塊網格，懸崖 / 牆往上長、水往下凹，頂面貼原本的地形圖（world/chunks.ts 的 groundChunk）
   - 房子：實心 3D 牆面＋斜屋頂＋煙囪＋發光窗戶（延用 tileArt.ts 的 houseArt 貼圖，不是扁紙片）
   - 樹、石頭、大樹：原本的圖做成面向鏡頭的紙片（InstancedMesh 合批）；草地加上會隨風和踩踏晃動的 3D 小草
   - 遠景地標：在關鍵地點放高聳 3D 結構（巨劍碑、古橋拱門、風車塔、斷塔、方尖碑、巨獸肋骨），打破審美疲勞
   - 角色、怪、營火、火把、殘影：攔截原本的 drawImage / fillRect，每張原圖只上傳一次，每幀只送頂點
   - 鏡頭：傳說對決式，在主角正南方往北看、往下 54°、輕微透視（近大遠小）；主角附近固定 1:1 像素縮放＋小數像素平滑移動
     鏡頭朝北 → 畫面的上下左右就是世界的北南西東；越南邊（y 越大）離鏡頭越近
   - 光影：依 9 個地區做強烈冷暖分區與霧氣，營火與火把在暗區會跳動發光
   單位：1 格 = 1 單位（= 16 世界像素）。世界 (x, y) → 3D (x/16, 高度, y/16)，y 往南 = +Z */
import * as THREE from 'three';
import { ECO, F, LH, LW, SCALE, cv, ctx, isTouch, setSnap } from '../core/canvas';
import { G } from '../core/state';
import { BIGT, CLIFF, HOUSE, HOUSES, LAVA, MH, MW, ROAD, RWALL, TREE, TS, WATER, hgt, map, reg } from '../world/map';
import { AR, TA } from '../world/gen';
import { HOUSE_ROOFS, bakeObjectHD, houseWallArt, objectKey } from '../world/tileArt';
import { CH, dirtyChunks, groundBake, groundReady, mapVer } from '../world/chunks';
import { gpuBake, gpuOK, gpuRelease } from './gpuGround';
import { FACE_TILES, FACE_V, cliffOpt, faceMat, rockGeo, rockMat, roughTile, roughTileGeo } from './cliff3d';
import { HERO, POSEC } from '../art/hero';
import { iso, perf, three } from './isoState';
import { RectPath, fxOpt, ground } from './groundAt';
import { isPropKey, propOf, type MkMat } from './props3d';

const U = 1 / TS;                                                      // 世界像素 → 3D 單位
const PITCH = 54 * Math.PI / 180, FOV = 30;                             // 鏡頭往下看 54°、上下視角 30°（透視比傳說對決弱一點，像素比較不會變形）
let camDist = 28;                                                      // 鏡頭離主角多遠：依畫面高度算，讓主角那一圈剛好 1 世界像素 = 1 畫面像素
/* 畫質＋像素對齊＋不抖動：美術解析度是 AR=3（1 世界像素 = 3 美術像素），所以最低固定 RS=3（完整 1:1 保留每顆像素、不掉點）；
   關閉省電且螢幕夠細時開 2× 整數超採樣（RS=6），角色像素零歪斜且 3D 建築邊緣銳利。最後由 upMat 銳利放大到螢幕實體像素（見 rt 的說明） */
let curRS = 3, curRP = U / 3;                                          // curRS = 1 世界像素畫成幾個 3D 像素；curRP = 1 個 3D 像素對應幾個 3D 單位
const wantRS = () => {
  if (ECO || isTouch) return 3;                                          // 手機一律 1:1：2× 超採樣要算 4 倍的像素，又燙又耗電，小螢幕也看不出差別
  const phys = Math.round(SCALE * Math.max(1, Math.min(3, window.devicePixelRatio || 1)));
  return phys >= 6 ? 6 : 3;
};
const CR = new THREE.Vector3(), CU = new THREE.Vector3(), CB = new THREE.Vector3();   // 鏡頭的右、上、後方向
function snapV(v: THREE.Vector3) { const r = Math.round(v.dot(CR) / curRP) * curRP, u = Math.round(v.dot(CU) / curRP) * curRP, b = v.dot(CB); return v.copy(CR).multiplyScalar(r).addScaledVector(CU, u).addScaledVector(CB, b); }
/* 立牌（角色、怪、營火、樹、石柱…）怎麼擺（docs/11-30討論.md 第三、四章）
   · 腳底釘在地面上真正的那一點：鏡頭怎麼動，腳都黏在同一塊地上，不會「飄」
   · 「不要插進地面」只在深度上讓一點（depthBias），畫面上的位置完全不動。
     以前是把整張圖往鏡頭推，沒有透視時看不出來；透視鏡頭下推過的圖比地面移動得快，看起來在地上滑
   · stand.mode（立牌往北仰多少，0° = 直立、54° = 正對鏡頭）：
     'half' = 半立，往後仰 27°（預設，12/1 使用者看過範例圖定案）：像站在地上、影子落在東北，只要拉高 1/cos27° ≈ 1.12 倍，
              畫面上下緣幾乎不變形；
     'up'   = 直立：拉高 1/cos54° ≈ 1.7 倍，畫面下緣被壓扁約 40%、上緣被拉長約 32%；
     'cam'  = 正對鏡頭：像素完全不變形，但像貼紙、影子幾乎看不到。
     ?lab 可以輪流切換；網址 ?bill=up / ?bill=cam 一開始就是那一種。
     石柱、石頭、箱子、墓碑不是立牌，是真的 3D（props3d.ts） */
type StandMode = 'half' | 'up' | 'cam';
export const stand = { mode: (({ up: 'up', cam: 'cam' } as Record<string, StandMode>)[new URLSearchParams(location.search).get('bill') ?? ''] ?? 'half') as StandMode };
export const STAND_LEAN: Record<StandMode, number> = { half: 27 * Math.PI / 180, up: 0, cam: PITCH };
const SU = new THREE.Vector3();                                          // 立牌的「上」方向（長度 = 1 世界像素在主角那一圈看起來的高度）
const LEAN_Q = new THREE.Quaternion(), XAX = new THREE.Vector3(1, 0, 0);
/** 往北仰 θ 的立牌：上方向 (0, cosθ, -sinθ)，鏡頭只看得到它的 cos(54° - θ)，所以拉長 1/cos(54° - θ)，主角附近看起來跟原圖一樣高 */
function setSU() {
  if (stand.mode === 'cam') { SU.copy(CU); return; }
  const th = STAND_LEAN[stand.mode];
  SU.set(0, Math.cos(th), -Math.sin(th)).multiplyScalar(1 / Math.cos(PITCH - th)); LEAN_Q.setFromAxisAngle(XAX, -th);
}
/** 只改深度、不改畫面位置：每個頂點沿著「它跟鏡頭的連線」往鏡頭靠 tiles 格再算深度（畫面上的 x、y 不變） */
/** cap = 立牌（角色、怪、樹）用：光只能讓它變暗，不能比原圖亮。
    原本整體調亮到跟 2D 一樣（地面為準），但立牌的法線朝鏡頭、照到的太陽比地面多，淺色的地方（劍身、白衣服）會衝到全白、看起來在發光。
    暗處、夜晚照樣變暗，營火的光最多把它照回原圖的顏色（跟 2D 一樣：2D 的角色永遠是原圖的顏色，只會被蓋暗） */
/** order = 同一排的立牌（樹）：兩棵在同一個平面上，誰在前面只差浮點誤差，交界會一格一格亂跳（z-fighting）。
    照世界 x 多讓一點點深度：東邊的在前面（跟 2D 一樣後畫的蓋上去）。用「離鏡頭幾格」算，繞回去的地方在 64 格外，看不到 */
const ordX = { value: 0 };
function depthBias<M extends THREE.Material>(m: M, tiles: number, cap = false, order = false): M {
  m.onBeforeCompile = sh => {
    if (order) sh.uniforms.ordX = ordX;
    const ord = !order ? '' : `
	#ifdef USE_INSTANCING
	  float ox = ( modelMatrix * instanceMatrix[3] ).x;
	#else
	  float ox = modelMatrix[3].x;
	#endif
	  tb += ( mod( ox - ordX + 64.0, 128.0 ) - 64.0 ) * 0.002;`;          // 每往東 1 格多讓 0.002 格：畫面裡的樹差不到 ±0.05 格，不影響跟角色的前後
    sh.vertexShader = (order ? 'uniform float ordX;\n' : '') + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
	{ float dl = max( length( mvPosition.xyz ), 1e-3 ), tb = ${tiles.toFixed(3)};${ord}
	  vec4 bq = projectionMatrix * vec4( mvPosition.xyz * max( 0.05, 1.0 - tb / dl ), 1.0 );
	  gl_Position.z = bq.z / bq.w * gl_Position.w; }`);
    if (cap) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight = min( outgoingLight, diffuseColor.rgb );
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'db' + tiles + (cap ? 'c' : '') + (order ? 'o' : '');
  return m;
}
const ENT_BIAS = 1.2, OBJ_BIAS = .4;                                     // 角色腳下會畫影子、光圈（在腳底下面），要讓多一點；物件的圖幾乎沒有在腳底下面的部分
let renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera;
/* 3D 場景先畫在暫存圖 rt（1 世界像素 = curRS 個 3D 像素），再用 upMat 銳利放大到螢幕原生解析度。
   以前是交給瀏覽器用「最近像素」放大：倍數不是整數（例如 8/3）時每個 3D 像素輪流變 2 格、3 格寬，
   一走路樹和懸崖的邊就跟著一直變形 */
let rt: THREE.WebGLRenderTarget, upMat: THREE.ShaderMaterial, upScene: THREE.Scene, upCam: THREE.OrthographicCamera;
let sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight;
const pts: THREE.PointLight[] = [];
const warmKeep: THREE.Material[] = [];                                   // 預編譯用的材質不 dispose，讓 three.js 保留對應的 WebGLProgram 不被刪掉
let ready = false;

/* 各地區強烈的 3D 光影與霧氣分區（切換地區時平滑過渡） */
type BiomeLight = { sunCol: number; sunInt: number; sunOff: [number, number, number]; skyCol: number; gndCol: number; hemiInt: number; fogCol: number; fogN: number; fogF: number; ptBoost: number; lantern: number };
const BIOME_3D: Record<string, BiomeLight> = {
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
function lum3(sky: THREE.Color, hi: number, sc: THREE.Color, si: number) { const l = (c: THREE.Color) => .3 * c.r + .59 * c.g + .11 * c.b; return (hi * l(sky) + si * l(sc) * .6) / Math.PI; }
const PLAINS_K = (() => { const P = BIOME_3D.plains; return lum3(new THREE.Color(P.skyCol), P.hemiInt, new THREE.Color(P.sunCol), P.sunInt) / (1 - .06); })();   // 平原（2D amb .06）的亮度當基準
const curL = {
  sunCol: new THREE.Color(0xfff0cc), skyCol: new THREE.Color(0xc2e2ff), gndCol: new THREE.Color(0x4b5c34), fogCol: new THREE.Color(0xb6cde0),
  sunInt: 2.35, hemiInt: 1.55, fogN: 46, fogF: 94, ptBoost: 1, lantern: 0, sx: -14, sy: 25, sz: 10, init: false,
};
const tgtCol = new THREE.Color();

function init() {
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
  ground.at = groundAt; ground.up = groundUp; ground.flat = groundFlat;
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
/* ---------- ?lab 效能實驗：一次關一樣，看是哪一樣在拖慢手機（只給測試用，正式遊戲全部是 true） ----------
   shadow = 太陽影子（shadow map）；pts = 火把、營火的點光源；lit = 打光材質（false 就換成不算光的 MeshBasicMaterial，顏色直接用貼圖原色）；
   blend = 紙片的半透明混色（false 就改走不透明那一批：不混色、不用排前後，只剩挖空） */
export const fx3 = { shadow: true, pts: true, lit: true, blend: true };
const basicOf = new WeakMap<THREE.Material, THREE.Material>(), litOf = new WeakMap<THREE.Material, THREE.Material>();   // 原本的材質 ↔ 不打光的版本
const muted = new Set<THREE.Material>();                                // 被「關混色」暫時改成不透明的材質（開回來要還原）
let fxSwapped = false;
function asBasic(m: THREE.Material): THREE.Material {
  if (!(m as any).isMeshLambertMaterial) return m;
  let b = basicOf.get(m); if (b) return b;
  const s = m as THREE.MeshLambertMaterial;
  b = new THREE.MeshBasicMaterial({ map: s.map, color: s.color, vertexColors: s.vertexColors, transparent: s.transparent || muted.has(s), opacity: s.opacity, alphaTest: s.alphaTest,
    depthWrite: s.depthWrite, side: s.side, premultipliedAlpha: s.premultipliedAlpha, blending: s.blending, fog: s.fog,
    polygonOffset: s.polygonOffset, polygonOffsetFactor: s.polygonOffsetFactor, polygonOffsetUnits: s.polygonOffsetUnits });
  b.onBeforeCompile = s.onBeforeCompile; b.customProgramCacheKey = s.customProgramCacheKey;   // 立牌的 depthBias 也要跟著
  basicOf.set(m, b); litOf.set(b, m); return b;
}
function fxMat(m: THREE.Material): THREE.Material {
  let o = litOf.get(m) ?? m;                                            // 先換回原本的材質，再照現在的開關換
  if (!fx3.lit) o = asBasic(o);
  if (!fx3.blend && o.transparent && o.alphaTest > 0 && o.blending === THREE.NormalBlending && o.depthWrite) { o.transparent = false; o.needsUpdate = true; muted.add(o); }
  return o;
}
function applyFx3() {
  sun.castShadow = fx3.shadow;
  if (renderer.shadowMap.enabled !== fx3.shadow) { renderer.shadowMap.enabled = fx3.shadow; renderer.shadowMap.needsUpdate = true; }
  for (const p of pts) p.visible = fx3.pts;                             // 看不見的燈不會進 shader 的光照迴圈
  if (fx3.blend && muted.size) { for (const m of muted) { m.transparent = true; m.needsUpdate = true; } muted.clear(); }
  const need = !fx3.lit || !fx3.blend;
  if (!need && !fxSwapped) return;                                      // 平常（全開）什麼都不做，不影響正式遊戲
  scene.traverse(o => { const mm = o as THREE.Mesh; if (!mm.isMesh) return;
    if (Array.isArray(mm.material)) { const a = mm.material; for (let i = 0; i < a.length; i++) a[i] = fxMat(a[i]); } else mm.material = fxMat(mm.material); });
  fxSwapped = need;
}
/* 像素抗鋸齒取樣：貼圖用線性過濾，但取樣點吸到最近的像素中心，只在像素交界那不到 1 個螢幕像素的地方混色。
   效果 = 像素一樣銳利，可是放大倍率不是整數、或鏡頭小數移動時，像素邊緣不會一格寬一格窄地閃（透視鏡頭一定會遇到）。
   遊戲裡所有 3D 貼圖都是像素圖，所以直接改 three.js 共用的取樣程式 */
THREE.ShaderChunk.map_fragment = THREE.ShaderChunk.map_fragment.replace('vec4 sampledDiffuseColor = texture2D( map, vMapUv );', `
	vec2 pxSz = vec2( textureSize( map, 0 ) ), pxUv = vMapUv * pxSz, pxC = floor( pxUv + 0.5 );
	pxUv = pxC + clamp( ( pxUv - pxC ) / max( fwidth( pxUv ), vec2( 1e-4 ) ), -0.5, 0.5 );
	vec4 sampledDiffuseColor = textureGrad( map, pxUv / pxSz, dFdx( vMapUv ), dFdy( vMapUv ) );`);
function px<T extends THREE.Texture>(t: T): T { t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = true; return t; }   // 紙片角色／樹：正對鏡頭 1:1 銳利像素
/** 斜著看的 3D 表面（地形、屋頂、建築牆面、石碑）：放大用像素抗鋸齒取樣，縮小啟用 Mipmap＋非等向過濾消掉遠處草地的噪點 */
function px3d<T extends THREE.Texture>(t: T): T {
  t.magFilter = THREE.LinearFilter;
  if (renderer && renderer.capabilities.isWebGL2) {
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  } else {
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
  }
  t.colorSpace = THREE.NoColorSpace;
  t.premultiplyAlpha = true;
  return t;
}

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
const hOf = (i: number) => { const t = map[i]; return t === RWALL ? rwallH(i) : t === CLIFF ? 10 + Math.min(6, hgt[i]) * 5 : t === WATER || t === LAVA ? -3 : 0; };   // 世界像素
const terr = new Map<number, THREE.Mesh>();
const terrH = new Float32Array(CH * CH), terrUsed = new Uint8Array(CH * CH);
function terrainChunk(gx: number, gy: number) {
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

/* ---------- 實心 3D 建築（房子不再是扁紙片：實心牆面 + 斜屋頂 + 煙囪 + 暗處會發光的暖黃窗） ---------- */
const houseMeshes = new Map<number, THREE.Group>();
const houseFadeState = new Map<number, { faded: boolean; orig: THREE.Material[]; ghost?: THREE.Material[] }>();
/** 房子遮擋切換：首次被主角走到背後才懶建該棟專屬半透明材質（不污染其他共用材質的房子） */
function setHouseFaded(idx: number, grp: THREE.Group, fade: boolean) {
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
const winGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd678 });
const chimneyMat = new THREE.MeshLambertMaterial({ color: 0x723e32 });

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
function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
function buildHouse3D(idx: number): THREE.Group {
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

/* ---------- 遠景高聳 3D 地標（不改地圖碰撞、純 3D 場景結構，讓探索有明確的視覺焦點） ---------- */
type LandmarkSpec = { id: string; tx: number; ty: number; kind: 'sword' | 'arch' | 'windmill' | 'tower' | 'obelisk' | 'ribs' | 'spire'; col?: number; glow?: number };
const LANDMARK_SPECS: LandmarkSpec[] = [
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
const landmarkMeshes = new Map<string, { g: THREE.Group; spin?: THREE.Object3D; tx: number; ty: number }>();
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
function buildLandmark(sp: LandmarkSpec) {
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

/* ---------- 樹、石頭、大樹：紙片（含主角背後遮擋半透明） ---------- */
type Bill = { tex: THREE.Texture; mat: THREE.MeshLambertMaterial; fadeMat?: THREE.MeshLambertMaterial; w: number; h: number; fx: number; fy: number };   // fx, fy = 圖上「腳底」的位置（美術像素）
const bills = new Map<string, Bill>();
function objBill(tx: number, ty: number, key: string): Bill {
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
const propMat: MkMat = (c, cutout) => depthBias(new THREE.MeshLambertMaterial({ map: px3d(new THREE.CanvasTexture(c)), alphaTest: cutout ? .5 : 0, premultipliedAlpha: true,
  side: cutout ? THREE.DoubleSide : THREE.FrontSide, shadowSide: cutout ? THREE.DoubleSide : THREE.FrontSide }), ENT_BIAS);
function billFadeMat(b: Bill) {
  if (!b.fadeMat) b.fadeMat = depthBias(new THREE.MeshLambertMaterial({ map: b.tex, transparent: true, opacity: .36, alphaTest: .05, depthWrite: false, premultipliedAlpha: true, shadowSide: THREE.DoubleSide }), OBJ_BIAS, true, true);
  return b.fadeMat;
}
const inst = new Map<string, { m: THREE.InstancedMesh; cap: number; prop?: boolean }>();
const occPool: THREE.Mesh[] = [];
const occSet = new Set<number>();
let lastOccSig = '';
const quadGeo = new THREE.PlaneGeometry(1, 1);
/* 直立的立牌用：法線不朝南，而是跟面向鏡頭時一樣（CB），太陽照起來的亮度才不會因為切換而變暗 */
const standGeo = (() => { const g = new THREE.PlaneGeometry(1, 1), n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, Math.sin(PITCH), Math.cos(PITCH));
  return g; })();
const billGeo = () => stand.mode === 'cam' ? quadGeo : standGeo;
/** 物件立牌的中心、旋轉、大小：腳底 (fx, fy)（世界像素）釘在地上 */
function billPose(b: Bill, fx: number, fy: number) {
  const s = U / AR, ox = (b.w / 2 - b.fx) * s, oy = (b.fy - b.h / 2) * s;
  snapV(p3.set(fx * U, 0, fy * U).addScaledVector(CR, ox).addScaledVector(SU, oy));
  sc3.set(b.w * s, b.h * s * SU.length(), 1);
  return stand.mode === 'cam' ? cam.quaternion : LEAN_Q;
}

/* ---------- 角色、怪：攔截原本的畫法，直接變成 3D 的小方塊（不用每幀上傳圖） ----------
   畫角色的程式幾乎只用 drawImage（貼一張事先畫好的圖）和 fillRect（色塊）。畫角色的時候把這兩個指令換掉：
   不真的畫，而是記下「哪張圖、四個角在哪、透明度」，在 3D 裡用同一個位置畫出來。
   每張圖只在第一次出現時上傳（走路的每一格、每把武器、每隻怪），之後每一幀只送位置 → 幾十 KB，不是幾百 MB。
   攔不到的指令（少數的路徑、文字）照常畫在疊在上面的 2D 畫布，位置一樣對得上 */
type Batch = { pos: number[]; uv: number[]; col: number[]; n: number; tex: THREE.Texture; add: boolean; fx?: boolean };
const texOf = new WeakMap<object, THREE.Texture>();
const matNorm = new WeakMap<THREE.Texture, THREE.MeshLambertMaterial>();   // 全域共用材質（避免每個 pool 各自建一份、越積越多）
const matAdd = new WeakMap<THREE.Texture, THREE.MeshBasicMaterial>();
const WHITE = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();
const batches = new Map<THREE.Texture, Batch>(), addBatches = new Map<THREE.Texture, Batch>(), fxBatches = new Map<THREE.Texture, Batch>();   // fx = 貼地的特效（不受光照，見 groundFlat）
let fxMatV: THREE.Material;
/** 貼地特效的材質：不受光照（光圈、魔法陣是發光的，用立牌的打光會變暗變灰），深度跟角色一樣讓 ENT_BIAS，前後關係照幾何 */
const gfxMat = () => fxMatV ??= depthBias(new THREE.MeshBasicMaterial({ map: WHITE, vertexColors: true, transparent: true, alphaTest: .02, side: THREE.DoubleSide, premultipliedAlpha: true }), ENT_BIAS);
const batchPool: Batch[] = []; let batchUsed = 0;
let entCount = 0, upBytes = 0;
const cur = { x: 0, y: 0, ox: 0, oy: 0, q: 0, foot: new THREE.Vector3() };
const colorCache = new Map<string, number[] | null>();
function texFor(img: any) {
  let t = texOf.get(img); if (t) return t;
  t = px(new THREE.CanvasTexture(img)); texOf.set(img, t); upBytes += (img.width * img.height * 4) || 0;   // 第一次見到這張圖：上傳一次
  return t;
}
function entMat(tex: THREE.Texture, add: boolean): THREE.Material {
  if (add) {
    let m = matAdd.get(tex);
    if (!m) matAdd.set(tex, m = depthBias(new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true }), ENT_BIAS));
    return m;
  }
  let m = matNorm.get(tex);
  if (!m) matNorm.set(tex, m = depthBias(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, transparent: true, alphaTest: .02, side: THREE.DoubleSide, premultipliedAlpha: true }), ENT_BIAS, true));
  return m;
}
function cssColor(s: string): number[] | null {                         // '#rrggbb' 或 'rgba(r, g, b, a)' → [r, g, b, a]（0~1），結果快取
  let c = colorCache.get(s); if (c !== undefined) return c;
  if (s[0] === '#' && s.length === 7) c = [parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255, 1];
  else if (s[0] === '#' && s.length === 4) c = [parseInt(s[1], 16) / 15, parseInt(s[2], 16) / 15, parseInt(s[3], 16) / 15, 1];
  else { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) c = null; else { const v = m[1].split(',').map(Number); c = [v[0] / 255, v[1] / 255, v[2] / 255, v.length > 3 ? v[3] : 1]; } }
  if (colorCache.size < 512) colorCache.set(s, c);
  return c;
}
function getBatch(tex: THREE.Texture, add: boolean, fx = false): Batch {
  const map = fx ? fxBatches : add ? addBatches : batches; let B = map.get(tex); if (B) return B;
  B = batchPool[batchUsed++];
  if (!B) { B = { pos: [], uv: [], col: [], n: 0, tex, add, fx }; batchPool.push(B); }
  else { B.pos.length = 0; B.uv.length = 0; B.col.length = 0; B.n = 0; B.tex = tex; B.add = add; B.fx = fx; }
  map.set(tex, B); return B;
}
const WHITE_COL = [1, 1, 1, 1];
/* 追蹤畫布變換有沒有被改過：大多數 fillRect / drawImage（血條、圖示、小怪、火苗）都沒旋轉縮放，直接跳過 ctx.getTransform() 省掉大量 DOMMatrix 分配 */
const ctxP = CanvasRenderingContext2D.prototype;
let tMod = false; const tStack: boolean[] = [];
function shimSave() { tStack.push(tMod); ctxP.save.call(ctx); }
function shimRestore() { tMod = tStack.pop() ?? false; ctxP.restore.call(ctx); }
function shimTranslate(x: number, y: number) { tMod = true; ctxP.translate.call(ctx, x, y); }
function shimRotate(a: number) { tMod = true; ctxP.rotate.call(ctx, a); }
function shimScale(x: number, y: number) { tMod = true; ctxP.scale.call(ctx, x, y); }
function shimTransform(a: number, b: number, c: number, d: number, e: number, f: number) { tMod = true; ctxP.transform.call(ctx, a, b, c, d, e, f); }
function shimSetTransform(...a: any[]) { tMod = true; (ctxP.setTransform as any).apply(ctx, a); }

/** 一個四邊形：四個角是「這次 drawImage / fillRect 在 2D 畫布上的位置」，換成 3D 裡角色紙片上的位置 */
function addQuad(tex: THREE.Texture, dx: number, dy: number, w: number, h: number, u0: number, v0: number, u1: number, v1: number, col: number[]) {
  const add = ctx.globalCompositeOperation === 'lighter';
  const B = getBatch(tex, add), z = cur.q++ * .002;                       // 後畫的稍微往鏡頭靠（每個角色從 0 開始算，避免角色一多往前凸穿牆）
  let sx0: number, sy0: number, dwx: number, dwy: number, dhx: number, dhy: number;
  if (!tMod) {                                                            // 快路徑：未旋轉／縮放，零 DOMMatrix 分配
    sx0 = dx - cur.x; sy0 = dy - cur.y; dwx = w; dwy = 0; dhx = 0; dhy = h;
  } else {
    const m = ctx.getTransform(), invF = 1 / F;
    sx0 = (m.a * dx + m.c * dy + m.e) * invF - cur.ox; sy0 = (m.b * dx + m.d * dy + m.f) * invF - cur.oy;
    dwx = m.a * w * invF; dwy = m.b * w * invF; dhx = m.c * h * invF; dhy = m.d * h * invF;
  }
  const fx = cur.foot.x + CB.x * z, fy = cur.foot.y + CB.y * z, fz = cur.foot.z + CB.z * z;
  const rx = CR.x * U, ry = CR.y * U, rz = CR.z * U, ux = -SU.x * U, uy = -SU.y * U, uz = -SU.z * U;
  const sx1 = sx0 + dwx, sy1 = sy0 + dwy, sx2 = sx1 + dhx, sy2 = sy1 + dhy, sx3 = sx0 + dhx, sy3 = sy0 + dhy;
  B.pos.push(
    fx + rx * sx0 + ux * sy0, fy + ry * sx0 + uy * sy0, fz + rz * sx0 + uz * sy0,
    fx + rx * sx1 + ux * sy1, fy + ry * sx1 + uy * sy1, fz + rz * sx1 + uz * sy1,
    fx + rx * sx2 + ux * sy2, fy + ry * sx2 + uy * sy2, fz + rz * sx2 + uz * sy2,
    fx + rx * sx3 + ux * sy3, fy + ry * sx3 + uy * sy3, fz + rz * sx3 + uz * sy3,
  );
  B.uv.push(u0, 1 - v0, u1, 1 - v0, u1, 1 - v1, u0, 1 - v1);
  // 材質開了 premultipliedAlpha：頂點色也要先乘上透明度，半透明和發光（lighter）淡出才會正確
  const a = col[3] * ctx.globalAlpha, r = col[0] * a, g = col[1] * a, b = col[2] * a;
  B.col.push(r, g, b, a, r, g, b, a, r, g, b, a, r, g, b, a);
  B.n++;
}
let capUsed2d = false;
const realFill = (x: number, y: number, w: number, h: number) => { capUsed2d = true; ctxP.fillRect.call(ctx, x, y, w, h); };   // 原本的 fillRect（攔截時蓋在 ctx 自己身上，原本的還在 prototype）
function shimPathFill(...a: any[]) { capUsed2d = true; (ctxP.fill as any).apply(ctx, a); }
function shimPathStroke(...a: any[]) { capUsed2d = true; (ctxP.stroke as any).apply(ctx, a); }
function shimFillText(...a: any[]) { capUsed2d = true; (ctxP.fillText as any).apply(ctx, a); }
function shimDraw(img: any, ...a: number[]) {
  const W = img.width, H = img.height; if (!W || !H) return;
  let sx = 0, sy = 0, sw = W, sh = H, dx: number, dy: number, dw: number, dh: number;
  if (a.length === 2) { dx = a[0]; dy = a[1]; dw = W; dh = H; } else if (a.length === 4) { dx = a[0]; dy = a[1]; dw = a[2]; dh = a[3]; } else { [sx, sy, sw, sh, dx, dy, dw, dh] = a; }
  addQuad(texFor(img), dx, dy, dw, dh, sx / W, sy / H, (sx + sw) / W, (sy + sh) / H, WHITE_COL);
}
function shimFill(x: number, y: number, w: number, h: number) {
  const c = typeof ctx.fillStyle === 'string' ? cssColor(ctx.fillStyle) : null;
  if (!c) return realFill(x, y, w, h);                                    // 漸層之類的：照常畫在 2D 疊圖
  addQuad(WHITE, x, y, w, h, 0, 0, 1, 1, c);
}
/** 照 3D 鏡頭的實際投影（主角腳下）把世界方向換成畫面方向 */
export function scrAng3(a: number) { const c = Math.cos(a), s = Math.sin(a); return Math.atan2(ov.b * c + ov.d * s, ov.a * c + ov.c * s); }
/** render.ts 呼叫：畫有腳底座標的東西（角色、怪、掉落物、營火、火把、殘影、機關…）。回傳是否寫到 2D 疊圖（給 render.ts 判斷下幀是否要 clearRect） */
export function captureEnts(items: any[]): boolean {
  if (!ready) init();
  const t0 = performance.now(); batches.clear(); addBatches.clear(); fxBatches.clear(); batchUsed = 0; entCount = 0; capUsed2d = false; setSU();
  items.sort((a, b) => a.y - b.y);                                         // 鏡頭在南邊：越南邊（y 越大）越靠近鏡頭，越後畫
  ctxP.save.call(ctx);
  const cAny = ctx as any;
  cAny.drawImage = shimDraw; cAny.fillRect = shimFill;
  cAny.fill = shimPathFill; cAny.stroke = shimPathStroke; cAny.fillText = shimFillText;
  cAny.save = shimSave; cAny.restore = shimRestore; cAny.translate = shimTranslate;
  cAny.rotate = shimRotate; cAny.scale = shimScale; cAny.transform = shimTransform; cAny.setTransform = shimSetTransform;
  setSnap(false);
  try {
    for (const it of items) {
      cur.x = it.x; cur.y = it.y; cur.ox = ovX(it.x, it.y); cur.oy = ovY(it.x, it.y); cur.q = 0;
      cur.foot.set(it.x * U, 0, it.y * U);                                 // 腳底就在地面上（不往鏡頭推，見 stand 的說明）；用精準世界位置，不四捨五入
      ctxP.setTransform.call(ctx, F, 0, 0, F, F * (cur.ox - it.x), F * (cur.oy - it.y));   // 不四捨五入：轉動的部位（武器）跟身體用同一個位置
      tMod = false; tStack.length = 0;
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      const o = it.o, f0 = o?.face, fl0 = o?.flip;
      if (o) {                                                            // 面向、左右翻面換成「畫面上的方向」（照 3D 鏡頭實際角度）
        if (typeof f0 === 'number') o.face = scrAng3(f0);
        if (G.players.includes(o)) { const c = Math.cos(o.face); if (c < -.1) o.flip = true; else if (c > .1) o.flip = false; }
        else { const wd = G.me.x - o.x, sd = ov.a * (G.me.x - o.x) + ov.c * (G.me.y - o.y); if (wd * sd < 0) o.flip = !o.flip; }
      }
      try { it.f(); } finally { if (o) { o.face = f0; o.flip = fl0; } }
      entCount++;
    }
  } finally {
    delete cAny.drawImage; delete cAny.fillRect;
    delete cAny.fill; delete cAny.stroke; delete cAny.fillText;
    delete cAny.save; delete cAny.restore; delete cAny.translate;
    delete cAny.rotate; delete cAny.scale; delete cAny.transform; delete cAny.setTransform;
    setSnap(true);
    ctxP.restore.call(ctx);
  }
  perf.f.cap = performance.now() - t0; perf.cap += (perf.f.cap - perf.cap) * .05; perf.ents = entCount;
  return capUsed2d;
}
/** 3D 畫面裡的純色小方塊（浮塵、水波閃光、簡易粒子）：直接合批進 WHITE 材質，免去觸發 2D 疊圖每幀 clearRect 與合成 */
export function add3DRect(wx: number, wy: number, w: number, h: number, col: string, alpha = 1, yOff = 0, cbOff = 1.25, lift = 0) {   // lift = 沿著立牌往上抬幾個世界像素（腳底在 wy 的粒子）
  if (!ready || alpha <= .01) return;
  const c = cssColor(col); if (!c) return;
  const B = getBatch(WHITE, false);
  const cb = cbOff - 1.25;                                               // 只留「誰蓋誰」的那一點差（光暈蓋在方塊上）；不再整個往鏡頭推，深度靠材質的 depthBias
  const fx = wx * U + CB.x * cb + SU.x * U * lift, fy = yOff * U + CB.y * cb + SU.y * U * lift, fz = wy * U + CB.z * cb + SU.z * U * lift;
  const rx = CR.x * U * w, ry = CR.y * U * w, rz = CR.z * U * w;
  const ux = -SU.x * U * h, uy = -SU.y * U * h, uz = -SU.z * U * h;
  B.pos.push(
    fx, fy, fz,
    fx + rx, fy + ry, fz + rz,
    fx + rx + ux, fy + ry + uy, fz + rz + uz,
    fx + ux, fy + uy, fz + uz,
  );
  B.uv.push(0, 1, 1, 1, 1, 0, 0, 0);
  const a = c[3] * alpha, r = c[0] * a, g = c[1] * a, b = c[2] * a;
  B.col.push(r, g, b, a, r, g, b, a, r, g, b, a, r, g, b, a);
  B.n++;
}
/** 3D 畫面裡的四芒星粒子（星狼星屑、技能星光）：跟 fx.ts 的 drawStar 同形狀，直接合批進 3D，騎狼衝刺不再每幀喚醒 2D 疊圖畫布 */
export function add3DStar(wx: number, wy: number, s: number, col: string, alpha = 1, yOff = 2, cbOff = 1.3, lift = 0) {   // lift：同 add3DRect
  const a = Math.round(s); if (a < 0 || !ready || alpha <= .01) return;
  const c = cssColor(col); if (!c) return;
  const B = getBatch(WHITE, false), q = U / AR, cb = cbOff - 1.25;
  const ox = wx * U + CB.x * cb + SU.x * U * lift, oy = yOff * U + CB.y * cb + SU.y * U * lift, oz = wy * U + CB.z * cb + SU.z * U * lift;
  const push = (dx: number, dy: number, w: number, h: number, cr: number, cg: number, cb2: number, ca: number, z = 0) => {
    const fx = ox + CR.x * dx + SU.x * dy + CB.x * z, fy = oy + CR.y * dx + SU.y * dy + CB.y * z, fz = oz + CR.z * dx + SU.z * dy + CB.z * z;
    const rx = CR.x * w, ry = CR.y * w, rz = CR.z * w, ux = -SU.x * h, uy = -SU.y * h, uz = -SU.z * h;
    B.pos.push(fx, fy, fz, fx + rx, fy + ry, fz + rz, fx + rx + ux, fy + ry + uy, fz + rz + uz, fx + ux, fy + uy, fz + uz);
    B.uv.push(0, 1, 1, 1, 1, 0, 0, 0);
    B.col.push(cr, cg, cb2, ca, cr, cg, cb2, ca, cr, cg, cb2, ca, cr, cg, cb2, ca);
    B.n++;
  };
  const al = c[3] * alpha, r = c[0] * al, g = c[1] * al, b = c[2] * al, L = (2 * a + 1) * q;
  push(-a * q, 0, L, q, r, g, b, al);
  if (a >= 1) {
    push(0, a * q, q, L, r, g, b, al);
    if (a >= 3) push(-q, q, 3 * q, 3 * q, r, g, b, al);
    push(0, 0, q, q, alpha, alpha, alpha, alpha, .003);                // 白色中心（稍微往前一點蓋在十字上）
  }
}
/* 每個 pool 格子複用同一組頂點緩衝（不夠大才 2 倍擴充），法線固定面向鏡頭，不用每幀 new BufferAttribute 或重算法線 */
type EntSlot = { m: THREE.Mesh; cap: number; pos: THREE.BufferAttribute; uv: THREE.BufferAttribute; col: THREE.BufferAttribute };
const pool: EntSlot[] = [];
function growSlot(s: EntSlot, need: number) {
  const cap = Math.max(16, 2 ** Math.ceil(Math.log2(need))), g = s.m.geometry;
  const pos = new THREE.BufferAttribute(new Float32Array(cap * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(cap * 8), 2).setUsage(THREE.DynamicDrawUsage);
  const col = new THREE.BufferAttribute(new Float32Array(cap * 16), 4).setUsage(THREE.DynamicDrawUsage);
  const nrm = new Float32Array(cap * 12);
  for (let i = 0; i < cap * 12; i += 3) { nrm[i] = CB.x; nrm[i + 1] = CB.y; nrm[i + 2] = CB.z; }
  const idx = cap * 4 > 65535 ? new Uint32Array(cap * 6) : new Uint16Array(cap * 6);
  for (let q = 0; q < cap; q++) { const o = q * 4, j = q * 6; idx[j] = o; idx[j + 1] = o + 2; idx[j + 2] = o + 1; idx[j + 3] = o; idx[j + 4] = o + 3; idx[j + 5] = o + 2; }
  g.setAttribute('position', pos); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', uv); g.setAttribute('color', col); g.setIndex(new THREE.BufferAttribute(idx, 1));
  s.cap = cap; s.pos = pos; s.uv = uv; s.col = col;
}
function uploadBatch(k: number, B: Batch) {
  let s = pool[k];
  if (!s) { const m = new THREE.Mesh(new THREE.BufferGeometry(), null); m.frustumCulled = false; scene.add(m); s = { m, cap: 0, pos: null, uv: null, col: null }; pool[k] = s; }
  if (s.cap < B.n) growSlot(s, B.n);
  (s.pos.array as Float32Array).set(B.pos); s.pos.needsUpdate = true;
  (s.uv.array as Float32Array).set(B.uv); s.uv.needsUpdate = true;
  (s.col.array as Float32Array).set(B.col); s.col.needsUpdate = true;
  s.m.geometry.setDrawRange(0, B.n * 6);
  s.m.material = B.fx ? gfxMat() : entMat(B.tex, B.add); s.m.renderOrder = B.add ? 2 : B.fx ? 1 : 0; s.m.visible = true;
}
function placeEnts() {
  let k = 0;
  for (const B of batches.values()) uploadBatch(k++, B);
  for (const B of addBatches.values()) uploadBatch(k++, B);
  for (const B of fxBatches.values()) uploadBatch(k++, B);
  for (; k < pool.length; k++) pool[k].m.visible = false;
}

/* ---------- 疊在 3D 上面的 2D 畫布：預警圈、刀光、子彈、數字（不用上傳，直接蓋在上面） ----------
   鏡頭有透視，地面到畫面不是固定的變換：
   · 點（數字、箭、可見判斷）：ovX / ovY 用完整的投影算，哪裡都準
   · 整層 2D（刀光、腳下的東西）：ov = 在主角腳下量出來的「斜轉 + 壓扁」，主角附近準
   · 預警圈：groundAt 在每個圈自己的位置重新量一次，離主角遠也貼得準 */
export const ov = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };                // 世界像素 → 畫面（世界像素為單位）的變換
const tmp = new THREE.Vector3(), rawT = new THREE.Vector3(), camT = new THREE.Vector3();
let spanW = 320, spanH = 180;
function scr(x: number, y: number) { tmp.set(x * U, 0, y * U).project(cam); return [LW / 2 + tmp.x * spanW / 2, LH / 2 - tmp.y * spanH / 2]; }
const ovM = new THREE.Matrix4();
/** 看得到的地面範圍（格子），threeCam 每幀更新 */
export const view = { x0: 0, x1: 0, z0: 0, z1: 0 };
const CORNERS: [number, number][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
/** 一塊格子範圍（tx, ty 起、w × h 格）有沒有在看得到的地面裡；south = 南邊多看幾格（高的東西腳在畫面外，頂端還看得到） */
function inView(tx: number, ty: number, w: number, h: number, south: number) {
  return tx + w > view.x0 - 2 && tx < view.x1 + 2 && ty + h > view.z0 - 2 && ty < view.z1 + south;
}
/** 房子在畫面上佔的框 [左, 上, 右, 下]（世界像素）：3D 外框的 8 個角投影到畫面 */
const houseBox = new Map<number, THREE.Box3>(), hbOut = [0, 0, 0, 0], hbP = [0, 0];
function houseScreenBox(k: number, grp: THREE.Object3D) {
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
function groundAt(x: number, y: number, fn: () => void) {
  if (!three.on || iso.on || !ready) return fn();
  const k = 8, x0 = ovX(x, y), y0 = ovY(x, y), a = (ovX(x + k, y) - x0) / k, b = (ovY(x + k, y) - y0) / k, c = (ovX(x, y + k) - x0) / k, d = (ovY(x, y + k) - y0) / k;
  ctx.setTransform(F * a, F * b, F * c, F * d, F * (x0 - a * x - c * y), F * (y0 - b * x - d * y));
  try { fn(); } finally { ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); }
}
/** 身體高度的特效（刀光、槍芒、刀尖星）：跟立牌一樣 1:1 畫在腳底 (x, y) 投影的位置（離主角遠的照那裡的遠近縮放）。
    立牌在主角附近看起來跟 2D 原圖一樣大，所以照 2D 的畫法畫，刀光就會貼著立牌上的刀身 */
function groundUp(x: number, y: number, fn: () => void) {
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
function groundFlat(x: number, y: number, fn: () => void, h = 0): boolean {
  if (!three.on || iso.on || !ready) { fn(); return true; }
  return groundAt(x, y + h, () => {                                       // 2D 疊圖的後備（stroke 之類）照舊貼在地上
    gInv = ctx.getTransform().invertSelf(); gH = h; g2d = false; gLay = 0;
    const cAny = ctx as any; Object.assign(cAny, gShim); fxOpt.rec = true;
    fxOpt.syK = (ovX(x + 8, y + h) - ovX(x, y + h)) / Math.max(1e-3, ovY(x, y + h + 8) - ovY(x, y + h));   // 這一點左右 8 像素 ÷ 南北 8 像素在畫面上的長度（約 1 / 0.81）
    try { fn(); } finally { for (const k in gShim) delete cAny[k]; fxOpt.syK = 1; fxOpt.rec = false; }
  }), g2d;
}
/** 每一幀最先呼叫：定鏡頭、暫存圖（3D 像素）和畫布（螢幕實體像素）的大小 */
export function threeCam(wx: number, wy: number) {
  if (!ready) init();
  const rs = wantRS();
  if (rs !== curRS) { curRS = rs; curRP = U / rs; lastObjVer = -1; }
  const W = Math.round(LW * curRS) + 2, H = Math.round(LH * curRS) + 2;   // 暫存圖四邊各多開 1 個 3D 像素（投影的算法照舊，放大時再切掉）
  if (rt.width !== W || rt.height !== H) {
    rt.setSize(W, H); upMat.uniforms.srcPx.value.set(W, H); upMat.uniforms.area.value.set(W - 2, H - 2);
    spanW = W / curRS; spanH = H / curRS;
    cam.aspect = spanW / spanH; cam.updateProjectionMatrix();
    camDist = (spanH * U / 2) / Math.tan(FOV / 2 * Math.PI / 180);       // 主角所在的那個平面剛好是 spanH 高：主角附近 1 世界像素 = curRS 個 3D 像素
  }
  // 畫布 = 2D 畫布蓋住的範圍、用螢幕的實體像素：銳利放大在 shader 裡做，瀏覽器 1:1 直接貼上去
  const c3 = renderer.domElement, dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const OW = Math.round(LW * SCALE * dpr), OH = Math.round(LH * SCALE * dpr);
  if (c3.width !== OW || c3.height !== OH) renderer.setSize(OW, OH, false);
  const sw = LW * SCALE + 'px', sh = LH * SCALE + 'px';
  if (c3.style.width !== sw || c3.style.height !== sh) { c3.style.width = sw; c3.style.height = sh; }
  // 1. 先用未量化平滑鏡頭算出 2D 疊圖矩陣 ov（與 3D 畫面精準重合）
  rawT.set(wx * U, .5, wy * U);
  cam.position.copy(rawT).addScaledVector(CB, camDist); cam.updateMatrixWorld();
  // 在主角腳下取 ±16 像素擬合（透視時離主角越遠越不準，所以只在附近量；正交時哪裡量都一樣）
  const o = scr(wx, wy), px1 = scr(wx + 16, wy), py1 = scr(wx, wy + 16);
  ov.a = (px1[0] - o[0]) / 16; ov.b = (px1[1] - o[1]) / 16; ov.c = (py1[0] - o[0]) / 16; ov.d = (py1[1] - o[1]) / 16;
  ov.e = o[0] - ov.a * wx - ov.c * wy; ov.f = o[1] - ov.b * wx - ov.d * wy;
  ovM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);   // ovX / ovY / proj3 用它算準確位置
  // 畫面四個角往地面打一條線，落地點框出「看得到的地面」（格子為單位）：地形、樹、房子都照這個範圍載入
  view.x0 = view.z0 = 1e9; view.x1 = view.z1 = -1e9;
  for (const [nx, ny] of CORNERS) {
    tmp.set(nx, ny, .5).unproject(cam).sub(cam.position);
    const t = tmp.y < -1e-6 ? -cam.position.y / tmp.y : 60, gx = cam.position.x + tmp.x * t, gz = cam.position.z + tmp.z * t;
    view.x0 = Math.min(view.x0, gx); view.x1 = Math.max(view.x1, gx); view.z0 = Math.min(view.z0, gz); view.z1 = Math.max(view.z1, gz);
  }
  // 2. 鏡頭不對齊像素格，直接用平滑的位置：透視鏡頭下，只有主角那個深度對得齊，其他深度一對齊反而每幀跳一下（走路卡卡）。
  //    改由貼圖的「像素抗鋸齒取樣」（PIX_AA）讓像素在小數位移時也不閃
  camT.copy(rawT);
  ordX.value = Math.round(rawT.x);                                       // 整數格：鏡頭小數移動時前後順序不會變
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
function warmupTick() {
  if (!G.spritesWarm) return;                                           // 等圖都在空閒時畫好再建清單：不然建清單那一幀會把所有圖一次畫出來
  if (!warmQueue) warmQueue = buildWarmQueue();
  while (warmIdx < warmQueue.length) {
    const img = warmQueue[warmIdx++];
    if (!img || texOf.has(img)) continue;
    renderer.initTexture(texFor(img));
    break;
  }
}

/* ---------- 每一幀 ---------- */
const mtx = new THREE.Matrix4(), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3();
const groups = new Map<string, number[]>(), want: [number, number][] = [];
const wantPool: [number, number][] = Array.from({ length: 36 }, () => [0, 0]);
const nearPool: { l: any; d: number }[] = [], nearL: { l: any; d: number }[] = [];
const byDist = (a: { d: number }, b: { d: number }) => a.d - b.d;
let lastObjVx = -9999, lastObjVz = -9999;
let lastStand = stand.mode, lastObjTx = -9999, lastObjTy = -9999, lastObjVer = -1, lastTerrVer = -1, housePending = true;
let prevMeX = 0, prevMeY = 0, velX = 0, velY = 0, hasPrevMe = false, runT = 0;   // runT = 已經連續跑了幾秒
const shX = new THREE.Vector3(), shY = new THREE.Vector3(), shZ = new THREE.Vector3(), shC = new THREE.Vector3();
let shTex = 48 / 1024;                                                  // 一格陰影像素在地上多寬（格）
let lastSunX = 1e9, lastSunZ = 1e9, lastSunOx = 1e9, lastSunOy = 1e9, lastSunOz = 1e9;
export const terrStat = { pre: 0, late: 0 };                          // playtest 用：前方預先建好的地形塊 / 進了畫面才臨時建的塊
let shadowLater = false, shadowLaterN = 0;                              // 影子該重畫，但被延到下一幀（見 drawThree 後段）
const bakeWant: [number, number][] = [];
/* 3D 地形最多留幾塊（每塊一張 768×768 貼圖＋mipmap ≈ 3MB 顯示卡記憶體，貼圖還抓著原本的畫布）：手機畫面只要 4~9 塊 */
const tMax = () => isTouch ? 16 : 40, tKeep = () => isTouch ? 12 : 24;   // 用函式：載入順序上 isTouch 可能還沒準備好
function dropTerr(k: number, m: THREE.Mesh) {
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
export function drawThree(cx: number, cy: number, L: any[], amb: number, tint: number[], regionKey: string, dt = 1 / 60) {
  if (!ready) init();
  const me = G.me, tx = camT.x, tz = camT.z, d = Math.min(.1, Math.max(0, dt));
  // 強烈光影分區：依地區平滑切換日光、天光、地面反光與霧氣
  const B = BIOME_3D[regionKey] || BIOME_3D.plains;
  const lk = curL.init ? 1 - Math.exp(-2.2 * d) : 1; curL.init = true;
  curL.sunCol.lerp(tgtCol.setHex(B.sunCol), lk); curL.skyCol.lerp(tgtCol.setHex(B.skyCol), lk);
  curL.gndCol.lerp(tgtCol.setHex(B.gndCol), lk); curL.fogCol.lerp(tgtCol.setHex(B.fogCol), lk);
  curL.sunInt += (B.sunInt - curL.sunInt) * lk; curL.hemiInt += (B.hemiInt - curL.hemiInt) * lk;
  curL.fogN += (B.fogN - curL.fogN) * lk; curL.fogF += (B.fogF - curL.fogF) * lk;
  curL.ptBoost += (B.ptBoost - curL.ptBoost) * lk; curL.lantern += (B.lantern - curL.lantern) * lk;
  curL.sx += (B.sunOff[0] - curL.sx) * lk; curL.sy += (B.sunOff[1] - curL.sy) * lk; curL.sz += (B.sunOff[2] - curL.sz) * lk;
  sun.color.copy(curL.sunCol); sun.intensity = curL.sunInt;
  hemi.color.copy(curL.skyCol); hemi.groundColor.copy(curL.gndCol); hemi.intensity = curL.hemiInt;
  /* 整體亮度跟 2D 一樣：2D 是在畫面蓋一層 amb 透明度的暗色（剩 1 - amb 的亮度）。上面各地區的光只決定「色調」，
     照它算出來的亮度常常只有 2D 的幾分之一（地城約 3%，整片黑；森林、沼澤、巢穴也偏暗），所以等比例調亮到跟 2D 同樣亮。以平原為準：平原 k = 1 */
  const k = Math.max(1, (1 - amb) / Math.max(.005, lum3(hemi.color, hemi.intensity, sun.color, sun.intensity)) * PLAINS_K);
  hemi.intensity *= k; sun.intensity *= k;
  const fog = scene.fog as THREE.Fog;
  fog.color.copy(curL.fogCol); fog.near = curL.fogN; fog.far = curL.fogF; renderer.setClearColor(curL.fogCol);
  const stx = Math.round((view.x0 + view.x1) / 8) * 4, stz = Math.round((view.z0 + view.z1 + 6) / 8) * 4;   // 太陽陰影框在畫面看得到的地面中間（往南多 3 格給高的東西），4 格對齊：跑步時陰影重繪頻率降為 1/8
  // 陰影框要「整格陰影像素」地移動：不然每次換框，所有影子邊緣都重新落在不同的格子上，整片影子同時跳一下（走路時一閃一閃）
  shZ.set(curL.sx, curL.sy, curL.sz).normalize(); shX.set(shZ.z, 0, -shZ.x).normalize(); shY.crossVectors(shZ, shX);   // 陰影相機的右、上方向（跟 lookAt 算法一樣）
  shC.set(stx, 0, stz); const lx = shC.dot(shX), ly = shC.dot(shY);
  shC.addScaledVector(shX, Math.round(lx / shTex) * shTex - lx).addScaledVector(shY, Math.round(ly / shTex) * shTex - ly);
  sun.position.set(shC.x + curL.sx, shC.y + curL.sy, shC.z + curL.sz); sun.target.position.copy(shC);
  let shadowDirty = stx !== lastSunX || stz !== lastSunZ || Math.abs(curL.sx - lastSunOx) + Math.abs(curL.sy - lastSunOy) + Math.abs(curL.sz - lastSunOz) > .08;
  // 地形：機關等改過地圖格子時，只清掉被改到的那幾塊 3D 地形（chunks.ts 的 dirtyChunks），以便重建。
  // 不能用「地面畫布還在不在」判斷：畫布會為了省記憶體被丟掉，但 3D 早就上傳好了，不用重烤
  if (lastTerrVer !== mapVer) { lastTerrVer = mapVer; shadowDirty = true; }
  if (dirtyChunks.size) {
    for (const k of dirtyChunks) { const m = terr.get(k); if (m) dropTerr(k, m); }
    dirtyChunks.clear(); shadowDirty = true;
  }
  // 追蹤玩家移動方向做前瞻預烤：全速衝刺時優先烤正前方的區塊，不再把時間浪費在背後或側邊
  if (!hasPrevMe || Math.hypot(me.x - prevMeX, me.y - prevMeY) > 120) { velX = velY = 0; hasPrevMe = true; }
  else if (d > 1e-4) { const k = 1 - Math.exp(-8 * d); velX += ((me.x - prevMeX) / d - velX) * k; velY += ((me.y - prevMeY) / d - velY) * k; }
  prevMeX = me.x; prevMeY = me.y;
  const spd = Math.hypot(velX, velY), lead = spd > 20 ? Math.min(1.2, spd / 80) : 0;
  runT = spd > 35 ? runT + d : 0;
  const running = runT > .25;                                            // 連續跑 0.25 秒以上才算在跑：攻擊收招往前踏一步、翻滾只是一瞬間，不要為了它多烤前方的地（第三段攻擊會多卡 1.4ms）
  const leadX = spd > 20 ? (velX / spd) * lead : 0, leadY = spd > 20 ? (velY / spd) * lead : 0;
  // 地形：依實際螢幕視角範圍只顯示看得到的區塊（手機約 4~9 塊，原本硬畫 25 塊），奔跑時再額外預備正前方外圈
  const gx0 = Math.floor(tx / CH), gy0 = Math.floor(tz / CH);
  const gxMin = Math.max(0, Math.floor((view.x0 - 2) / CH)), gxMax = Math.min(Math.floor((MW - 1) / CH), Math.floor((view.x1 + 2) / CH));
  const gyMin = Math.max(0, Math.floor((view.z0 - 2) / CH)), gyMax = Math.min(Math.floor((MH - 1) / CH), Math.floor((view.z1 + 3) / CH));   // 南邊多 3 格：畫面下緣外的懸崖頂還看得到
  for (const m of terr.values()) m.visible = false;
  want.length = 0;
  let wi = 0;
  const addWant = (gx: number, gy: number) => {
    if (gx < 0 || gy < 0 || gx * CH >= MW || gy * CH >= MH || wi >= wantPool.length) return;
    for (let j = 0; j < wi; j++) if (wantPool[j][0] === gx && wantPool[j][1] === gy) return;
    const slot = wantPool[wi++]; slot[0] = gx; slot[1] = gy; want.push(slot);
  };
  for (let gy = gyMin; gy <= gyMax; gy++) for (let gx = gxMin; gx <= gxMax; gx++) addWant(gx, gy);
  if (running) {
    const fx = Math.round(gx0 + (velX / spd) * 2), fy = Math.round(gy0 + (velY / spd) * 2);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) addWant(fx + dx, fy + dy);
  }
  const pcx = tx / CH - .5 + leadX, pcy = tz / CH - .5 + leadY;
  const prio = (c: [number, number]) => {
    const inVis = c[0] >= gxMin && c[0] <= gxMax && c[1] >= gyMin && c[1] <= gyMax;
    const near = Math.abs(c[0] - gx0) <= 1 && Math.abs(c[1] - gy0) <= 1;
    const ring = near ? 0 : inVis ? 100 : 200;
    return ring + (c[0] - pcx) ** 2 + (c[1] - pcy) ** 2;
  };
  want.sort((a, b) => prio(a) - prio(b));
  let newTerr = 0, nearMissing = false, visMissing = false, visTerr = 0;
  bakeWant.length = 0;
  for (let i = 0; i < want.length; i++) {
    const gx = want[i][0], gy = want[i][1], ax = Math.abs(gx - gx0), ay = Math.abs(gy - gy0);
    const inVis = gx >= gxMin && gx <= gxMax && gy >= gyMin && gy <= gyMax;
    const key = gy * 1000 + gx;
    let m = terr.get(key);
    const gpuOk = !m && gpuOK(gx, gy);                                   // 顯示卡能當場烤的塊：不用排隊等 CPU
    if (!m && !gpuOk) bakeWant.push(want[i]);                            // 已經有 3D 地形的不用再烤
    if (!m && !gpuOk && !groundReady(gx, gy)) { if (ax <= 1 && ay <= 1) nearMissing = true; else if (inVis) visMissing = true; continue; }
    if (!inVis) continue;
    const maxNew = nearMissing ? 2 : 1;                                  // 腳下還有缺塊時加速上架，平常每幀最多上傳 1 塊
    if (!m) { if (newTerr >= maxNew) continue; const tb0 = performance.now(); m = terrainChunk(gx, gy); perf.f.tb += performance.now() - tb0; if (m) { newTerr++; terrStat.late++; } }
    if (m) {
      m.visible = true; visTerr++;
      const cs = !!m.userData.raised;                                    // 畫面上有懸崖 / 牆的塊才投影（純平地免進陰影通道）。以前只算腳邊 3×3 塊，畫面角落的懸崖影子會在跨塊時突然出現、消失
      if (m.castShadow !== cs) { m.castShadow = cs; shadowDirty = true; }   // 投影的塊變了才重畫陰影（新上架的平地不用）
    }
  }
  /* 跑步時：前方「還沒進畫面」的塊，趁沒事的幀先建好網格、貼圖先送進顯示卡（一幀最多 1 塊）。
     以前要等它進畫面那一幀才建、才上傳，又剛好碰上重畫影子 → 衝刺時每跨一塊就卡一下 */
  if (running && newTerr === 0 && !nearMissing && !visMissing && terr.size < tMax()) {   // 塊數到上限就不預建（手機只留 16 塊：不然建了又被丟、丟了又建）
    for (let i = 0; i < want.length; i++) {
      const gx = want[i][0], gy = want[i][1];
      if ((gx >= gxMin && gx <= gxMax && gy >= gyMin && gy <= gyMax) || terr.has(gy * 1000 + gx) || (!groundReady(gx, gy) && !gpuOK(gx, gy))) continue;
      const tb0 = performance.now(), m = terrainChunk(gx, gy);
      if (m) {
        m.visible = false; newTerr++; terrStat.pre++;
        const top = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshLambertMaterial;
        if (top.map && !(top.map as any).isRenderTargetTexture) renderer.initTexture(top.map);                    // 現在就上傳（＋產生 mipmap），不要拖到第一次畫它的那一幀
      }
      perf.f.tb += performance.now() - tb0;
      break;
    }
  }
  // 動態分配烤圖預算：只烤看得到的區塊時給較高預算；都烤好了就慢慢烤前方外圈（跑步時多給一點，免得跑贏它、又變成腳邊缺塊要用 3ms 硬趕）
  const bakeBudget = nearMissing ? (newTerr > 0 ? 1.2 : 3.0) : visMissing ? (newTerr > 0 ? .6 : 2.0) : (newTerr > 0 ? 0 : running ? 1.2 : .8);
  perf.terr = visTerr;                                                   // 畫面上有幾塊 3D 地形（playtest 檢查地面有沒有畫出來）
  const bk0 = performance.now(); groundBake(bakeWant, bakeBudget); perf.f.bake = performance.now() - bk0;
  if (terr.size > tMax()) for (const [k, m] of terr) { if (m.visible) continue; dropTerr(k, m); if (terr.size <= tKeep()) break; }
  const ptx = Math.floor(me.x / TS), pty = Math.floor(me.y / TS), mxT = me.x / TS, myT = me.y / TS;
  if (stand.mode !== lastStand) { lastStand = stand.mode; setSU(); lastObjVer = -1; renderer.shadowMap.needsUpdate = true; }   // ?lab 切換立牌的擺法：物件重排、影子重畫
  // 物件照「看得到的範圍」（view）擺：傳送、在營火重生之後鏡頭要飄一陣子才到，所以鏡頭移動一格也要重擺（不然新地方的樹、石柱一直不出現）
  const vcx = Math.round((view.x0 + view.x1) / 2), vcz = Math.round((view.z0 + view.z1) / 2);
  const tileChanged = ptx !== lastObjTx || pty !== lastObjTy || mapVer !== lastObjVer || vcx !== lastObjVx || vcz !== lastObjVz;
  const hsx = ovX(me.x, me.y), hsy = ovY(me.x, me.y) - 10;              // 主角身體中間在畫面上的位置（判斷有沒有被樹、房子擋住）
  // 實心 3D 房子：預建半徑 28（每幀最多新建 1 棟最近的，進城完全不卡），在看得到的範圍裡才顯示；主角走到房子後面（北邊）時該棟半透明
  let builtHouse = false;
  if (tileChanged || housePending) {
    let buildIdx = -1, buildBest = 1e9, moreNear = 0;
    for (let k = 0; k < HOUSES.length; k++) {
      const h = HOUSES[k], dx = h.tx + h.w / 2 - ptx, dy = h.ty + h.h / 2 - pty;
      const near = Math.abs(dx) < 28 && Math.abs(dy) < 28;
      const visH = inView(h.tx, h.ty, h.w, h.h, 8);
      const m = houseMeshes.get(k);
      if (m) m.visible = visH;
      else if (near) { moreNear++; const d2 = dx * dx + dy * dy; if (d2 < buildBest) { buildBest = d2; buildIdx = k; } }
    }
    if (buildIdx >= 0) {
      const h = HOUSES[buildIdx], dx = h.tx + h.w / 2 - ptx, dy = h.ty + h.h / 2 - pty;
      buildHouse3D(buildIdx).visible = inView(h.tx, h.ty, h.w, h.h, 8);
      shadowDirty = true; builtHouse = true;
    }
    housePending = moreNear > 1;
  }
  for (const [k, m] of houseMeshes) {
    if (!m.visible) { setHouseFaded(k, m, false); continue; }
    const h = HOUSES[k], bb = houseScreenBox(k, m);                     // 房子在畫面上佔的框，主角的身體在框裡、又在房子南牆的北邊 → 被擋住
    const fade = myT < h.ty + h.h + .2 && hsx > bb[0] + 2 && hsx < bb[2] - 2 && hsy > bb[1] + 2 && hsy < bb[3];
    setHouseFaded(k, m, fade);
  }
  // 高聳 3D 遠景地標（每幀最多新建 1 座，風車葉片緩慢旋轉）
  let newLm = 0;
  for (const sp of LANDMARK_SPECS) {
    const show = inView(sp.tx, sp.ty, 1, 1, 16);
    const e = landmarkMeshes.get(sp.id);
    if (show) {
      let lm = e;
      if (!lm) { if (newLm >= 1) continue; lm = buildLandmark(sp); newLm++; shadowDirty = true; }
      lm.g.visible = true;
      if (lm.spin && !G.paused) lm.spin.rotation.z -= d * .65;
    } else if (e) e.g.visible = false;
  }
  // 這一幀已經上架了新地形 / 房子 / 地標（很吃時間）：影子延到下一幀再畫，兩件重活不要疊在同一幀（最多延 3 幀）
  if (shadowDirty || shadowLater) {
    if ((newTerr > 0 || builtHouse || newLm > 0) && shadowLaterN < 3) { shadowLater = true; shadowLaterN++; }
    else {
      shadowLater = false; shadowLaterN = 0; perf.f.sh = 1;
      lastSunX = stx; lastSunZ = stz; lastSunOx = curL.sx; lastSunOy = curL.sy; lastSunOz = curL.sz;
      renderer.shadowMap.needsUpdate = true;
    }
  }
  // 偵測擋到主角的樹／大樹（在主角南邊 = 比較靠近鏡頭，而且圖蓋到主角的身體），抽出來做半透明顯示，不破壞森林合批
  occSet.clear();
  let occSig = '';
  for (let y = pty; y <= Math.min(MH - 1, pty + 6); y++) {
    for (let x = Math.max(0, ptx - 3); x <= Math.min(MW - 1, ptx + 3); x++) {
      const t = map[y * MW + x];
      if (t !== TREE && t !== BIGT) continue;
      const fx = x * TS + 8, fy = y * TS + 16; if (fy <= me.y + 2) continue;   // 腳底在主角北邊：在主角後面，擋不到
      const k = objectKey(x, y); if (!k) continue;
      const b = objBill(x, y, k), sx = ovX(fx, fy), sy = ovY(fx, fy);
      if (hsx > sx - b.fx / AR + 2 && hsx < sx + (b.w - b.fx) / AR - 2 && hsy > sy - b.fy / AR + 2 && hsy < sy) {
        const key = y * MW + x; occSet.add(key); occSig += key + ',';
      }
    }
  }
  // 物件紙片：樹 / 石頭 / 大樹 / 石柱（依實際視口尺寸裁切，手機掃描格數與 GPU 實例數直接砍半）
  if (tileChanged || occSig !== lastOccSig) {
    lastObjTx = ptx; lastObjTy = pty; lastObjVer = mapVer; lastOccSig = occSig; lastObjVx = vcx; lastObjVz = vcz;
    for (const g of groups.values()) g.length = 0;
    let occIdx = 0;
    // 看得到的地面 + 邊緣：左右 3 格、北邊 2 格、南邊 7 格（樹和大樹很高，腳在畫面下緣外，樹冠還會露出來）；主角換格才重排，所以邊緣多留一點
    const ox0 = Math.max(0, Math.floor(view.x0) - 3), ox1 = Math.min(MW - 1, Math.ceil(view.x1) + 3);
    const oy0 = Math.max(0, Math.floor(view.z0) - 2), oy1 = Math.min(MH - 1, Math.ceil(view.z1) + 7);
    for (let y = oy0; y <= oy1; y++) for (let x = ox0; x <= ox1; x++) {
      if (map[y * MW + x] === HOUSE) continue;
      const k = objectKey(x, y); if (!k) continue;
      if (isPropKey(k)) { let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(x, y); continue; }   // 石柱、石頭、箱子、墓碑：真的 3D（props3d.ts）
      const b = objBill(x, y, k);
      if (occSet.has(y * MW + x)) {                                      // 遮住主角的這 1~3 棵樹：改進半透明池顯示，露出背後的玩家
        let om = occPool[occIdx];
        if (!om) { om = new THREE.Mesh(billGeo(), billFadeMat(b)); om.frustumCulled = false; om.renderOrder = 1; om.castShadow = true; scene.add(om); occPool.push(om); }
        else { om.material = billFadeMat(b); om.geometry = billGeo(); }
        const q = billPose(b, x * TS + 8, y * TS + 16);
        om.position.copy(p3); om.quaternion.copy(q); om.scale.copy(sc3); om.visible = true;
        occIdx++;
        continue;
      }
      let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(x, y);
    }
    for (; occIdx < occPool.length; occIdx++) occPool[occIdx].visible = false;
    for (const [k, e] of inst) { const g = groups.get(k); if (!g || !g.length) e.m.count = 0; }
    for (const [k, g] of groups) {
      const n = g.length / 2; if (!n) continue;
      const pr = isPropKey(k) ? propOf(k, propMat) : null, b = bills.get(k); let e = inst.get(k);
      if (!pr && !b) continue;
      if (!e || e.cap < n) { if (e) { scene.remove(e.m); e.m.dispose(); }
        const cap = Math.max(16, 2 ** Math.ceil(Math.log2(n))), m = pr ? new THREE.InstancedMesh(pr.geo, pr.mats, cap) : new THREE.InstancedMesh(billGeo(), b.mat, cap);
        m.frustumCulled = false; m.castShadow = true; m.receiveShadow = !!pr; scene.add(m); inst.set(k, e = { m, cap, prop: !!pr }); }   // 投出真的影子（往東北落），跟房子一樣
      if (!pr && e.m.geometry !== billGeo()) e.m.geometry = billGeo();
      for (let j = 0; j < n; j++) {
        if (pr) { e.m.setMatrixAt(j, mtx.makeTranslation(g[2 * j] + .5, 0, g[2 * j + 1] + .5)); continue; }   // 小物件：放在這一格的正中央，不轉、不縮放
        const q = billPose(b, g[2 * j] * TS + 8, g[2 * j + 1] * TS + 16);
        e.m.setMatrixAt(j, mtx.compose(p3, q, sc3));
      }
      e.m.count = n; e.m.instanceMatrix.needsUpdate = true;
    }
  }
  if (newTerr === 0 && !builtHouse && newLm === 0 && !nearMissing) warmupTick();   // 空閒幀靜靜預熱主角與怪物貼圖，避免首次遇怪微頓
  placeEnts();
  // 點光源：複用固定陣列挑最近 6 盞暖光（避免每幀分配陣列與物件造成微卡）
  const cols = [0xffe8c4, 0xff9442, 0x5af0dc, 0xaa96ff, 0xffd75a, 0xebf0ff, 0x6eff8c];
  perf.lights = L.length;
  nearL.length = 0;
  const lanternOn = curL.lantern > .05;
  for (let i = 0; i < L.length; i++) {
    const l = L[i]; if (l.r <= 14) continue;
    const dx = l.x - me.x, dy = l.y - me.y, d2 = dx * dx + dy * dy;
    // 主角身上的光（render.ts 加在腳底往上 8px，所以 d2 = 64）：衝刺光（warm 3）一律不佔燈；有提燈時主角光也不佔。
    // 不然手機只有 3 盞燈，地城裡 提燈 + 主角光 + 衝刺光 會把 3 盞全用在主角身上，火把、營火瞬間變暗
    if (d2 <= 100 && (l.warm === 3 || (l.warm === 0 && lanternOn))) continue;
    let slot = nearPool[nearL.length]; if (!slot) nearPool.push(slot = { l, d: d2 }); else { slot.l = l; slot.d = d2; }
    nearL.push(slot);
  }
  nearL.sort(byDist);
  let pi = 0;
  if (lanternOn) {
    const p = pts[pi++];
    p.position.set(me.x * U, 1.35, me.y * U); p.color.setHex(0xffe6c0);
    p.distance = 8.5; p.intensity = curL.lantern * (.96 + .04 * Math.sin(G.time * 9));
  }
  for (let ni = 0; pi < pts.length; pi++, ni++) {
    const p = pts[pi], n = nearL[ni];
    if (!n) { p.intensity = 0; continue; }
    const fl = n.l.warm === 1 ? (.92 + .08 * Math.sin(G.time * 13 + n.l.x * .3) * Math.cos(G.time * 7 + n.l.y * .2)) : 1;
    p.position.set(n.l.x * U, 1.25, n.l.y * U); p.color.setHex(cols[n.l.warm] ?? cols[0]);
    p.distance = Math.max(4.5, n.l.r * U * 1.85);
    p.intensity = (n.l.warm ? 2.6 : 1.3) * curL.ptBoost * fl;
  }
  applyFx3();
  const t2 = performance.now();
  renderer.setRenderTarget(rt); renderer.render(scene, cam);           // 1. 3D 場景畫在暫存圖（3D 像素）
  const calls = renderer.info.render.calls;                              // 下一次 render 會把計數歸零，先記下來
  renderer.setRenderTarget(null); renderer.render(upScene, upCam);     // 2. 銳利放大到畫布（螢幕實體像素）
  const t3 = performance.now();
  perf.f.up = upBytes / 1e6; upBytes = 0; perf.f.gl = t3 - t2;
  perf.up += (perf.f.up - perf.up) * .05; perf.gl += (perf.f.gl - perf.gl) * .05;   // up = 這一幀新上傳了幾 MB；gl = 3D 繪圖毫秒
  perf.calls = calls;
}
/** playtest 用：物件立牌有沒有投影子（castShadow + 兩面都投，不然只有一面的紙片投不出影子） */
/** playtest 用：效能開關現在的狀態（打光材質幾個、被換成不打光的幾個（其中幾個留著立牌的 depthBias）、被改不透明的幾個、影子開著嗎） */
export function fx3Info() {
  let lam = 0, swapped = 0, keepDb = 0;
  scene.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh) return;
    for (const x of ([] as THREE.Material[]).concat(m.material)) {
      if ((x as any).isMeshLambertMaterial) lam++;
      else if (litOf.has(x)) { swapped++; if (String(x.customProgramCacheKey()).startsWith('db')) keepDb++; } } });
  return { lam, swapped, keepDb, muted: muted.size, shadow: renderer.shadowMap.enabled };
}
export function billShadowInfo() {
  let meshes = 0, casting = 0, both = 0, props = 0, propTris = 0, propCast = 0; const keys: string[] = [];
  for (const [k, e] of inst) { if (!e.m.count) continue;
    if (e.prop) { keys.push(k); props += e.m.count; propTris += e.m.geometry.attributes.position.count / 3; if (e.m.castShadow && e.m.receiveShadow) propCast++; continue; }   // 真的 3D 小物件
    meshes++; if (e.m.castShadow) casting++; if ((e.m.material as THREE.Material).shadowSide === THREE.DoubleSide) both++; }
  return { meshes, casting, both, props, propTris, propCast, mode: stand.mode, keys };
}
/** 卡頓記錄器用：到現在為止編譯過幾個 shader、有幾張貼圖、幾個幾何（每幀相減就知道這一幀新建了什麼） */
export function glInfo() { if (!ready) return null; const i = renderer.info; return { prog: i.programs ? i.programs.length : 0, tex: i.memory.textures, geo: i.memory.geometries, progs: i.programs as any[] }; }
export function setThreeVisible(on: boolean) { if (!ready) { if (!on) return; init(); } renderer.domElement.style.display = on ? '' : 'none'; }
/** playtest 用：目前 WebGL 已編譯的 Shader 程式數量（用來確認遊戲途中不再臨時編譯新 Shader） */
export const programCount = () => renderer?.info.programs?.length ?? 0;
export { three };
export { hOf as tileHeight3D };                                          // playtest 用：檢查不規則懸崖有沒有翻面的三角形
export { cliffOpt, roughCheck } from './cliff3d';
