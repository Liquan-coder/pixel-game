// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import * as THREE from 'three';
import { PITCH, STAND_LEAN, stand } from './consts';
import { CU, pts, renderer, scene, sun } from './scene';
export const SU = new THREE.Vector3();                                          // 立牌的「上」方向（長度 = 1 世界像素在主角那一圈看起來的高度）
export const LEAN_Q = new THREE.Quaternion(), XAX = new THREE.Vector3(1, 0, 0);
/** 往北仰 θ 的立牌：上方向 (0, cosθ, -sinθ)，鏡頭只看得到它的 cos(54° - θ)，所以拉長 1/cos(54° - θ)，主角附近看起來跟原圖一樣高 */
export function setSU() {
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
export const ordX = { value: 0 };
export function depthBias<M extends THREE.Material>(m: M, tiles: number, cap = false, order = false): M {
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
export const ENT_BIAS = 1.2, OBJ_BIAS = .4;                                     // 角色腳下會畫影子、光圈（在腳底下面），要讓多一點；物件的圖幾乎沒有在腳底下面的部分
/* ---------- ?lab 效能實驗：一次關一樣，看是哪一樣在拖慢手機（只給測試用，正式遊戲全部是 true） ----------
   shadow = 太陽影子（shadow map）；pts = 火把、營火的點光源；lit = 打光材質（false 就換成不算光的 MeshBasicMaterial，顏色直接用貼圖原色）；
   blend = 紙片的半透明混色（false 就改走不透明那一批：不混色、不用排前後，只剩挖空） */
export const fx3 = { shadow: true, pts: true, lit: true, blend: true };
export const basicOf = new WeakMap<THREE.Material, THREE.Material>(), litOf = new WeakMap<THREE.Material, THREE.Material>();   // 原本的材質 ↔ 不打光的版本
export const muted = new Set<THREE.Material>();                                // 被「關混色」暫時改成不透明的材質（開回來要還原）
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
export function applyFx3() {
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
export function px<T extends THREE.Texture>(t: T): T { t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; t.premultiplyAlpha = true; return t; }   // 紙片角色／樹：正對鏡頭 1:1 銳利像素
/** 斜著看的 3D 表面（地形、屋頂、建築牆面、石碑）：放大用像素抗鋸齒取樣，縮小啟用 Mipmap＋非等向過濾消掉遠處草地的噪點 */
export function px3d<T extends THREE.Texture>(t: T): T {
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
