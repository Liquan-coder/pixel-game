/* 3D 地面「顯示卡烤圖」（未來展望：地面改由顯示卡算）
   以前每一塊地面（16×16 格 = 768×768 美術像素）都由 CPU 跑 world/tileArt.ts 的 bakeTileHD 一個像素一個像素算，一塊 10~20ms，
   跑步時要一點一點分好幾幀烤。這裡把同一套公式翻成 GLSL，讓顯示卡一次畫完一整塊（不到 1ms），畫進一張貼圖，之後跟以前一樣用（有 mipmap，遠處不閃）。
   · 畫出來的每個像素要跟 CPU 烤的一樣（playtest「3D 顯示卡烤地面」逐像素比對）
   · 會畫：一般地面（地區配色雜訊、地區交界漸變、小裝飾）、道路、水（睡蓮）、熔岩、橋、樓梯、石板地（地毯、白骨）、懸崖頂（石塊紋）、殘垣（磚牆、牆頂）
     還不會畫（交給 CPU 烤，gpuOK() 回傳 false）：牆上的火把座、?big 外掛裝飾
   · 懸崖頂的石塊紋、熔岩、睡蓮用到開根號和小數乘法，顯示卡（32 位元）跟 JS（64 位元）在邊界上偶爾差一點 → 極少數像素不一樣（playtest 容許 0.1%）
   · 改公式的時候兩邊都要改：tileArt.ts 的 bakeTileHD / groundKFast / ground / decoGround ↔ 這裡的同名函式 */
import * as THREE from 'three';
import { ARENA, BRIDGE, CLIFF, CRATE, DOOR, FOG, GROUND, LAVA, MH, MW, PILLAR, RFLOOR, ROAD, RWALL, STAIRS, WATER, hgt, map, reg, torches } from '../world/map';
import { CARPU, CRUSTU, LAVU, NZ0, NZ1, NZ2, RUINU, SCU, TA, WATU, WOODU } from '../world/gen';
import { CH, mapVer } from '../world/chunks';
import { DECO as HOOK } from '../world/deco';
import { GDECO, GDP, ICEU, LILY, MUDU, STAIR_U } from '../world/tileArt';

