// 從 combat.ts 拆出來的（只搬位置，邏輯沒改）
import { type Player } from '../../types';
import { G } from '../../core/state';
import { rr, TAU, pick } from '../../core/util';
import { quakeFx, burst, shake } from '../worldUpdate';
import { sfx } from '../../core/audio';
import { MOONC } from './swing';
import { damageEnemy, lineHit, targets } from './hit';
/* ---- 新武器的小工具 ---- */
export function shootArrow(pl: Player, a, mult, pierce, cols, spd = 420, big = false) {   // 長弓的箭（飛行距離越遠越痛：worldUpdate.ts 的 projMult）
  const x = pl.x + Math.cos(a) * 10, y = pl.y - 7 + Math.sin(a) * 10;
  G.projs.push({ x, y, x0:x, y0:y, vx:Math.cos(a) * spd, vy:Math.sin(a) * spd, r:big ? 5 : 3, life:210 / spd + (big ? .1 : 0), mult, owner:'p', by:pl, kind:'arrow', far:true,
    pierce, hit:pierce ? new Set() : undefined, light:!big, cols, big, wood:pl.weapon.type === 'bow' });   // wood：長弓射的是一般的木箭
}
const LEAFC = ['#1e6a4a', '#9ae0b4', '#f0fff4'];                         // 精靈武器的葉刃 / 葉子
export function leafWave(pl: Player, a, mult, R, spd = 300, life = .32) {             // 精靈細劍的葉刃（穿透，飛一小段）
  G.projs.push({ x:pl.x + Math.cos(a) * 12, y:pl.y - 7 + Math.sin(a) * 12, vx:Math.cos(a) * spd, vy:Math.sin(a) * spd, r:R * .6, life, mult, owner:'p', by:pl, kind:'wave',
    pierce:true, hit:new Set(), R, th:Math.round(R * .4), cols:LEAFC, light:true });
}
export function leafBurst(x, y, n) { for (let i = 0; i < n; i++) { const a = rr(0, TAU), v = rr(40, 120);
  G.parts.push({ x:x + Math.cos(a) * 6, y:y + Math.sin(a) * 4, vx:Math.cos(a) * v, vy:Math.sin(a) * v * .6 - 20, life:rr(.4, .8), max:.8, col:pick(['#4ab088', '#9ae0b4', '#e8fff0']), s:2, drag:2.5 }); } }
export function throwBoom(pl: Player, a, mult, R, cols, out = .26, spd = 330) {       // 月牙刀的月牙：飛出去 out 秒（路上自動追著還沒砍到的敵人），再飛回來（來回各打一次）
  G.projs.push({ x:pl.x + Math.cos(a) * 10, y:pl.y - 7 + Math.sin(a) * 10, vx:Math.cos(a) * spd, vy:Math.sin(a) * spd, r:R * .6, life:3.5, mult, owner:'p', by:pl, kind:'boom', ret:out,
    pierce:true, hit:new Set(), R, th:Math.round(R * .55), half:1.45, cols, light:R < 20, seek:true });
}
export function moonWave(pl: Player, a, mult, R, spd = 290, life = .42) {             // 暗月大劍的月光劍氣（穿透）
  G.projs.push({ x:pl.x + Math.cos(a) * 10, y:pl.y - 7 + Math.sin(a) * 10, vx:Math.cos(a) * spd, vy:Math.sin(a) * spd, r:R * .6, life, mult, owner:'p', by:pl, kind:'wave',
    pierce:true, hit:new Set(), R, th:Math.round(R * .45), cols:MOONC, light:R < 24 });
}
export function crackLine(pl: Player, a, len, w, mult, opts?) {                        // 地裂：傷害一次算完，裂痕一段一段往前跑
  const x0 = pl.x, y0 = pl.y, n = Math.max(2, Math.round(len / 22));
  lineHit(pl, x0, y0, a, len, w, mult, opts);
  for (let i = 1; i <= n; i++) pl.timers.push({ t:i * .04, fn: () => { const u = len * i / n, x = x0 + Math.cos(a) * u, y = y0 + Math.sin(a) * u;
    quakeFx(x, y, 12 + i * 2); burst(x, y, 6, '#8a8296', 70); } });
  shake(4, .18); sfx.boom();
}
const RAP_K = 12, RAP_MAX = 4;                                           // 細劍：同一隻每刺一下暴擊率 +12%（最多 4 層 = +48%），換目標就重來
export function rapierHit(pl: Player, len, mult, heavy) {
  const c = Math.cos(pl.face), s = Math.sin(pl.face); let best = null, bd = 1e9;
  for (const e of targets(pl)) { const dx = e.x - pl.x, dy = e.y - pl.y, al = dx * c + dy * s;
    if (al < -e.r || al > len + e.r || Math.abs(dy * c - dx * s) > 6 + e.r) continue; if (al < bd) { bd = al; best = e; } }
  if (!best) return;
  if (pl.rapT !== best) { pl.rapT = best; pl.rapN = 0; }
  damageEnemy(pl, best, mult, pl.x, pl.y, { cb: pl.rapN * RAP_K, heavy });
  pl.rapN = Math.min(RAP_MAX, pl.rapN + 1);
  G.fx.push({ k:'warp', x:best.x, y:best.y - 8, h: 8, r0:2, r1:5 + pl.rapN * 3, th:1.5, t:0, d:.16, col: pl.rapN >= RAP_MAX ? '#ffd84a' : '#ff9ad0' });   // 層數越多光圈越大，滿了變金色
}
