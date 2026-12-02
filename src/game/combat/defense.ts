// 從 combat.ts 拆出來的（只搬位置，邏輯沒改）
import { G } from '../../core/state';
import { rr, pick } from '../../core/util';
import { type Player } from '../../types';
import { ACLS, LOAD_TIERS } from '../../data/gear';
import { canDodge, WOLF_T, dodgeStarted, WOLF_CD, ROLL_IF, iframeHit, playerHurt } from '../builds';
import { input } from '../player';
import { WOLF_DASH, wolfDashFx, dismount } from '../mount';
import { sfx } from '../../core/audio';
import { toast, bumpPot, showBanner } from '../../ui/hud';
import { type FX, applyFx } from '../status';
import { canSee } from '../collision';
import { hill, gZ } from '../../world/elev';
import { sigBlock } from '../signatures';
import { shake, kick, burst } from '../worldUpdate';
import { retalMul } from '../../data/attrs';
import { stopCharge } from './charge';
import { busy, damageEnemy, rawHit, spendSt, targets, updFlip } from './hit';
export function trail(x0, y0, x1, y1) { for (let i = 0; i <= 10; i++) { const k = i / 10; G.parts.push({ x:x0 + (x1 - x0) * k, y:y0 - 6 + (y1 - y0) * k, vx:rr(-8, 8), vy:rr(-8, 8), life:.35, max:.35, col: i % 2 ? '#b49cff' : '#e8e2ff', s:2 }); } }
export function tryDodge(pl: Player) {                                                // 翻滾：往前滾一段，前 0.26 秒無敵；滾完要站穩一下（負重越重越久）。騎著星狼 = 狼往前撲
  if (pl.dodge > 0 || pl.drink > 0 || pl.dash || pl.dead) return;
  const C = ACLS[pl.acls] || ACLS.medium, cost = Math.round((20 + C.dodgeSt) * (1 - ((pl.tfx && pl.tfx.dodgeSave) || 0) / 100));   // 敏捷：翻滾省體力        // 防具類型：輕甲省體力、閃得遠；重甲相反
  if (!canDodge(pl, cost)) return;                                       // 體力要付得起、還沒站穩不能再滾（game/builds.ts）
  const LT = LOAD_TIERS[pl.loadTier ?? 1];
  const rec = pl.ride ? 0 : LT.roll, dur = pl.ride ? WOLF_T : LT.rollT;
  stopCharge(pl); spendSt(pl, cost); dodgeStarted(pl, cost, pl.ride ? WOLF_CD : dur + rec); const m = Math.hypot(input.mx, input.my);
  const a = m > .2 ? Math.atan2(input.my, input.mx) : pl.face, sp = pl.ride ? 520 * C.dodgeMul * WOLF_DASH : 185 * C.dodgeMul * LT.rollSpd;   // 負重越重：翻滾越慢且滾得越短；騎著星狼：往前撲
  pl.dodge = dur; pl.rollD = pl.ride ? 0 : dur; pl.rollRecD = rec; pl.cutSet = null; pl.iframe = Math.max(pl.iframe, pl.ride ? .3 : ROLL_IF); pl.dvx = Math.cos(a) * sp; pl.dvy = Math.sin(a) * sp;
  if (!pl.ride) { pl.face = a; updFlip(pl); }                            // 往哪邊滾就面向哪邊
  if (pl.tfx && pl.tfx.dodgeAtk) pl.dodgeAtkT = G.time + 1.5; pl.skillLock = 0; pl.timers = []; pl.lunge = null; pl.wheelT = 0;
  if (pl.swing && pl.swing.anim && pl.swing.t < pl.swing.wu) { pl.swing = null; for (let i = G.fx.length - 1; i >= 0; i--) if (G.fx[i].k === 'smear' && G.fx[i].follow === pl && G.fx[i].t < (G.fx[i].delay || 0)) G.fx.splice(i, 1); }   // 預備中翻滾 = 取消這一刀
  if (pl.ride) wolfDashFx(pl); else {                                    // 起跳：往反方向踢起揚塵 + 俐落風線 + 小星光
    const back = a + Math.PI;
    for (let i = 0; i < 6; i++) { const da = back + rr(-.7, .7), v = rr(18, 46); G.parts.push({ fy:pl.y, x:pl.x + rr(-3, 3), y:pl.y + rr(-1, 1), vx:Math.cos(da) * v, vy:Math.sin(da) * v * .6 - rr(4, 14), life:rr(.22, .38), max:.38, col:pick(['#b8a888', '#8a7a64', '#d8ccb0']), s:1, g:45, drag:3.5 }); }
    for (let i = 0; i < 3; i++) G.fx.push({ k:'aline', x:pl.x + rr(-4, 4), y:pl.y - 5 + rr(-5, 5), a:back + rr(-.12, .12), len:rr(9, 15), t:0, d:.13, col:i === 0 ? '#f0cd87' : '#e8dcff' });
    for (let i = 0; i < 2; i++) { const da = back + rr(-.6, .6), v = rr(22, 52); G.parts.push({ fy:pl.y, x:pl.x + rr(-3, 3), y:pl.y - rr(4, 11), vx:Math.cos(da) * v, vy:Math.sin(da) * v * .7, life:rr(.18, .3), max:.3, col:i ? '#f0cd87' : '#e8dcff', star:rr(.7, 1.3), drag:4 }); }
    sfx.dodge();
  }
}
export function tryPot(pl: Player) {
  if (pl.pot <= 0 || busy(pl)) { if (pl.pot <= 0) toast('藥水用完了，回營火休息可以補滿', '#ff8a8a'); return; }
  pl.pot--; pl.drink = .55; sfx.drink(); if (pl === G.me) bumpPot();
}
/* 這一下是誰打的：怪 / Boss 更新時設定 G.hitCtx = { lv: 等級, fx: 這隻怪的異常狀態 }（子彈射出去時也記著），
   extra = 這一招額外的狀態（例如 Boss 砸地 = 暈眩） */
