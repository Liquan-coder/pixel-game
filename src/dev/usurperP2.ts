/* 蝕星篡奪者：變身、二階段、倒下（一階段和放到場上在 usurper.ts，共用的圖和工具在 usurperKit.ts）
   時間點抄 GIF 的關鍵格（變身-折杖撕袍、2-*）。圖裡沒有位移，往哪衝、衝多遠都照實際方向走
   二階段六招（站得遠遠的 → 變成貼臉狂攻）：
   · 晶翼突進：衝過來抓一下，再往前捅一槍      · 斷杖飛擲：丟出去插地，衝過去拔起來，水晶炸開
   · 六翼連劈：前面的扇形劈兩次，第二次最重    · 連爪三段：左爪抓 → 槍劈 → 停一下騙滾 → 往前捅
   · 迴身翼掃：縮成一團 → 六翼貼地轉一整圈     · 星雨突襲：飛起來，十顆星晶追著你落（一直跑就打不到）
   血剩 25% 以下（二階段殘血）時，收招前可能會接一次連段；每輪最多接一次，接完一定有破綻（e.mStun，受傷 ×1.5） */
import { G } from '../core/state';
import { TAU, clamp, pick, rr } from '../core/util';
import { HK, ctx, snapF } from '../core/canvas';
import { ANIM, DT, TIP, WING } from '../art/usurperArt';
import { keepIn, rbWind, regionBossDie } from '../world/regionBoss';
import { hitSpark, quakeFx, shake } from '../game/worldUpdate';
import { moveEnt } from '../game/collision';
import { drawShadow } from '../render/player';
import { artDot, artPath } from '../render/fx';
import { ground } from '../render/groundAt';
import { sfx } from '../core/audio';
import { COL, GOLD, ID, LOCK, SC, WARN, beside, bits, body, dirOf, ease, frameNo, front, gather, gem, hit, hoverOf, inFan, inLane, look, lp, near, play, rest, slide, spear, star, tipOf, track } from './usurperKit';

const q_ = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1), CELL_W = HK * SC;      // CELL_W = 圖的一格是世界的幾像素
export const MOVES2 = ['dash', 'throw', 'cleave', 'claw', 'spin', 'storm'] as const;
type Move = typeof MOVES2[number];
const CYAN = ['#60c8e2', '#bef6fc', '#ffffff'], DUST = ['#b8b09a', '#8a846e', '#dcd6c0'];

/* ---------- 時間點、距離 ---------- */
const T_MORPH = { snap: 1.15, pull: 1.55, boom: 2.34, call: 3.5, grab: 3.9, grow: 4.14, end: 5.1 }, BOOM_R = 64;
const T_DIE = { wing: .95, gap: .22, spear: 2.28, core: 2.42, fly: 3.45, end: 4.02 };
const T_DASH = { go: .72, slash: 1, wind: 1.24, stab: 1.8, open: 1.98, end: 2.9 }, SLASH_R = 48, STAB_L = 82, STAB_W = 18, STAB_TILT = .14;   // STAB_TILT：捅刺上下最多偏多少（圖裡的槍是平的，偏太多槍尖會離開紅色）
const T_THROW = { go: .88, land: 1.02, wind: 1.4, dash: 1.8, grab: 1.98, boom: 2.34, open: 2.46, end: 3.3 }, LAND_R = 27, PULL_R = 66;          // PULL_R：從正中間用走的剛好走不出去
const STUCK = { a: .818, hand: 32, deep: 12.5 };                          // 插在地上的斷杖：往前斜幾弧度、離他的腳多遠、杖尖埋多深（export.py 印出來的）
const T_CLEAVE = { one: .9, hold0: .96, hold1: 1.14, two: 1.22, open: 1.5, end: 2.3 }, R1 = 58, H1 = .75, R2 = 72, H2 = 1;
const T_CLAW = { one: .6, hold0: .62, hold1: .98, two: 1.1, three: 2.0, open: 2.18, end: 3.18 }, CLAW_R1 = 54, CLAW_H1 = 1.05, CLAW_R2 = 64, CLAW_H2 = .9;
const T_SPIN = { hit: .9, open: 1.38, end: 2.76 }, SPIN_R = 76;
const T_STORM = { fire: 1.2, gap: .055, n: 10, land: 2.2, end: 2.9 }, STAR_T = .74;
const LOW = 6, HOVER_Z = 9;                                               // 刀光、槍氣離地多高（對齊預警紅線）；HOVER_Z = 振翼貼地滑行最多浮高幾像素
const WALK2 = 1.75, SPD2 = WALK2 * 2 * CELL_W / DT;                       // 走路：地面速度跟動畫配好，腳不會滑
/** 動畫播多快：走路要快一點；連劈與連爪前兩下之間、射星晶的時候微放慢，才看得清楚、翻滾冷卻也剛好接上 */
export function rate2(e) {
  const t = e.at; if (e.an === 'walk2') return WALK2;
  if (e.an === 'cleave' && t >= T_CLEAVE.hold0 && t < T_CLEAVE.hold1) return .42;
  if (e.an === 'claw' && t >= T_CLAW.hold0 && t < T_CLAW.hold1) return .82;
  if (e.an === 'storm' && t >= T_STORM.fire && t < 1.86) return .6;
  return 1;
}

/* ---------- 變身、倒下：regionBoss 叫過來的 ---------- */
function wipe(e) { e.pend = []; e.shots = []; e.tele = null; e.mStun = 0; e.spear = null; e.spikes = []; e.stars = []; e.trail = []; e.cuts = []; e.glide = 0; e.hover = 0; e.glideTrail = 0; e.chained = false; }
export function morph(e) {                                                 // 血剩一半：正在出的招直接停掉
  wipe(e); e.phase = 2; e.last = ''; e.immune = true; e.z = 0; e.state = 'morph'; e.kind = ID + '2'; play(e, 'morph'); sfx.charge(1);
}
/** 血歸零：先把「倒下」演完，再照平常的流程掉東西。回傳 true = 還沒演完，先不要算打倒 */
export function onDie(e, by) {
  if (e.gone) return false;
  if (e.phase === 1) { e.dying = false; e.hp = Math.round(e.maxHp * .45); morph(e); return true; }      // 一階段不會被一刀打死
  wipe(e); e.hp = 0; e.by = by; e.immune = true; e.state = 'die'; play(e, 'die'); G.hitStop = Math.max(G.hitStop, .3); shake(6, .4); sfx.crit();
  G.fx.push({ k: 'flash', col: '#ffffff', a: .45, t: 0, d: .35 }); return true;
}

