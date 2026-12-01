/* 3D 地面「顯示卡烤圖」（未來展望：地面改由顯示卡算）
   以前每一塊地面（16×16 格 = 768×768 美術像素）都由 CPU 跑 world/tileArt.ts 的 bakeTileHD 一個像素一個像素算，一塊 10~20ms，
   跑步時要一點一點分好幾幀烤。這裡把同一套公式翻成 GLSL，讓顯示卡一次畫完一整塊（不到 1ms），畫進一張貼圖，之後跟以前一樣用（有 mipmap，遠處不閃）。
   · 畫出來的每個像素要跟 CPU 烤的一樣（playtest「3D 顯示卡烤地面」逐像素比對）
   · 第一階段只負責「一般地面」：地區配色的雜訊、地區交界的漸變、地上的小裝飾（草叢、花、石頭、菇……）。
     有道路、水、熔岩、橋、懸崖、殘垣、石板地、樓梯、牆上火把、?big 外掛裝飾的塊，照舊交給 CPU 烤（ok() 回傳 false）
   · 改公式的時候兩邊都要改：tileArt.ts 的 groundKFast / ground / decoGround ↔ 這裡的 groundK / main / deco */
import * as THREE from 'three';
import { BRIDGE, CLIFF, CRATE, FOG, GROUND, LAVA, MH, MW, PILLAR, RFLOOR, ROAD, RWALL, STAIRS, WATER, map, reg, torches } from '../world/map';
import { NZ0, NZ1, NZ2, SCU, TA } from '../world/gen';
import { CH, mapVer } from '../world/chunks';
import { DECO as HOOK } from '../world/deco';
import { GDECO, GDP } from '../world/tileArt';

export const gpuGround = { on: new URLSearchParams(location.search).get('gpuground') !== '0', baked: 0 };   // ?gpuground=0 = 全部照舊用 CPU 烤（比較用）
const CA = CH * TA;                                                      // 一塊幾個美術像素寬（768）

/* 哪些格子這一版還不會畫（交給 CPU） */
const SPECIAL = new Uint8Array(64);
for (const t of [CLIFF, RWALL, WATER, BRIDGE, LAVA, STAIRS, RFLOOR, PILLAR, CRATE, FOG, ROAD]) SPECIAL[t] = 1;
const okCache = new Map<number, boolean>();
let okVer = -1;
/** 這一塊能不能交給顯示卡烤 */
export function gpuOK(gx: number, gy: number): boolean {
  if (!gpuGround.on) return false;
  if (okVer !== mapVer) { okVer = mapVer; okCache.clear(); dataDirty = true; }
  const key = gy * 1000 + gx; let v = okCache.get(key);
  if (v !== undefined) return v;
  v = true;
  const tx0 = gx * CH, ty0 = gy * CH;
  for (let ty = ty0; v && ty < Math.min(MH, ty0 + CH); ty++) for (let tx = tx0; tx < Math.min(MW, tx0 + CH); tx++) if (SPECIAL[map[ty * MW + tx]]) { v = false; break; }
  if (v) for (const t of torches) if (t.tx >= tx0 && t.tx < tx0 + CH && t.ty >= ty0 && t.ty < ty0 + CH) { v = false; break; }
  if (v && HOOK.bake && (!HOOK.has || HOOK.has(gx, gy))) v = false;    // ?big 外掛裝飾會在這塊畫東西
  okCache.set(key, v); return v;
}

