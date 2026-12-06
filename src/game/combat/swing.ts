// 從 combat.ts 拆出來的（只搬位置，邏輯沒改）
import { type Player } from '../../types';
import { fxOf, SEALC } from '../weaponFx';
import { UQSIG } from '../../data/uniques';
import { RAR, WT } from '../../data/items';
import { HSY, STYLE, ANIM, HAND_R, REACH, WLEN } from '../../art/hero';
import { G } from '../../core/state';
import { TAU, rr, pick } from '../../core/util';
import { sigSwing, sigSlam } from '../signatures';
import { sfx } from '../../core/audio';
import { moveEnt } from '../collision';
import { quakeFx, shake } from '../worldUpdate';
import { aoeHit, autoFace, busy, lineHit, meleeHit } from './hit';
import { crackLine, leafBurst, leafWave, moonWave, rapierHit, shootArrow, throwBoom } from './projectiles';
/* ---- 普通攻擊：三段連擊，每一下留下新月刀光 ---- */
export const WFX = {                                                         // 外層光 / 中層 / 白芯
  sword: ['#4a6ae0', '#a8c0ff', '#ffffff'], dagger: ['#7a4ae0', '#d0b8ff', '#ffffff'], axe: ['#c8401e', '#ffb040', '#fff6d0'],
  spear: ['#2a8a9a', '#9af0ff', '#ffffff'], staff: ['#6a4ad0', '#b49cff', '#ffffff'], wolfblade: ['#3a2470', '#9a6cff', '#f0e0ff'],
  katana: ['#a8203a', '#ff8aa0', '#ffffff'], hammer: ['#8a5a1a', '#f2c14e', '#fff6d0'], scythe: ['#1e5a46', '#6ae0b0', '#e0fff0'],
  bow: ['#6a4a2a', '#d8c8a0', '#ffffff'], greatsword: ['#5a6a8a', '#c8d4ec', '#ffffff'], rapier: ['#c03070', '#ff9ad0', '#ffffff'],
  crescent: ['#2c3a8a', '#a8c4ff', '#f4f8ff'], twinblade: ['#2a6ac0', '#8ad0ff', '#ffffff'], darkmoon: ['#2a2a8a', '#8aa0ff', '#e8f0ff'],
  elfbow: ['#1e7a5a', '#9ae0b4', '#ffffff'], elfrapier: ['#1e7a6a', '#a8f0e0', '#ffffff'], elfblades: ['#2a8a4a', '#b8f0a0', '#ffffff'] };   // 精靈武器：葉綠色
export const MOONC = ['#23206e', '#8aa0ff', '#eef4ff'];                         // 暗月大劍的月光（不管有沒有刻印都是這個顏色）
export const SHADOWBLADE = ['#1a1030', '#6a4ad0', '#e0d0ff'];
export function wcols(pl: Player, type) { const c = WFX[type].slice(), r = pl.weapon.rarity, fx = fxOf(pl.weapon);
  const sg = pl.weapon.uq && UQSIG[pl.weapon.uq]; if (sg) { c[0] = sg.cols[0]; c[1] = sg.cols[1]; return c; }   // 獨特武器：招牌的顏色
  if (fx && SEALC[fx]) { c[0] = SEALC[fx][0]; c[1] = SEALC[fx][1]; return c; }    // 有刻印：刀光換成刻印的顏色（出血紅、燃燒橘、寒霜冰藍、雷鳴黃、噬魂紫）
  if (r >= 3) c[0] = RAR[r].c; return c; }