/* ---------- 選招與殘血接招 ---------- */
function choose(e, d: number, dx: number, only: string): Move {
  if (MOVES2.includes(only as Move)) return only as Move;
  const behind = dx * dirOf(e) < 10 && d < 72;
  const w: Record<Move, number> = {
    dash: d < 40 ? 1.2 : 4,
    throw: d < 40 ? .6 : 2.5,
    cleave: d < 56 ? 3.5 : d < 78 ? 1.2 : 0,
    claw: d < 64 ? 4.5 : d < 86 ? 1.2 : 0,
    spin: behind ? 6.5 : d < 48 ? 4.2 : d < 72 ? 1.5 : 0,
    storm: 1.5,
  };
  if (e.last) w[e.last as Move] *= .25;
  let total = 0; for (const k of MOVES2) total += w[k];
  let r = Math.random() * total; for (const k of MOVES2) if ((r -= w[k]) < 0) return k; return 'dash';
}
function start(e, m: Move) {
  e.last = m; e.want = undefined; e.cd = new Set(); e.trail = []; play(e, m);
  const st = m === 'claw' ? 'claw1Wind' : m + 'Wind';
  const wt = { dash: T_DASH.go, throw: T_THROW.land, cleave: T_CLEAVE.one, claw: T_CLAW.one, spin: T_SPIN.hit, storm: T_STORM.fire }[m];
  rbWind(e, st, wt); sfx.skill();
}
/** 二階段血少（<= 25% 總血量）時在收招前接一次連段；每輪最多接一次，接完一定給破綻 */
function tryChain(e, dx: number, dy: number, d: number, only: string, from: Move): boolean {
  if (only || e.chained || e.hp > e.maxHp * .25) return false;
  const behind = d < 68 && (dx * dirOf(e) < 10 || d < 36);
  let next: Move | '' = '', chance = 0;
  if (behind && from !== 'spin') { next = 'spin'; chance = .75; }
  else if (from === 'throw') { next = d > 54 ? 'dash' : 'spin'; chance = .65; }
  else if (from === 'storm' && d < 64) { next = d < 42 ? 'spin' : 'claw'; chance = .65; }
  else if (from === 'cleave' && d < 80) { next = Math.random() < .65 ? 'claw' : 'dash'; chance = .55; }
  else if (from === 'dash' && d < 72) { next = 'cleave'; chance = .55; }
  else if (from === 'claw' && d < 74) { next = 'spin'; chance = .55; }
  if (!next || Math.random() > chance) return false;
  e.chained = true; e.mStun = 0; look(e, dx); start(e, next); e.aim = front(e, Math.atan2(dy, dx));
  G.fx.push({ k: 'warp', x: e.x, y: e.y, r0: 8, r1: 44, th: 3, t: 0, d: .28, col: '#ffffff' });
  bits(e.x, e.y - 24, 14, 95, 30, [...COL, '#ffffff']); sfx.charge(2);
  return true;
}
/** 衝刺：t0 → t 之間該走多少（v = 整段要走的向量），沿路留殘影、撞到人算一下（k = 0：只是跑過去，不會撞痛人） */
function rush(e, t0: number, t: number, a: number, b: number, vx: number, vy: number, k: number) {
  const p = q_(t, a, b) - q_(t0, a, b); if (p <= 0) return;
  e.trail.push({ x: e.x, y: e.y, z: hoverOf(e), k: ANIM[e.an][frameNo(e)], t: G.time, flip: e.flip }); if (Math.random() < .8) bits(e.x, e.y, 2, 40, 25, DUST);
  moveEnt(e, vx * p, vy * p); keepIn(e, e.def, e.r);
  if (k) for (const pl of G.players) if (!e.cd.has(pl) && near(pl, e.x, e.y, 15) && hit(pl, k, e.x - vx * .1, e.y - vy * .1)) e.cd.add(pl);
}
function cut(e, a: number, r: number, half: number, w: number, dur = .34, sw = .09) { e.cuts.push({ x: e.x, y: e.y, a, r, half, w, t: 0, d: dur, sw, s: -dirOf(e) }); }   // 刀光（畫在 items2）