/* ---------- 資料（只建一次；地圖格子被機關改過才重新上傳） ---------- */
let dataDirty = true;
let tMap: THREE.DataTexture, mapBuf: Uint8Array;
function nearest<T extends THREE.Texture>(t: T): T { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true; return t; }
const noiseTex = (N: { P: number; out: Float32Array }) => nearest(new THREE.DataTexture(N.out, N.P, N.P, THREE.RedFormat, THREE.FloatType));
/* 索引查表：JS 裡 ((ax * .83 + 97) | 0) 這種「乘小數再取整」，顯示卡的 32 位元小數算出來偶爾差 1，所以直接用 JS 算好一張表交過去 */
const LUT_W = 1024, LUT_N = Math.max(MW, MH) * TA, LUT_ROWS = Math.ceil(LUT_N / LUT_W);
function lutTex() {
  const d = new Float32Array(LUT_W * LUT_ROWS * 3);
  for (let v = 0; v < LUT_N; v++) {
    d[v] = ((v * .83 + 97) | 0) % 192;                                   // 0：X1B（中尺度雜訊第二層的 x）
    d[LUT_W * LUT_ROWS + v] = ((v * .83 + 41) | 0) % 192;                // 1：第二層的 y
    d[2 * LUT_W * LUT_ROWS + v] = ((v * 2.2) | 0) % 160;                 // 2：荒地細紋的 y
  }
  return nearest(new THREE.DataTexture(d, LUT_W, LUT_ROWS * 3, THREE.RedFormat, THREE.FloatType));
}
/* 小裝飾的圖：每一列一個字母 → 調色盤的第幾格（1~4，0 = 透明），跟 tileArt.ts 呼叫 P() 時給的調色盤順序對應 */
const STAMPS: [keyof typeof GDECO, string][] = [['tuft', 'ab'], ['tuft2', 'ab'], ['flower', 'pcs'], ['pebble', 'kwrR'], ['bone', 'wk'], ['mush', 'krwS'], ['fern', 'ab'], ['twig', 'n'], ['shard', 'kpP'], ['ember', 'eEy']];
function stampTex() {
  const d = new Uint8Array(9 * 5 * STAMPS.length);
  STAMPS.forEach(([k, letters], id) => GDECO[k].forEach((row, y) => { for (let x = 0; x < row.length; x++) d[(id * 5 + y) * 9 + x] = letters.indexOf(row[x]) + 1; }));
  return nearest(new THREE.DataTexture(d, 9, 5 * STAMPS.length, THREE.RedFormat, THREE.UnsignedByteType));
}

