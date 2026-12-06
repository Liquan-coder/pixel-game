// 從 combat.ts 拆出來的（只搬位置，邏輯沒改）
import { type Player, type Enemy } from '../../types';
import { G } from '../../core/state';
import { rbs, regionBossDie } from '../../world/regionBoss';
import { canSee } from '../collision';
import { CRIT_BASE, retalMul, healMul } from '../../data/attrs';
import { rr, angDiff, TAU } from '../../core/util';
import { forcedCrit, buildHit } from '../builds';
import { sigCrit, sigPre, sigHit, sigKill } from '../signatures';
import { objHit } from '../../world/bossMech';
import { sfx } from '../../core/audio';
import { markMul, onHit, onKill } from '../weaponFx';
import { BEH } from '../../data/items';
import { hitSpark, shake, kick } from '../worldUpdate';
import { bossDie } from '../boss';
import { killEnemy } from '../enemies';

/* ================= PLAYER COMBAT ================= */
export function targets(pl: Player) { const t = []; for (const e of G.enemies) if (Math.abs(e.x - pl.x) < 300 && Math.abs(e.y - pl.y) < 300) t.push(e); if (G.B && !G.bossDead && G.B.state !== 'sleep' && !(G.B.z > 8)) t.push(G.B);
  for (const e of rbs) { if (e.dead || e.state === 'sleep' || e.state === 'intro') continue; if (!(e.z > 8) && !e.hidden) t.push(e);
    if (e.mech) for (const o of e.mech.objs) if (!o.dead) t.push(o);
    for (const o of e.objs || []) if (o.hittable && !o.dead) t.push(o); }   // Boss 丟出來、打得到的東西（彈反球，world/bossAI4.ts）                // Boss 機制的物件（裂口、水晶、卵……）也打得到
  return t; }