export const gpuGround = { on: new URLSearchParams(location.search).get('gpuground') !== '0', baked: 0, reused: 0, compileMs: 0 };   // compileMs：第一次烤（含編譯著色器）花了幾 ms，試驗場顯示；reused：RT 物件池複用次數   // ?gpuground=0 = 全部照舊用 CPU 烤（比較用）
const CA = CH * TA;                                                      // 一塊幾個美術像素寬（768）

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
  for (const t of torches) if (t.tx >= tx0 && t.tx < tx0 + CH && t.ty >= ty0 && t.ty < ty0 + CH) { v = false; break; }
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
const LUTS = [
  (v: number) => ((v * .83 + 97) | 0) % 192,                             // 0：地面中尺度雜訊第二層的 x
  (v: number) => ((v * .83 + 41) | 0) % 192,                             // 1：第二層的 y
  (v: number) => ((v * 2.2) | 0) % 160,                                  // 2：荒地細紋的 y
  (v: number) => ((v * 1.7) | 0) % 160,                                  // 3：道路邊緣的鋸齒
  (v: number) => ((v * .45) | 0) % 192,                                  // 4：熔岩流動紋的 x
  (v: number) => ((v * 1.1) | 0) % 192,                                  // 5：熔岩流動紋的 y
  (v: number) => ((v * .3 + 70) | 0) % 192,                              // 6：熔岩結痂的 x
  (v: number) => ((v * .3 + 20) | 0) % 192,                              // 7：熔岩結痂的 y
  (v: number) => ((v * .7) | 0) % 192,                                   // 8：崖頂青苔
];
function lutTex() {
  const d = new Float32Array(LUT_W * LUT_ROWS * LUTS.length);
  LUTS.forEach((f, i) => { for (let v = 0; v < LUT_N; v++) d[i * LUT_W * LUT_ROWS + v] = f(v); });
  return nearest(new THREE.DataTexture(d, LUT_W, LUT_ROWS * LUTS.length, THREE.RedFormat, THREE.FloatType));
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
  const arr = (name: string, a: string[]) => `const vec3 ${name}[${a.length}] = vec3[${a.length}](${a.join(', ')});`;
  const RK = ['fl', 'fl2', 'gr', 'hi', 'wf', 'wf2', 'mo', 'cap', 'top', 'edge', 'moss'];   // 殘垣、石板地的調色盤（RU[r * 11 + 第幾個]）
  const consts = [arr('ROADP', SCU.flatMap(s => s.road.map(rgb))), arr('FACEP', SCU.flatMap(s => s.face.map(rgb))), arr('LIPP', SCU.flatMap(s => s.lip.map(rgb))), arr('BANKP', SCU.flatMap(s => s.bank.map(rgb))),
    arr('RU', RUINU.flatMap(u => RK.map(k => rgb(u[k] || 0)))), `const bool RMOSS[9] = bool[9](${RUINU.map(u => u.moss ? 'true' : 'false').join(', ')});`, `const vec3 MOSS1 = ${rgb(RUINU[1].moss)};`,
    arr('WATP', WATU.map(rgb)), arr('ICEP', ICEU.map(rgb)), arr('MUDP', MUDU.map(rgb)), arr('LAVP', LAVU.map(rgb)), arr('CRUP', CRUSTU.map(rgb)), arr('WOODP', WOODU.map(rgb)),
    arr('CARPP', CARPU.map(rgb)), arr('STAIRP', STAIR_U.map(rgb)), arr('LILYP', LILY.map(rgb))].join('\n');
  const GT = (p: number) => u32(Math.floor(p * 4294967296));            // JS 的 hash2() > p  ⟺  32 位元整數 > floor(p·2³²)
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
${consts}
const vec3 DKC = ${DK};
const int T_GROUND = ${GROUND}, T_ROAD = ${ROAD}, T_WATER = ${WATER}, T_LAVA = ${LAVA}, T_CLIFF = ${CLIFF}, T_RWALL = ${RWALL}, T_RFLOOR = ${RFLOOR}, T_BRIDGE = ${BRIDGE}, T_PILLAR = ${PILLAR}, T_CRATE = ${CRATE}, T_FOG = ${FOG}, T_STAIRS = ${STAIRS};
const int D0 = ${DOOR[0]}, D1 = ${DOOR[1]}, D2 = ${DOOR[2]}, ARENA_Y0 = ${ARENA.y0};
vec3 col; int LX, LY;
uint hashU(int x, int y) { uint h = uint(x) * 374761393u + uint(y) * 668265263u; h = (h ^ (h >> 13u)) * 1274126177u; return h ^ (h >> 16u); }
int lut(int i, int v) { return int(texelFetch(tLut, ivec2(v & 1023, i * LROWS + (v >> 10)), 0).r); }
ivec3 tileAt(int tx, int ty) { return ivec3(round(texelFetch(tMap, ivec2(tx, ty), 0).rgb * 255.)); }   // 格子、地區、高度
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
void stampAt(int id, int sx, int sy, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  ivec2 z = SZ[id];
  int dx = LX - sx, dy = LY - sy;
  if (dx < 0 || dy < 0 || dx >= z.x || dy >= z.y) return;
  int k = int(round(texelFetch(tStamp, ivec2(dx, id * 5 + dy), 0).r * 255.));
  if (k == 1) col = c1; else if (k == 2) col = c2; else if (k == 3) col = c3; else if (k == 4) col = c4;
}
void P(inout uint s, int id, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  ivec2 z = SZ[id];
  int sx = 2 + int(mulhi(rng(s), uint(44 - z.x))); int sy = 2 + int(mulhi(rng(s), uint(44 - z.y)));
  stampAt(id, sx, sy, c1, c2, c3, c4);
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
/* ---------- 共用 ---------- */
float n0(int x, int y) { return texelFetch(tN0, ivec2(x % 960, y % 960), 0).r; }
float n1(int x, int y) { return texelFetch(tN1, ivec2(x % 192, y % 192), 0).r; }
float n2(int x, int y) { return texelFetch(tN2, ivec2(x % 160, y % 160), 0).r; }
bool isWall(int t) { return t == T_CLIFF || t == T_RWALL; }
bool isRoadish(int t) { return t == T_ROAD || t == T_BRIDGE || t == T_RFLOOR || t == T_FOG; }
bool isWaterish(int t) { return t == T_WATER || t == T_BRIDGE; }
bool isLavaish(int t) { return t == T_LAVA || t == T_BRIDGE; }
bool walkable(int t) { return t == T_GROUND || t == T_ROAD || t == T_RFLOOR || t == T_BRIDGE || t == T_FOG || t == T_STAIRS; }
int tileOr(int x, int y) { return (x < 0 || y < 0 || x >= MWc || y >= MHc) ? T_CLIFF : tileAt(x, y).x; }   // = gen.ts tileAt（地圖外面當懸崖）
int lvAt(int x, int y) { if (x < 0 || y < 0 || x >= MWc || y >= MHc) return -1; ivec3 v = tileAt(x, y); return v.x != T_CLIFF ? -1 : max(0, v.z - 1); }
vec3 bank(int r, int ax, int ay) { return BANKP[r * 3 + (LY < 2 ? 2 : (hashU(ax, ay >> 2) < 1288490189u ? 0 : 1))]; }
/* = ground()：靠近別的地區的邊，有機會用隔壁地區的顏色（越靠邊機會越大） */
vec3 groundCol(int ax, int ay, int tx, int ty, int r) {
  int rU = tileAt(tx, max(ty - 1, 0)).y, rD = tileAt(tx, min(ty + 1, MHc - 1)).y, rL = tileAt(max(tx - 1, 0), ty).y, rR = tileAt(min(tx + 1, MWc - 1), ty).y;
  int d = 99, o = r;
  if (rL != r && LX < d) { d = LX; o = rL; }
  if (rR != r && 47 - LX < d) { d = 47 - LX; o = rR; }
  if (rU != r && LY < d) { d = LY; o = rU; }
  if (rD != r && 47 - LY < d) { d = 47 - LY; o = rD; }
  if (o != r && o != 4 && d < 24 && hashU(ax, ay * 3 + 1) < MIXT[d]) return PAL[o * 6 + groundK(o, ax, ay)];
  return PAL[r * 6 + groundK(r, ax, ay)];
}
/* 整數 A + 小數 s 存成 32 位元小數時，小數部分會變成多少（A 一定是那一格寬的整數倍，所以只要捨入 s） */
float snap32(int A, float s) {
  float m = max(abs(float(A) + s), 1.);
  int e = int(floor(log2(m)));                                           // 2 的幾次方（log2 在剛好 2 的次方附近可能差一點，下面校正）
  if (exp2(float(e)) > m) e--; else if (exp2(float(e + 1)) <= m) e++;
  float ulp = exp2(float(e - 23));
  return roundEven(s / ulp) * ulp;
}
/* 石板地的裂痕：abs((u - v) - (hash2 · 40) % 8) < .8，用整數算（hash2 · 40 % 8 = (h · 5 的低 32 位元) / 2²⁹） */
bool crack(int i, uint h) {
  if (i < 0 || i > 8) return false;
  uint W = h * 5u, lo = i == 0 ? 0u : uint(i) * 536870912u - 429496729u, hi = i == 8 ? 4294967295u : uint(i) * 536870912u + 429496729u;
  return W >= lo && W <= hi;
}
/* ---------- 各種地塊（= tileArt.ts bakeTileHD 的各段，3D 模式：不畫崖壁正面、牆腳影子） ---------- */
void cliffTop(int ax, int ay, int tx, int ty, int r, int up, int dn, int lf, int rt) {   // 崖頂：Worley 石塊 + 亮邊 + 黑框
  int L = lvAt(tx, ty), Ld = lvAt(tx, ty + 1), Ll = lvAt(tx - 1, ty), Lr = lvAt(tx + 1, ty), Lu = lvAt(tx, ty - 1);
  bool eL = !isWall(lf) || (Ll >= 0 && Ll < L), eR = !isWall(rt) || (Lr >= 0 && Lr < L), eU = !isWall(up) || (Lu >= 0 && Lu < L), eD = !isWall(dn) || (Ld >= 0 && Ld < L);
  bool mossR = r <= 1 || r == 6;
  int ci = ax / 14, cj = ay / 14;
  float d1 = 1e9, d2 = 1e9, bx = 0., by = 0.; int id = 0;
  for (int j = cj - 1; j <= cj + 1; j++) for (int i = ci - 1; i <= ci + 1; i++) {
    /* 石塊中心 = boulderCells 的 BPX / BPY：JS 把 (格點 + .15 + 雜湊·.7)·14 存進 Float32Array（捨入成 32 位元小數，在 38000 附近一格是 0.0039）。
       顯示卡驅動會重排運算、跳過這次捨入，石縫邊緣就差一點 → 自己算捨入：中心 = 格點·14 + 偏移，偏移照「那個大小的 32 位元小數一格多寬」四捨五入，全部用小數字算 */
    float ox = snap32(i * 14, (.15 + float(hashU(i, j)) / 4294967296. * .7) * 14.);
    float oy = snap32(j * 14, (.15 + float(hashU(j + 911, i)) / 4294967296. * .7) * 14.);
    float dx = float(ax - i * 14) - ox, dy = (float(ay - j * 14) - oy) * 1.2, d = dx * dx + dy * dy;
    if (d < d1) { d2 = d1; d1 = d; bx = dx; by = dy; id = i * 7919 + j; } else if (d < d2) d2 = d;
  }
  float gap = sqrt(d2) - sqrt(d1), s2 = -(bx + by) * (1. / 14.);
  int k = 2 + (s2 > .2 ? 1 : 0) + (s2 > .55 ? 1 : 0) - (s2 < -.3 ? 1 : 0) + (L - 1);
  if (hashU(ax, ay) < 257698038u) k--;
  vec3 c = FACEP[r * 5 + clamp(k, 0, 4)];
  if (L == 3 && r != 3 && s2 > -.35) c = (r == 5 || r == 2) ? LIPP[r * 4 + (s2 > .3 ? 3 : 2)] : FACEP[r * 5 + (s2 > .3 ? 4 : 3)];
  else if (r == 5 && s2 > -.05 && hashU(id, 5) < 3650722202u) c = LIPP[r * 4 + (s2 > .45 ? 3 : 2)];
  else if (mossR && s2 > .1 && n1(lut(8, ax), lut(8, ay)) > .6) c = LIPP[r * 4 + (s2 > .5 ? 3 : 2)];
  else if (r == 3 && gap < 3.2 && gap >= 1.6 && hashU(id, 3) < 1503238554u) c = LAVP[3];
  if (gap < 1.6) c = FACEP[r * 5]; else if (gap < 2.8 && bx + by > 0.) c = FACEP[r * 5 + 1];
  int e = eU ? LY : 99;
  if (eL && LX < e) e = LX;
  if (eR && 47 - LX < e) e = 47 - LX;
  if (eD && 47 - LY < e) e = 47 - LY;
  if (e < 2) c = DKC; else if (e < 4) c = FACEP[r * 5 + 4];
  col = c;
}
void rwall(int ax, int ay, int tx, int ty, int r, int up, int dn, int lf, int rt) {
  int b = r * 11; vec3 c;
  if (!isWall(dn)) {                                                     // 磚牆：交錯磚塊 + 灰縫 + 頂石 + 青苔垂落
    bool noL = !isWall(lf), noR = !isWall(rt);
    int brRow = LY >> 3, off = ((brRow + tx) & 1) * 8, by = LY & 7, bx = (LX + off) & 15, brick = (tx * 4 + ((LX + off) >> 4)) * 31 + ty * 8 + brRow;
    if (by == 7 || bx == 15) c = RU[b + 6];
    else {
      uint h = hashU(brick, 3);
      c = h < ${T(.3)} ? RU[b + 5] : h < ${T(.85)} ? RU[b + 4] : RU[b + 3];
      if (by == 0 || bx == 0) c = h < ${T(.3)} ? RU[b + 4] : RU[b + 3];
      if (by == 6) c = RU[b + 5];
      if (hashU(ax, ay) < 171798692u) c = RU[b + 6];
    }
    if (LY < 4) c = LY == 3 ? RU[b + 6] : LY == 0 ? RU[b + 3] : RU[b + 7];
    int AY0 = ty * 48;
    if (RMOSS[r] && hashU(ax, AY0) < ${T(.3)} && LY >= 3 && LY < 4 + int(mulhi(hashU(ax + 7, AY0), 10u))) c = ((LY + ax) % 3) != 0 ? RU[b + 10] : MOSS1;
    if (LY >= 45) c = RU[b + 6];
    if ((noL && LX < 1) || (noR && LX > 46)) c = RU[b + 6];
  } else {                                                               // 牆頂：深色大石磚 + 外圈亮邊 + 黑框
    bool eL = !isWall(lf), eR = !isWall(rt), eU = !isWall(up);
    int brRow = ay / 12, off = (brRow & 1) * 8, v = ay % 12, u = (ax + off) & 15;
    uint h = hashU((ax + off) >> 4, brRow);
    c = (u == 0 || v == 0) ? RU[b + 8] : (u == 1 || v == 1) ? RU[b + 5] : h < 1503238554u ? RU[b + 6] : RU[b + 9];
    if (hashU(ax, ay) < 171798692u) c = RU[b + 8];
    int e = eU ? LY : 99;
    if (eL && LX < e) e = LX;
    if (eR && 47 - LX < e) e = 47 - LX;
    if (e < 2) c = DKC; else if (e < 4) c = RU[b + 7];
  }
  col = c;
}
vec3 wp(int w, int k) { return w == 1 ? ICEP[k] : w == 2 ? MUDP[k] : WATP[k]; }
void lily(int tx, int ty) {                                              // 睡蓮葉：橢圓 + 一道缺口，偶爾開一朵粉紅小花
  int cx = 8 + int(mulhi(hashU(ty, tx), 26u)), cy = 14 + int(mulhi(hashU(tx + 5, ty), 22u));
  uint hu = hashU(tx, ty + 9); int R = 5 + int(mulhi(hu, 3u));
  int x = LX - cx, y = LY - cy;
  if (y >= -R && y <= R && x >= -R - 1 && x <= R + 1) {
    float d = float(x * x) / float((R + 1) * (R + 1)) + float(y * y) / float(R * R);
    if (d <= 1. && !(x > 0 && 3 * abs(y) <= x)) col = d > .78 ? LILYP[0] : (x + y <= -3 ? LILYP[3] : (d < .35 && hu > 2147483648u) ? LILYP[2] : LILYP[1]);   // x + y < -R·.4（R = 5~7）⟺ x + y ≤ -3
  }
  if (hu > ${GT(.7)} && ((x == -1 && y == -1) || (x == -2 && y == -1) || (x == -1 && y == -2))) col = LILYP[4];
}
void water(int ax, int ay, int tx, int ty, int r, int up, int dn, int lf, int rt, bool isW) {   // 水：橫向波紋、深淺、白色浪花、北岸土坡
  bool wU = isWaterish(up), wD = isWaterish(dn), wL = isWaterish(lf), wR = isWaterish(rt), deep = wU && wD && wL && wR;
  int w = r == 5 ? 1 : r == 6 ? 2 : 0;
  float n = n1(ax, ay * 3);
  int k = 3 + (n > .62 ? 1 : 0) - (n < .36 ? 1 : 0) - (deep ? 1 : 0);
  if (abs(n2(ax >> 1, ay * 2) - .5) < .025) k = 5;
  int d = !wD ? 47 - LY : 99;
  if (!wL && LX < d) d = LX;
  if (!wR && 47 - LX < d) d = 47 - LX;
  if (d < 2) k = 6; else if (d < 5) k = max(k, 5); else if (d < 10) k = max(k, 4);
  if (d < 1) col = BANKP[r * 3];
  else {
    if (r == 5 && k < 5 && hashU(ax >> 3, ay >> 3) < 214748365u && (ax + ay * 2) % 13 == 6) k = 6;   // 冰面裂紋
    col = wp(w, k);
    if (!wU) { if (LY < 7) col = bank(r, ax, ay); else if (LY < 9) col = wp(w, 6); else if (LY < 14) col = wp(w, max(k, 5)); }
  }
  if (isW && (r == 6 || r == 1 || r == 8) && hashU(tx, ty) < (r == 6 ? ${T(.45)} : ${T(.2)})) lily(tx, ty);
}
void lava(int ax, int ay, int r, int up, int dn, int lf, int rt) {      // 熔岩：流動紋 + 黑色結痂 + 發光邊
  bool lU = isLavaish(up), lD = isLavaish(dn), lL = isLavaish(lf), lR = isLavaish(rt);
  float n = .65 * n1(lut(4, ax), lut(5, ay)) + .35 * n0(ax * 2, ay * 2), m = n1(lut(6, ax), lut(7, ay));
  int k = 3 + (n > .55 ? 1 : 0) + (n > .64 ? 1 : 0) + (n > .74 ? 1 : 0) - (n < .36 ? 1 : 0);
  if (abs(n - .64) < .012) k = 4 + ((ax + ay) & 1);
  vec3 c = LAVP[k];
  if (m > .72) c = m > .745 ? CRUP[m > .8 ? 0 : m > .77 ? 1 : 2] : LAVP[6];
  int d = !lD ? 47 - LY : 99;
  if (!lL && LX < d) d = LX;
  if (!lR && 47 - LX < d) d = 47 - LX;
  if (d < 2) c = CRUP[1]; else if (d < 4) c = LAVP[6];
  if (!lU) { if (LY < 7) c = bank(r, ax, ay); else if (LY < 9) c = LAVP[7]; else if (LY < 12) c = LAVP[6]; }
  col = c;
}
void bridge(int ax, int ay, int tx, int ty, int r, int up, int dn, int lf, int rt) {
  bool horiz = walkable(lf) && walkable(rt) && lf != T_FOG;
  bool e0 = horiz ? up != T_BRIDGE : lf != T_BRIDGE, e1 = horiz ? dn != T_BRIDGE : rt != T_BRIDGE;
  if (r == 3) {                                                          // 熔岩上的石橋
    int u = ax & 15, v = ay % 12; uint s = hashU((ax >> 4) + ((ay / 12) & 1) * 7, ay / 12);
    col = (u == 0 || v == 0) ? ROADP[r * 5] : (v == 1 || u == 1) ? ROADP[r * 5 + 4] : ROADP[r * 5 + (s < ${T(.4)} ? 2 : 3)]; return;
  }
  int a = horiz ? LX : LY, b = horiz ? LY : LX, pa = horiz ? ax : ay, pb = horiz ? ay : ax;
  int board = a / 12, u = a % 12;
  int k = 3 + (n2(pa * 3 + board * 40, pb >> 2) > .55 ? 1 : 0) - (hashU(board, horiz ? tx : ty) < ${T(.3)} ? 1 : 0);
  if (u == 11) k = 0; else if (u == 0) k = 4; else if (u == 10) k = 2;
  if ((u == 3 || u == 8) && (b == 6 || b == 41)) k = 5;
  if ((e0 && b < 4) || (e1 && b > 43)) k = (b == 0 || b == 47) ? 0 : (b == 1 || b == 46) ? 2 : 1;
  col = WOODP[max(k, 0)];
}
void stairs(int r) {                                                     // 地底遺跡的入口：石框 + 一階一階往下
  int b = r * 11;
  if (LX < 5 || LX > 42 || LY < 4) { col = (LX < 2 || LX > 45 || LY < 2) ? RU[b + 2] : RU[b + 7]; return; }
  int st = (LY - 4) / 9, v = (LY - 4) % 9;
  col = v < 2 ? STAIRP[max(0, 4 - st)] : STAIRP[max(0, 3 - st)];
  if (v == 8) col = STAIRP[0];
  if (LX < 8 || LX > 39) col = STAIRP[max(0, 2 - st)];
}
void rfloor(int ax, int ay, int tx, int ty, int r) {                    // 石板地：交錯石板 + 光影 + 裂痕 + 青苔（王座前是地毯）
  int b = r * 11;
  bool door = r == 4 && tx >= D0 && tx <= D2 && ty > ARENA_Y0;
  if (door) {
    bool ex = (tx == D0 && LX < 4) || (tx == D2 && LX > 43);
    col = ex ? CARPP[(LX == 2 || LX == 45) ? 5 : 4] : CARPP[((ax + ay) % 12 == 0 || abs(ax - ay) % 12 == 0) ? 3 : (tx == D1 ? 2 : 1)]; return;
  }
  int sr = ay / 24, off = (sr & 1) * 12, v = ay % 24, sc = (ax + off) / 24, u = (ax + off) % 24;
  uint h = hashU(sc, sr), hu = hashU(ax, ay);
  vec3 c = h < ${T(.4)} ? RU[b + 1] : RU[b];
  if (u == 0 || v == 0) c = RU[b + 2]; else if (u == 1 || v == 1) c = RU[b + 3]; else if (u == 23 || v == 23) c = RU[b + 6];
  else {
    if (hu < 107374183u) c = RU[b + 3]; else if (hu > 4187593113u) c = RU[b + 2];
    if (h > ${GT(.82)} && crack(u - v, h) && u > 4 && u < 20) c = RU[b + 2];
  }
  if (RMOSS[r] && n1(ax, ay) > .74 && (u == 0 || v == 0 || hu < 1288490189u)) c = RU[b + 10];
  col = c;
  if (r == 4 && hashU(tx, ty) < ${T(.06)}) stampAt(${id('bone')}, 14 + int(mulhi(hashU(ty, tx), 16u)), 22, ${hx('#e8e0cc')}, ${hx('#8a8270')}, ${Z}, ${Z});   // decoBones
}
void road(int ax, int ay, int tx, int ty, int r, int up, int dn, int lf, int rt) {   // 泥土路，邊緣不規則地吃進草地
  bool nr0 = !isRoadish(up), nr1 = !isRoadish(dn), nr2 = !isRoadish(lf), nr3 = !isRoadish(rt), anyEdge = nr0 || nr1 || nr2 || nr3;
  int d = 99;
  if (nr0 && LY < d) d = LY;
  if (nr1 && 47 - LY < d) d = 47 - LY;
  if (nr2 && LX < d) d = LX;
  if (nr3 && 47 - LX < d) d = 47 - LX;
  int th = anyEdge ? 2 + int(n2(lut(3, ax), lut(3, ay)) * 9.) : 0;
  if (d < th) { col = groundCol(ax, ay, tx, ty, r); return; }
  float big = n0(ax + 300, ay), mid = n1(ax + 50, ay);
  uint hu = hashU(ax, ay);
  int k = big > .58 ? 3 : 2;
  if (abs(big - .58) < .02) k = 2 + ((ax + ay) & 1);
  if (mid > .74) k++; else if (mid < .25) k--;
  if (hu < 51539608u) k = 4; else if (hu > 4252017623u) k = 0; else if (hashU(ax, ay - 1) < 51539608u) k = 1;
  col = ROADP[r * 5 + clamp(k, 0, 4)];
  if (d < th + 2) col = ROADP[r * 5];
}
void main() {
  int ax = org.x + int(gl_FragCoord.x), ay = org.y + ${CA - 1} - int(gl_FragCoord.y);   // 貼圖第 0 列在最下面（跟畫布上傳時 flipY 一樣）
  int tx = ax / 48, ty = ay / 48;
  if (tx >= MWc || ty >= MHc) { outC = vec4(0.); return; }              // 地圖外面：CPU 也是留透明
  LX = ax - tx * 48; LY = ay - ty * 48;
  ivec3 tr = tileAt(tx, ty); int t = tr.x, r = tr.y;
  int up = tileOr(tx, ty - 1), dn = tileOr(tx, ty + 1), lf = tileOr(tx - 1, ty), rt = tileOr(tx + 1, ty);
  if (t == T_CLIFF) cliffTop(ax, ay, tx, ty, r, up, dn, lf, rt);
  else if (t == T_RWALL) rwall(ax, ay, tx, ty, r, up, dn, lf, rt);
  else if (t == T_BRIDGE) bridge(ax, ay, tx, ty, r, up, dn, lf, rt);  // 橋：先畫的水 / 熔岩會整片被橋板蓋掉
  else if (t == T_WATER) water(ax, ay, tx, ty, r, up, dn, lf, rt, true);
  else if (t == T_LAVA) lava(ax, ay, r, up, dn, lf, rt);
  else if (t == T_STAIRS) stairs(r);
  else if (t == T_RFLOOR || t == T_PILLAR || t == T_CRATE || t == T_FOG) rfloor(ax, ay, tx, ty, r);
  else if (t == T_ROAD) road(ax, ay, tx, ty, r, up, dn, lf, rt);
  else { col = groundCol(ax, ay, tx, ty, r); if (t == T_GROUND) deco(r, tx, ty); }
  outC = vec4(col, 1.);
}`;
}

let mat: THREE.ShaderMaterial | null = null, scene: THREE.Scene, cam: THREE.OrthographicCamera;
function setup() {
  mapBuf = new Uint8Array(MW * MH * 4);
  tMap = nearest(new THREE.DataTexture(mapBuf, MW, MH, THREE.RGBAFormat, THREE.UnsignedByteType));
  mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    uniforms: { tMap: { value: tMap }, tN0: { value: noiseTex(NZ0) }, tN1: { value: noiseTex(NZ1) }, tN2: { value: noiseTex(NZ2) }, tLut: { value: lutTex() }, tStamp: { value: stampTex() }, org: { value: [0, 0] } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: fragSrc(),
  });
  scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}
/* RenderTarget 物件池（依 WebGLRenderer 分開存放，不讓 playtest 的 testR 混到主畫面）：
   每張 768×768 + mipmap ≈ 3MB VRAM，衝刺跨過大量區塊時直接循環複用，不再高頻 dispose() 再 new 造成手機 GPU 記憶體抖動 */
const rtPools = new WeakMap<THREE.WebGLRenderer, THREE.WebGLRenderTarget[]>();
const poolOf = (r: THREE.WebGLRenderer) => { let p = rtPools.get(r); if (!p) rtPools.set(r, p = []); return p; };
/** 地形塊從畫面清掉時歸還 render target 進池子複用（超過上限才真的 dispose） */
export function gpuRelease(renderer: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, maxKeep = 24) {
  const p = poolOf(renderer);
  if (p.length < maxKeep) p.push(rt); else rt.dispose();
}
/** 用顯示卡烤一塊地面，回傳畫好的貼圖（render target；丟掉地形時呼叫 gpuRelease 歸還池子複用） */
export function gpuBake(renderer: THREE.WebGLRenderer, gx: number, gy: number, aniso = 1): THREE.WebGLRenderTarget {
  const first = !mat, t0 = performance.now();
  if (!mat) setup();
  if (dataDirty) {                                                       // 機關改過地圖格子：重新上傳格子和地區
    dataDirty = false;
    for (let i = 0; i < MW * MH; i++) { mapBuf[4 * i] = map[i]; mapBuf[4 * i + 1] = reg[i]; mapBuf[4 * i + 2] = hgt[i]; }
    tMap.needsUpdate = true;
  }
  let rt = poolOf(renderer).pop();
  if (rt) {
    gpuGround.reused++;
    if (rt.texture.anisotropy !== aniso) rt.texture.anisotropy = aniso;
  } else {
    rt = new THREE.WebGLRenderTarget(CA, CA, { depthBuffer: false, stencilBuffer: false, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace, anisotropy: aniso });
  }
  mat.uniforms.org.value = [gx * CA, gy * CA];                           // ivec2：three.js 要給一般陣列
  const prev = renderer.getRenderTarget(), sh = renderer.shadowMap.needsUpdate;
  renderer.shadowMap.needsUpdate = false;                                // 不要讓這一次 render 把「要重畫影子」用掉
  renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(prev);
  renderer.shadowMap.needsUpdate = sh;
  gpuGround.baked++;
  if (first) gpuGround.compileMs = Math.round(performance.now() - t0);
  return rt;
}
/** playtest 用：顯示卡烤一塊，跟 CPU 烤的畫布逐像素比對。回傳 { n: 比了幾個像素, bad: 幾個不一樣, first: 第一個不一樣的位置和顏色 } */
let testR: THREE.WebGLRenderer | null = null;
export function gpuCompare(gx: number, gy: number, cpu: HTMLCanvasElement, list?: any[]) {
  if (!testR) testR = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
  const rt = gpuBake(testR, gx, gy), px = new Uint8Array(CA * CA * 4);
  testR.readRenderTargetPixels(rt, 0, 0, CA, CA, px); gpuRelease(testR, rt, 2);
  const ref = cpu.getContext('2d').getImageData(0, 0, CA, CA).data;
  let bad = 0, first = null;
  for (let y = 0; y < CA; y++) for (let x = 0; x < CA; x++) {
    const a = ((CA - 1 - y) * CA + x) * 4, b = (y * CA + x) * 4;          // 貼圖第 0 列 = 畫布最下面那列
    if (px[a] !== ref[b] || px[a + 1] !== ref[b + 1] || px[a + 2] !== ref[b + 2] || px[a + 3] !== ref[b + 3]) {
      if (!first) first = { x, y, gpu: [...px.slice(a, a + 4)], cpu: [...ref.slice(b, b + 4)] }; if (list && list.length < 400) list.push([x, y, [...px.slice(a, a + 3)], [...ref.slice(b, b + 3)]]); bad++; }
  }
  return { n: CA * CA, bad, first };
}
