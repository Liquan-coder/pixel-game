// 從 combat.ts 拆出來的（只搬位置，邏輯沒改）
import { type Player } from '../../types';
import { sfx } from '../../core/audio';
import { shake, quakeFx } from '../worldUpdate';
import { G } from '../../core/state';
import { TAU, pick, rr } from '../../core/util';
import { STARC } from '../../render/fx';
import { fullCharge } from '../builds';
import { fxOf, starShot } from '../weaponFx';
import { collides, moveEnt } from '../collision';
import { aoeHit, autoFace, lineHit, meleeHit, nearestTarget, spendSt, updFlip } from './hit';
import { crackLine, leafBurst, leafWave, moonWave, shootArrow, throwBoom } from './projectiles';
import { DSEQ, MOONC, QDAG, SHADOWBLADE, lanceFx, newSwing, smearFx, swingSmear, wcols } from './swing';
import { blinkFx } from './skills';
/* ---- 蓄力：長按攻擊鍵，兩段蓄力，放開放出武器專屬招式 ---- */
export const CH1 = .45, CH2 = 1.1, CHC = ['#9a7cff', '#c8a0ff', '#ffd04a'];
export function stopCharge(pl: Player) { pl.chargeArm = false; pl.charging = false; pl.charge = 0; pl.chargeLv = 0; pl.chargeHold = 0; }
export function updateCharge(pl: Player, dt) {
  pl.charge += dt * (1 + ((pl.tfx && pl.tfx.charge) || 0) / 100);        // 飾品 + 力量：蓄力比較快
  const lv = pl.charge >= CH2 ? 2 : pl.charge >= CH1 ? 1 : 0;
  if (lv > pl.chargeLv) { pl.chargeLv = lv; sfx.charge(lv); if (lv === 2) shake(1.5, .1);
    G.fx.push({ k:'warp', x:pl.x, y:pl.y, r0:4, r1:lv === 2 ? 26 : 18, th:3, t:0, d:.3, col:CHC[lv] });
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; G.parts.push({ fy:pl.y, x:pl.x, y:pl.y - 8, vx:Math.cos(a) * 80, vy:Math.sin(a) * 60, life:.35, max:.35, col:lv === 2 ? '#ffd04a' : pick(STARC), star:rr(1, 2.4), drag:6 }); } }
  if (Math.random() < .55 + lv * .3) { const a = rr(0, TAU), R = rr(18, 28);                      // 往身上聚集的星光
    G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * R, y:pl.y - 8 + Math.sin(a) * R * .7, vx:-Math.cos(a) * R * 3.2, vy:-Math.sin(a) * R * 2.2, life:.3, max:.3, col:lv === 2 ? '#ffd04a' : pick(STARC), star:rr(.6, 1.6) }); }
}
/* 蓄力弓（長弓）放開時還沒蓄到第一段：射一支一般的箭（game/playerUpdate.ts）。至少要拉 BOW_MIN 秒，太早放開不會射 */
export const BOW_MIN = .45;
export function bowShot(pl: Player) {
  autoFace(pl, 230); pl.swing = { t:0, d:.22, ranged:true, ty:'bow' }; pl.atkCd = .35;   // 拉 0.45 秒 + 冷卻 0.35 秒 ≈ 每 0.8 秒一箭，所以每箭 160%（跟以前每 0.5 秒 100% 差不多）
  shootArrow(pl, pl.face, 1.6, false, wcols(pl, 'bow')); sfx.swing();
}
export function releaseCharge(pl: Player, lv) {
  if (pl.st <= 0) return;
  pl.skillT = 0;                                                         // 蓄力出手 → 不算技能傷害
  const type = pl.weapon.type, cols = wcols(pl, type), s = lv >= 2 ? 1.45 * (1 + ((pl.tfx && pl.tfx.chargeDmg) || 0) / 100) : 1;   // 蓄滿：力量讓這一下更痛
  spendSt(pl, lv >= 2 ? 26 : 18); pl.atkCd = .35; pl.combo = 0; pl.comboT = 0; sfx.release(lv);
  if (lv >= 2) fullCharge(pl);                                           // 重擊流：蓄滿放出震波（game/builds.ts）
  if (fxOf(pl.weapon) === 'star') starShot(pl, lv >= 2 ? 3 : 1);         // 星辰刻印：蓄一段 1 顆、蓄滿 3 顆
  switch (type) {
    case 'sword': {                                                   // 月輪斬：一圈刀光 + 往前飛的新月劍氣
      autoFace(pl, 160); const a = pl.face; pl.spin = .3;
      smearFx(pl, a - Math.PI, a + Math.PI, 34, 12, .2, cols, .16); meleeHit(pl, 36, 360, 1.4 * s, { heavy:true });
      G.projs.push({ x:pl.x + Math.cos(a) * 10, y:pl.y - 7 + Math.sin(a) * 10, vx:Math.cos(a) * 300, vy:Math.sin(a) * 300, r:10, life:.6, mult:2.2 * s, owner:'p', by:pl, kind:'wave', pierce:true, hit:new Set(), R:lv >= 2 ? 20 : 15, th:lv >= 2 ? 9 : 7, cols });
      shake(3, .12); break; }
    case 'dagger': {                                                  // 影步連斬：瞬移到敵人身邊連砍
      const t = nearestTarget(pl, 130), n = lv >= 2 ? 5 : 3;
      pl.skillLock = .1 + n * .07; pl.iframe = Math.max(pl.iframe, .2 + n * .07); blinkFx(pl, pl.x, pl.y, true);
      if (t) { const a = Math.atan2(pl.y - t.y, pl.x - t.x), nx = t.x + Math.cos(a) * (t.r + 9), ny = t.y + Math.sin(a) * (t.r + 9);
        if (!collides(nx, ny, pl.r)) { pl.x = nx; pl.y = ny; } pl.face = a + Math.PI; updFlip(pl); }
      else moveEnt(pl, Math.cos(pl.face) * 50, Math.sin(pl.face) * 50);
      blinkFx(pl, pl.x, pl.y, false);
      pl.skillLock = .1 + n * .1;
      for (let i = 0; i < n; i++) pl.timers.push({ t:.06 + i * .1, fn: () => {   // 角色自己連砍：每一刀換一種揮法跟姿勢
        const tt = t && t.hp > 0 ? t : null, last = i === n - 1;
        if (tt) { pl.face = Math.atan2(tt.y - pl.y, tt.x - pl.x); updFlip(pl); }
        const sw = pl.swing = newSwing(pl, 'dagger', QDAG, last, last ? 'slam' : DSEQ[i % DSEQ.length], {});
        swingSmear(pl, sw, 'dagger', cols, last);
        const cx = tt ? tt.x : pl.x + Math.cos(pl.face) * 14, cy = tt ? tt.y : pl.y + Math.sin(pl.face) * 14;
        aoeHit(pl, cx, cy, 20, .9 * s, last ? { heavy:true } : undefined); if (last) shake(3, .1); sfx.swing(); } });
      break; }
    case 'axe': {                                                     // 震地重擊：跳起來劈下，震波 + 裂痕
      autoFace(pl, 80); pl.skillLock = .5; pl.slam = .5; pl.iframe = Math.max(pl.iframe, .3);
      pl.timers.push({ t:.26, fn: () => { const cx = pl.x + Math.cos(pl.face) * 20, cy = pl.y + Math.sin(pl.face) * 20, R = lv >= 2 ? 70 : 52;
        smearFx(pl, pl.face - 1.7, pl.face + .3, 30, 14, .07, cols, .14);
        aoeHit(pl, cx, cy, R * .8, 2.6 * s, { stun:1.4, heavy:true }); quakeFx(cx, cy, R);
        sfx.boom(); shake(7, .3); G.hitStop = Math.max(G.hitStop, .07); } });
      break; }
    case 'spear': {                                                   // 流星突刺：往前衝 + 超長貫穿槍芒
      autoFace(pl, 130); const a = pl.face, L = lv >= 2 ? 100 : 80;      // L = 槍芒長度
      const LT = .14, LV = 250;                                         // 往前衝 0.14 秒 × 速度 250 ≈ 35 像素
      pl.skillLock = .22; pl.iframe = Math.max(pl.iframe, .3); pl.thrust = .2; pl.lunge = { t:LT, vx:Math.cos(a) * LV, vy:Math.sin(a) * LV };
      lanceFx(pl, a, L, lv >= 2 ? 16 : 12, cols, .3, true);
      // 槍芒會跟著角色往前衝，所以傷害範圍從「出發點」一路算到「衝完後槍芒的尖端」，看到的光都打得到
      const x0 = pl.x, y0 = pl.y, reach = LT * LV + 6 + L;
      pl.timers.push({ t:.05, fn: () => lineHit(pl, x0, y0, a, reach, 10, 2.4 * s, { heavy:true }) });
      break; }
    case 'staff': {                                                   // 星爆魔彈：大魔力球，爆炸（滿蓄力還會分裂）
      autoFace(pl, 200); const a = pl.face; pl.swing = { t:0, d:.25, ranged:true };
      G.projs.push({ x:pl.x + Math.cos(a) * 10, y:pl.y - 8 + Math.sin(a) * 10, vx:Math.cos(a) * 190, vy:Math.sin(a) * 190, r:6, life:1.2, mult:2.5 * s, owner:'p', by:pl, kind:'orb', rad:lv >= 2 ? 60 : 46, split:lv >= 2, big:lv >= 2 ? 8 : 6 });
      G.fx.push({ k:'rune', x:pl.x, y:pl.y, r:16, t:0, d:.45, rot:rr(0, TAU) });
      break; }
    case 'katana': {                                                  // 燕返：往前一閃，回頭再一閃（兩道交叉的刀光）
      autoFace(pl, 140); const a = pl.face, L = lv >= 2 ? 90 : 64; pl.skillLock = .34; pl.iframe = Math.max(pl.iframe, .34);
      const x0 = pl.x, y0 = pl.y; blinkFx(pl, pl.x, pl.y, true); moveEnt(pl, Math.cos(a) * L * .7, Math.sin(a) * L * .7); blinkFx(pl, pl.x, pl.y, false);
      lanceFx(pl, a + Math.PI, L * .7, 7, cols, .26, false); lineHit(pl, x0, y0, a, L * .7 + 10, 10, 1.6 * s, { heavy:true });
      pl.timers.push({ t:.16, fn: () => { pl.face = a + Math.PI; updFlip(pl); smearFx(pl, a + Math.PI - 1.4, a + Math.PI + 1.4, 34, 12, .08, cols, .14);
        meleeHit(pl, 38, 200, 1.5 * s, { heavy:true, crit:lv >= 2 }); sfx.swing(); shake(3, .12); } });
      sfx.swing(); break; }
    case 'hammer': {                                                  // 隕星重鎚：跳起來砸，落點炸開大震波（範圍比斧頭大）
      autoFace(pl, 80); pl.aimLock = .4; pl.skillLock = .62; pl.slam = .5;   // 0.32 秒才落地，面向要鎖到那時候 pl.iframe = Math.max(pl.iframe, .35);
      pl.timers.push({ t:.32, fn: () => { const cx = pl.x + Math.cos(pl.face) * 18, cy = pl.y + Math.sin(pl.face) * 18, R = lv >= 2 ? 84 : 62;
        smearFx(pl, pl.face - 1.8, pl.face + .3, 30, 16, .08, cols, .16);
        aoeHit(pl, cx, cy, R * .8, 3 * s, { stun:1.6, heavy:true }); quakeFx(cx, cy, R, lv >= 2);
        for (const dl of [0, .1]) G.fx.push({ k:'warp', x:cx, y:cy, r0:6, r1:R, th:5, delay:dl, t:0, d:.4 + dl, col:dl ? '#ffffff' : '#f2c14e' });
        sfx.boom(); shake(8, .35); G.hitStop = Math.max(G.hitStop, .09); } });
      break; }
    case 'scythe': {                                                  // 新月迴旋：鐮刀轉兩圈，第二圈範圍更大，打中回血
      const n = lv >= 2 ? 3 : 2; pl.skillLock = n * .17; pl.iframe = Math.max(pl.iframe, n * .15);
      for (let i = 0; i < n; i++) pl.timers.push({ t:i * .17, fn: () => { pl.spin = .3; const a = rr(0, TAU), R = 36 + i * 8;
        smearFx(pl, a, a + TAU * .97, R, 11, .15, cols, .1);
        aoeHit(pl, pl.x, pl.y, R + 2, 1.25 * s, { heal:.02, heavy: i === n - 1 }); sfx.swing(); } });
      break; }
    case 'wolfblade': {                                               // 狼牙迴旋：雙刃轉圈
      const n = lv >= 2 ? 3 : 2; pl.skillLock = n * .15 + .05; pl.iframe = Math.max(pl.iframe, n * .15);
      for (let i = 0; i < n; i++) pl.timers.push({ t:i * .15, fn: () => { pl.spin = .3; const a = rr(0, TAU);
        smearFx(pl, a, a + TAU * .95, 32, 9, .14, cols, .1); smearFx(pl, a + Math.PI, a + Math.PI - TAU * .9, 24, 7, .14, SHADOWBLADE, .1);
        aoeHit(pl, pl.x, pl.y, 34, 1.3 * s, i === n - 1 ? { heavy:true } : undefined); sfx.swing(); } });
      break; }
    case 'bow': {                                                     // 蓄力射擊：一支很粗的穿透箭（滿蓄力：三支）
      autoFace(pl, 230); pl.swing = { t:0, d:.25, ranged:true, ty:'bow' };
      for (const da of lv >= 2 ? [-.14, 0, .14] : [0]) shootArrow(pl, pl.face + da, 2.2 * s, true, cols, 540, true);
      G.fx.push({ k:'warp', x:pl.x + Math.cos(pl.face) * 12, y:pl.y - 7 + Math.sin(pl.face) * 12, r0:2, r1:lv >= 2 ? 16 : 12, th:2, sy:1, t:0, d:.2, col:cols[1] });
      shake(2, .1); break; }
    case 'elfbow': {                                                  // 精靈弓蓄力：滿月箭，一支很粗的穿透箭，落點炸開一圈葉刃（滿蓄力：五支扇形）
      autoFace(pl, 240); pl.swing = { t:0, d:.25, ranged:true, ty:'elfbow' };
      for (const da of lv >= 2 ? [-.24, -.12, 0, .12, .24] : [-.08, 0, .08]) shootArrow(pl, pl.face + da, (lv >= 2 ? 1.6 : 1.8) * s, true, cols, 560, da === 0);
      leafBurst(pl.x + Math.cos(pl.face) * 12, pl.y - 7, 10); shake(2, .1); break; }
    case 'elfrapier': {                                               // 精靈細劍蓄力：往前一閃，路上留下三道葉刃（滿蓄力一定暴擊）
      autoFace(pl, 130); const a = pl.face, L = lv >= 2 ? 90 : 64, x0 = pl.x, y0 = pl.y;
      pl.skillLock = .22; pl.iframe = Math.max(pl.iframe, .32); pl.thrust = .2;
      blinkFx(pl, pl.x, pl.y, true); moveEnt(pl, Math.cos(a) * L, Math.sin(a) * L); blinkFx(pl, pl.x, pl.y, false);
      const D = Math.hypot(pl.x - x0, pl.y - y0);
      G.fx.push({ k:'lance', follow:null, x:x0, y:y0 - 7, a, len:D + 18, w:6, t:0, d:.28, cols });
      lineHit(pl, x0, y0, a, D + 18, 8, 2.1 * s, { heavy:true, crit:lv >= 2 });
      for (const da of [-.35, 0, .35]) leafWave(pl, a + da, .6 * s, 12, 280, .26);
      sfx.swing(); shake(3, .1); break; }
    case 'elfblades': {                                               // 精靈雙刀蓄力：落葉旋風，在原地轉三圈（滿蓄力四圈），每圈越轉越大
      const n = lv >= 2 ? 4 : 3; pl.skillLock = n * .13 + .05; pl.iframe = Math.max(pl.iframe, n * .13);
      for (let i = 0; i < n; i++) pl.timers.push({ t:i * .13, fn: () => { pl.spin = .3; const a = rr(0, TAU), R = 30 + i * 4;
        smearFx(pl, a, a + TAU * .95, R, 9, .12, cols, .08); aoeHit(pl, pl.x, pl.y, R + 2, 1.1 * s, i === n - 1 ? { heavy:true } : undefined); leafBurst(pl.x, pl.y - 6, 6); sfx.swing(); } });
      break; }
    case 'greatsword': {                                              // 巨劍落：跳起來劈下，前方扇形 + 一條地裂（滿蓄力更長）
      autoFace(pl, 90); pl.skillLock = .55; pl.slam = .5; pl.iframe = Math.max(pl.iframe, .3);
      pl.timers.push({ t:.28, fn: () => { const a = pl.face;
        smearFx(pl, a - 1.8, a + .3, 34, 16, .08, cols, .16);
        meleeHit(pl, 42, 150, 2.4 * s, { heavy:true, stun:.8 }); crackLine(pl, a, lv >= 2 ? 120 : 80, 10, 1.2 * s, { stun:.6 });
        G.hitStop = Math.max(G.hitStop, .07); shake(6, .25); } });
      break; }
    case 'rapier': {                                                  // 閃刺：往前一閃穿過去（滿蓄力一定暴擊）
      autoFace(pl, 130); const a = pl.face, L = lv >= 2 ? 80 : 60, x0 = pl.x, y0 = pl.y;
      pl.skillLock = .2; pl.iframe = Math.max(pl.iframe, .3); pl.thrust = .2;
      blinkFx(pl, pl.x, pl.y, true); moveEnt(pl, Math.cos(a) * L, Math.sin(a) * L); blinkFx(pl, pl.x, pl.y, false);
      const D = Math.hypot(pl.x - x0, pl.y - y0);
      G.fx.push({ k:'lance', follow:null, x:x0, y:y0 - 7, a, len:D + 18, w:6, t:0, d:.28, cols });
      lineHit(pl, x0, y0, a, D + 18, 8, 2.2 * s, { heavy:true, crit:lv >= 2 }); sfx.swing(); shake(3, .1);
      break; }
    case 'crescent': {                                                // 月蝕：丟出一道大月牙（滿蓄力：前後各一道）
      autoFace(pl, 160); const a = pl.face; pl.spin = .3;
      smearFx(pl, a - Math.PI, a + Math.PI, 32, 11, .18, cols, .14);
      for (const da of lv >= 2 ? [0, Math.PI] : [0]) throwBoom(pl, a + da, 2 * s, 24, cols, .4, 360);
      sfx.swing(); shake(3, .12); break; }
    case 'twinblade': {                                               // 雙月突進：轉著刀往前衝，路上的都被捲進去，衝完再轉一圈
      autoFace(pl, 130); const a = pl.face, L = lv >= 2 ? 90 : 60, x0 = pl.x, y0 = pl.y, T = .18;
      pl.skillLock = .4; pl.iframe = Math.max(pl.iframe, .4); pl.spin = .3; pl.lunge = { t:T, vx:Math.cos(a) * L / T, vy:Math.sin(a) * L / T };
      smearFx(pl, a, a + TAU * .95, 30, 9, .16, cols, .08);
      pl.timers.push({ t:.1, fn: () => { lineHit(pl, x0, y0, a, L + 20, 14, 1.4 * s); sfx.swing(); } });
      pl.timers.push({ t:.22, fn: () => { pl.spin = .3; smearFx(pl, a, a + TAU * .95, 36, 11, .16, cols, .12);
        meleeHit(pl, 38, 360, 1.6 * s, { heavy:true }); sfx.swing(); shake(3, .12); } });
      break; }
    case 'darkmoon': {                                                // 月輪：轉一圈，往四周放出月光劍氣（滿蓄力 8 道）
      const n = lv >= 2 ? 8 : 6, a0 = pl.face; pl.spin = .3; pl.skillLock = .3; pl.iframe = Math.max(pl.iframe, .3);
      smearFx(pl, a0 - Math.PI, a0 + Math.PI, 36, 14, .2, MOONC, .16); meleeHit(pl, 40, 360, 1.6 * s, { heavy:true });
      for (let i = 0; i < n; i++) moonWave(pl, a0 + i / n * TAU, 1.1 * s, 15);
      G.fx.push({ k:'warp', x:pl.x, y:pl.y, r0:6, r1:44, th:3, t:0, d:.35, col:'#8aa0ff' }); shake(4, .15);
      break; }
  }
}