/* ---------- AI：二階段一整輪。t0 → t = 動畫這一格走過的時間 ---------- */
export function ai2(e, dt: number, d: number, dx: number, dy: number, t0: number, only: string) {
  const t = e.at, pass = (k: number) => t0 < k && t >= k, to = Math.atan2(dy, dx), D = e.def;
  const left = (end: number) => { e.t = end - t; };                        // 預警的進度照動畫走（動畫放慢時也對得上）
  switch (e.state) {
    case 'idle': {
      e.t -= dt; look(e, dx);
      if (e.acc > e.maxHp * .12 && e.hitCd <= 0) { e.acc = 0; e.hitCd = 6; e.state = 'hurt'; play(e, 'hit2', .36); break; }
      const w = e.an === 'walk2';                                        // 走到你的左邊或右邊（不是正上方、正下方），招式才打得到
      if (d > (w ? 40 : 48) || !beside(dx, dy, w ? .3 : .75)) { const gx = dx + (dx < 0 ? 36 : -36), q = Math.hypot(gx, dy); if (!w) play(e, 'walk2'); if (q > 1) moveEnt(e, gx / q * SPD2 * dt, dy / q * SPD2 * dt); } else if (w || e.an !== 'stand2') play(e, 'stand2');
      if (e.t <= 0) { const m: Move = e.want ??= choose(e, d, dx, only); if (m === 'storm' || m === 'spin' || beside(dx, dy) || e.t < -1.4) { start(e, m); e.aim = front(e, to); } }   // 還沒走到旁邊 → 等一下再出手（最多等 1.4 秒；星雨與迴身翼掃不用走旁邊）
      break; }
    case 'hurt': if (t >= 1.2) rest(e, .15); break;

    /* ---- 變身：折斷法杖 → 抓臉、抓胸口 → 炸出六翼 → 把斷杖吸回手裡 → 長出水晶槍頭 ---- */
    case 'morph': {
      const s = dirOf(e), [cx, cy] = t < 1.44 ? [e.x, e.y - 22] : tipOf(e);
      if (pass(.6)) sfx.charge(1);
      if (pass(T_MORPH.snap)) { bits(e.x, e.y - 20, 16, 80, 50, [GOLD, '#8e6844', COL[2]]); shake(4, .15); sfx.crit(); G.hitStop = Math.max(G.hitStop, .08); }
      if (pass(T_MORPH.pull)) { e.tele = [{ k: 'circle', x: e.x, y: e.y, r: BOOM_R }]; e.wt = T_MORPH.boom - T_MORPH.pull; sfx.charge(2); }
      if (t > T_MORPH.pull && t < T_MORPH.boom) { left(T_MORPH.boom); for (let i = 0; i < 2; i++) gather(cx, cy, rr(26, 44)); if (Math.random() < .4) G.parts.push({ x: cx, y: cy, vx: rr(-60, 60), vy: rr(-60, 20), life: .2, max: .2, col: pick(CYAN), star: 1, drag: 0 }); shake(1 + 2 * q_(t, T_MORPH.pull, T_MORPH.boom), .06); }
      if (pass(T_MORPH.boom)) { e.tele = null; G.hitStop = Math.max(G.hitStop, .14); shake(9, .6); sfx.boom(); sfx.howl();
        G.fx.push({ k: 'flash', col: '#fff0ff', a: .75, t: 0, d: .45 }); for (const dl of [0, .08, .18]) G.fx.push({ k: 'warp', x: e.x, y: e.y, r0: 10, r1: BOOM_R + dl * 220, th: 5, delay: dl, t: 0, d: .5 + dl, col: dl ? COL[1] : COL[2] });
        bits(e.x, e.y - 24, 46, 190, 70, [...COL, GOLD]); bits(e.x, e.y - 16, 22, 130, 90, ['#38224c', '#523a68', '#281636']);
        for (const pl of G.players) if (near(pl, e.x, e.y, BOOM_R)) hit(pl, .8, e.x, e.y); }
      if (t > 3.26 && t < T_MORPH.grab) { const u = q_(t, T_MORPH.call, 3.87), x = e.x + s * (-28 + 46 * u), y = e.y - 4 - Math.sin(u * Math.PI) * 34 - 22 * u; gather(x, y, 10); }
      if (pass(T_MORPH.call)) sfx.blink();
      if (pass(T_MORPH.grab)) { bits(e.x + s * 18, e.y - 27, 12, 60, 20); shake(2, .1); sfx.hit(); }
      if (t > 3.78 && t < T_MORPH.grow) { const x0 = e.x + s * rr(24, 50), y0 = e.y - rr(1, 5), x1 = e.x + s * 26, y1 = e.y - 38; G.parts.push({ x: x0, y: y0, vx: (x1 - x0) * 3.2, vy: (y1 - y0) * 3.2, life: .3, max: .3, col: pick([...COL, GOLD]), s: 1, drag: 0 }); }   // 地上的杖頭碎成光，飛進槍頭
      if (pass(T_MORPH.grow)) { bits(e.x + s * 26, e.y - 40, 16, 70, 20); shake(3, .15); sfx.iceBreak(); }
      if (t >= T_MORPH.end) { e.immune = false; e.acc = 0; rest(e, .35); }
      break; }

    /* ---- 倒下：翅膀一片一片碎掉，槍頭也碎 → 星核飛出來，飛進你身上 ---- */
    case 'die': {
      for (let m = 0; m < 6; m++) if (pass(T_DIE.wing + m * T_DIE.gap)) { const [x0, y0, x1, y1] = WING[m], s = dirOf(e) * CELL_W; for (const u of [.3, .6, .9]) bits(e.x + (x0 + (x1 - x0) * u) * s, e.y + 2 + (y0 + (y1 - y0) * u) * CELL_W, 7, 60, 20); shake(2.5, .1); sfx.iceBreak(); }
      if (pass(T_DIE.spear)) { bits(e.x + dirOf(e) * 32, e.y - 6, 12, 60, 30); sfx.hit(); }
      if (pass(T_DIE.core)) { const [x, y] = tipOf(e); e.core0 = [x - e.x, y - e.y]; G.fx.push({ k: 'warp', x, y, r0: 3, r1: 34, th: 3, t: 0, d: .4, col: CYAN[1] }); bits(x, y, 18, 90, 20, CYAN); sfx.discover(); }
      if (t > 2.9 && Math.random() < .7) G.parts.push({ x: e.x + rr(-16, 16), y: e.y - rr(2, 30), vx: rr(2, 10), vy: -rr(20, 45), life: .6, max: .6, col: pick([...COL, GOLD]), s: 1, drag: 1 });
      if (t >= T_DIE.end) { const b = e.by || G.me; G.fx.push({ k: 'warp', x: b.x, y: b.y - 12, r0: 18, r1: 3, th: 3, t: 0, d: .3, col: CYAN[1] }); bits(b.x, b.y - 12, 14, 60, 30, CYAN); sfx.soulTake(); e.gone = true; regionBossDie(e, b); }
      break; }

    /* ---- 晶翼突進：瞄準 → 衝過來抓 → 手肘往後拉、再瞄一次 → 整隻手打直往前捅 ---- */
    case 'dashWind': {
      left(T_DASH.go); if (t < T_DASH.go - LOCK) { look(e, dx); const gx = dirOf(e) * Math.max(24, dx * dirOf(e) - 16); e.aim = front(e, Math.atan2(dy, gx)); e.len = clamp(Math.hypot(gx, dy), 34, 124); e.aim0 = e.aim; }   // 停在你旁邊、跟你一樣高 → 接下來的捅刺就是平的
      e.tele = [{ k: 'lane', a: e.aim, L: e.len + 30, W: 26, hot: T_DASH.go - t < WARN }];
      if (pass(T_DASH.go)) { e.state = 'dash'; e.wt = T_DASH.slash - T_DASH.go; sfx.dodge(); shake(2, .1); }
      break; }
    case 'dash': {
      rush(e, t0, t, T_DASH.go, T_DASH.slash, Math.cos(e.aim0) * e.len, Math.sin(e.aim0) * e.len, .8);
      if (t < T_DASH.slash) { if (T_DASH.slash - t > LOCK) slide(e, Math.max(0, 22 - dx * dirOf(e)) * -dirOf(e), dy, 120, dt); left(T_DASH.slash);      // 你貼著他繞 → 往後讓一點，把你留在面前
        track(e, dx, dy, T_DASH.slash - t, 9, dt); e.tele = [{ k: 'sector', r: SLASH_R, a: e.aim, half: 1.1, hot: true }]; }      // 爪子抓得到哪：跟著他一起衝過來
      if (pass(T_DASH.slash)) { e.tele = null; cut(e, e.aim, SLASH_R, 1.15, 17); cut(e, e.aim, SLASH_R - 18, .95, 9); sfx.swing(); shake(3, .12);
        for (const pl of G.players) if (inFan(pl, e.x, e.y, e.aim, SLASH_R, 1.1)) hit(pl, .9, e.x, e.y); }
      if (pass(T_DASH.wind)) { e.aim = front(e, e.aim, STAB_TILT); rbWind(e, 'stabWind', T_DASH.stab - T_DASH.wind); sfx.charge(1); }
      break; }
    case 'stabWind': {
      const still = T_DASH.stab - t; left(T_DASH.stab); track(e, dx, dy, still, 4.5, dt, STAB_TILT, .44); if (still > LOCK) slide(e, dx - dirOf(e) * 32, dy, 170, dt);      // 邊蓄力邊滑步，跟你保持一樣高 → 槍才會平平地戳在紅色上
      { const [x, y] = tipOf(e); if (Math.random() < .8) gather(x, y, 12); }
      e.tele = [{ k: 'lane', a: e.aim, L: STAB_L, W: STAB_W, hot: still < WARN }];
      if (pass(T_DASH.stab)) { e.tele = null; e.state = 'stab'; const c = Math.cos(e.aim), s = Math.sin(e.aim); for (const pl of G.players) if (inLane(pl, e.x, e.y, e.aim, STAB_L, STAB_W)) hit(pl, 1.2, pl.x - c * 10, pl.y - s * 10);
        moveEnt(e, c * 5, s * 5); sfx.crit(); shake(5, .18); bits(e.x + c * (STAB_L - 8), e.y + s * (STAB_L - 8) - LOW, 14, 70, 20); G.kickX = -c * 3; G.kickY = -s * 3; }
      break; }
    case 'stab': if (pass(T_DASH.open) && tryChain(e, dx, dy, d, only, 'dash')) break; e.mStun = t > T_DASH.open && t < T_DASH.end - .1 ? .1 : 0; if (t >= T_DASH.end) rest(e, rr(.3, .6)); break;

    /* ---- 斷杖飛擲：舉過頭 → 丟出去插在你腳邊 → 衝過去拔起來，水晶炸開 ---- */
    case 'throwWind': {
      left(T_THROW.land); if (t < T_THROW.go) { if (t < T_THROW.go - .1) look(e, dx); const a = front(e, to, 1.25), p = { x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d }; keepIn(p, D, 30); e.spot = [p.x, p.y]; }
      const [x, y] = e.spot; e.tele = [{ k: 'circle', x, y, r: LAND_R, hot: T_THROW.land - t < WARN }]; if (t < T_THROW.go) { const [a, b] = tipOf(e); if (Math.random() < .8) gather(a, b, 12); }
      if (pass(T_THROW.go)) { e.spear = { x, y, x0: e.x + dirOf(e) * 24, y0: e.y - 34, s: dirOf(e) }; sfx.swing(); sfx.fire(); }
      if (pass(T_THROW.land)) { e.tele = null; e.state = 'throw'; quakeFx(x, y, 34); bits(x, y - 2, 18, 90, 60); shake(5, .2); sfx.boom(); G.fx.push({ k: 'warp', x, y, r0: 4, r1: LAND_R + 6, th: 3, t: 0, d: .35, col: COL[2] });
        for (const pl of G.players) if (near(pl, x, y, LAND_R)) hit(pl, 1, x, y); }
      break; }
    case 'throw': if (pass(T_THROW.wind)) { rbWind(e, 'ripWind', T_THROW.boom - T_THROW.wind); const S = e.spear; S.s = S.x < e.x ? -1 : 1; e.flip = S.s < 0; e.go = [S.x - S.s * STUCK.hand - e.x, S.y - .5 - e.y]; e.cd.clear(); sfx.charge(2); } break;
    case 'ripWind': {
      const S = e.spear, [vx, vy] = e.go; left(T_THROW.boom); e.tele = [{ k: 'circle', x: S.x, y: S.y, r: PULL_R, hot: T_THROW.boom - t < WARN }];
      if (pass(T_THROW.dash)) sfx.dodge();
      rush(e, t0, t, T_THROW.dash, T_THROW.grab, vx, vy, 0); if (t > T_THROW.grab && Math.random() < .8) gather(S.x, S.y - 6, 20);
      if (pass(T_THROW.boom)) { e.tele = null; e.spear = null; e.state = 'rip'; G.hitStop = Math.max(G.hitStop, .05); shake(7, .3); sfx.boom(); sfx.iceBreak(); quakeFx(S.x, S.y, PULL_R);
        for (const dl of [0, .07]) G.fx.push({ k: 'warp', x: S.x, y: S.y, r0: 6, r1: PULL_R + 4, th: 4, delay: dl, t: 0, d: .4, col: dl ? COL[1] : COL[2] }); bits(S.x, S.y - 8, 30, 130, 80);
        for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + rr(-.2, .2), v = rr(50, 105); e.chips.push({ x: S.x, y: S.y, z: 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rr(40, 100), a: rr(0, TAU), w: rr(-14, 14), t: 0 }); }
        for (const pl of G.players) if (near(pl, S.x, S.y, PULL_R)) hit(pl, 1.2, S.x, S.y); }
      break; }
    case 'rip': if (pass(T_THROW.open) && tryChain(e, dx, dy, d, only, 'throw')) break; e.mStun = t > T_THROW.open && t < T_THROW.end - .1 ? .1 : 0; if (t >= T_THROW.end) rest(e, rr(.3, .6)); break;

    /* ---- 六翼連劈：翅膀全部豎起 → 三片劈下來 → 停一下 → 全部再砸一次，地上長出水晶 ---- */
    case 'cleaveWind': {
      const still = T_CLEAVE.one - t; left(T_CLEAVE.one); track(e, dx, dy, still, 8, dt); if (still > LOCK && d > 40) slide(e, dx, dy, 70, dt); e.tele = [{ k: 'sector', r: R1, a: e.aim, half: H1, hot: still < WARN }]; if (Math.random() < .5) gather(e.x, e.y - 40, 26);
      if (pass(T_CLEAVE.one)) { chop(e, R1, H1, 1, 4); rbWind(e, 'cleave2Wind', T_CLEAVE.two - T_CLEAVE.one); }
      break; }
    case 'cleave2Wind': {
      const still = T_CLEAVE.two - t + Math.max(0, T_CLEAVE.hold1 - t) * 1.38; left(T_CLEAVE.two); track(e, dx, dy, still, 4, dt); if (still > LOCK && d > 44) slide(e, dx, dy, 70, dt); e.tele = [{ k: 'sector', r: R2, a: e.aim, half: H2, hot: still < WARN }];      // 1.38：停住時動畫放慢，換算成真的還剩幾秒
      if (pass(T_CLEAVE.two)) { e.tele = null; e.state = 'cleave'; chop(e, R2, H2, 1.5, 7); G.hitStop = Math.max(G.hitStop, .06);
        for (let i = 0; i < 11; i++) { const r = [30, 46, 62][i % 3] + rr(-4, 4), a = e.aim + (i / 10 - .5) * 2 * (H2 - .15); e.spikes.push({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, t: -(r - 30) * .003, a: -Math.PI / 2 + Math.cos(a) * .35 + rr(-.15, .15), s: i % 3 ? 3 : 4 }); } }
      break; }
    case 'cleave': if (pass(T_CLEAVE.open) && tryChain(e, dx, dy, d, only, 'cleave')) break; e.mStun = t > T_CLEAVE.open && t < T_CLEAVE.end - .1 ? .1 : 0; if (t >= T_CLEAVE.end) rest(e, rr(.3, .6)); break;

    /* ---- 連爪三段：左爪抓下 → 槍頭重劈 → 停 0.9 秒騙太早滾 → 往前猛捅 ---- */
    case 'claw1Wind': {
      const still = T_CLAW.one - t; left(T_CLAW.one); track(e, dx, dy, still, 8, dt); if (still > LOCK && d > 34) slide(e, dx, dy, 90, dt);
      e.tele = [{ k: 'sector', r: CLAW_R1, a: e.aim, half: CLAW_H1, hot: still < WARN }];
      if (pass(T_CLAW.one)) { const c = Math.cos(e.aim), s = Math.sin(e.aim); moveEnt(e, c * 8, s * 8); keepIn(e, D, e.r);
        cut(e, e.aim, CLAW_R1, CLAW_H1 + .05, 16); cut(e, e.aim, CLAW_R1 - 16, CLAW_H1 - .1, 9); sfx.swing(); shake(3, .12);
        bits(e.x + c * 30, e.y + s * 30 - 2, 10, 75, 40);
        for (const pl of G.players) if (inFan(pl, e.x, e.y, e.aim, CLAW_R1, CLAW_H1)) hit(pl, .85, e.x, e.y);
        rbWind(e, 'claw2Wind', T_CLAW.two - T_CLAW.one); }
      break; }
    case 'claw2Wind': {
      const still = T_CLAW.two - t + Math.max(0, T_CLAW.hold1 - t) * (1 / .82 - 1); left(T_CLAW.two); track(e, dx, dy, still, 7, dt); if (still > LOCK && d > 38) slide(e, dx, dy, 100, dt);
      e.tele = [{ k: 'sector', r: CLAW_R2, a: e.aim, half: CLAW_H2, hot: still < WARN }];
      if (pass(T_CLAW.two)) { chop(e, CLAW_R2, CLAW_H2, 1.05, 10); e.aim = front(e, e.aim, STAB_TILT); rbWind(e, 'claw3Wind', T_CLAW.three - T_CLAW.two); sfx.charge(1); }
      break; }
    case 'claw3Wind': {
      const still = T_CLAW.three - t; left(T_CLAW.three); track(e, dx, dy, still, 5, dt, STAB_TILT, .44); if (t > 1.38 && still > LOCK) slide(e, dx - dirOf(e) * 32, dy, 170, dt);   // 前段蓄勢停頓騙滾，後段振翼滑步對齊
      if (t > 1.5) { const [x, y] = tipOf(e); if (Math.random() < .8) gather(x, y, 13); }
      e.tele = [{ k: 'lane', a: e.aim, L: STAB_L, W: STAB_W, hot: still < WARN }];
      if (pass(T_CLAW.three)) { e.tele = null; e.state = 'claw'; const c = Math.cos(e.aim), s = Math.sin(e.aim);
        for (const pl of G.players) if (inLane(pl, e.x, e.y, e.aim, STAB_L, STAB_W)) hit(pl, 1.3, pl.x - c * 10, pl.y - s * 10);
        moveEnt(e, c * 6, s * 6); keepIn(e, D, e.r); G.hitStop = Math.max(G.hitStop, .05); sfx.crit(); shake(6, .2);
        bits(e.x + c * (STAB_L - 8), e.y + s * (STAB_L - 8) - LOW, 16, 80, 24); G.kickX = -c * 3.5; G.kickY = -s * 3.5; }
      break; }
    case 'claw': if (pass(T_CLAW.open) && tryChain(e, dx, dy, d, only, 'claw')) break; e.mStun = t > T_CLAW.open && t < T_CLAW.end - .1 ? .1 : 0; if (t >= T_CLAW.end) rest(e, rr(.35, .65)); break;

    /* ---- 迴身翼掃：縮成一團 → 六片翅膀壓地轉一整圈（專抓繞背） → 站不穩大空檔 ---- */
    case 'spinWind': {
      const still = T_SPIN.hit - t; left(T_SPIN.hit); if (t > .35 && still > LOCK && d > 36) slide(e, dx, dy, 65, dt);
      if (t > .3 && Math.random() < .8) gather(e.x, e.y - 24, 34);
      e.tele = [{ k: 'circle', x: e.x, y: e.y, r: SPIN_R, hot: still < WARN }];
      if (pass(T_SPIN.hit)) { e.tele = null; e.state = 'spin';
        cut(e, 0, SPIN_R, Math.PI, 22, .44, .18); cut(e, .3, SPIN_R - 18, Math.PI, 13, .44, .2);
        sfx.swing(); sfx.boom(); shake(6, .24); quakeFx(e.x, e.y, SPIN_R);
        G.fx.push({ k: 'warp', x: e.x, y: e.y, r0: 12, r1: SPIN_R + 4, th: 4, t: 0, d: .36, col: COL[2] });
        bits(e.x - 36, e.y - 2, 12, 85, 35, [...DUST, COL[1]]); bits(e.x + 36, e.y - 2, 12, 85, 35, [...DUST, COL[1]]);
        for (const pl of G.players) if (near(pl, e.x, e.y, SPIN_R)) hit(pl, 1.25, e.x, e.y); }
      break; }
    case 'spin': e.mStun = t > T_SPIN.open && t < T_SPIN.end - .1 ? .1 : 0; if (t >= T_SPIN.end) rest(e, rr(.4, .7)); break;

    /* ---- 星雨突襲：飛起來 → 星晶一顆一顆追著你落 → 落地喘一下 ---- */
    case 'stormWind': {
      left(T_STORM.fire); look(e, dx); if (pass(.5)) { bits(e.x, e.y, 12, 70, 20, DUST); sfx.wind(); } if (t > .6 && Math.random() < .5) gather(e.x, e.y - 62, 30);
      if (pass(T_STORM.fire)) { e.state = 'storm'; e.t = 0; }
      break; }
    case 'storm': {
      for (let n = 0; n < T_STORM.n; n++) if (pass(T_STORM.fire + .01 + n * T_STORM.gap)) { const pl = e.tgt, p = { x: pl.x + rr(-5, 5), y: pl.y + rr(-5, 5) }; keepIn(p, D, 10); const a = orbitA(n);
        e.pend.push({ ...p, r: 17, t: STAR_T, T: STAR_T, k: .75, star: [e.x + dirOf(e) * Math.cos(a) * 30 * 1.2, e.y, 58 - Math.sin(a) * 30 * 1.2 + 4, dirOf(e) * Math.cos(a) * 22] }); sfx.fire(); }
      if (pass(T_STORM.land)) { bits(e.x, e.y, 16, 80, 20, DUST); shake(3, .12); sfx.hit(); if (tryChain(e, dx, dy, d, only, 'storm')) break; }
      e.mStun = t > T_STORM.land && t < T_STORM.end - .1 ? .1 : 0; if (t >= T_STORM.end) rest(e, rr(.4, .7));
      break; }
    default: e.state = 'idle'; e.t = .4;
  }
}
const orbitA = (n: number) => -2.95 + (n * 3 % 10) * .31;                 // 第 n 顆射出去的星晶，原本排在頭上哪裡
function chop(e, r: number, half: number, k: number, step: number) {
  const c = Math.cos(e.aim), s = Math.sin(e.aim); moveEnt(e, c * step, s * step); cut(e, e.aim, r, half + .1, r > 60 ? 26 : 20); sfx.swing(); sfx.boom(); shake(r > 60 ? 7 : 4, .2);
  const x = e.x + c * r * .6, y = e.y + s * r * .6; bits(x, y - 2, r > 60 ? 26 : 14, 100, 50); if (r > 60) quakeFx(x, y, 40); G.fx.push({ k: 'warp', x, y, r0: 4, r1: r * .55, th: 3, t: 0, d: .35, col: COL[2] });
  for (const pl of G.players) if (inFan(pl, e.x, e.y, e.aim, r, half)) hit(pl, k, e.x, e.y);
}
/** 場上的小東西（刀光、碎片、地上的水晶）與振翼懸浮滑行特效：每幀都跑 */
export function tick2(e, dt: number) {
  for (const c of e.cuts) c.t += dt; e.cuts = e.cuts.filter(c => c.t < (c.d || .34));
  for (const s of e.spikes) s.t += dt; e.spikes = e.spikes.filter(s => s.t < 1.1);
  e.chips = e.chips.filter(c => { c.t += dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.vz -= 260 * dt; c.a += c.w * dt; return c.z > 0 && c.t < 1.2; });
  e.trail = e.trail.filter(p => G.time - p.t < .22);
  /* 振翼貼地滑行：移動時平順浮起、拖紫色殘影並從翅膀往後噴星光與氣流；停止滑行（出手前 LOCK 秒）迅速落回地面發力 */
  const g = e.phase === 2 ? (e.glide || 0) : 0, want = g * HOVER_Z, prev = e.hover || 0;
  e.hover = want > prev ? Math.min(want, prev + 115 * dt) : Math.max(want, prev - 105 * dt);
  if (prev > 2.5 && e.hover <= .01) bits(e.x, e.y, 6, 48, 16, DUST);     // 落回地面重踏揚塵
  if (g > 0) {
    const hv = hoverOf(e), bx = -(e.gdx || dirOf(e)), by = -(e.gdy || 0), s = dirOf(e);
    if ((e.glideTrail = (e.glideTrail || 0) - dt) <= 0) { e.glideTrail = .045; e.trail.push({ x: e.x, y: e.y, z: hv, k: ANIM[e.an][frameNo(e)], t: G.time, flip: e.flip, glide: true }); }
    if (Math.random() < .85) G.parts.push({ fy: e.y, x: e.x - s * rr(8, 22), y: e.y - rr(18, 42) - hv, vx: bx * rr(45, 95) + rr(-14, 14), vy: by * rr(18, 36) + rr(-14, 14), life: rr(.18, .32), max: .32, col: pick(COL), star: rr(.5, 1.05), drag: 2 });   // 翅膀噴射星屑（立在 3D 空中）
    if (Math.random() < .7) G.parts.push({ x: e.x + rr(-10, 10), y: e.y + rr(-3, 3), vx: bx * rr(32, 70) + rr(-12, 12), vy: by * rr(20, 45) - rr(4, 14), life: rr(.2, .34), max: .34, col: pick([COL[1], COL[2], DUST[2]]), s: 1, drag: 2.5 });       // 貼地推進氣流
  } else e.glideTrail = 0;
  e.glide = 0;
}
export function init2(e) { e.cuts = []; e.spikes = []; e.chips = []; e.trail = []; e.spear = null; e.glide = 0; e.hover = 0; e.glideTrail = 0; }

