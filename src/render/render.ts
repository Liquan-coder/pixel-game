import { drawMechs } from '../world/bossMech';
import { drawBossFx, drawBossProj } from './bossFx';
import { G } from '../core/state';
import { TAU, clamp, pick, rr } from '../core/util';
import { F, HK, LH, LW, ctx, lctx, lightC, snapF } from '../core/canvas';
import { OL } from '../art/sprite';
import { HERO, HERO_W } from '../art/hero';
import { SPR } from '../art/monsters';
import { ARENA, CAMPS, DOOR, LAVA, MH, MW, REGIONS, TS, WATER, braziers, glows, map, torches } from '../world/map';
import { drawBarrier, drawRBTele, rbs } from '../world/regionBoss';
import { FIREC } from '../world/bossAI';
import { BRAZ_SP, CH, CPX, GLOW_SP, drawArtSprite, flame, getChunk, prefetchChunks } from '../world/chunks';
import { cam, light } from '../game/player';
import { regAt } from '../game/collision';
import { drawCoin } from '../game/worldUpdate';
import { drawFootRings, drawNum, drawPlayer, drawShadow, footRings, heroSlices } from './player';
import { drawWolf } from '../art/starWolf';
import { drawBlind, drawStatus } from '../game/status';
import { SET } from '../ui/pause';
import { artLine, artPath, asn, drawArrow, drawWoodArrow, drawCrescent, drawLance, drawOrb, drawQuake, drawRibbon, drawRune, drawSmear, drawSpikes, drawStar, drawWarp, drawWaveP, fxCols } from './fx';
import { addLight, drawCamp, drawDrop, drawEnemy, drawTelegraph } from './enemy';
import { rigOf } from '../art/bossRig';
import { drawMerchant, merchant } from '../ui/shop';
import { drawChests } from '../world/chests';
import { drawNPCs } from '../world/towns';
import { drawQuestArrow, drawTablets, regionLook } from '../game/quest';
import { drawDoors } from '../world/dungeonArt';
import { drawPuzzles, puzzleDark } from '../world/puzzles';
import { drawStatues } from '../world/statues';
import { drawAltar } from '../world/ending';
import { drawSecrets } from '../world/secrets';
import { camDt } from '../main';
import { drawPfx } from './pfx';
import { drawSandstorm } from './sand';
import { drawLost, drawLostBeam } from './lostMark';
import { gZ } from '../world/elev';
import { perf, three } from './isoState';
import { add3DRect, add3DStar, captureEnts, drawThree, ov, ovX, ovY, scrAng3, threeCam } from './three3d';
import { ground } from './groundAt';
/** 特效的錨點（量斜度用）：有 x, y 用它；跟著角色的（f.o）用角色；閃電用起點；都沒有就用主角 */
const fxX = (f: any) => f.x ?? f.o?.x ?? f.pts?.[0]?.[0] ?? G.me.x, fxY = (f: any) => f.y ?? f.o?.y ?? f.pts?.[0]?.[1] ?? G.me.y;
/** 3D 特效的畫法：1 = 貼地的圈（ground.flat）、2 = 身體高度照立牌畫（ground.up）、0 = 照舊貼地斜轉（ground.at）。warp 的 sy:1 是正對鏡頭的光圈（杖頭、命中），其他是地上的圈 */
const FX_FLAT = new Set(['ring', 'quake', 'rune']), FX_UP = new Set(['smear', 'star', 'lance', 'line', 'slash', 'aline', 'cres', 'zap', 'arc', 'streak']);
const fxPlace = (f: any) => f.k === 'warp' ? (f.sy === 1 ? 2 : 1) : FX_FLAT.has(f.k) ? 1 : FX_UP.has(f.k) ? 2 : 0;
import { dep, drawIsoGround, flat, iso, isoCam, isoWorldList, scrAng, sX, sY, upright } from './iso';
import { DECO } from '../world/deco';