export function nearestTarget(pl: Player, maxD) { let best = null, bd = maxD; for (const e of targets(pl)) { const d = Math.hypot(e.x - pl.x, e.y - pl.y) - e.r; if (d < bd && canSee(pl.x, pl.y - 6, e.x, e.y - 6)) { bd = d; best = e; } } return best; }   // 隔著牆的不算（不會瞄準 / 撲向牆後的敵人）
export function autoFace(pl: Player, maxD) { const t = nearestTarget(pl, maxD); if (t) pl.face = Math.atan2(t.y - pl.y, t.x - pl.x); pl.aimLock = .3; updFlip(pl); }
export function updFlip(pl: Player) { const c = Math.cos(pl.face); if (c < -.1) pl.flip = true; else if (c > .1) pl.flip = false; }
export function spendSt(pl: Player, v) { pl.st = Math.max(0, pl.st - v); pl.stDelay = .55; }
/* 暴擊傷害：×1.8 + 幸運（data/attrs.ts 的 CRIT_BASE、perks）。隨機暴擊和保證暴擊（完美閃避、居合、背刺…）一樣 */
const sureMul = (pl: Player) => pl.critMul || CRIT_BASE;
function calcDmg(pl: Player, mult, cb = 0) {                                   // cb = 額外暴擊率（細劍連刺）
  let v = (pl.atkPow || pl.weapon.atk) * mult * rr(.9, 1.1);           // atkPow = 武器攻擊 × 能力值加成（recalc 算好的）
  const T = pl.tfx || {};
  if (T.skillPct && G.time < (pl.skillT || 0)) v *= 1 + T.skillPct / 100;   // 飾品「技能傷害」：武器技能打出來的（combat/skills.ts 的 skillT）
  if (T.lowHp && pl.hp < pl.maxHp * .35) v *= 1 + T.lowHp / 100;            // 飾品：低血量時加攻
  if (T.dodgeAtk && G.time < (pl.dodgeAtkT || 0)) { v *= 1 + T.dodgeAtk / 100; pl.dodgeAtkT = 0; }   // 飾品：翻滾後的下一擊
  const ctr = T.counter && G.time < (pl.counterT || 0); if (ctr) { v *= 1 + T.counter / 100 * retalMul(pl); pl.counterT = 0; }   // 反擊之誓：被打中後的下一擊
  const sure = ctr || forcedCrit(pl), crit = sure || Math.random() * 100 < pl.crit + cb + sigCrit(pl);   // sigCrit：蠍尾短刀的連鎖
  if (crit) v *= sureMul(pl);   // forcedCrit：完美閃避後的下一擊（game/builds.ts）
  return { v: Math.max(1, Math.round(v)), crit };
}
let lastStopT = -9;
export function damageEnemy(pl: Player, e: Enemy, mult: number, sx: number, sy: number, opts: { heavy?: boolean; stun?: number; crit?: boolean; heal?: number; proc?: boolean; cb?: number; kb?: number } = {}) {
  if (e.hp <= 0) return;
  if (!canSee(sx, sy - 6, e.x, e.y - 6)) return;                         // 隔著牆（懸崖、石牆、房子）打不到
  if (e.onHit) { e.onHit(pl, sx, sy); return; }                         // 打得到的 Boss 招式（彈反球：打回去，world/bossAI4.ts）
  if (e.guard && e.onGuard) { e.onGuard(pl, sx, sy); return; }           // Boss 架招中：格擋 → 反擊（world/bossAI4.ts）
  if (e.obj) { objHit(e); return; }                                      // Boss 機制的物件：每下 -1（world/bossMech.ts）
  if (e.immune) { G.fx.push({ k:'warp', x:e.x, y:e.y - 14, h: 14, r0:16, r1:26, th:2, t:0, d:.2, col:'#ffffff' }); sfx.hit(); return; }   // 護盾：打不進去
  let { v, crit } = calcDmg(pl, mult, opts.cb || 0);
  v = Math.max(1, Math.round(v * (e.mStun > 0 ? 1.5 : 1)));   // Boss 露出破綻時 ×1.5（沒有等級差：越級難是因為怪的血、傷害和招式，不是你打不痛）
  if (opts.crit && !crit) { crit = true; v = Math.round(v * sureMul(pl)); }      // 居合：一定暴擊
  { const sg = sigPre(pl, e, !!opts.proc); if (sg.crit && !crit) { crit = true; v = Math.round(v * sureMul(pl)); } if (sg.mul !== 1) v = Math.round(v * sg.mul); }   // 獨特武器：背刺、蛛網易傷（game/signatures.ts）
  { const mm = markMul(pl, e); if (mm !== 1) v = Math.round(v * mm); }    // 標記刻印：被標記的那隻受到的傷害變高
  if (opts.heal) { if (G.time - (pl.healT0 || -9) > .6) { pl.healT0 = G.time; pl.healN = 0; }   // 鐮刀收割：打中一隻回一點血，一次技能最多算 3 隻
    if (pl.healN < 3) { pl.healN++; pl.hp = Math.min(pl.maxHp, pl.hp + Math.round(pl.maxHp * opts.heal * (e.boss ? .5 : 1) * healMul(pl))); } }
  v = buildHit(pl, e, v, crit, !!opts.proc);                           // 流派：怒氣、吸血、暴擊減冷卻（game/builds.ts）
  e.hp -= v; e.flash = .12; e.hitT = .32; e.hitDir = Math.sign(e.x - sx) || 1;
  G.nums.push({ x:e.x + rr(-3, 3), y:e.y - (e.boss ? 26 : 16), txt:String(v), col: crit ? '#ffd84a' : '#ffffff', t:0, d:.7, big:crit });
  const a = Math.atan2(e.y - sy, e.x - sx);
  if (!e.boss && !e.elite && !BEH[e.beh].heavy) { const k = 110 * (opts.kb ?? 1); e.kx = Math.cos(a) * k; e.ky = Math.sin(a) * k; }   // kb = 擊退倍率（雙頭刀風車：只推一點點，不然一下就把怪推出圈外）
  if (opts.stun && !e.boss) e.stun = e.elite ? opts.stun * .4 : opts.stun;
  if (!e.boss && (e.state === 'idle' || e.state === 'return')) e.state = 'chase';
  if (pl.ls > 0) pl.hp = Math.min(pl.maxHp, pl.hp + Math.min(v * pl.ls, pl.maxHp * .01) * (e.boss ? .5 : 1) * healMul(pl));   // 吸血：每一下最多回 1% 生命，打 Boss 減半
  hitSpark(e.x, e.y - 7, crit, a);
  const canStop = G.time - lastStopT > .14;                               // 停幀加冷卻：連續打中多隻怪時不會卡成幻燈片
  if (opts.heavy) { if (canStop) { G.hitStop = Math.max(G.hitStop, .048); lastStopT = G.time; } shake(3.2, .11); kick(Math.cos(a) * 4.2, Math.sin(a) * 4.2); }
  else if (crit) { if (canStop) { G.hitStop = Math.max(G.hitStop, .032); lastStopT = G.time; } shake(2.2, .09); kick(Math.cos(a) * 3.0, Math.sin(a) * 3.0); }
  else if (!opts.proc) { shake(1.1, .055); kick(Math.cos(a) * 1.8, Math.sin(a) * 1.8); }
  crit ? sfx.crit() : sfx.hit();
  if (!opts.proc) onHit(pl, e, v, crit);                                // 刻印效果（出血、燃燒、寒霜、雷鳴…）
  if (!opts.proc) sigHit(pl, e, crit);                                         // 獨特武器的招牌（game/signatures.ts）
  finish(pl, e);
}
function finish(pl: Player, e: Enemy) {                                  // 血量歸零 → 依種類走對應的死亡流程（只會走一次）
  if (e.hp > 0 || e.dying) return; e.dying = true; e.soulMul = onKill(pl, e); sigKill(pl, e);
  if (e.rb) regionBossDie(e, pl); else if (e.boss) bossDie(pl); else killEnemy(e, pl);
}
/** 效果造成的傷害：不暴擊、不擊退、不再觸發效果 */
export function rawHit(pl: Player, e: Enemy, v: number, col: string) {
  if (e.hp <= 0 || e.dead || e.obj || e.immune) return;
  e.hp -= v; e.flash = .08; if (!e.boss && (e.state === 'idle' || e.state === 'return')) e.state = 'chase';
  if (col === '#ffe85a') G.nums.push({ x:e.x + rr(-3, 3), y:e.y - (e.boss ? 26 : 16), txt:String(v), col, t:0, d:.6 });
  finish(pl, e);
}
export function meleeHit(pl: Player, range, arcDeg, mult, opts?, fa = pl.face) {   // 回傳打中幾個（戰斧要知道有沒有砍到東西）；fa = 往哪個方向砍（雙頭刀的後半截往背後）
  const half = arcDeg / 2 * Math.PI / 180; let n = 0;
  for (const e of targets(pl)) {
    const d = Math.hypot(e.x - pl.x, e.y - pl.y) - e.r;
    if (d > range) continue;
    if (arcDeg < 360 && d > 4 && angDiff(Math.atan2(e.y - pl.y, e.x - pl.x), fa) > half) continue;
    damageEnemy(pl, e, mult, pl.x, pl.y, opts); n++;
  }
  return n;
}
const TIP = .3, TIP_K = 1.5;                                             // 長槍普攻：敵人在最遠那 30% 的地方（槍尖）→ 傷害 ×1.5
export function lineHit(pl: Player, x, y, a, len, w, mult, opts?, tip = false) {         // 直線範圍：長槍突刺用（穿過整排）
  const c = Math.cos(a), s = Math.sin(a);
  for (const e of targets(pl)) { const dx = e.x - x, dy = e.y - y, al = dx * c + dy * s;
    if (al < -e.r || al > len + e.r || Math.abs(dy * c - dx * s) > w + e.r) continue;
    if (tip && al >= len * (1 - TIP)) { damageEnemy(pl, e, mult * TIP_K, x, y, { ...opts, heavy:true }); tipFx(e); }
    else damageEnemy(pl, e, mult, x, y, opts); }
}
function tipFx(e: Enemy) {                                               // 槍尖命中：白色小光圈 + 星屑
  G.fx.push({ k:'warp', x:e.x, y:e.y - 8, h: 8, r0:3, r1:16, th:2, t:0, d:.18, col:'#ffffff' });
  for (let i = 0; i < 6; i++) { const a = rr(0, TAU), v = rr(50, 110); G.parts.push({ x:e.x, y:e.y - 8, vx:Math.cos(a) * v, vy:Math.sin(a) * v, life:.25, max:.25, col:'#e0fcff', star:rr(1.2, 2.2), drag:6 }); }
}
export function aoeHit(pl: Player, cx, cy, rad, mult, opts?) {
  for (const e of targets(pl)) if (Math.hypot(e.x - cx, e.y - cy) - e.r <= rad) damageEnemy(pl, e, mult, cx, cy, opts);
}
export const busy = (pl: Player) => pl.dodge > 0 || pl.rollRec > 0 || pl.drink > 0 || pl.skillLock > 0 || pl.dash || pl.dead;