/* ---------- 著色器 ---------- */
const u32 = (v: number) => (v >>> 0) + 'u';
const T = (p: number) => u32(Math.ceil(p * 4294967296));                // JS 的 R() < p  ⟺  亂數的 32 位元整數 < ceil(p·2³²)
const rgb = (v: number) => `vec3(${((v & 255) / 255).toFixed(9)}, ${(((v >>> 8) & 255) / 255).toFixed(9)}, ${(((v >>> 16) & 255) / 255).toFixed(9)})`;   // hexU 的 ABGR → 0~1
const hx = (h: string) => { const v = parseInt(h.slice(1), 16); return rgb(((v & 255) << 16) | (v & 0xFF00) | (v >> 16)); };
function fragSrc() {
  const pal = SCU.flatMap(s => s.g.map(rgb)), stone = GDP.stone.flatMap((a: number[]) => a.map(rgb)), flw = GDP.flowers.map(rgb);
  const mixT = Array.from({ length: 24 }, (_, d) => u32(Math.ceil(((24 - d) / 48) * 4294967296)));
  const id = (k: string) => STAMPS.findIndex(s => s[0] === k);
  const sz = STAMPS.map(([k]) => `ivec2(${GDECO[k][0].length}, ${GDECO[k].length})`);
  const Z = 'vec3(0.)', DK = hx('#0e0b14');
  const P = (k: string, ...c: string[]) => `P(s, ${id(k)}, ${[...c, Z, Z, Z, Z].slice(0, 4).join(', ')});`;
  return /* glsl */`
precision highp float; precision highp int;
layout(location = 0) out highp vec4 outC;
uniform highp sampler2D tMap, tN0, tN1, tN2, tLut, tStamp;
uniform ivec2 org;
const int MWc = ${MW}, MHc = ${MH}, LROWS = ${LUT_ROWS};
const vec3 PAL[${pal.length}] = vec3[${pal.length}](${pal.join(', ')});
const vec3 STONE[${stone.length}] = vec3[${stone.length}](${stone.join(', ')});
const vec3 FLW[5] = vec3[5](${flw.join(', ')});
const uint MIXT[24] = uint[24](${mixT.join(', ')});
const ivec2 SZ[${sz.length}] = ivec2[${sz.length}](${sz.join(', ')});
vec3 col; int LX, LY;
uint hashU(int x, int y) { uint h = uint(x) * 374761393u + uint(y) * 668265263u; h = (h ^ (h >> 13u)) * 1274126177u; return h ^ (h >> 16u); }
int lut(int i, int v) { return int(texelFetch(tLut, ivec2(v & 1023, i * LROWS + (v >> 10)), 0).r); }
ivec2 tileAt(int tx, int ty) { return ivec2(round(texelFetch(tMap, ivec2(tx, ty), 0).rg * 255.)); }
/* = tileArt.ts groundKFast */
int groundK(int r, int ax, int ay) {
  float big = texelFetch(tN0, ivec2(ax % 960, ay % 960), 0).r;
  float mid = .5 * texelFetch(tN1, ivec2(ax % 192, ay % 192), 0).r + .5 * texelFetch(tN1, ivec2(lut(0, ax), lut(1, ay)), 0).r;
  int k = big > .6 ? 3 : big < .4 ? 1 : 2;
  if (abs(big - .6) < .018 || abs(big - .4) < .018) k = (big > .5 ? 2 : 1) + ((ax + ay) & 1);
  if (mid > .69) k++; else if (mid < .31) k--;
  if (r < 2) { uint h = hashU(ax, ay / 3); if (h < 193273529u) k++; else if (h > 4230542786u) k--; }
  else if (r == 2) { if (abs(texelFetch(tN2, ivec2((ax >> 1) % 160, lut(2, ay)), 0).r - .5) < .025) k++; else if (hashU(ax, ay) > 4260607557u) k -= 2; }
  else { uint h = hashU(ax, ay); if (h < 51539608u) k++; else if (h > 4252017623u) k -= 2; }
  return clamp(k, 0, 5);
}
/* = core/util.ts mulberry32（回傳 32 位元整數，不除 2³²） */
uint rng(inout uint a) { a += 0x6D2B79F5u; uint t = (a ^ (a >> 15u)) * (1u | a); t = (t + (t ^ (t >> 7u)) * (61u | t)) ^ t; return t ^ (t >> 14u); }
uint mulhi(uint u, uint n) { return ((u >> 16u) * n + (((u & 65535u) * n) >> 16u)) >> 16u; }   // = Math.floor(u / 2³² * n)
/* = decoGround 裡的 P()：先抽 x、再抽 y，這個像素落在圖裡、不是透明的字母就換成那個顏色（後畫的蓋掉先畫的） */
void P(inout uint s, int id, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  ivec2 z = SZ[id];
  int sx = 2 + int(mulhi(rng(s), uint(44 - z.x))), sy = 2 + int(mulhi(rng(s), uint(44 - z.y)));
  int dx = LX - sx, dy = LY - sy;
  if (dx < 0 || dy < 0 || dx >= z.x || dy >= z.y) return;
  int k = int(round(texelFetch(tStamp, ivec2(dx, id * 5 + dy), 0).r * 255.));
  if (k == 1) col = c1; else if (k == 2) col = c2; else if (k == 3) col = c3; else if (k == 4) col = c4;
}
/* = tileArt.ts decoGround（R() 呼叫的順序一個都不能差） */
void deco(int r, int tx, int ty) {
  uint s = uint((ty * MWc + tx) * 977 + 31);
  vec3 g1 = PAL[r * 6 + 1], g2 = PAL[r * 6 + 2], g5 = PAL[r * 6 + 5];
  vec3 s0 = STONE[r * 4], s1 = STONE[r * 4 + 1], s2 = STONE[r * 4 + 2], s3 = STONE[r * 4 + 3];
  if (r == 0) {
    int n = 0; if (rng(s) < ${T(.55)}) n = 1 + (rng(s) < ${T(.3)} ? 1 : 0);
    for (int k = 0; k < n; k++) { bool a = rng(s) < ${T(.5)}; if (a) ${P('tuft', 'g5', 'g2')} else ${P('tuft2', 'g5', 'g2')} }
    if (rng(s) < ${T(.14)}) { vec3 c = FLW[int(mulhi(rng(s), 5u))]; for (int k = 0; k < 8; k++) { if (k >= 1 + int(mulhi(rng(s), 3u))) break; ${P('flower', 'c', hx('#e8a33a'), 'g1')} } }
    if (rng(s) < ${T(.05)}) ${P('pebble', 's0', 's1', 's2', 's3')}
  } else if (r == 1) {
    if (rng(s) < ${T(.45)}) ${P('tuft2', 'g5', 'g2')}
    if (rng(s) < ${T(.14)}) ${P('fern', hx('#4f9a5e'), hx('#2f6a3e'))}
    if (rng(s) < ${T(.06)}) ${P('mush', DK, hx('#c4483e'), hx('#f4e4e0'), hx('#efe3c8'))}
    if (rng(s) < ${T(.08)}) ${P('twig', hx('#5a3c27'))}
  } else if (r == 2) {
    if (rng(s) < ${T(.14)}) ${P('pebble', 's0', 's1', 's2', 's3')}
    if (rng(s) < ${T(.12)}) ${P('tuft2', hx('#c8b080'), hx('#8a7650'))}
    if (rng(s) < ${T(.035)}) ${P('bone', hx('#e8e0cc'), hx('#8a8270'))}
  } else if (r == 3) {
    if (rng(s) < ${T(.14)}) ${P('ember', hx('#5a1a0c'), hx('#e8743b'), hx('#ffd27a'))}
    if (rng(s) < ${T(.08)}) ${P('shard', DK, hx('#4a3a4e'), hx('#2a2030'))}
    if (rng(s) < ${T(.06)}) ${P('pebble', 's0', 's1', 's2', 's3')}
  } else if (r == 5) {
    if (rng(s) < ${T(.1)}) ${P('shard', DK, hx('#c8ecff'), hx('#7ab8e8'))}
    if (rng(s) < ${T(.12)}) ${P('tuft2', hx('#b8a880'), hx('#7a6a50'))}
    if (rng(s) < ${T(.05)}) ${P('pebble', 's0', 's1', 's2', 's3')}
  } else if (r == 6) {
    if (rng(s) < ${T(.3)}) ${P('tuft', hx('#5a7040'), hx('#2e3a20'))}
    if (rng(s) < ${T(.08)}) ${P('mush', DK, hx('#8a4ab0'), hx('#e0c8f0'), hx('#c8b8a0'))}
    if (rng(s) < ${T(.1)}) ${P('twig', hx('#3a2c1c'))}
    if (rng(s) < ${T(.05)}) ${P('fern', hx('#3e5a30'), hx('#22301a'))}
  } else if (r == 8) {
    if (rng(s) < ${T(.35)}) ${P('tuft2', 'g5', 'g2')}
    if (rng(s) < ${T(.16)}) {
      vec3 c = ${hx('#c8b0ff')}; if (rng(s) < ${T(.5)}) c = ${hx('#e8f4ff')}; else if (rng(s) < ${T(.5)}) c = ${hx('#9ad8ff')};
      for (int k = 0; k < 8; k++) { if (k >= 1 + int(mulhi(rng(s), 3u))) break; ${P('flower', 'c', hx('#fff4b0'), 'g1')} }
    }
    if (rng(s) < ${T(.1)}) ${P('fern', hx('#4a9a86'), hx('#26604e'))}
    if (rng(s) < ${T(.04)}) ${P('pebble', 's0', 's1', 's2', 's3')}
  } else {
    if (rng(s) < ${T(.07)}) ${P('bone', hx('#d8d0bc'), hx('#6a6270'))}
    if (rng(s) < ${T(.08)}) ${P('pebble', 's0', 's1', 's2', 's3')}
  }
}
void main() {
  int ax = org.x + int(gl_FragCoord.x), ay = org.y + ${CA - 1} - int(gl_FragCoord.y);   // 貼圖第 0 列在最下面（跟畫布上傳時 flipY 一樣）
  int tx = ax / 48, ty = ay / 48;
  if (tx >= MWc || ty >= MHc) { outC = vec4(0.); return; }      // 地圖外面：CPU 也是留透明
  LX = ax - tx * 48; LY = ay - ty * 48;
  ivec2 tr = tileAt(tx, ty); int t = tr.x, r = tr.y;
  /* = tileArt.ts ground()：靠近別的地區的邊，有機會用隔壁地區的顏色（越靠邊機會越大） */
  int rU = tileAt(tx, max(ty - 1, 0)).y, rD = tileAt(tx, min(ty + 1, MHc - 1)).y, rL = tileAt(max(tx - 1, 0), ty).y, rR = tileAt(min(tx + 1, MWc - 1), ty).y;
  int d = 99, o = r;
  if (rL != r && LX < d) { d = LX; o = rL; }
  if (rR != r && 47 - LX < d) { d = 47 - LX; o = rR; }
  if (rU != r && LY < d) { d = LY; o = rU; }
  if (rD != r && 47 - LY < d) { d = 47 - LY; o = rD; }
  if (o != r && o != 4 && d < 24 && hashU(ax, ay * 3 + 1) < MIXT[d]) col = PAL[o * 6 + groundK(o, ax, ay)];
  else col = PAL[r * 6 + groundK(r, ax, ay)];
  if (t == ${GROUND}) deco(r, tx, ty);
  outC = vec4(col, 1.);
}`;
}