/* ---------- 畫 ---------- */
export function ground2(e) {                                               // 斷杖插著的時候：地上一圈虛線，水晶會炸到哪（比預警的圈早一點出現）
  if (!e.spear || e.at < T_THROW.land || e.state !== 'throw') return; const S = e.spear;
  ground.at(S.x, S.y, () => { artPath(); const n = 280; for (let i = 0; i < n; i++) if (i % 12 < 7) { const a = i / n * TAU; artDot(S.x + Math.cos(a) * PULL_R, S.y + Math.sin(a) * PULL_R, 2); } ctx.fillStyle = '#d660e0'; ctx.fill(); });
}
/** 從天上飛下來的星晶：t 0 → 1 在哪（地面位置 ＋ 離地多高） */
function starAt(m, u: number) { const [x0, y0, z0, vx] = m.star, e = u * u * .6 + u * .4, b = 2 * e * (1 - e); return { x: x0 + (m.x - x0) * e + vx * b, y: y0 + (m.y - y0) * e, z: z0 * (1 - e) + 34 * b }; }
const GROW = [[-2.7, 15, 3], [-.4, 16, 4], [-1.9, 13, 4], [2.6, 14, 3], [.5, 15, 3], [1.6, 12, 4], [3.1, 24, 3], [0, 25, 3], [-1.2, 19, 3]];   // 斷杖旁邊長出來一圈水晶：[哪個方向, 離多遠, 大小]
export function items2(e, put: (x: number, y: number, f: () => void) => void) {
  const t = e.at, s = dirOf(e), flash = (x: number, y: number, r: number, col?: string, up = .6) => put(e.x, e.y + up, () => star(x, y, r, col));
  for (const p of e.trail) { const a = (p.glide ? .28 : .34) * (1 - (G.time - p.t) / .22); if (a > .02) put(p.x, p.y - 1, () => { ctx.globalAlpha = a; body(p.k, p.x, p.y - (p.z || 0), p.flip); ctx.globalAlpha = 1; }); }   // 衝刺與振翼滑行的殘影
  for (const c of e.chips) put(c.x, c.y, () => gem(c.x, c.y - c.z, c.a, c.w > 0 ? 1 : 2, false, 1 - c.t * .5));
  for (const p of e.spikes) if (p.t > 0) put(p.x, p.y, () => { const g = ease.out(Math.min(1, p.t / .12)) * (1 - q_(p.t, .75, 1.1)); if (g > .1) gem(p.x, p.y - 6 * g, p.a, p.s, p.t < .08, g); });
  for (const m of e.pend) if (m.star) { const u = 1 - m.t / m.T, p = starAt(m, u), b = starAt(m, Math.min(1, u + .03)); put(p.x, p.y, () => {
    for (let j = 1; j < 8; j++) { const g = starAt(m, Math.max(0, u - j * .03)); ctx.fillStyle = j < 3 ? '#ffffff' : j < 5 ? COL[2] : COL[0]; const w = HK * (j < 5 ? 3 : 2); ctx.fillRect(snapF(p.x + (g.x - p.x) - w / 2), snapF(g.y - g.z - w / 2), w, w); }
    gem(p.x, p.y - p.z, Math.atan2((b.y - b.z) - (p.y - p.z), b.x - p.x), 2); }); }
  /* 刀光：沿著圓弧一小段一小段，每段有自己的腳底位置（繞到背後會被身體擋住） */
  for (const c of e.cuts) { const dur = c.d || .34, step = c.half > 2.5 ? 2.6 : 1.8, n = Math.round(c.r * c.half * 2 / step), u = c.t / dur, off = ease.out(Math.min(1, c.t / (c.sw || .09)));
    for (let i = 0; i < n; i++) { const v = i / n / off; if (v > 1 || v < u * 1.3 - .3) continue; const a = c.a + c.s * (i / n - .5) * 2 * c.half, w = c.w * Math.sin(Math.PI * v ** 1.7) ** .7 * (1 - u * .75), k = Math.round(w / 1.4); if (k < 1) continue;   // 月牙：兩頭尖、靠前面最厚
      put(c.x + Math.cos(a) * c.r, c.y + Math.sin(a) * c.r, () => { for (let j = k - 1; j >= 0; j--) { const r = c.r - j * 1.4; ctx.fillStyle = j < Math.max(1, k * .2) ? '#ffffff' : j < k * .5 ? COL[2] : j < k * .78 ? COL[1] : COL[0]; ctx.fillRect(snapF(c.x + Math.cos(a) * r - 1), snapF(c.y + Math.sin(a) * r - LOW - 1), 2, 2); } }); } }
  /* 飛出去的、插在地上的斷杖 */
  const S = e.spear;
  if (S && t < T_THROW.land) { const u = q_(t, T_THROW.go, T_THROW.land), x = S.x0 + (S.x - S.x0) * u, y = e.y + (S.y - e.y) * u, z = 34 * (1 - u), a = Math.atan2(S.y - S.y0, S.x - S.x0);
    put(x, y, () => { for (let j = 1; j < 9; j++) { ctx.fillStyle = j < 3 ? '#ffffff' : j < 6 ? COL[1] : COL[0]; const w = HK * (j < 5 ? 4 : 3); ctx.fillRect(snapF(x - Math.cos(a) * (j * 5 + 12)), snapF(y - z - Math.sin(a) * (j * 5 + 12) + (j % 3 - 1)), w * 2, w); } spear(x, y - z, a, true); }); }
  else if (S) { const j = t < 1.2 || t > 2.1 ? (Math.floor(G.time * 30) % 2 ? .7 : -.7) : 0, a = S.s > 0 ? STUCK.a : Math.PI - STUCK.a;
    put(S.x, S.y, () => { drawShadow(S.x, S.y + 1, 14); spear(S.x + j + Math.cos(a) * STUCK.deep, S.y + Math.sin(a) * STUCK.deep, a, t > 2.1, S.y + 1.5); });
    GROW.forEach(([ga, r, sz], i) => { const g = ease.out(q_(t, 1.02 + (i >> 1) * .04, 1.14 + (i >> 1) * .04)), v = Math.cos(ga) * r * .035, x = S.x + Math.cos(ga) * r, y = S.y + Math.sin(ga) * r; if (g > .1) put(x, y, () => gem(x + Math.sin(v) * 5, y - 6 * g, -Math.PI / 2 + v, sz, t > 2.2, g)); }); }
  switch (e.state) {
    case 'morph': {
      if (t > T_MORPH.snap && t < T_MORPH.snap + .14) flash(e.x + s * 3, e.y - 20, 15, GOLD);
      if (t > T_MORPH.pull && t < T_MORPH.boom) { const [x, y] = tipOf(e); flash(x, y, 4 + Math.round(8 * q_(t, T_MORPH.pull, T_MORPH.boom)) + Math.floor(G.time * 16) % 2, CYAN[0]); }
      if (t > T_MORPH.grab && t < T_MORPH.grab + .12) flash(e.x + s * 18, e.y - 27, 11);
      if (t > T_MORPH.grow && t < T_MORPH.grow + .16) flash(e.x + s * 28, e.y - 42, 14);
      break; }
    case 'die': if (t >= T_DIE.core && e.core0) { const u = ease.io(q_(t, T_DIE.core, 3.3)), v = ease.in(q_(t, T_DIE.fly, T_DIE.end)), b = e.by || G.me, x0 = e.x + e.core0[0] + s * 14 * u, y0 = e.y + e.core0[1] - 18 * u + Math.sin(G.time * 5), x = x0 + (b.x - x0) * v, y = y0 + (b.y - 12 - y0) * v;
      put(x, Math.max(e.y, e.y + (b.y - e.y) * v) + 1, () => { star(x, y, 9 + Math.floor(G.time * 10) % 3, CYAN[0]); for (let j = -5; j <= 5; j++) { const w = Math.round((1 - Math.abs(j) / 6) * 4); ctx.fillStyle = j < 0 ? '#ffffff' : CYAN[1]; ctx.fillRect(snapF(x - w * HK), snapF(y + j * HK), (2 * w + 1) * HK, HK); } });
      if (Math.random() < .5) G.parts.push({ x, y, vx: rr(-14, 14), vy: rr(-14, 14), life: .4, max: .4, col: pick(CYAN), star: rr(.4, 1), drag: 1 }); } break;
    case 'stabWind': if (t > 1.4) { const [x, y] = tipOf(e); flash(x, y, 5 + Math.floor(G.time * 16) % 2); } break;
    case 'claw3Wind': if (t > 1.5) { const [x, y] = tipOf(e); flash(x, y, 5 + Math.floor(G.time * 16) % 2); } break;
    case 'stab': case 'claw': { const t0 = e.state === 'stab' ? T_DASH.stab : T_CLAW.three; if (t < t0 + .26) {   // 槍氣：照實際方向刺出去（圖只分左右，這個才看得出刺哪）
      const u = q_(t, t0, t0 + .1), v = q_(t, t0 + .1, t0 + .26), c = Math.cos(e.aim), n = Math.sin(e.aim), r1 = 26 + (STAB_L - 34) * ease.out(u);
      const flat = Math.abs(c) > Math.abs(n), st = 1.3 / Math.max(Math.abs(c), Math.abs(n));   // 一條一條切：橫的刺切直條、直的刺切橫條
      for (let r = 38 + 40 * v; r < r1; r += st) put(e.x + c * r, e.y + n * r, () => { const g = q_(r, 38, 56), w = (1 - v) * (1 + 5.5 * g) * (r > r1 - 14 ? (r1 - r) / 14 : 1), X = e.x + c * r, Y = e.y + n * r - LOW;
        for (const [k, col] of [[1, COL[0]], [.68, COL[1]], [.34, '#ffffff']] as [number, string][]) { ctx.fillStyle = col; if (flat) ctx.fillRect(snapF(X), snapF(Y - w * k), 1.4, Math.max(HK, 2 * w * k)); else ctx.fillRect(snapF(X - w * k), snapF(Y), Math.max(HK, 2 * w * k), 1.4); } });
      if (v < .6) put(e.x + c * r1, e.y + n * r1 + .2, () => gem(e.x + c * r1, e.y + n * r1 - LOW, e.aim, 4, u < 1)); } break; }
    case 'throwWind': if (t > .3 && t < T_THROW.go) { const [x, y] = tipOf(e); flash(x, y, 5 + Math.floor(G.time * 16) % 2); } break;
    case 'rip': if (t < T_THROW.boom + .14) { const [x, y] = tipOf(e); flash(x, y, 14); } break;
    case 'stormWind': for (let n = 0; n < 10; n++) { const a = -2.95 + n * .31, q = q_(t, .6, 1.12) * 10 - n; if (q <= 0) continue; const r = 30 + 2.5 * Math.sin(G.time * 9 + n), x = e.x + s * Math.cos(a) * r * 1.2, y = e.y - 58 + Math.sin(a) * r * 1.2; put(e.x, e.y - .6, () => gem(x, y, s > 0 ? a : Math.PI - a, 2, t > 1.08, Math.min(1, q))); } break;
    case 'storm': for (let n = 0; n < T_STORM.n; n++) if (t < T_STORM.fire + n * T_STORM.gap) { const a = orbitA(n), x = e.x + s * Math.cos(a) * 36, y = e.y - 58 + Math.sin(a) * 36; put(e.x, e.y - .6, () => gem(x, y, s > 0 ? a : Math.PI - a, 2)); } break;
  }
}
/** 飛起來的時候離地幾格（影子要變小） */
export const lift2 = (e) => e.an === 'storm' ? lp(e.at, [[.3, 0, 'lin'], [.6, 1, 'out'], [1.9, 1, 'lin'], [2.2, 0, 'in']]) : 0;