export function smearFx(pl: Player, a0, a1, r, w, sw, cols, hold = .12, delay = 0, sy = HSY) { G.fx.push({ k:'smear', follow:pl, a0, a1, r, w, sw, hold, delay, t:0, d:delay + sw + hold, cols, sy }); }
export function lanceFx(pl: Player, a, len, w, cols, d, follow) {
  G.fx.push({ k:'lance', follow:follow ? pl : null, x:pl.x + Math.cos(a) * 6, y:pl.y - 7 + Math.sin(a) * 6, a, len, w, t:0, d, cols });
  G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * (len + 6), y:pl.y - 7 + Math.sin(a) * (len + 6), vx:Math.cos(a) * 40, vy:Math.sin(a) * 40, life:.25, max:.25, col:'#ffffff', star:3, drag:6 });
}
export function restAng(pl: Player) {                                                   // 架式（Ready）時武器的角度
  const W = WT[pl.weapon.type], dir = pl.flip ? -1 : 1, cf = Math.cos(pl.face), sf = Math.sin(pl.face);
  if (pl.weapon.type === 'bow' || pl.weapon.type === 'elfbow') return pl.face + .6 * dir;              // 長弓：朝前、往下垂一點
  return W.ranged ? -Math.PI / 2 + .35 * dir : pl.face - dir * (.9 * Math.abs(cf) + .25 * sf);   // 法杖直立在身旁；近戰武器斜舉在身前
}
export function newSwing(pl: Player, type, A, fin, st, extra) {                            // 建一段攻擊動作；角度都存成「相對面向」，揮的方向才不會繞錯邊
  const sd = pl.flip ? -1 : 1, F = fin ? 1.3 : 1, S = st ? STYLE[st] : A, k = st ? (A.lift || 0) / 5 : 1;
  let r0 = S.up, rs = S.from, r1 = S.to, lift = (S.lift || 0) * (st === 'slam' ? 1 : k);
  if (fin && st && st !== 'slam') { r0 *= 1.1; r1 *= 1.15; lift += 2 * Math.sign(lift); }
  let rR = ((restAng(pl) - pl.face) * sd) % TAU; if (rR > Math.PI) rR -= TAU; if (rR < -Math.PI) rR += TAU;
  const wu = A.wu * F * (st === 'slam' ? 1.2 : 1), sw = A.sw * F;
  return Object.assign({ t:0, wu, sw, d:wu + sw + A.hold, back:A.back, f:pl.face, sd, rR, r0, rs, r1, lift, sy:S.sy || HSY, st, ty:type, fin, anim:true }, extra);
}
const TH = { sword:9, dagger:6, axe:13, wolfblade:8, katana:7, hammer:14, scythe:11, greatsword:15, crescent:11, twinblade:8, darkmoon:14, elfblades:8 };   // 刀光粗細
export const QDAG = Object.assign({}, ANIM.dagger, { wu:.025, sw:.05, hold:.03 });   // 影步連斬用的快速版短刀動作
export const DSEQ = ['diag', 'flat', 'rise', 'flatR'];                        // 斜劈 → 橫掃 → 上撩 → 反橫掃 … 最後一刀重劈
export function swingSmear(pl: Player, s, type, cols, fin) {                               // 跟著角色的刀光（貼在刀身上）
  const th = TH[type] || 9, R = WT[type].range + (fin ? 6 : 2), tip = HAND_R + REACH + WLEN[type];
  const Rv = Math.min(R, tip + (fin ? 9 : 6)), wv = Math.max(th, Rv - (HAND_R + REACH + WLEN[type] * .45)), flat = s.sy < .6;
  smearFx(pl, s.f + s.rs * s.sd, s.f + s.r1 * s.sd, flat ? Rv + 3 : Rv, wv * (flat ? 1.3 : 1), s.sw * .75, cols, .08, s.wu + s.sw * .25, s.sy);
}
export function tryAttack(pl: Player) {
  if (pl.atkCd > 0 || busy(pl) || G.time < (pl.wheelT || 0)) return false;   // 普攻不耗體力（體力只用在翻滾和蓄力）；雙頭刀風車轉的時候不能普攻
  pl.skillT = 0;                                                         // 普攻出手 → 後面的命中不算技能傷害
  const type = pl.weapon.type, W = WT[type], cols = wcols(pl, type), A = ANIM[type] || ANIM.sword;
  /* 戰鎚、戰斧沒有三連擊：戰鎚每一下都舉高往下砸；戰斧左右來回橫掃，連續砍中越砍越快（最多快 30%），停下來就重來
     雙頭刀是四連擊（第四下整支轉一圈） */
  const solo = type === 'hammer' || type === 'axe', chain = pl.comboT > 0, N = type === 'twinblade' || type === 'elfblades' ? 4 : 3;   // 雙頭刀、精靈雙刀：四連擊
  pl.combo = !solo && chain ? (pl.combo + 1) % N : 0; pl.comboT = type === 'axe' ? 1.1 : .8;
  if (type === 'axe' && !chain) pl.axeN = 0;
  if (type === 'darkmoon' && !chain) pl.moonN = 0;                     // 暗月：連段斷掉，存的月光就散了
  const fin = !solo && pl.combo === N - 1;
  sigSwing(pl, fin);                                                     // 獨特武器：潮汐、近衛之盾、王之箭（第幾下）
  const st = type === 'hammer' ? 'slam' : type === 'axe' ? ((pl.axeSide = !pl.axeSide) ? 'flatR' : 'flat') : (A.C || ['diag', 'rise', 'diag'])[pl.combo];   // 三下各用不同揮法（斜劈 → 橫掃 → 重劈）
  pl.atkCd = W.cd / pl.aspd * (fin ? 1.3 : 1) * (type === 'axe' ? 1 - .1 * (pl.axeN || 0) : 1);
  if (type === 'bow') {                                               // 長弓：拉弓 → 放箭；第三下射穿透箭。箭飛越遠越痛
    autoFace(pl, 210);
    const s = pl.swing = newSwing(pl, type, A, false, null, { ranged:true, fin });
    pl.timers.push({ t:s.wu, fn: () => { shootArrow(pl, pl.face, fin ? 1.15 : 1, fin, cols); sfx.swing(); } });
    return true;
  }
  if (type === 'elfbow') {                                            // 精靈弓：箭比較快、飛比較遠；第三下一次射三支（都會穿透）
    autoFace(pl, 230);
    const s = pl.swing = newSwing(pl, type, A, false, null, { ranged:true, fin });
    pl.timers.push({ t:s.wu, fn: () => { for (const da of fin ? [-.13, 0, .13] : [0]) shootArrow(pl, pl.face + da, fin ? .9 : 1, fin, cols, 500); sfx.swing(); } });
    return true;
  }
  if (W.ranged) {                                                     // 法杖：舉杖聚光 → 往前一推放出 → 杖放低收招
    autoFace(pl, 170);
    const s = pl.swing = newSwing(pl, type, A, false, null, { ranged:true, fin });
    pl.timers.push({ t:s.wu, fn: () => {
      for (const da of fin ? [-.2, 0, .2] : [0]) { const a = pl.face + da;
        G.projs.push({ x:pl.x + Math.cos(a) * 12, y:pl.y - 8 + Math.sin(a) * 12, vx:Math.cos(a) * 270, vy:Math.sin(a) * 270, r:3, life:.65, mult:fin ? .8 : 1, owner:'p', by:pl, kind:'bolt' }); }
      G.fx.push({ k:'warp', x:pl.x + Math.cos(pl.face) * 14, y:pl.y - 8 + Math.sin(pl.face) * 14, r0:2, r1:fin ? 12 : 9, th:2, sy:1, t:0, d:.18, col:'#b49cff' });
      smearFx(pl, s.f + s.r0 * s.sd * .6, s.f + s.r1 * s.sd, HAND_R + REACH + WLEN.staff + 2, 4, s.sw, ['#5a2aa0', '#b48cff', '#f4e0ff'], .1);   // 杖頭甩出去的弧光
      sfx.fire(); } });
    return true;
  }
  autoFace(pl, W.range + 40);
  if (type === 'rapier' || type === 'elfrapier') {                    // 細劍：快速直刺，只刺最前面那一隻；第三下往前踏一步。精靈細劍第三下還會刺出一道葉刃（穿透）
    const L = W.range + (fin ? 10 : 0), s = pl.swing = newSwing(pl, type, A, fin, null, {});
    pl.timers.push({ t:s.wu, fn: () => { pl.thrust = .1; if (fin) moveEnt(pl, Math.cos(pl.face) * 10, Math.sin(pl.face) * 10);
      lanceFx(pl, pl.face, L, fin ? 7 : 5, cols, .16, true); rapierHit(pl, L, fin ? 1.3 : 1, fin); sfx.swing();
      if (fin && type === 'elfrapier') leafWave(pl, pl.face, .7, 12); } });
    return true;
  }
  if (type === 'elfblades' && fin) {                                  // 精靈雙刀第四下：兩把刀一起轉一圈，捲起一圈葉子
    pl.timers.push({ t:.05, fn: () => { pl.spin = .3; const a = pl.face;
      smearFx(pl, a, a + TAU * .95, W.range + 6, 10, .16, cols, .1); smearFx(pl, a + Math.PI, a + Math.PI + TAU * .9, W.range, 8, .16, cols, .1);
      meleeHit(pl, W.range + 8, 360, 1.4, { heavy:true }); leafBurst(pl.x, pl.y - 6, 18); sfx.swing(); } });
    return true;
  }
  if (type === 'twinblade' && fin) {                                  // 雙頭刀第四下：整支在身邊轉一圈
    pl.timers.push({ t:.05, fn: () => { pl.spin = .3; const a = pl.face;
      smearFx(pl, a, a + TAU * .95, W.range + 4, 10, .16, cols, .1); smearFx(pl, a + Math.PI, a + Math.PI + TAU * .9, W.range - 4, 7, .16, cols, .1);
      meleeHit(pl, W.range + 6, 360, 1.3, { heavy:true }); sfx.swing(); } });
    return true;
  }
  if (type === 'spear') {
    const L = W.range + (fin ? 14 : 4), s = pl.swing = newSwing(pl, type, A, fin, null, {});
    pl.timers.push({ t:s.wu, fn: () => { pl.thrust = .14; if (fin) moveEnt(pl, Math.cos(pl.face) * 12, Math.sin(pl.face) * 12);   // 第三下：先往前踏一步再刺
      lanceFx(pl, pl.face, L, fin ? 12 : 9, cols, .22, true); lineHit(pl, pl.x, pl.y, pl.face, L, 6, fin ? 1.25 : 1, undefined, true); sfx.swing(); } });
    if (fin) pl.timers.push({ t:s.wu + .14, fn: () => { pl.thrust = .14; pl.swing = newSwing(pl, type, Object.assign({}, A, { wu:0 }), false, null, {}); pl.swing.t = 0;
      lanceFx(pl, pl.face, L + 6, 11, cols, .2, true); lineHit(pl, pl.x, pl.y, pl.face, L + 6, 7, 1.1, { heavy:true }, true); sfx.swing(); } });
    return true;
  }
  const s = pl.swing = newSwing(pl, type, A, fin, st, { armor: type === 'greatsword' || type === 'darkmoon' });   // armor = 霸體（hurtPlayer）
  const th = TH[type] || 9, R = W.range + (fin ? 6 : 2);
  const tip = HAND_R + REACH + WLEN[type], Rv = Math.min(R, tip + (fin ? 9 : 6)), wv = Math.max(th, Rv - (HAND_R + REACH + WLEN[type] * .45));
  const as = s.f + s.rs * s.sd, a1 = s.f + s.r1 * s.sd, d0 = s.wu + s.sw * .25, sw2 = s.sw * .75;   // 刀先從頭頂甩到前方（25%），刀光從那裡開始畫
  const flat = s.sy < .6, Rs = flat ? Rv + 3 : Rv;                    // 橫掃：刀光畫成扁扁的一大圈，繞過身體前方
  pl.aimLock = Math.max(pl.aimLock, d0 + sw2 * .3 + .05);           // 砍到之前不准轉身（autoFace 只鎖 0.3 秒，戰鎚、大劍砸下來比較晚，不鎖的話推搖桿會砸到背後）
  smearFx(pl, as, a1, Rs, wv * (fin ? 1.1 : 1) * (flat ? 1.3 : 1), sw2, cols, A.hold + .04, d0, s.sy);
  if (type === 'wolfblade') smearFx(pl, a1, as, Rs - 4, wv * .7, sw2, SHADOWBLADE, .12, d0 + .04, s.sy);
  if (type === 'twinblade') smearFx(pl, as + Math.PI, a1 + Math.PI, Rs - 3, wv * .8, sw2, cols, A.hold, d0, s.sy);   // 雙頭刀：後半截同時往背後砍
  if (type === 'darkmoon') smearFx(pl, as, a1, Rs + 4, wv * .5, sw2, MOONC, A.hold, d0 + .02, s.sy);
  if (type === 'dagger' && fin) smearFx(pl, s.f - s.r0 * s.sd * .55, s.f + s.r1 * s.sd * -1, Rv, wv, sw2, cols, .12, d0 + .07);   // 短刀收尾：交叉第二刀
  pl.timers.push({ t:d0 + sw2 * .3, fn: () => {
    if (type === 'hammer') {                                           // 戰鎚：砸在前方地上，一圈範圍、每下都震地、小怪會暈一下
      const cx = pl.x + Math.cos(pl.face) * 20, cy = pl.y + Math.sin(pl.face) * 20;
      aoeHit(pl, cx, cy, 22, 1.05, { heavy:true, stun:.3 }); quakeFx(cx, cy, 26); shake(3, .12); G.hitStop = Math.max(G.hitStop, .04);
      sigSlam(pl, cx, cy);                                               // 霜鬃巨鎚的冰柱、古爐鍛鎚的熔岩爆炸
    } else {
      const n = meleeHit(pl, R, W.arc * (fin ? 1.3 : 1), fin ? 1.35 : 1, fin ? { heavy:true } : undefined);
      if (type === 'axe') { pl.axeN = n ? Math.min(3, (pl.axeN || 0) + 1) : 0;   // 砍中 → 下一下快 10%（最多 3 層）；揮空就重來
        if (n && pl.axeN >= 3) { shake(2, .08); for (let i = 0; i < 10; i++) { const a = pl.face + rr(-1.4, 1.4), v = rr(60, 150);   // 滿層：斧刃冒火
          G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * 16, y:pl.y - 8 + Math.sin(a) * 10, vx:Math.cos(a) * v, vy:Math.sin(a) * v - 30, life:rr(.25, .45), max:.45, col:pick(['#ff6a2a', '#ffb040', '#fff0a0']), star:rr(1, 2), drag:5 }); } } }
      if (type === 'twinblade') meleeHit(pl, R - 4, 100, .6, undefined, pl.face + Math.PI);   // 背後的敵人吃 60%
      if (type === 'crescent' && fin) throwBoom(pl, pl.face, .6, 17, cols, .3);                  // 月牙刀第三下：把刀氣丟出去，會飛回來
      if (type === 'greatsword' && fin) crackLine(pl, pl.face, 64, 9, .8, { stun:.4 });       // 大劍第三下：砸地，往前裂一小段
      if (type === 'darkmoon') {                                       // 暗月：打中存一層月光（最多 3），第三下把月光全部放成劍氣
        if (!fin && n) { pl.moonN = Math.min(3, (pl.moonN || 0) + 1);
          for (let i = 0; i < 8; i++) { const a = rr(0, TAU); G.parts.push({ fy:pl.y, x:pl.x + Math.cos(a) * 14, y:pl.y - 10 + Math.sin(a) * 10, vx:-Math.cos(a) * 50, vy:-Math.sin(a) * 40, life:.3, max:.3, col:pick(MOONC), star:rr(.8, 1.8), drag:3 }); } }
        if (fin) { const k = 1 + (pl.moonN || 0); for (let i = 0; i < k; i++) moonWave(pl, pl.face + (i - (k - 1) / 2) * .24, .55, 16); pl.moonN = 0; }
      }
      if (fin && type === 'sword') { const a = pl.face;                // 長劍第三下：往前飛一道小劍氣（約 70 px，穿透）
        G.projs.push({ x:pl.x + Math.cos(a) * 10, y:pl.y - 7 + Math.sin(a) * 10, vx:Math.cos(a) * 300, vy:Math.sin(a) * 300, r:8, life:.24, mult:.8, owner:'p', by:pl, kind:'wave', pierce:true, hit:new Set(), R:11, th:5, cols, light:true }); }
    }
    const mx = pl.x + Math.cos(pl.face) * Rv * .9, my = pl.y - 7 + Math.sin(pl.face) * Rv * .9 * HSY;   // 刀光前緣迸出火花
    for (let i = 0; i < (fin ? 18 : 12); i++) { const a = pl.face + rr(-1.1, 1.1), v = rr(40, 140);
      G.parts.push({ x:mx, y:my, vx:Math.cos(a) * v, vy:Math.sin(a) * v, life:rr(.15, .32), max:.32, col:pick(['#ffb070', '#ff7a5a', '#ffffff', cols[1]]), star:rr(.6, 1.8), drag:6 }); }
    for (let i = 0; i < (fin ? 6 : 3); i++) { const a = pl.face + rr(-.6, .6), v = rr(90, 170);   // 白色星屑往前飛
      G.parts.push({ x:mx, y:my, vx:Math.cos(a) * v, vy:Math.sin(a) * v - 20, life:rr(.3, .45), max:.45, col:'#ffffff', star:rr(1.6, 2.6), drag:4 }); }
    if (fin) moveEnt(pl, Math.cos(pl.face) * 7, Math.sin(pl.face) * 7);
    sfx.swing(); } });
  return true;
}