export const view = { x: 0, y: 0 };                                  // 畫面左上角在世界的哪裡（給 HTML 介面對齊用）
/* 受傷紅邊／回血綠邊的預繪暗角貼圖（64×36，只畫一次）：避免在手機 Safari 每幀對整張高解析畫布重算 createRadialGradient */
const VIG: { hurt?: HTMLCanvasElement; heal?: HTMLCanvasElement } = {};
function vigTex(k: 'hurt' | 'heal') {
  let c = VIG[k]; if (c) return c;
  c = document.createElement('canvas'); c.width = 64; c.height = 36;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 18, k === 'hurt' ? 9 : 12, 32, 18, 46);
  if (k === 'hurt') { gr.addColorStop(0, 'rgba(210,25,40,.18)'); gr.addColorStop(1, 'rgba(210,20,35,1)'); }
  else { gr.addColorStop(0, 'rgba(90,255,130,0)'); gr.addColorStop(1, 'rgba(90,255,130,1)'); }
  g.fillStyle = gr; g.fillRect(0, 0, 64, 36);
  return VIG[k] = c;
}
function drawVig(k: 'hurt' | 'heal', alpha: number, add = false) {
  ctx.imageSmoothingEnabled = true; ctx.globalAlpha = alpha;
  if (add) ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(vigTex(k), 0, 0, LW, LH);
  if (add) ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = false;
}
let t3OvDirty = true;                                                // 3D 模式 2D 疊圖畫布上一幀是否畫過東西（完全乾淨時跳過 clearRect，減少 Safari 雙畫布重合成）
export function render() {
  const t0 = performance.now(); perf.f.cap = perf.f.up = perf.f.gl = perf.f.bake = perf.f.tb = perf.f.sh = 0; renderInner(); const ms = performance.now() - t0; perf.render += (ms - perf.render) * .05;   // 平均畫一幀多久（?lab 顯示）
  if (ms > perf.worst.ms) perf.worst = { ms, cap: perf.f.cap, up: perf.f.up, gl: perf.f.gl, ents: perf.ents, lights: perf.lights, bake: perf.f.bake, tb: perf.f.tb, sh: perf.f.sh };   // 最卡的一幀（?lab 每 2 秒歸零）
}
function renderInner() {
  G.frameNo++;
  ctx.setTransform(F, 0, 0, F, 0, 0); ctx.imageSmoothingEnabled = false;
  const shk = G.shakeT > 0 && !G.paused && SET.shake;                  // 暫停（地圖、選單開著）時不震：震動的倒數只在遊戲進行時才會減少
  const sx = shk ? rr(-G.shakeMag, G.shakeMag) : 0, sy = shk ? rr(-G.shakeMag, G.shakeMag) : 0;
  const tx = G.me.x - LW / 2, ty = G.me.y - 8 - LH / 2, ck = 1 - Math.pow(.8, Math.min(3, camDt * 60));   // 跟隨速度跟幀率無關（120Hz 手機不會忽快忽慢）
  cam.x += (tx - cam.x) * ck; cam.y += (ty - cam.y) * ck;
  const maxX = Math.max(0, MW * TS - LW), maxY = Math.max(0, MH * TS - LH);
  view.x = clamp(cam.x, 0, maxX); view.y = clamp(cam.y, 0, maxY);
  const cx = snapF(clamp(cam.x + sx + G.kickX, 0, maxX)), cy = snapF(clamp(cam.y + sy + G.kickY, 0, maxY));   // 對齊實體像素，跟角色同一個格子，畫面不會一格一格跳
  const T3 = three.on && !iso.on;                                         // three.js 模式（render/three3d.ts）：2D 畫布只畫「貼在地上的東西」，地形和角色交給 3D
  if (T3) {
    if (t3OvDirty) { ctx.clearRect(0, 0, LW, LH); t3OvDirty = false; }
    threeCam(cam.x + LW / 2 + sx + G.kickX, cam.y + 8 + LH / 2 + sy + G.kickY);
  } else {
    t3OvDirty = true;
    ctx.fillStyle = '#07060b'; ctx.fillRect(0, 0, LW, LH);
  }
  if (T3) {}
  else if (iso.on) { isoCam(sx, sy, ck); drawIsoGround(); ctx.setTransform(F, 0, 0, F, 0, 0); }   // 斜視角 demo（render/iso.ts）
  else for (let gy = Math.floor(cy / CPX); gy <= Math.floor((cy + LH) / CPX); gy++) for (let gx = Math.floor(cx / CPX); gx <= Math.floor((cx + LW) / CPX); gx++) {
    if (gx < 0 || gy < 0 || gx * CH >= MW || gy * CH >= MH) continue;
    ctx.drawImage(getChunk(gx, gy), gx * CPX - cx, gy * CPX - cy, CPX, CPX);
  }
  if (!iso.on && !T3) prefetchChunks(cx, cy);
  ctx.save(); if (T3) ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); else if (iso.on) flat(); else ctx.translate(-cx, -cy);   // 3D：2D 畫布照鏡頭斜轉，貼在地上
  const vis = T3 ? (x, y, m = 40) => { const px = ovX(x, y), py = ovY(x, y); return px > -m && px < LW + m && py > -m && py < LH + m * 2; } : iso.on ? (x, y, m = 40) => { const px = sX(x, y), py = sY(x, y); return px > -m && px < LW + m && py > -m && py < LH + m * 2; }
    : (x, y, m = 40) => x > cx - m && x < cx + LW + m && y > cy - m && y < cy + LH + m;
  const L = [];
  addLight(L, G.me.x, G.me.y - 8, 112 + Math.sin(G.time * 9) * 2, 0);
  const tx0 = Math.max(0, Math.floor(cx / TS)), tx1 = Math.min(MW - 1, Math.floor((cx + LW) / TS)), ty0 = Math.max(0, Math.floor(cy / TS)), ty1 = Math.min(MH - 1, Math.floor((cy + LH) / TS));
  const lavaT = [];
  if (!T3) for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
    const t = map[y * MW + x];
    if (t === WATER) { const ph = (x * 7 + y * 13) % 20, k = Math.floor(G.time * 3 + ph) % 20; if (k < 3) { const q = HK; ctx.fillStyle = '#b8dcff'; ctx.fillRect(x * TS + (ph % 11) + k, y * TS + 5 + (ph % 7), 7 * q, q); ctx.fillStyle = '#ffffff'; ctx.fillRect(x * TS + (ph % 11) + k + 2 * q, y * TS + 5 + (ph % 7), 2 * q, q); } }
    else if (t === LAVA) { lavaT.push(x, y); const ph = (x * 5 + y * 11) % 17, k = Math.floor(G.time * 2 + ph) % 17; if (k < 2) { const q = HK, bx = x * TS + 4 + (ph % 7), by = y * TS + 6 + (ph % 5) - k; ctx.fillStyle = '#ffd27a'; ctx.fillRect(bx, by, 5 * q, 4 * q); ctx.fillStyle = '#fff4c0'; ctx.fillRect(bx + q, by + q, 2 * q, q); ctx.fillStyle = '#b03c18'; ctx.fillRect(bx + 2 * q, by + 2 * q, 2 * q, q); } }
  }
  const list = [];
  for (const t of torches) if (vis(t.x, t.y, 80)) {
    if (T3) list.push({ x: t.x, y: t.y + 4, f: () => flame(t.x, t.y, 4, t.ph) });
    else { if (iso.on) upright(t.x, t.y); flame(t.x, t.y, 4, t.ph); }
    addLight(L, t.x, t.y + 4, 74 + Math.sin(G.time * 11 + t.ph) * 3, 1);
  }
  for (const s of glows) if (vis(s.x, s.y, 50)) {
    const p = .5 + .5 * Math.sin(G.time * 2 + s.ph);
    if (T3) list.push({ x: s.x, y: s.y + 1, f: () => drawArtSprite(GLOW_SP[p > .5 ? 1 : 0], s.x, s.y + 1) });
    else { if (iso.on) upright(s.x, s.y); drawArtSprite(GLOW_SP[p > .5 ? 1 : 0], s.x, s.y + 1); }
    addLight(L, s.x, s.y - 2, 34 + p * 6, 2);
  }
  for (const b of braziers) if (vis(b.x, b.y, 80)) {
    const x = Math.round(b.x), y = Math.round(b.y);
    if (T3) list.push({ x, y: y + 1, f: () => { drawShadow(x, y + 1, 12); drawArtSprite(BRAZ_SP, x, y + 1); flame(x - 2.5, y - 6, 5, 4); flame(x + 2.5, y - 6, 6, 5); flame(x, y - 6.5, 9, 6); } });
    else { if (iso.on) upright(x, y); drawShadow(x, y + 1, 12); drawArtSprite(BRAZ_SP, x, y + 1);
      flame(x - 2.5, y - 6, 5, 4); flame(x + 2.5, y - 6, 6, 5); flame(x, y - 6.5, 9, 6); }
    addLight(L, b.x, b.y - 8, 68 + Math.sin(G.time * 10 + b.x) * 3, 1);
  }
  if (iso.on) flat();
  if (DECO.draw) DECO.draw(ctx, vis, L, addLight);                     // 外掛的會動的裝飾（一般遊戲是 null；?big 原型才有）
  if (!G.bossDead) for (const fxX of DOOR) {
    const x0 = fxX * TS, y0 = ARENA.y1 * TS;
    if (!vis(x0, y0)) continue;
    if (T3) {                                                             // 3D 模式：Boss 霧門直立成一道浮動的紫白霧牆
      list.push({ x: x0 + 8, y: y0 + 12, f: () => {
        ctx.globalAlpha = G.fogLocked ? .58 : .34; ctx.fillStyle = '#b8b2e0'; ctx.fillRect(x0, y0 - 12, 16, 24);
        for (let i = 0; i < 10; i++) { const a = G.time * 1.6 + i * .9 + fxX; ctx.globalAlpha = G.fogLocked ? .82 : .55; ctx.fillStyle = i % 2 ? '#e8e4ff' : '#9a94c8';
          const px = asn(x0 + 7 + Math.cos(a) * 6), py = asn(y0 - 2 + Math.sin(a * 1.3) * 9);
          ctx.fillRect(px, py, 4 * HK, 4 * HK); ctx.fillStyle = '#ffffff'; ctx.fillRect(px + HK, py + HK, HK, HK); }
        ctx.globalAlpha = 1;
      } });
    } else {
      t3OvDirty = true;
      ctx.globalAlpha = G.fogLocked ? .55 : .3; ctx.fillStyle = '#b8b2e0'; ctx.fillRect(x0, y0 + 2, 16, 14);
      for (let i = 0; i < 10; i++) { const a = G.time * 1.6 + i * .9 + fxX; ctx.globalAlpha = G.fogLocked ? .8 : .5; ctx.fillStyle = i % 2 ? '#e8e4ff' : '#9a94c8';
        ctx.fillRect(asn(x0 + 7 + Math.cos(a) * 6), asn(y0 + 8 + Math.sin(a * 1.3) * 6), 4 * HK, 4 * HK); ctx.fillStyle = '#ffffff'; ctx.fillRect(asn(x0 + 7 + Math.cos(a) * 6) + HK, asn(y0 + 8 + Math.sin(a * 1.3) * 6) + HK, HK, HK); }
      ctx.globalAlpha = 1;
    }
    addLight(L, x0 + 8, y0 + 8, 30, 3);
  }
  for (const c of CAMPS) if (c.lit && vis(c.x, c.y, 100)) addLight(L, c.x, c.y - 6, 104 + Math.sin(G.time * 7) * 4, 1);
  drawLost(L, vis);                                                     // 倒下掉的魂晶：大顆魂晶 + 光環（光柱在後面畫，render/lostMark.ts）
  for (const e of G.enemies) if (vis(e.x, e.y)) { if (e.state === 'windup') t3OvDirty = true; drawTelegraph(e); }
  if (G.B) { t3OvDirty = true; drawTelegraph(G.B); }
  G.RB_L = L; for (const e of rbs) { if (e.dead) continue; if (e.state !== 'sleep') { t3OvDirty = true; drawBarrier(e); drawRBTele(e); } else if (Math.hypot(G.me.x - e.def.x, G.me.y - e.def.y) < e.def.R + 120) { t3OvDirty = true; drawBarrier(e, true); } }
  for (const e of G.enemies) if (vis(e.x, e.y)) list.push({ x:e.x, y:e.y, o:e, f:() => drawEnemy(e) });
  if (G.B && vis(G.B.x, G.B.y, 60)) list.push({ x:G.B.x, y:G.B.y, o:G.B, f:() => drawEnemy(G.B) });
  for (const e of rbs) if (!e.dead && !e.hidden && vis(e.x, e.y, 80)) list.push({ x:e.x, y:e.y, o:e, f:() => drawEnemy(e) });   // hidden = 鑽進地底 / 飛上天
  for (const e of rbs) if (!e.dead && e.state !== 'sleep' && e.def.items) e.def.items(e, list);   // 自己畫的 Boss：飛刃、水晶這些有自己腳底位置的東西，一起排前後
  drawMechs(rbs, vis, list, L, addLight);                               // Boss 機制：裂口、水晶、護盾、土丘、影子（world/bossMech.ts）
  for (const c of CAMPS) if (vis(c.x, c.y)) list.push({ x:c.x, y:c.y, f:() => drawCamp(c) });
  for (const d of G.drops) if (vis(d.x, d.y)) { list.push({ x:d.x, y:d.y - 1, f:() => drawDrop(d) }); addLight(L, d.x, d.y - 8, 16 + d.item.rarity * 7, 3); }
  for (const c of G.coins) if (vis(c.x, c.y)) list.push({ x:c.x, y:c.y, f:() => drawCoin(c) });
  drawChests(L, vis, addLight, list); drawNPCs(vis, list); drawTablets(vis, list, L, addLight); drawDoors(vis, list, L, addLight); drawPuzzles(vis, list, L, addLight); drawStatues(vis, list, L, addLight); drawAltar(vis, list, L, addLight); drawSecrets(vis, list, L, addLight);
  if (DECO.sorted) DECO.sorted(vis, list, L, addLight);                // 外掛的、要照 y 排序的東西（?big 原型：風車、瞭望塔、馬車）
  if (merchant && vis(merchant.x, merchant.y, 60)) { list.push({ x:merchant.x, y:merchant.y, f:drawMerchant }); addLight(L, merchant.x - 5, merchant.y - 10, 46 + Math.sin(G.time * 6) * 2, 1); }
  // 殘影：衝刺是紫色剪影（最新的疊白光），翻滾是會跟著轉的縮成一團紫白剪影；3D 模式也送進立體紙片，不會被壓扁在地上
  const drawGhost = (g) => {
    const k = g.life / g.max, sp = HERO.walk[0], w = sp.w * HK, h = sp.h * HK;
    if (g.col === 'wolf') { ctx.globalAlpha = .55 * k; drawWolf(g.x, g.y + 2, g.flip, g.run ?? 0, 'p'); return; }   // 騎著星狼衝刺：紫色的狼殘影（跟狼停在同一格）
    if (g.col === 'roll') { const rs = HERO.roll[g.fi ?? 2], rw = rs.w * HK, rh = rs.h * HK, rx = snapF(g.x - rw / 2), ry = snapF(g.y - rh);
      ctx.globalAlpha = .28 * k; ctx.drawImage(g.flip ? rs.f : rs.n, rx, ry, rw, rh);
      ctx.globalAlpha = .16 * k; ctx.drawImage(g.flip ? rs.pf : rs.pn, rx, ry, rw, rh);
      return; }
    if (g.col === 'glitch') { ctx.globalAlpha = .85 * k; heroSlices(sp, snapF(g.x - (g.flip ? HERO_W - 26 : 26) * HK), snapF(g.y + 2 - h), g.flip, HK, (1 - k) * 12 + 1, k > .6); return; }
    ctx.save(); ctx.translate(snapF(g.x), snapF(g.y + 2 - h / 2));
    if (g.rot !== undefined) { ctx.rotate(g.rot); ctx.scale(.85, .85); }
    const X = -(g.flip ? HERO_W - 26 : 26) * HK, Y = -h / 2;
    if (g.col === 'w') { ctx.globalAlpha = .4 * k; ctx.drawImage(g.flip ? sp.wf : sp.wn, X, Y, w, h); }
    else { ctx.globalAlpha = .65 * k; ctx.drawImage(g.flip ? sp.pf : sp.pn, X, Y, w, h);
      if (k > .7) { ctx.globalAlpha = .5 * (k - .7) / .3; ctx.drawImage(g.flip ? sp.wf : sp.wn, X, Y, w, h); } }
    ctx.restore();
  };
  for (const g of G.ghosts) {
    if (T3) { list.push({ x: g.x, y: g.y, f: () => drawGhost(g) }); continue; }
    if (iso.on) upright(g.x, g.y);
    drawGhost(g);
  }
  if (T3) for (const f of G.fx) {                                        // 3D 模式：Boss 與狼影殘影也送進立體紙片，不再貼在地上被斜轉壓扁
    if (f.k !== 'rghost' && f.k !== 'bghost' && f.k !== 'wghost') continue;
    const k = f.t / f.d;
    if (f.k === 'rghost') list.push({ x: f.x, y: f.y, f: () => { const rg = rigOf(f.kind), sp = rg ? rg.body : SPR[f.kind], w = sp.w, h = sp.h, fl = rg?.spec.mirror ? !f.flip : f.flip; ctx.globalAlpha = .45 * (1 - k); ctx.drawImage(fl ? sp.rf : sp.rn, snapF(f.x - w / 2), snapF(f.y + 2 - h), w, h); } });
    else if (f.k === 'bghost') list.push({ x: f.x, y: f.y, f: () => { const sp = SPR.boss, w = sp.w, h = sp.h; ctx.globalAlpha = .5 * (1 - k); ctx.drawImage(f.flip ? sp.rf : sp.rn, snapF(f.x - w / 2), snapF(f.y + 2 - h), w, h); } });
    else list.push({ x: f.x, y: f.y, f: () => { const sp = SPR[f.kind]; if (sp && sp.wn) { const w = sp.w, h = sp.h; ctx.globalAlpha = .5 * (1 - k); ctx.drawImage(f.flip ? sp.wf : sp.wn, snapF(f.x - w / 2), snapF(f.y + 2 - h), w, h); } } });
  }
  ctx.globalAlpha = 1;
  footRings.in3D = T3;                                                 // 3D：腳下的蓄力圈不跟著角色立牌畫，等一下用 ground.flat 貼在 3D 地上
  for (const pl of G.players) {                                       // 每個玩家都畫，跟其他東西一起依 y 排序
    if (pl.dash) addLight(L, pl.x, pl.y - 8, 50, 3);
    list.push({ x:pl.x, y:pl.y, o:pl, f:() => { drawPlayer(pl); drawStatus(pl); } });   // 身上的冰塊、星星、藤蔓、累積條（game/status.ts）
  }
  if (T3) {                                                             // three.js：有腳底座標的擷取成 3D 紙片，其他的貼在地上
    const up = list.filter(it => it.x !== undefined); list.sort((a, b) => a.y - b.y);
    for (const it of list) if (it.x === undefined) { t3OvDirty = true; it.f(); }
    if (captureEnts(up)) t3OvDirty = true;
  } else if (iso.on) {                                                          // 斜視角：依 x + y 排前後；有腳底座標的站著畫，沒有的貼在地上
    for (const it of list) it.k = it.x !== undefined ? dep(it.x, it.y) + (it.o?.z || gZ(it.x, it.y)) + 2 : dep(G.me.x, it.y);   // 站在高台上 → 排在高台那幾格後面（腳才不會被地面蓋住）
    isoWorldList(list); list.sort((a, b) => a.k - b.k);
    for (const it of list) { if (it.y === undefined) { it.f(); continue; } if (it.x === undefined) { flat(); it.f(); continue; } isoUp(it); }
    flat();
  } else { list.sort((a, b) => a.y - b.y); for (const it of list) it.f(); }
  if (drawQuestArrow()) t3OvDirty = true;
  for (const p of G.projs) ground.at(p.x, p.y, () => {                  // 3D：每顆子彈在自己的位置量斜度（透視鏡頭下離主角遠的才不會歪），2D 直接畫
    if (iso.on) upright(p.x, p.y);
    if (drawBossProj(p, L)) return;                                  // Boss 專屬的子彈（render/bossFx.ts）
    if (p.kind === 'spore' && p.cols) { drawOrb(p.x, p.y, 3.4, p.cols); return; }
    if (p.kind === 'spore') { ctx.fillStyle = OL; ctx.fillRect(Math.round(p.x - 3), Math.round(p.y - 3), 6, 6); ctx.fillStyle = '#c46ad8'; ctx.fillRect(Math.round(p.x - 2), Math.round(p.y - 2), 4, 4); ctx.fillStyle = '#f0c8ff'; ctx.fillRect(Math.round(p.x - 1), Math.round(p.y - 1), 1, 1); addLight(L, p.x, p.y, 20, 2); }
    else if (p.kind === 'bolt') { drawOrb(p.x, p.y, 3.2, p.cols || ['#6a4ad0', '#b49cff', '#ffffff']); addLight(L, p.x, p.y, 28, 3); }
    else if (p.kind === 'orb') { const pr = p.big + Math.sin(G.time * 20) * .8; drawOrb(p.x, p.y, pr, ['#4a2a9a', '#9a7cff', '#ffffff']);
      for (let i = 0; i < 4; i++) { const a = G.time * 6 + i * TAU / 4; drawStar(p.x + Math.cos(a) * (pr + 4), p.y + Math.sin(a) * (pr + 4) * .7, 1.5, '#e8dcff'); } addLight(L, p.x, p.y, 50, 3); }
    else if (p.kind === 'wave') { drawWaveP(p); addLight(L, p.x, p.y, 40, 3); }
    else if (p.kind === 'boom') { const a = G.time * 16; if (p.seek) { const g = ctx.globalAlpha; ctx.globalAlpha = .18 + .06 * Math.sin(G.time * 9); drawOrb(p.x, p.y, p.R * 1.05, p.cols ? [p.cols[0], p.cols[1], p.cols[2], p.cols[2]] : ['#2c3a8a', '#6a86e0', '#a8c4ff', '#d8e4ff']); ctx.globalAlpha = g; }   // 月牙：邊飛邊轉；月牙刀的外面一圈淡淡的月暈   // 月暈跟著刀光的顏色（沙王的月牙刀是沙色）
      drawWaveP({ x:p.x, y:p.y, vx:Math.cos(a), vy:Math.sin(a), R:p.R, th:p.th, half:p.half, cols:p.cols }); addLight(L, p.x, p.y, p.seek ? 60 : 36, p.seek ? 5 : 3); }
    else if (p.kind === 'arrow' && p.wood) { if (T3) { ctx.setTransform(F, 0, 0, F, 0, 0); drawWoodArrow(ovX(p.x, p.y), ovY(p.x, p.y) - 6, scrAng3(Math.atan2(p.vy, p.vx)), p.big ? 13 : 10); ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); } else drawWoodArrow(p.x, p.y, Math.atan2(p.vy, p.vx), p.big ? 13 : 10); }   // 長弓：一般的木箭（3D 用畫面角度畫，不壓扁歪斜）
    else if (p.kind === 'arrow') { if (T3) { ctx.setTransform(F, 0, 0, F, 0, 0); drawArrow(ovX(p.x, p.y), ovY(p.x, p.y) - 6, scrAng3(Math.atan2(p.vy, p.vx)), p.big ? 16 : 11, p.cols, p.big); ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); } else drawArrow(p.x, p.y, Math.atan2(p.vy, p.vx), p.big ? 16 : 11, p.cols, p.big); addLight(L, p.x, p.y, p.big ? 34 : 24, 6); }   // 綠光（箭都是綠色魔法劍）
    else if (p.kind === 'rain') { const q = p.life / .14; if (q < 1) { if (T3) { ctx.setTransform(F, 0, 0, F, 0, 0); const rx = ovX(p.x, p.y), ry = ovY(p.x, p.y) - q * 70; if (p.wood) drawWoodArrow(rx, ry, Math.PI / 2, 10); else drawArrow(rx, ry, Math.PI / 2, 11, p.cols, false); ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); } else { if (p.wood) drawWoodArrow(p.x, p.y - q * 70, Math.PI / 2, 10); else drawArrow(p.x, p.y - q * 70, Math.PI / 2, 11, p.cols, false); } } }   // 箭雨：3D 垂直從天上掉下來
    else if (p.kind === 'claw') { drawWaveP(p); addLight(L, p.x, p.y, 34, 1); }
    else if (p.kind === 'ember') { drawOrb(p.x, p.y, 4.5, p.cols || FIREC); addLight(L, p.x, p.y, 30, 1); }
    else if (p.kind === 'snowball') { ctx.globalAlpha = .3; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(p.x, p.y + p.r + 3, p.r, p.r * .35, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;   // 會反彈的大雪球（雪原巨人）
      drawOrb(p.x, p.y, p.r, p.cols || ['#5e86ba', '#dce8f4', '#ffffff']); addLight(L, p.x, p.y, 34, 1); }
    else if (p.kind === 'shot') { drawOrb(p.x, p.y, 4, p.cols); addLight(L, p.x, p.y, 24, 2); }
    else if (p.kind === 'glob') { drawOrb(p.x, p.y, 4.5, p.cols || ['#1d5a32', '#4fbf5a', '#c8ffc0']); addLight(L, p.x, p.y, 22, 2); }
    else { ctx.fillStyle = '#e8743b'; ctx.fillRect(Math.round(p.x - 3), Math.round(p.y - 3), 6, 6); ctx.fillStyle = '#ffe38a'; ctx.fillRect(Math.round(p.x - 1), Math.round(p.y - 1), 3, 3); addLight(L, p.x, p.y, 44, 1); }
  });
  if (iso.on) flat();
  let fx2d = false;
  const drawFx1 = (f: any) => {
    const k = f.t / f.d; ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.col; ctx.fillStyle = f.col;
    if (drawBossFx(f, k, L)) return;                                 // 水柱 / 插地的劍 / 舌頭、鎖鏈、光束……（render/bossFx.ts）
    if (f.k === 'smear') drawSmear(f);
    else if (f.k === 'star') drawStar(f.x, f.y, f.s * (1 - f.t / f.d * .7), '#ffffff');   // 刀尖一閃
    else if (f.k === 'lance') drawLance(f);
    else if (f.k === 'warp') drawWarp(f, k);
    else if (f.k === 'quake') drawQuake(f, k);
    else if (f.k === 'spike') { if (T3) { ctx.setTransform(F, 0, 0, F, 0, 0); drawSpikes({ ...f, x: ovX(f.x, f.y), y: ovY(f.x, f.y) }, k); ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); } else drawSpikes(f, k); }
    else if (f.k === 'meteor') { const u = k * k, wx = f.x + 50 * (1 - u), wy = f.y - 170 * (1 - u);
      if (T3) { ctx.setTransform(F, 0, 0, F, 0, 0); drawOrb(ovX(f.x, f.y) + 50 * (1 - u), ovY(f.x, f.y) - 170 * (1 - u), 6, f.cols || ['#5a1408', '#f07a32', '#ffe38a']); ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); }
      else drawOrb(wx, wy, 6, f.cols || ['#5a1408', '#f07a32', '#ffe38a']);
      G.parts.push({ x:f.x + rr(-3, 3), y:f.y + rr(-3, 3), vx:rr(10, 30), vy:-rr(20, 60), life:.3, max:.3, col:pick(f.cols ? [f.cols[1], f.cols[2], '#5a5054'] : ['#ffb040', '#ff6a2a', '#5a5054']), s:2 }); addLight(L, f.x, f.y, 40, 1); }
    else if (f.k === 'rghost') { if (T3) return; const rg = rigOf(f.kind), sp = rg ? rg.body : SPR[f.kind], w = sp.w, h = sp.h, fl = rg?.spec.mirror ? !f.flip : f.flip; /* 有骨架的 Boss：殘影只畫身體 */ ctx.globalAlpha = .45 * (1 - k); ctx.drawImage(fl ? sp.rf : sp.rn, snapF(f.x - w / 2), snapF(f.y + 2 - h), w, h); }
    else if (f.k === 'bghost') { if (T3) return; const sp = SPR.boss, w = sp.w, h = sp.h; ctx.globalAlpha = .5 * (1 - k); ctx.drawImage(f.flip ? sp.rf : sp.rn, snapF(f.x - w / 2), snapF(f.y + 2 - h), w, h); }
    else if (f.k === 'flash') { ctx.globalAlpha = f.a * (1 - k); ctx.fillStyle = f.col; if (T3) { ctx.setTransform(F, 0, 0, F, 0, 0); ctx.fillRect(0, 0, LW, LH); ctx.setTransform(F * ov.a, F * ov.b, F * ov.c, F * ov.d, F * ov.e, F * ov.f); } else if (iso.on) { ctx.setTransform(F, 0, 0, F, 0, 0); ctx.fillRect(0, 0, LW, LH); flat(); } else ctx.fillRect(cx, cy, LW, LH); }
    else if (f.k === 'arc') drawSmear({ x:f.x, y:f.y, a0:f.a - f.arc / 2, a1:f.a + f.arc / 2, r:f.r, w:Math.min(12, f.r * .3), sw:f.d * .35, hold:f.d * .65, t:f.t, cols:fxCols(f.col), sy:.8 });
    else if (f.k === 'ring') { if (f.delay) ctx.globalAlpha = 1; drawWarp({ x:f.x, y:f.y, r0:f.r0, r1:f.r1, th:3, sy:.6, col:f.col, t:f.t, d:f.d, delay:f.delay }, k);
      if (f.col === '#f2c14e') addLight(L, f.x, f.y, 60 * (1 - k), 1); else if (f.col === '#7dff8a') addLight(L, f.x, f.y - 6, 64 * (1 - k), 6); }   // 金 = 升級，綠 = 喝藥水
    else if (f.k === 'line') drawLance({ x:f.x, y:f.y, a:f.a, len:f.len, w:5, t:f.t, d:f.d, cols:fxCols(f.col) });
    else if (f.k === 'streak') drawRibbon(f, k, L);
    else if (f.k === 'rune') drawRune(f, k, L);
    else if (f.k === 'cres') drawCrescent(f, k);
    else if (f.k === 'sorb') { if (f.o.done) { f.t = f.d; return; } const o = f.o, p = 1 + .15 * Math.sin(G.time * 20);   // 噬魂的魂（game/weaponFx.ts）：紅色光球（紫色會跟魂晶搞混）
      ctx.globalAlpha = 1; drawOrb(o.x, o.y, (f.r || 4) * p, f.cols || ['#4a0a14', '#e0283a', '#ff9aa4', '#ffffff']); addLight(L, o.x, o.y, f.lr || 40, f.lw || 1); }   // 也用來畫燈魂、螢火蟲（game/signatures.ts：cols / r / 光的顏色）
    else if (f.k === 'sstorm') { if (f.o.done) { f.t = f.d; return; } drawSandstorm(f.o); }   // 沙王的月牙刀的沙暴（game/signatures.ts）：一粒粒沙子捲成的漏斗（render/sand.ts）
    else if (f.k === 'wghost') { if (T3) return; const sp = SPR[f.kind]; if (sp && sp.wn) { const w = sp.w, h = sp.h; ctx.globalAlpha = .5 * (1 - k); ctx.drawImage(f.flip ? sp.wf : sp.wn, snapF(f.x - w / 2), snapF(f.y + 2 - h), w, h); } }   // 白色半透明的殘影（狼牙雙刃的狼影）
    else if (f.k === 'zap') { const fl = Math.floor(G.time * 30) % 2 ? 1 : .8, th = f.thin ? .55 : 1;   // 閃電（game/weaponFx.ts 的雷鳴）：淡黃光暈 + 黃 + 白芯，一閃一閃；f.br = 分岔
      const line = (P, s) => { artPath(); for (let i = 1; i < P.length; i++) artLine(P[i - 1][0], P[i - 1][1], P[i][0], P[i][1], Math.max(1, Math.round(s))); ctx.fill(); };
      for (const [P, w] of [[f.pts, 1], ...(f.br || []).map(b => [b, .5])]) {
        ctx.globalAlpha = (1 - k) * .3 * fl; ctx.fillStyle = f.col; line(P, 11 * th * w);
        ctx.globalAlpha = (1 - k * .8) * .95 * fl; line(P, 5 * th * w);
        ctx.globalAlpha = (1 - k * .5) * fl; ctx.fillStyle = '#ffffff'; line(P, 2 * th * w); }
      if (!f.thin) addLight(L, f.pts[f.pts.length - 1][0], f.pts[f.pts.length - 1][1], 80 * (1 - k), 4); }
    else if (f.k === 'aline') { const len = f.len * (.6 + .4 * k); artPath(); artLine(f.x, f.y, f.x + Math.cos(f.a) * len, f.y + Math.sin(f.a) * len, 1); ctx.fill(); }
    else if (f.k === 'slash') { const w = 3 * (1 - k) + 1, len = f.len * (.7 + .3 * k);
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.a); ctx.fillRect(-len / 2, -w / 2, len, w); ctx.restore(); }
  };
  /* 3D 的特效分三種畫法（2D 全部直接畫）：
     · 貼地的圈（蓄力圈、魔法陣、地震波、光圈）→ ground.flat：真的躺在 3D 地上，北邊那半圈被角色擋住；f.h = 圈離地多高
     · 身體高度、跟著武器的（刀光、槍芒、刀尖星、速度線、閃電、正對鏡頭的 sy:1 光圈）→ ground.up：照立牌 1:1，跟刀身對齊
     · 其他（Boss 特效、噬魂的魂、沙暴…）→ ground.at：照舊貼在地上 */
  for (const f of G.fx) {
    if (T3 && (f.k === 'rghost' || f.k === 'bghost' || f.k === 'wghost')) continue;
    const pl = T3 ? fxPlace(f) : 0;
    if (pl === 1) { if (ground.flat(f.x, f.y, () => drawFx1(f), f.h || 0)) fx2d = true; }
    else if (pl === 2) { fx2d = true; const P = f.follow, z = f.k === 'zap' ? f.pts[f.pts.length - 1] : null;   // 腳底：跟著誰就用誰的；閃電用打到的那一端；其他的 y 是身體高度（約腳底往上 7）
      ground.up(P ? P.x : z ? z[0] : f.k === 'streak' ? f.x1 : f.x, P ? P.y : z ? z[1] + 6 : f.k === 'streak' ? f.y1 + 8 : f.y + 7, () => drawFx1(f)); }
    else { fx2d = true; ground.at(fxX(f), fxY(f), () => drawFx1(f)); }   // 3D：每個特效在自己的位置量斜度（同上）
  }
  if (T3) for (const pl of G.players) if (!(pl.dodge > 0 && !pl.ride)) { ctx.globalAlpha = 1; if (ground.flat(pl.x, pl.y, () => drawFootRings(pl))) fx2d = true; }   // 蓄力圈、呼喚星狼的圈（翻滾中不畫，跟 drawPlayer 一樣）
  ctx.globalAlpha = 1;
  if (T3) {
    // 3D 模式：水波閃光、浮塵、方塊粒子與星光粒子直接合批進 3D，騎狼衝刺與平常走路時 2D 疊圖完全零繪製、零 clearRect、零 Safari 雙畫布合成
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
      const t = map[y * MW + x];
      if (t === WATER) { const ph = (x * 7 + y * 13) % 20, k = Math.floor(G.time * 3 + ph) % 20; if (k < 3) { const q = HK, bx = x * TS + (ph % 11) + k, by = y * TS + 5 + (ph % 7); add3DRect(bx, by, 7 * q, q, '#b8dcff', .85, -2, .25); add3DRect(bx + 2 * q, by, 2 * q, q, '#ffffff', .9, -2, .28); } }
      else if (t === LAVA) { const ph = (x * 5 + y * 11) % 17, k = Math.floor(G.time * 2 + ph) % 17; if (k < 2) { const q = HK, bx = x * TS + 4 + (ph % 7), by = y * TS + 6 + (ph % 5) - k; add3DRect(bx, by, 5 * q, 4 * q, '#ffd27a', .9, -2, .25); add3DRect(bx + q, by + q, 2 * q, q, '#fff4c0', .95, -2, .28); } }
    }
    for (const p of G.parts) {
      const a = Math.min(1, p.life / p.max * 1.5);
      const py = p.fy ?? p.y, lift = p.fy === undefined ? 0 : p.fy - p.y;   // p.fy = 腳底（刀光、蓄力的星光）：立在腳底、往上抬，跟 ground.up 畫的刀光同一個高度
      if (p.star) add3DStar(p.x, py, p.star * (.55 + .45 * Math.sin(G.time * 28 + p.max * 40)) * Math.min(1, p.life / p.max * 2), p.col, a, 2, 1.3, lift);
      else { const z = (p.s || 1) * 2 * HK; add3DRect(p.x, py, z, z, p.col, a, 2, 1.3, lift); }
    }
    for (const m of G.motes) {
      const a = Math.max(0, Math.min(1, m.t, m.life - m.t) * (m.glow ? (.5 + .5 * Math.sin(G.time * 4 + m.ph)) : .5));
      if (a <= .01) continue;
      const ms = m.glow ? 2 * HK : HK;
      add3DRect(m.x, m.y, ms, ms, m.col, a, 6, 1.3);
      if (m.glow) add3DRect(m.x - HK, m.y - HK, 4 * HK, 4 * HK, m.col, a * .35, 6, 1.28);
    }
  } else {
    for (const p of G.parts) { ctx.globalAlpha = Math.min(1, p.life / p.max * 1.5); ctx.fillStyle = p.col;
      if (p.star) drawStar(p.x, p.y, p.star * (.55 + .45 * Math.sin(G.time * 28 + p.max * 40)) * Math.min(1, p.life / p.max * 2), p.col);
      else { const z = (p.s || 1) * 2 * HK; ctx.fillRect(asn(p.x), asn(p.y), z, z); } }
    for (const m of G.motes) { const a = Math.min(1, m.t, m.life - m.t) * (m.glow ? (.5 + .5 * Math.sin(G.time * 4 + m.ph)) : .5); ctx.globalAlpha = Math.max(0, a); ctx.fillStyle = m.col; const ms = m.glow ? 2 * HK : HK; ctx.fillRect(asn(m.x), asn(m.y), ms, ms); if (m.glow) { ctx.globalAlpha *= .35; ctx.fillRect(asn(m.x) - HK, asn(m.y) - HK, 4 * HK, 4 * HK); } }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // 斜視角：光源換成畫面座標；跟著玩家的效果（目盲、黑暗迷宮、倒下碎光）用「玩家在畫面上的位置」反推 cx / cy
  const lcx = iso.on ? 0 : cx, lcy = iso.on ? 0 : cy, mcx = iso.on ? G.me.x - sX(G.me.x, G.me.y) : cx, mcy = iso.on ? G.me.y - sY(G.me.x, G.me.y) : cy;
  if (iso.on) for (const l of L) { const x = sX(l.x, l.y); l.y = sY(l.x, l.y) - gZ(l.x, l.y + 8); l.x = x; }   // 高台上的光跟著抬高

  const RG = regionLook(regAt(G.me.x, G.me.y));                       // 主線 Boss 倒下的地區，天色亮一點（game/quest.ts）
  light.amb += (RG.amb - light.amb) * .03; for (let k = 0; k < 3; k++) light.t[k] += (RG.tint[k] - light.t[k]) * .03;
  if (T3) {                                                             // three.js：補齊全畫面回饋（目盲、黑暗迷宮、魂晶光柱、傷害數字、回血綠邊、受擊紅邊、死亡變暗、碎光）
    if (G.projs.length || fx2d || G.nums.length || G.lost || G.me.healGlow > 0 || G.me.hurt > 0 || G.me.dead || (G.me.sx && G.me.sx.blind > 0)) t3OvDirty = true;
    const tmcx = G.me.x - ovX(G.me.x, G.me.y), tmcy = G.me.y - ovY(G.me.x, G.me.y);
    drawBlind(tmcx, tmcy, LW, LH);
    { const dr = G.started && !G.me.dead ? puzzleDark(G.me) : 0; if (dr) { t3OvDirty = true; const x = ovX(G.me.x, G.me.y), y = ovY(G.me.x, G.me.y) - 10, g = ctx.createRadialGradient(x, y, dr * .5, x, y, dr * 2.2);
      g.addColorStop(0, 'rgba(4,4,10,0)'); g.addColorStop(1, 'rgba(4,4,10,.97)'); ctx.fillStyle = g; ctx.fillRect(0, 0, LW, LH); } }
    if (G.lost) drawLostBeam(G.lost.x - ovX(G.lost.x, G.lost.y), G.lost.y - ovY(G.lost.x, G.lost.y));
    if (SET.nums) for (const n of G.nums) { const k = n.t / n.d, rise = 1 - (1 - Math.min(1, k * 2.2)) ** 2, pop = k < .12 ? 1 + (1 - k / .12) * .6 : 1;
      const sc = (n.big ? 4 / 3 : 1) * (pop > 1.3 ? 4 / 3 : 1);
      ctx.globalAlpha = k > .7 ? Math.max(0, 1 - (k - .7) / .3) : 1; drawNum(n.txt, ovX(n.x, n.y), ovY(n.x, n.y) - rise * 10, n.col, sc); }
    ctx.globalAlpha = 1;
    if (G.me.healGlow > 0) drawVig('heal', Math.min(1, G.me.healGlow / .7) * .35, true);
    if (G.me.hurt > 0) drawVig('hurt', Math.min(1, G.me.hurt / .3) * .62);
    if (G.me.dead) { ctx.fillStyle = 'rgba(0,0,0,' + Math.min(.78, G.me.deathT * .4) + ')'; ctx.fillRect(0, 0, LW, LH); }
    drawPfx(tmcx, tmcy, G.paused ? 0 : camDt);
    drawThree(cx, cy, L, light.amb, light.t, G.region, camDt);
    return;
  }
  if (G.region === 'forest' || light.amb > .25) {
    for (let i = 0; i < 5 && G.region === 'forest'; i++) { const span = LW + 160; const mx = ((i * 137 + G.time * (6 + i * 2) * (i % 2 ? 1 : -1) - cx * .3) % span + span) % span - 80, my = ((i * 61 - cy * .3) % LH + LH) % LH;
      const g = ctx.createRadialGradient(mx, my, 0, mx, my, 80); g.addColorStop(0, 'rgba(205,220,225,.1)'); g.addColorStop(1, 'rgba(205,220,225,0)'); ctx.fillStyle = g; ctx.fillRect(mx - 80, my - 80, 160, 160); }
  }
  if (light.amb > .02) {
    lctx.globalCompositeOperation = 'source-over'; lctx.clearRect(0, 0, LW, LH);
    lctx.fillStyle = 'rgba(' + (light.t[0] | 0) + ',' + (light.t[1] | 0) + ',' + (light.t[2] | 0) + ',' + light.amb + ')'; lctx.fillRect(0, 0, LW, LH);
    lctx.globalCompositeOperation = 'destination-out';
    for (const l of L) { const x = l.x - lcx, y = l.y - lcy; if (x < -l.r || y < -l.r || x > LW + l.r || y > LH + l.r) continue;
      const g = lctx.createRadialGradient(x, y, 0, x, y, l.r); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.45, 'rgba(0,0,0,.8)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g; lctx.fillRect(x - l.r, y - l.r, l.r * 2, l.r * 2); }
    ctx.drawImage(lightC, 0, 0);
  }
  if (DECO.screen) DECO.screen(ctx, cx, cy);                           // 外掛的畫面層（雲影、遠方地標的光；?big 原型才有）
  ctx.globalCompositeOperation = 'lighter';
  if (lavaT.length && !iso.on) { ctx.fillStyle = 'rgba(255,110,40,' + (.16 + .05 * Math.sin(G.time * 3)) + ')'; for (let k = 0; k < lavaT.length; k += 2) ctx.fillRect(lavaT[k] * TS - cx, lavaT[k + 1] * TS - cy, TS, TS); }
  const tint = ['', 'rgba(255,140,50,', 'rgba(90,240,220,', 'rgba(170,150,255,', 'rgba(255,215,90,', 'rgba(235,240,255,', 'rgba(110,255,140,'];   // 4 = 金色（金箱）、5 = 白色（霧門）、6 = 綠色（喝藥水）
  for (const l of L) { if (!l.warm) continue; const x = l.x - lcx, y = l.y - lcy, r = l.r * .7; if (x < -r || y < -r || x > LW + r || y > LH + r) continue;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, tint[l.warm] + '.16)'); g.addColorStop(1, tint[l.warm] + '0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }
  ctx.globalCompositeOperation = 'source-over';
  if (G.region === 'wastes') { ctx.fillStyle = 'rgba(255,190,110,.06)'; ctx.fillRect(0, 0, LW, LH); }
  drawBlind(mcx, mcy, LW, LH);                                              // 目盲：周圍變暗
  { const dr = G.started && !G.me.dead ? puzzleDark(G.me) : 0; if (dr) { const x = G.me.x - mcx, y = G.me.y - 10 - mcy, g = ctx.createRadialGradient(x, y, dr * .5, x, y, dr * 2.2);   // 黑暗迷宮：只看得到身邊
    g.addColorStop(0, 'rgba(4,4,10,0)'); g.addColorStop(1, 'rgba(4,4,10,.97)'); ctx.fillStyle = g; ctx.fillRect(0, 0, LW, LH); } }
  if (!iso.on) drawLostBeam(cx, cy); else if (G.lost) drawLostBeam(G.lost.x - sX(G.lost.x, G.lost.y), G.lost.y - sY(G.lost.x, G.lost.y));                                                 // 掉落魂晶的光柱：畫在光影上面，暗處、遠處都看得到
  if (SET.nums) for (const n of G.nums) {                                 // 傷害數字（設定可以關掉）：彈出來 → 往上飄 → 淡掉（畫在光影上面，暗處也看得到）
    const k = n.t / n.d, rise = 1 - (1 - Math.min(1, k * 2.2)) ** 2, pop = k < .12 ? 1 + (1 - k / .12) * .6 : 1;
    const sc = (n.big ? 4 / 3 : 1) * (pop > 1.3 ? 4 / 3 : 1);           // 剛出來時大一號，再縮回來（只用 1/3 的倍數，像素才不會糊）
    ctx.globalAlpha = k > .7 ? Math.max(0, 1 - (k - .7) / .3) : 1;
    drawNum(n.txt, iso.on ? sX(n.x, n.y) : n.x - cx, (iso.on ? sY(n.x, n.y) - gZ(n.x, n.y + 8) : n.y - cy) - rise * 10, n.col, sc);
  }
  ctx.globalAlpha = 1;
  if (G.me.healGlow > 0) drawVig('heal', Math.min(1, G.me.healGlow / .7) * .32, true);   // 回血：畫面四周亮一圈綠
  if (G.me.hurt > 0) { ctx.fillStyle = 'rgba(200,30,40,' + (G.me.hurt * .5) + ')'; ctx.fillRect(0, 0, LW, LH); }
  if (G.me.dead) { ctx.fillStyle = 'rgba(0,0,0,' + Math.min(.75, G.me.deathT * .4) + ')'; ctx.fillRect(0, 0, LW, LH); }
  drawPfx(mcx, mcy, G.paused ? 0 : camDt);                                // pixelfx 特效（倒下時碎成光點）畫在黑幕上面
}

/* 斜視角：角色站著畫。面向角度 / 左右翻面先換成「畫面上的方向」，畫完換回來（遊戲邏輯還是用世界方向） */
function isoUp(it) {
  const o = it.o, g = gZ(it.x, it.y);
  if (o && (o.z ?? g) > g + 1) { upright(it.x, it.y, g); ctx.globalAlpha = .35; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(it.x, it.y, 7, 3, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }   // 在空中：地上留一個影子
  upright(it.x, it.y, o?.z ?? g); if (!o) { it.f(); return; }
  const f0 = o.face, fl0 = o.flip;
  if (typeof f0 === 'number') o.face = scrAng(f0);
  if (G.players.includes(o)) { const c = Math.cos(o.face); if (c < -.1) o.flip = true; else if (c > .1) o.flip = false; }
  else { const wd = G.me.x - o.x, sd = sX(G.me.x, G.me.y) - sX(o.x, o.y); if (wd * sd < 0) o.flip = !o.flip; }   // 怪：世界上面向玩家 → 畫面上也面向玩家
  it.f(); o.face = f0; o.flip = fl0;
}