export function hurtPlayer(pl: Player, v, sx, sy, extra?: FX) {
  if (pl.dead) return false;
  if (!canSee(sx, sy - 6, pl.x, pl.y - 6)) return false;                 // 隔著牆打不到你
  if (hill.on && Math.abs((pl.z || 0) - gZ(sx, sy)) > 14) return false;   // 斜視角試驗場：高低差太大打不到（站在高台上，底下的近戰怪碰不到你）
  if (pl.iframe > 0) { iframeHit(pl); return false; }                   // 無敵中：剛翻滾的話 = 完美閃避（game/builds.ts）
  if (sigBlock(pl)) return false;                                        // 王城近衛劍的護盾擋下這一下
  const T0 = pl.tfx || {};
  if (T0.evade && Math.random() * 100 < Math.min(40, T0.evade)) {         // 閃避流：有機率完全閃開（最多 40%），閃開後 0.25 秒不會再被打
    pl.iframe = .25; G.nums.push({ x:pl.x, y:pl.y - 28, txt:'MISS', col:'#c8e8ff', t:0, d:.7 }); G.ghosts.push({ x:pl.x + Math.sign(pl.x - sx || 1) * 5, y:pl.y, flip:pl.flip, life:.25, max:.25 }); sfx.dodge(); return false; }
  const C = G.hitCtx, T = pl.tfx || {}, res = (T['res_' + G.region] || 0) / 100, guard = (T.guard || 0) / 100;   // 地區抗性、飾品減傷
  const armor = !!(pl.swing && pl.swing.armor);                          // 大劍 / 暗月大劍揮劍中 = 霸體：受傷 ×0.6、不會被擊退
  v = Math.max(1, Math.round(v * (G.dmgMul || 1) * (1 - (pl.defRed || 0)) * (1 - res) * (1 - guard) * (armor ? .6 : 1)));   // 防禦
  pl.hp -= v; pl.hurt = .3; pl.iframe = .4; playerHurt(pl, v);       // playerHurt：反傷流的怒氣
  if (pl.ride || pl.rideT > 0) dismount(pl, true);                       // 騎著被打中：從星狼背上摔下來
  if (T.counter) pl.counterT = G.time + 2;                               // 反擊之誓：接下來 2 秒的下一擊必定暴擊
  const a = Math.atan2(pl.y - sy, pl.x - sx), kb = pl.acls === 'heavy' || armor ? 0 : 120; pl.kx = Math.cos(a) * kb; pl.ky = Math.sin(a) * kb;   // 重甲：不會被擊退
  G.nums.push({ x:pl.x, y:pl.y - 28, txt:String(v), col:'#ff5a5a', t:0, d:.8 });
  if (pl === G.me) { shake(3, .2); kick(Math.cos(a) * 5, Math.sin(a) * 5); sfx.hurt(); }                       // 震動、方向微推與音效只給自己（隊友受傷不震你的畫面）
  burst(pl.x, pl.y - 6, 8, '#d8434e', 60);
  if (C && C.fx) applyFx(pl, C.fx); if (extra) applyFx(pl, extra);
  if (T.thorns && C && C.src && !C.src.dead && C.src.hp > 0) {             // 反傷流：把一部分傷害還給打你的那隻（毒池、子彈也算是牠打的）
    let r = Math.max(1, Math.round(v * T.thorns / 100 * retalMul(pl)));   // 耐力：反擊更痛
    if (C.src.boss) r = Math.min(r, C.src.hp - 1);   // Boss 不會被反傷打死（最後一下要自己砍：牠正在出招的程式還在跑）
    if (r > 0) rawHit(pl, C.src, r, '#c88aff');
    if (r > 0) G.nums.push({ x:C.src.x + rr(-3, 3), y:C.src.y - (C.src.boss ? 26 : 16), txt:String(r), col:'#c88aff', t:0, d:.6 }); }
  if (pl.hp <= 0) downPlayer(pl);
  return true;
}
export function downPlayer(pl: Player) {                                 // 倒下（被打死、被毒 / 火燒死）
  pl.hp = 0; pl.dead = true; pl.deathT = 0; stopCharge(pl); pl.lunge = null; pl.ride = false; pl.rideT = 0;
  if (pl === G.me) { sfx.death(); showBanner('力竭倒下', pl.souls > 0 || pl.gold > 0 ? '八成的魂晶和金幣掉了，回去撿就能拿回來' : '', 2400); }
}


/* 月影之鈴：翻滾的時候，穿過的敵人各被砍一刀（每次翻滾每隻最多一次）。game/playerUpdate.ts 在翻滾移動中每幀呼叫 */
export function dodgeCut(pl: Player) {
  const v = pl.tfx && pl.tfx.dodgeCut; if (!v) return;
  const hit: Set<any> = pl.cutSet || (pl.cutSet = new Set());
  for (const e of targets(pl)) { if (hit.has(e) || e.hp <= 0 || Math.hypot(e.x - pl.x, e.y - pl.y) > 14 + (e.r || 6)) continue;
    hit.add(e); damageEnemy(pl, e, v / 100, pl.x, pl.y, { proc: true });
    G.fx.push({ k:'aline', x:e.x - 10, y:e.y - 10, a:Math.atan2(pl.dvy, pl.dvx), len:22, t:0, d:.18, col:'#e8dcff' }); }
}
