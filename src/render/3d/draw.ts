// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import { LW, LH, SCALE } from '../../core/canvas';
import * as THREE from 'three';
import { G } from '../../core/state';
import { mapVer, dirtyChunks, CH, groundReady, groundBake } from '../../world/chunks';
import { MW, MH, TS, HOUSES, map, TREE, BIGT, HOUSE } from '../../world/map';
import { gpuOK } from '../gpuGround';
import { perf } from '../isoState';
import { objOffX, objOffY, objectKey } from '../../world/tileArt';
import { AR } from '../../world/gen';
import { isPropKey, propOf } from '../props3d';
import { FOV, U, stand } from './consts';
import { BIOME_3D, CB, PLAINS_K, cam, curL, hemi, init, lum3, pts, ready, renderer, rt, scene, shTex, sun, tgtCol, upCam, upMat, upScene, wantRS, warmupTick } from './scene';
import { CORNERS, camT, houseScreenBox, inView, ov, ovM, ovX, ovY, rawT, scr, tmp, view } from './project';
import { applyFx3, litOf, muted, ordX, setSU } from './materials';
import { dropTerr, tKeep, tMax, terr, terrainChunk } from './terrain';
import { buildHouse3D, houseMeshes, setHouseFaded } from './houses';
import { LANDMARK_SPECS, buildLandmark, landmarkMeshes } from './landmarks';
import { billFadeMat, billGeo, billPose, bills, inst, isTreeTile, objBill, occPool, occSet, propMat, setFootShadows } from './bills';
import { placeEnts, takeUpBytes } from './entCapture';
let camDist = 28;                                                      // 鏡頭離主角多遠：依畫面高度算，讓主角那一圈剛好 1 世界像素 = 1 畫面像素
/* 畫質＋像素對齊＋不抖動：美術解析度是 AR=3（1 世界像素 = 3 美術像素），所以最低固定 RS=3（完整 1:1 保留每顆像素、不掉點）；
   關閉省電且螢幕夠細時開 2× 整數超採樣（RS=6），角色像素零歪斜且 3D 建築邊緣銳利。最後由 upMat 銳利放大到螢幕實體像素（見 rt 的說明） */
export let curRS = 3, curRP = U / 3;                                          // curRS = 1 世界像素畫成幾個 3D 像素；curRP = 1 個 3D 像素對應幾個 3D 單位
let lastOccSig = '';
export let spanW = 320, spanH = 180;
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

/* ---------- 每一幀 ---------- */
export const mtx = new THREE.Matrix4(), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3();
const groups = new Map<string, number[]>(), want: [number, number][] = [];
const feet: number[] = [];                                             // 看得到的樹的腳底（世界像素 x, y 交錯）：接觸影子用
const wantPool: [number, number][] = Array.from({ length: 36 }, () => [0, 0]);
const nearPool: { l: any; d: number }[] = [], nearL: { l: any; d: number }[] = [];
const byDist = (a: { d: number }, b: { d: number }) => a.d - b.d;
let lastObjVx = -9999, lastObjVz = -9999;
let lastStand = stand.mode, lastObjTx = -9999, lastObjTy = -9999, lastObjVer = -1, lastTerrVer = -1, housePending = true;
let prevMeX = 0, prevMeY = 0, velX = 0, velY = 0, hasPrevMe = false, runT = 0;   // runT = 已經連續跑了幾秒
const shX = new THREE.Vector3(), shY = new THREE.Vector3(), shZ = new THREE.Vector3(), shC = new THREE.Vector3();
let lastSunX = 1e9, lastSunZ = 1e9, lastSunOx = 1e9, lastSunOy = 1e9, lastSunOz = 1e9;
export const terrStat = { pre: 0, late: 0 };                          // playtest 用：前方預先建好的地形塊 / 進了畫面才臨時建的塊
let shadowLater = false, shadowLaterN = 0;                              // 影子該重畫，但被延到下一幀（見 drawThree 後段）
const bakeWant: [number, number][] = [];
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
      const fx = x * TS + 8 + objOffX(x, y), fy = y * TS + 16 + objOffY(x, y); if (fy <= me.y + 2) continue;   // 腳底在主角北邊：在主角後面，擋不到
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
    feet.length = 0;
    let occIdx = 0;
    // 看得到的地面 + 邊緣：左右 3 格、北邊 2 格、南邊 7 格（樹和大樹很高，腳在畫面下緣外，樹冠還會露出來）；主角換格才重排，所以邊緣多留一點
    const ox0 = Math.max(0, Math.floor(view.x0) - 3), ox1 = Math.min(MW - 1, Math.ceil(view.x1) + 3);
    const oy0 = Math.max(0, Math.floor(view.z0) - 2), oy1 = Math.min(MH - 1, Math.ceil(view.z1) + 7);
    for (let y = oy0; y <= oy1; y++) for (let x = ox0; x <= ox1; x++) {
      if (map[y * MW + x] === HOUSE) continue;
      const k = objectKey(x, y); if (!k) continue;
      if (isPropKey(k)) { let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(x, y); continue; }   // 石柱、石頭、箱子、墓碑：真的 3D（props3d.ts）
      const b = objBill(x, y, k);
      if (isTreeTile(x, y)) feet.push(x * TS + 8 + objOffX(x, y), y * TS + 16 + objOffY(x, y));   // 樹腳下的接觸影子
      if (occSet.has(y * MW + x)) {                                      // 遮住主角的這 1~3 棵樹：改進半透明池顯示，露出背後的玩家
        let om = occPool[occIdx];
        if (!om) { om = new THREE.Mesh(billGeo(), billFadeMat(b)); om.frustumCulled = false; om.renderOrder = 1; om.castShadow = true; scene.add(om); occPool.push(om); }
        else { om.material = billFadeMat(b); om.geometry = billGeo(); }
        const q = billPose(b, x * TS + 8 + objOffX(x, y), y * TS + 16 + objOffY(x, y));   // 森林的樹不站在格子正中央（tileArt.ts objOffX）
        om.position.copy(p3); om.quaternion.copy(q); om.scale.copy(sc3); om.visible = true;
        occIdx++;
        continue;
      }
      let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(x, y);
    }
    for (; occIdx < occPool.length; occIdx++) occPool[occIdx].visible = false;
    setFootShadows(scene, feet);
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
        const gx = g[2 * j], gy = g[2 * j + 1], q = billPose(b, gx * TS + 8 + objOffX(gx, gy), gy * TS + 16 + objOffY(gx, gy));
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
  perf.f.up = takeUpBytes() / 1e6; perf.f.gl = t3 - t2;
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