let mat: THREE.ShaderMaterial | null = null, scene: THREE.Scene, cam: THREE.OrthographicCamera;
function setup() {
  mapBuf = new Uint8Array(MW * MH * 2);
  tMap = nearest(new THREE.DataTexture(mapBuf, MW, MH, THREE.RGFormat, THREE.UnsignedByteType));
  mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    uniforms: { tMap: { value: tMap }, tN0: { value: noiseTex(NZ0) }, tN1: { value: noiseTex(NZ1) }, tN2: { value: noiseTex(NZ2) }, tLut: { value: lutTex() }, tStamp: { value: stampTex() }, org: { value: [0, 0] } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: fragSrc(),
  });
  scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}
/** 用顯示卡烤一塊地面，回傳畫好的貼圖（render target；丟掉地形時要 dispose 整個 target） */
export function gpuBake(renderer: THREE.WebGLRenderer, gx: number, gy: number, aniso = 1): THREE.WebGLRenderTarget {
  if (!mat) setup();
  if (dataDirty) {                                                       // 機關改過地圖格子：重新上傳格子和地區
    dataDirty = false;
    for (let i = 0; i < MW * MH; i++) { mapBuf[2 * i] = map[i]; mapBuf[2 * i + 1] = reg[i]; }
    tMap.needsUpdate = true;
  }
  const rt = new THREE.WebGLRenderTarget(CA, CA, { depthBuffer: false, stencilBuffer: false, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace, anisotropy: aniso });
  mat.uniforms.org.value = [gx * CA, gy * CA];                           // ivec2：three.js 要給一般陣列
  const prev = renderer.getRenderTarget(), sh = renderer.shadowMap.needsUpdate;
  renderer.shadowMap.needsUpdate = false;                                // 不要讓這一次 render 把「要重畫影子」用掉
  renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(prev);
  renderer.shadowMap.needsUpdate = sh;
  gpuGround.baked++;
  return rt;
}
/** playtest 用：顯示卡烤一塊，跟 CPU 烤的畫布逐像素比對。回傳 { n: 比了幾個像素, bad: 幾個不一樣, first: 第一個不一樣的位置和顏色 } */
let testR: THREE.WebGLRenderer | null = null;
export function gpuCompare(gx: number, gy: number, cpu: HTMLCanvasElement) {
  if (!testR) testR = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
  const rt = gpuBake(testR, gx, gy), px = new Uint8Array(CA * CA * 4);
  testR.readRenderTargetPixels(rt, 0, 0, CA, CA, px); rt.dispose();
  const ref = cpu.getContext('2d').getImageData(0, 0, CA, CA).data;
  let bad = 0, first = null;
  for (let y = 0; y < CA; y++) for (let x = 0; x < CA; x++) {
    const a = ((CA - 1 - y) * CA + x) * 4, b = (y * CA + x) * 4;          // 貼圖第 0 列 = 畫布最下面那列
    if (px[a] !== ref[b] || px[a + 1] !== ref[b + 1] || px[a + 2] !== ref[b + 2] || px[a + 3] !== ref[b + 3]) {
      if (!first) first = { x, y, gpu: [...px.slice(a, a + 4)], cpu: [...ref.slice(b, b + 4)] }; bad++; }
  }
  return { n: CA * CA, bad, first };
}
