// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import * as THREE from 'three';
import { map } from '../../world/map';
import { ctx, F, setSnap } from '../../core/canvas';
import { G } from '../../core/state';
import { perf } from '../isoState';
import { AR } from '../../world/gen';
import { ENT_BIAS, SU, depthBias, px, setSU } from './materials';
import { CB, CR, init, ready, scene, sun } from './scene';
import { U } from './consts';
import { ov, ovX, ovY } from './project';

/* ---------- 角色、怪：攔截原本的畫法，直接變成 3D 的小方塊（不用每幀上傳圖） ----------
   畫角色的程式幾乎只用 drawImage（貼一張事先畫好的圖）和 fillRect（色塊）。畫角色的時候把這兩個指令換掉：
   不真的畫，而是記下「哪張圖、四個角在哪、透明度」，在 3D 裡用同一個位置畫出來。
   每張圖只在第一次出現時上傳（走路的每一格、每把武器、每隻怪），之後每一幀只送位置 → 幾十 KB，不是幾百 MB。
   攔不到的指令（少數的路徑、文字）照常畫在疊在上面的 2D 畫布，位置一樣對得上 */
type Batch = { pos: number[]; uv: number[]; col: number[]; n: number; tex: THREE.Texture; add: boolean; fx?: boolean; shade?: boolean };
export const texOf = new WeakMap<object, THREE.Texture>();
const matNorm = new WeakMap<THREE.Texture, THREE.MeshLambertMaterial>();   // 全域共用材質（避免每個 pool 各自建一份、越積越多）
const matAdd = new WeakMap<THREE.Texture, THREE.MeshBasicMaterial>();
export const WHITE = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();
export const batches = new Map<THREE.Texture, Batch>(), addBatches = new Map<THREE.Texture, Batch>(), fxBatches = new Map<THREE.Texture, Batch>();   // fx = 貼地的特效（不受光照，見 groundFlat）
export const shadeBatches = new Map<THREE.Texture, Batch>();              // 躺在地上的角色影子（ground.shade）
let fxMatV: THREE.Material;
/** 貼地特效的材質：不受光照（光圈、魔法陣是發光的，用立牌的打光會變暗變灰），深度跟角色一樣讓 ENT_BIAS，前後關係照幾何 */
export const gfxMat = () => fxMatV ??= depthBias(new THREE.MeshBasicMaterial({ map: WHITE, vertexColors: true, transparent: true, alphaTest: .02, side: THREE.DoubleSide, premultipliedAlpha: true }), ENT_BIAS);
const batchPool: Batch[] = []; let batchUsed = 0;
export let entCount = 0, upBytes = 0;
/** draw.ts 每幀讀一次「這一幀新上傳了幾 bytes」並歸零（let 只能在宣告它的檔案裡改，所以包成函式） */
export function takeUpBytes() { const b = upBytes; upBytes = 0; return b; }
const cur = { x: 0, y: 0, ox: 0, oy: 0, q: 0, foot: new THREE.Vector3() };
const colorCache = new Map<string, number[] | null>();
export function texFor(img: any) {
  let t = texOf.get(img); if (t) return t;
  t = px(new THREE.CanvasTexture(img)); texOf.set(img, t); upBytes += (img.width * img.height * 4) || 0;   // 第一次見到這張圖：上傳一次
  return t;
}
export function entMat(tex: THREE.Texture, add: boolean): THREE.Material {
  if (add) {
    let m = matAdd.get(tex);
    if (!m) matAdd.set(tex, m = depthBias(new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true }), ENT_BIAS));
    return m;
  }
  let m = matNorm.get(tex);
  if (!m) matNorm.set(tex, m = depthBias(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, transparent: true, alphaTest: .02, side: THREE.DoubleSide, premultipliedAlpha: true }), ENT_BIAS, true));
  return m;
}
export function cssColor(s: string): number[] | null {                         // '#rrggbb' 或 'rgba(r, g, b, a)' → [r, g, b, a]（0~1），結果快取
  let c = colorCache.get(s); if (c !== undefined) return c;
  if (s[0] === '#' && s.length === 7) c = [parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255, 1];
  else if (s[0] === '#' && s.length === 4) c = [parseInt(s[1], 16) / 15, parseInt(s[2], 16) / 15, parseInt(s[3], 16) / 15, 1];
  else { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) c = null; else { const v = m[1].split(',').map(Number); c = [v[0] / 255, v[1] / 255, v[2] / 255, v.length > 3 ? v[3] : 1]; } }
  if (colorCache.size < 512) colorCache.set(s, c);
  return c;
}
export function getBatch(tex: THREE.Texture, add: boolean, fx = false, shade = false): Batch {
  const map = shade ? shadeBatches : fx ? fxBatches : add ? addBatches : batches; let B = map.get(tex); if (B) return B;
  B = batchPool[batchUsed++];
  if (!B) { B = { pos: [], uv: [], col: [], n: 0, tex, add, fx }; batchPool.push(B); }
  else { B.pos.length = 0; B.uv.length = 0; B.col.length = 0; B.n = 0; B.tex = tex; B.add = add; B.fx = fx; }
  B.shade = shade; map.set(tex, B); return B;
}
/* 角色的影子：把立牌上的四個角沿著太陽的方向投到地面，用同一張圖染黑畫一次（不用另外上傳、也不用每幀重算陰影貼圖）。方向、長度跟樹的影子一樣 */
const shadeMats = new WeakMap<THREE.Texture, THREE.Material>();
function shadeMat(tex: THREE.Texture) {
  let m = shadeMats.get(tex);                                             // 跟 gfxMat 同一種 shader（init() 已經預編譯過），只是換貼圖、不寫深度
  if (!m) shadeMats.set(tex, m = depthBias(new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, alphaTest: .02, side: THREE.DoubleSide, premultipliedAlpha: true, depthWrite: false }), ENT_BIAS));
  return m;
}
export function groundShade(img: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  if (ctx.drawImage !== (shimDraw as any)) return;                        // 只有 3D 抓角色的時候才畫
  const B = getBatch(texFor(img), false, false, true), k = 1 / Math.max(.2, sun.position.y - sun.target.position.y), lx = (sun.position.x - sun.target.position.x) * k, lz = (sun.position.z - sun.target.position.z) * k;
  const put = (px: number, py: number) => { const s = Math.max(0, cur.y - py) * U, up = SU.y * s; B.pos.push(cur.foot.x + (px - cur.x) * U + SU.x * s - lx * up, .01, cur.foot.z + SU.z * s - lz * up); };
  put(x, y); put(x + w, y); put(x + w, y + h); put(x, y + h);
  B.uv.push(0, 1, 1, 1, 1, 0, 0, 0); for (let i = 0; i < 4; i++) B.col.push(0, 0, 0, .42);
  B.n++;
}
const WHITE_COL = [1, 1, 1, 1];
/* 追蹤畫布變換有沒有被改過：大多數 fillRect / drawImage（血條、圖示、小怪、火苗）都沒旋轉縮放，直接跳過 ctx.getTransform() 省掉大量 DOMMatrix 分配 */
export const ctxP = CanvasRenderingContext2D.prototype;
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
  if (dwx * dhy - dwy * dhx < 0) {                                        // 左右翻面（scale(-1, 1)）：四個角換成另一個順序，不然會變成「背面朝鏡頭」，打光算反、整張變黑
    B.pos.push(
      fx + rx * sx1 + ux * sy1, fy + ry * sx1 + uy * sy1, fz + rz * sx1 + uz * sy1,
      fx + rx * sx0 + ux * sy0, fy + ry * sx0 + uy * sy0, fz + rz * sx0 + uz * sy0,
      fx + rx * sx3 + ux * sy3, fy + ry * sx3 + uy * sy3, fz + rz * sx3 + uz * sy3,
      fx + rx * sx2 + ux * sy2, fy + ry * sx2 + uy * sy2, fz + rz * sx2 + uz * sy2,
    );
    B.uv.push(u1, 1 - v0, u0, 1 - v0, u0, 1 - v1, u1, 1 - v1);
  } else {
  B.pos.push(
    fx + rx * sx0 + ux * sy0, fy + ry * sx0 + uy * sy0, fz + rz * sx0 + uz * sy0,
    fx + rx * sx1 + ux * sy1, fy + ry * sx1 + uy * sy1, fz + rz * sx1 + uz * sy1,
    fx + rx * sx2 + ux * sy2, fy + ry * sx2 + uy * sy2, fz + rz * sx2 + uz * sy2,
    fx + rx * sx3 + ux * sy3, fy + ry * sx3 + uy * sy3, fz + rz * sx3 + uz * sy3,
  );
  B.uv.push(u0, 1 - v0, u1, 1 - v0, u1, 1 - v1, u0, 1 - v1);
  }
  // 頂點色不先乘透明度：材質開了 premultipliedAlpha，shader 自己會乘一次（先乘的話半透明會變成 a² 那麼暗，掉落物光柱變灰就是這樣）
  const a = col[3] * ctx.globalAlpha, r = col[0], g = col[1], b = col[2];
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
  const t0 = performance.now(); batches.clear(); addBatches.clear(); fxBatches.clear(); shadeBatches.clear(); batchUsed = 0; entCount = 0; capUsed2d = false; setSU();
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
        else if (!o.def?.draw) { const wd = G.me.x - o.x, sd = ov.a * (G.me.x - o.x) + ov.c * (G.me.y - o.y); if (wd * sd < 0) o.flip = !o.flip; }   // 自己畫的 Boss：面向跟著招式走，不看玩家在哪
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
  const a = c[3] * alpha, r = c[0], g = c[1], b = c[2];                 // 不先乘透明度（同 addQuad）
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
  const al = c[3] * alpha, r = c[0], g = c[1], b = c[2], L = (2 * a + 1) * q;
  push(-a * q, 0, L, q, r, g, b, al);
  if (a >= 1) {
    push(0, a * q, q, L, r, g, b, al);
    if (a >= 3) push(-q, q, 3 * q, 3 * q, r, g, b, al);
    push(0, 0, q, q, 1, 1, 1, alpha, .003);                // 白色中心（稍微往前一點蓋在十字上）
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
  s.m.material = B.shade ? shadeMat(B.tex) : B.fx ? gfxMat() : entMat(B.tex, B.add); s.m.renderOrder = B.add ? 2 : B.fx ? 1 : B.shade ? -1 : 0; s.m.visible = true;
}
export function placeEnts() {
  let k = 0;
  for (const B of batches.values()) uploadBatch(k++, B);
  for (const B of addBatches.values()) uploadBatch(k++, B);
  for (const B of fxBatches.values()) uploadBatch(k++, B);
  for (const B of shadeBatches.values()) uploadBatch(k++, B);
  for (; k < pool.length; k++) pool[k].m.visible = false;
}
