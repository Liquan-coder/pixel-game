// 從 combat.ts 拆出來的（只搬位置，邏輯沒改）
import { type Player } from '../../types';
import { G } from '../../core/state';
import { rr, TAU, pick } from '../../core/util';
import { STARC } from '../../render/fx';
import { WT, RAR } from '../../data/items';
import { burst, shake, quakeFx } from '../worldUpdate';
import { sfx } from '../../core/audio';
import { input } from '../player';
import { moveEnt, collides, canSee } from '../collision';
import { aoeHit, autoFace, busy, lineHit, meleeHit, nearestTarget, targets, updFlip } from './hit';
import { MOONC, lanceFx, smearFx, wcols } from './swing';
import { trail } from './defense';
import { crackLine, leafBurst, moonWave, shootArrow, throwBoom } from './projectiles';
/* ---- 瞬移：原地留下錯位的殘影 + 內縮光圈，落點擴散光圈 + 星光，角色閃白出現 ---- */
export function blinkFx(pl: Player, x, y, out) {
  if (out) {
    G.ghosts.push({ x, y, flip:pl.flip, life:.32, max:.32, col:'glitch' });
    G.fx.push({ k:'warp', x, y, r0:16, r1:2, th:3, t:0, d:.22, col:'#9a7cff' });
    for (let i = 0; i < 10; i++) { const a = rr(0, TAU), sp = rr(30, 80); G.parts.push({ x:x + Math.cos(a) * 4, y:y - 8 + Math.sin(a) * 6, vx:Math.cos(a) * sp, vy:Math.sin(a) * sp - 10, life:rr(.2, .4), max:.4, col:pick(STARC), star:rr(.6, 1.8), drag:4 }); }
  } else {
    G.fx.push({ k:'warp', x, y, r0:2, r1:18, th:3, t:0, d:.3, col:'#b49cff' });
    G.fx.push({ k:'warp', x, y:y - 8, r0:1, r1:10, th:2, sy:1, t:0, d:.18, col:'#ffffff' });
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; G.parts.push({ x, y:y - 8, vx:Math.cos(a) * 70, vy:Math.sin(a) * 50, life:.35, max:.35, col:pick(STARC), star:rr(1, 2.2), drag:5 }); }
    pl.blinkIn = .2;
  }
}
export function trySkill(pl: Player) {
  if (busy(pl)) return;
  const W = WT[pl.weapon.type], BS = pl.tfx && pl.tfx.bloodSkill;
  if (pl.skillCd > 0) {                                                  // 冷卻中：血契之戒 → 花生命放技能（冷卻不重算）
    const cost = Math.round(pl.maxHp * (BS || 0) / 100); if (!BS || pl.hp <= cost + 1) return;
    pl.hp -= cost; G.nums.push({ x:pl.x, y:pl.y - 28, txt:'-' + cost, col:'#d8434e', t:0, d:.7 }); burst(pl.x, pl.y - 8, 10, '#a01a2a', 70); sfx.skill();
  } else { pl.skillCd = W.scd * (1 - pl.cdr); sfx.skill(); }
  const col = RAR[pl.weapon.rarity].c, wc = wcols(pl, pl.weapon.type);
  switch (W.skill) {
    case 'spin':
      pl.skillLock = .45; pl.spin = .3; meleeHit(pl, 46, 360, 2.6);     // 第一圈 260%；0.2 秒後第二圈更大（也是 260%）
      pl.timers.push({ t:.2, fn: () => { pl.spin = .3; meleeHit(pl, 58, 360, 2.6, { heavy:true }); G.fx.push({ k:'ring', x:pl.x, y:pl.y - 6, h: 6, r0:20, r1:60, t:0, d:.28, col:wc[1] });
        G.fx.push({ k:'arc', x:pl.x, y:pl.y - 6, a:0, arc:TAU, r:52, t:0, d:.2, col }); sfx.swing(); shake(3, .12); } });
      G.fx.push({ k:'ring', x:pl.x, y:pl.y - 6, h: 6, r0:14, r1:46, t:0, d:.25, col:'#ffffff' });
      G.fx.push({ k:'arc', x:pl.x, y:pl.y - 6, a:0, arc:TAU, r:40, t:0, d:.2, col });
      for (let i = 0; i < 28; i++) { const a = i / 28 * TAU, v = rr(90, 160);   // 一圈星光往外炸開
        G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * 10, y:pl.y - 6 + Math.sin(a) * 8, vx:Math.cos(a) * v, vy:Math.sin(a) * v * .7, life:rr(.25, .42), max:.42, col:pick([wc[0], wc[1], wc[2], wc[2]]), star:rr(1, 2.4), drag:5 }); }
      for (let i = 0; i < 14; i++) { const a = i / 14 * TAU;             // 腳邊的灰被捲起來轉
        G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * 7, y:pl.y + Math.sin(a) * 3, vx:Math.cos(a + 1.4) * 70, vy:Math.sin(a + 1.4) * 30 - 10, life:rr(.3, .5), max:.5, col:pick(['#d8ccb0', '#b8a888', '#8a7a64']), s:1, drag:3.5 }); }
      break;
    case 'dash': {
      const m = Math.hypot(input.mx, input.my); if (m > .2 && !nearestTarget(pl, 130)) pl.face = Math.atan2(input.my, input.mx); else autoFace(pl, 130);
      updFlip(pl);
      // 拖尾光帶：衝刺期間持續拉長（尾細頭粗），結束後從尾巴往前收
      const streak = { k:'streak', x0:pl.x, y0:pl.y - 8, x1:pl.x, y1:pl.y - 8, t:0, d:.4 };
      G.fx.push(streak);
      pl.dash = { t:.16, vx:Math.cos(pl.face) * 560, vy:Math.sin(pl.face) * 560, hit:new Set(), streak }; pl.iframe = .24;
      for (let i = 0; i < 3; i++) pl.timers.push({ t:.2 + i * .07, fn: () => { const t = nearestTarget(pl, 40); if (!t) return;   // 衝完：轉身對最近的敵人連砍三刀
        pl.face = Math.atan2(t.y - pl.y, t.x - pl.x); updFlip(pl); const a = pl.face + (i % 2 ? .9 : -.9);
        smearFx(pl, a, a - (i % 2 ? 1.8 : -1.8), 24, 7, .07, wc, .06); meleeHit(pl, 28, 160, 1.3, i === 2 ? { heavy:true } : undefined); sfx.swing(); } });
      // 起跑：腳下展開魔法陣 + 星光往後噴 + 輕微震動
      G.fx.push({ k:'rune', x:pl.x, y:pl.y, r:17, t:0, d:.55, rot:rr(0, TAU) });
      for (let i = 0; i < 14; i++) { const a = pl.face + Math.PI + rr(-.9, .9), s = rr(50, 160);
        G.parts.push({ fy:pl.y, x:pl.x, y:pl.y - rr(2, 14), vx:Math.cos(a) * s, vy:Math.sin(a) * s, life:rr(.3, .6), max:.6, col:pick(STARC), star:rr(1, 3), drag:5 }); }
      shake(2, .1); break; }
    case 'slam':
      autoFace(pl, 70); pl.skillLock = .5; pl.slam = .5;
      pl.timers.push({ t:.24, fn: () => { const cx = pl.x + Math.cos(pl.face) * 24, cy = pl.y + Math.sin(pl.face) * 24;
        aoeHit(pl, cx, cy, 40, 3.5, { stun:1.2 }); G.fx.push({ k:'ring', x:cx, y:cy, r0:6, r1:44, t:0, d:.35, col:'#f2c14e' });
        burst(cx, cy, 24, '#8a8296', 90); sfx.boom(); shake(5, .25);
        for (let i = 0; i < 18; i++) { const a = rr(0, TAU), v = rr(30, 110);   // 碎石飛起來再掉下去
          G.parts.push({ x:cx + rr(-6, 6), y:cy + rr(-3, 3), vx:Math.cos(a) * v, vy:Math.sin(a) * v * .5 - rr(70, 150), life:rr(.5, .8), max:.8, col:pick(['#8a8296', '#5e5a6e', '#b8a888', '#6a5040']), s:2, g:400, drag:1 }); }
        for (let i = 0; i < 22; i++) { const a = i / 22 * TAU;            // 沿地面擴散的塵土
          G.parts.push({ x:cx, y:cy, vx:Math.cos(a) * 120, vy:Math.sin(a) * 55, life:.42, max:.42, col:pick(['#d8ccb0', '#b8a888']), s:Math.random() < .3 ? 2 : 1, drag:4 }); }
        for (let i = 0; i < 12; i++) G.parts.push({ x:cx + rr(-14, 14), y:cy + rr(-6, 6), vx:rr(-15, 15), vy:-rr(30, 70), life:rr(.5, .9), max:.9, col:pick(['#ffb040', '#ff7a2a', '#ffe08a']), star:rr(.8, 1.8), drag:1.5 });   // 火星
      } }); break;
    case 'triple':
      autoFace(pl, 80); pl.skillLock = .42;
      for (let i = 0; i < 3; i++) pl.timers.push({ t: i * .13, fn: () => { meleeHit(pl, 56, 34, 2); pl.thrust = .1;
        G.fx.push({ k:'line', x:pl.x, y:pl.y - 6, a:pl.face, len:56, t:0, d:.12, col:'#ffffff' }); sfx.swing();
        const c = Math.cos(pl.face), sn = Math.sin(pl.face), tx = pl.x + c * 50, ty = pl.y - 6 + sn * 50;
        for (let k = 0; k < 9; k++) { const a = pl.face + rr(-.45, .45), v = rr(60, 170); G.parts.push({ x:tx, y:ty, vx:Math.cos(a) * v, vy:Math.sin(a) * v, life:rr(.15, .3), max:.3, col:pick([wc[1], wc[2], '#ffffff']), star:rr(.8, 2), drag:6 }); }   // 槍尖噴火花
        for (let k = 0; k < 10; k++) { const u = rr(.15, 1); G.parts.push({ fy:pl.y, x:pl.x + c * 56 * u, y:pl.y - 6 + sn * 56 * u + rr(-3, 3), vx:c * rr(80, 170), vy:sn * rr(80, 170), life:rr(.12, .22), max:.22, col:pick([wc[1], '#ffffff']), star:rr(.5, 1), drag:3 }); }   // 沿著槍的風
      } });
      break;
    case 'fireball':
      autoFace(pl, 190);
      G.projs.push({ x:pl.x + Math.cos(pl.face) * 8, y:pl.y - 7 + Math.sin(pl.face) * 8, vx:Math.cos(pl.face) * 200, vy:Math.sin(pl.face) * 200, r:4, life:1.1, mult:4.5, owner:'p', by:pl, kind:'fire' });
      { const mx = pl.x + Math.cos(pl.face) * 12, my = pl.y - 7 + Math.sin(pl.face) * 12;   // 杖頭噴出火焰 + 橘色光圈
        G.fx.push({ k:'warp', x:mx, y:my, r0:3, r1:13, th:2.5, sy:1, t:0, d:.22, col:'#ff9a3a' });
        for (let i = 0; i < 16; i++) { const a = pl.face + rr(-1.2, 1.2), v = rr(40, 140); G.parts.push({ x:mx, y:my, vx:Math.cos(a) * v, vy:Math.sin(a) * v - 15, life:rr(.2, .4), max:.4, col:pick(['#ffe08a', '#ffb040', '#ff7a2a', '#ffffff']), star:rr(.8, 2), drag:5 }); } }
      pl.swing = { t:0, d:.2, ranged:true, ty:'staff' }; break;
    case 'iai': {                                                     // 居合一閃：收刀一瞬 → 消失 → 出現在前方，路上的敵人全被斬（必定暴擊）
      const m = Math.hypot(input.mx, input.my); if (m > .2 && !nearestTarget(pl, 120)) pl.face = Math.atan2(input.my, input.mx); else autoFace(pl, 120);
      updFlip(pl); pl.skillLock = .36; pl.iframe = .5; const a = pl.face, x0 = pl.x, y0 = pl.y;
      G.fx.push({ k:'warp', x:pl.x, y:pl.y, r0:18, r1:3, th:3, t:0, d:.14, col:wc[1] });
      pl.timers.push({ t:.12, fn: () => {
        blinkFx(pl, pl.x, pl.y, true); moveEnt(pl, Math.cos(a) * 78, Math.sin(a) * 78); const L = Math.hypot(pl.x - x0, pl.y - y0);
        G.fx.push({ k:'lance', follow:null, x:x0, y:y0 - 7, a, len:L + 10, w:6, t:0, d:.32, cols:wc });
        G.fx.push({ k:'line', x:x0, y:y0 - 7, a, len:L + 14, t:0, d:.22, col:'#ffffff' });
        lineHit(pl, x0, y0, a, L + 12, 12, 4, { crit:true, heavy:true });
        blinkFx(pl, pl.x, pl.y, false); pl.face = a; updFlip(pl); sfx.crit(); shake(4, .15); G.hitStop = Math.max(G.hitStop, .08);
        for (let k = 0; k < 18; k++) { const u = Math.random(); G.parts.push({ x:x0 + (pl.x - x0) * u, y:y0 - 7 + (pl.y - y0) * u, vx:rr(-20, 20), vy:rr(-30, 10), life:rr(.3, .6), max:.6, col:pick(['#ff8aa0', '#ffffff', '#ffd0dc']), star:rr(.6, 1.6), drag:2 }); }   // 刀光走過的地方飄下花瓣般的光點
      } });
      break; }
    case 'quake': {                                                   // 三重震波：連砸三下，一圈比一圈大
      autoFace(pl, 80); pl.skillLock = pl.aimLock = .95; pl.iframe = Math.max(pl.iframe, .3);
      for (let i = 0; i < 3; i++) pl.timers.push({ t:.12 + i * .3, fn: () => { pl.slam = .3;
        const cx = pl.x + Math.cos(pl.face) * 16, cy = pl.y + Math.sin(pl.face) * 16, R = 34 + i * 18;
        aoeHit(pl, cx, cy, R, 2, { stun:.8, heavy:true }); quakeFx(cx, cy, R, i === 2);
        G.fx.push({ k:'ring', x:cx, y:cy, r0:6, r1:R + 6, t:0, d:.35, col: i === 2 ? '#ffffff' : '#f2c14e' });
        burst(cx, cy, 14 + i * 6, '#8a8296', 90 + i * 20); sfx.boom(); shake(4 + i * 2, .2); } });
      break; }
    case 'reap': {                                                    // 死神收割：把周圍的敵人拉過來，再轉一大圈砍
      pl.skillLock = .4; pl.iframe = Math.max(pl.iframe, .3);
      for (const e of targets(pl)) { const dx = pl.x - e.x, dy = pl.y - e.y, d = Math.hypot(dx, dy); if (d > 90 || d < 20 || e.boss || e.elite) continue;
        moveEnt(e, dx / d * (d - 20) * .8, dy / d * (d - 20) * .8); }
      G.fx.push({ k:'warp', x:pl.x, y:pl.y, r0:90, r1:16, th:4, t:0, d:.22, col:wc[1] });
      pl.timers.push({ t:.14, fn: () => { pl.spin = .3; const a = rr(0, TAU);
        smearFx(pl, a, a + TAU * .97, 44, 14, .16, wc, .14); smearFx(pl, a + Math.PI, a + Math.PI - TAU * .9, 30, 8, .16, ['#0e2a20', '#2e7a5c', '#a8f0d0'], .12);
        aoeHit(pl, pl.x, pl.y, 46, 3.6, { heal:.04, heavy:true }); sfx.release(2); shake(4, .15);
        for (let k = 0; k < 24; k++) { const b = k / 24 * TAU; G.parts.push({ fy:pl.y, x:pl.x + Math.cos(b) * 40, y:pl.y - 6 + Math.sin(b) * 28, vx:-Math.cos(b) * 60, vy:-Math.sin(b) * 40 - 10, life:.45, max:.45, col:pick(wc), star:rr(.8, 2), drag:3 }); } } });
      break; }
    case 'wolfrush':
      pl.skillLock = .5; pl.iframe = .6;
      for (let i = 0; i < 3; i++) pl.timers.push({ t: i * .17, fn: () => {
        const t = nearestTarget(pl, 150);
        if (t) { const a = Math.atan2(t.y - pl.y, t.x - pl.x), nx = t.x + Math.cos(a) * (t.r + 8), ny = t.y + Math.sin(a) * (t.r + 8);
          trail(pl.x, pl.y, nx, ny);
          for (let k = 0; k < 16; k++) { const u = Math.random(); G.parts.push({ fy:pl.y, x:pl.x + (nx - pl.x) * u + rr(-3, 3), y:pl.y - rr(2, 12) + (ny - pl.y) * u, vx:rr(-12, 12), vy:-rr(10, 30), life:rr(.3, .55), max:.55, col:pick(['#3a2470', '#6a4ad0', '#9a6cff', '#e0d0ff']), star:rr(.6, 1.6), drag:2 }); }   // 路徑上的狼影紫霧
          for (let k = 0; k < 10; k++) { const b = a + rr(-1, 1), v = rr(60, 150); G.parts.push({ x:t.x, y:t.y - 7, vx:Math.cos(b) * v, vy:Math.sin(b) * v, life:rr(.15, .3), max:.3, col:pick(['#9a6cff', '#e0d0ff', '#ffffff']), star:rr(.8, 2), drag:6 }); }   // 撲到時的爪擊火花
          const bx = t.x - Math.cos(a) * (t.r + pl.r + 2), by = t.y - Math.sin(a) * (t.r + pl.r + 2);   // 穿過去會撞牆 → 停在敵人這一側
          if (!collides(nx, ny, pl.r) && canSee(t.x, t.y - 6, nx, ny - 6)) { pl.x = nx; pl.y = ny; }
          else if (!collides(bx, by, pl.r)) { pl.x = bx; pl.y = by; }
          pl.face = a + Math.PI; updFlip(pl); aoeHit(pl, t.x, t.y, 22, 1.8);
          G.fx.push({ k:'arc', x:t.x, y:t.y - 6, a:a, arc:2.2, r:22, t:0, d:.18, col:'#b49cff' }); }
        else { const nx = pl.x + Math.cos(pl.face) * 40, ny = pl.y + Math.sin(pl.face) * 40; trail(pl.x, pl.y, nx, ny); moveEnt(pl, nx - pl.x, ny - pl.y); }
        sfx.swing(); } });
      break;
    case 'arrowrain': {                                               // 箭雨：往天上射，前方一塊地落下 10 支箭（是子彈，翻滾也不會取消）
      const t = nearestTarget(pl, 200); autoFace(pl, 200);
      const cx = t ? t.x : pl.x + Math.cos(pl.face) * 90, cy = t ? t.y : pl.y + Math.sin(pl.face) * 90;
      pl.swing = { t:0, d:.25, ranged:true, ty:'bow' }; pl.skillLock = .25;
      G.fx.push({ k:'warp', x:cx, y:cy, r0:52, r1:48, th:2, t:0, d:.9, col:wc[1] });              // 落點的圈
      for (let i = 0; i < 6; i++) G.parts.push({ fy:pl.y, x:pl.x + rr(-3, 3), y:pl.y - 12, vx:rr(-20, 20), vy:-rr(220, 300), life:.25, max:.25, col:pick([wc[1], '#ffffff']), star:rr(1, 2), drag:1 });   // 往天上射的箭光
      for (let i = 0; i < 16; i++) { const ra = rr(0, TAU), rd = Math.sqrt(Math.random()) * 50;   // 16 支、半徑 50（以前 10 支、32）
        G.projs.push({ x:cx + Math.cos(ra) * rd, y:cy + Math.sin(ra) * rd * .8, vx:0, vy:0, r:0, life:.35 + i * .035, max:.35 + i * .035, mult:1.1, owner:'p', by:pl, kind:'rain', cols:wc, wood:pl.weapon.type === 'bow' }); }
      sfx.fire(); break; }
    case 'leafvolley': {                                              // 千葉齊射：往前方扇形連射十二支葉箭（穿透）
      autoFace(pl, 220); pl.skillLock = .5; const a0 = pl.face;
      for (let i = 0; i < 12; i++) pl.timers.push({ t:i * .035, fn: () => { pl.swing = { t:0, d:.1, ranged:true, ty:'elfbow' }; shootArrow(pl, a0 + (i % 2 ? 1 : -1) * (i >> 1) * .06, .8, true, wc, 520); if (i % 3 === 0) sfx.swing(); } });
      leafBurst(pl.x, pl.y - 8, 12); break; }
    case 'moonstep': {                                                // 月步：化成月光往前閃三次，每次穿過路上的敵人
      pl.skillLock = .5; pl.iframe = Math.max(pl.iframe, .55);
      for (let i = 0; i < 3; i++) pl.timers.push({ t:i * .16, fn: () => { const t = nearestTarget(pl, 120); if (t) pl.face = Math.atan2(t.y - pl.y, t.x - pl.x); updFlip(pl);
        const a = pl.face, x0 = pl.x, y0 = pl.y; blinkFx(pl, pl.x, pl.y, true); moveEnt(pl, Math.cos(a) * 56, Math.sin(a) * 56); blinkFx(pl, pl.x, pl.y, false);
        const D = Math.hypot(pl.x - x0, pl.y - y0); G.fx.push({ k:'lance', follow:null, x:x0, y:y0 - 7, a, len:D + 14, w:5, t:0, d:.24, cols:wc });
        lineHit(pl, x0, y0, a, D + 14, 9, 2.2, i === 2 ? { heavy:true } : undefined); sfx.swing(); } });
      break; }
    case 'windwaltz': {                                               // 風之輪舞：旋轉著往前衝，路上一直砍（6 下），衝完再轉一圈
      autoFace(pl, 140); const a = pl.face, L = 110, T = .36; pl.skillLock = .5; pl.iframe = Math.max(pl.iframe, .45);
      pl.lunge = { t:T, vx:Math.cos(a) * L / T, vy:Math.sin(a) * L / T };
      for (let i = 0; i < 6; i++) pl.timers.push({ t:i * .06, fn: () => { pl.spin = .3; const b = rr(0, TAU); smearFx(pl, b, b + TAU * .9, 28, 8, .1, wc, .05);
        aoeHit(pl, pl.x, pl.y, 30, 1); leafBurst(pl.x, pl.y - 6, 4); if (i % 2 === 0) sfx.swing(); } });
      pl.timers.push({ t:.4, fn: () => { pl.spin = .3; smearFx(pl, a, a + TAU * .95, 36, 11, .16, wc, .1); meleeHit(pl, 38, 360, 1.6, { heavy:true }); shake(3, .12); } });
      break; }
    case 'cleave':                                                    // 破山斬：舉劍過頭 → 往前劈，地面裂出一條直線
      autoFace(pl, 130); pl.skillLock = .6; pl.slam = .5; pl.iframe = Math.max(pl.iframe, .25);
      pl.timers.push({ t:.3, fn: () => { const a = pl.face; smearFx(pl, a - 1.8, a + .3, 36, 18, .08, wc, .18);
        crackLine(pl, a, 130, 12, 3.8, { heavy:true, stun:.8 }); G.hitStop = Math.max(G.hitStop, .07); shake(7, .3); } });
      break;
    case 'flurry':                                                    // 百花刺：連刺八下，最後一下一定暴擊
      autoFace(pl, 80); pl.skillLock = .62; pl.iframe = Math.max(pl.iframe, .2);
      for (let i = 0; i < 8; i++) pl.timers.push({ t:i * .07, fn: () => { const last = i === 7, a = pl.face + (last ? 0 : rr(-.22, .22));
        pl.thrust = .07; lanceFx(pl, a, 46, last ? 8 : 4, wc, .14, true);
        lineHit(pl, pl.x, pl.y, a, 48, 7, last ? 1.4 : .7, last ? { crit:true, heavy:true } : undefined); sfx.swing();
        for (let k = 0; k < 4; k++) { const b = a + rr(-.5, .5), v = rr(50, 120); G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * 40, y:pl.y - 7 + Math.sin(a) * 40, vx:Math.cos(b) * v, vy:Math.sin(b) * v, life:rr(.25, .45), max:.45, col:pick(['#ff9ad0', '#ffd0e8', '#ffffff']), star:rr(.6, 1.6), drag:3 }); } } });   // 刺出去的地方飄出花瓣光
      break;
    case 'moonring': {                                                // 月輪迴旋：丟出三道月牙，飛出去再飛回來
      autoFace(pl, 160); pl.skillLock = .25; pl.spin = .3; const a = pl.face;
      for (const da of [-.5, 0, .5]) throwBoom(pl, a + da, 1.5, 17, wc, .38, 320);
      sfx.swing(); shake(2, .1); break; }
    case 'bladewheel':                                                // 旋刃風車：1.5 秒內一直轉，可以走動（不鎖移動），期間不能普攻
      pl.wheelT = G.time + 1.5;
      for (let i = 0; i < 10; i++) pl.timers.push({ t:i * .15, fn: () => { if (i % 2 === 0) { pl.spin = .3; sfx.swing(); } const a = rr(0, TAU);
        smearFx(pl, a, a + TAU * .9, 30, 9, .14, wc, .06);
        aoeHit(pl, pl.x, pl.y, 32, .6, { kb:.15 }); } });
      break;
    case 'moonbeam':                                                  // 暗月光波：舉劍吸月光 → 往前放出巨大的月光劍浪
      autoFace(pl, 200); pl.skillLock = .62; pl.slam = .5; pl.iframe = Math.max(pl.iframe, .3);
      G.fx.push({ k:'warp', x:pl.x, y:pl.y - 10, h: 10, r0:32, r1:4, th:3, t:0, d:.3, col:'#8aa0ff' });
      pl.timers.push({ t:.32, fn: () => { const a = pl.face;
        smearFx(pl, a - 1.8, a + .3, 36, 18, .08, MOONC, .18); moonWave(pl, a, 4, 30, 260, .8);
        for (let k = 0; k < 20; k++) { const b = a + rr(-.8, .8), v = rr(60, 180); G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * 16, y:pl.y - 8 + Math.sin(a) * 16, vx:Math.cos(b) * v, vy:Math.sin(b) * v, life:rr(.3, .5), max:.5, col:pick(MOONC), star:rr(1, 2.4), drag:4 }); }
        sfx.boom(); shake(6, .25); G.hitStop = Math.max(G.hitStop, .06); } });
      break;
  }
  let tmax = 0; for (const tm of pl.timers) tmax = Math.max(tmax, tm.t);   // 技能的後續段（第二圈、延遲的劍浪）
  pl.skillT = G.time + Math.max(pl.skillLock, tmax, (pl.wheelT || 0) - G.time) + .6;   // 飾品「技能傷害」：再多 0.6 秒給飛出去的劍氣、月牙；普攻 / 蓄力一出手就結束（swing.ts、charge.ts）
}
