/* ================= 開發用：蝕星篡奪者（只在 ?lab 出現）：一階段 ＋ 放到場上 =================
   變身、二階段、倒下在 usurperP2.ts；圖、水晶、時間工具在 usurperKit.ts
   第 1 幕 Boss 的試打版。動作先做成 GIF、使用者看過才搬進來（docs/Boss製作指南.md 步驟 0）。
   · 身體：art/usurperArt.ts，跟 GIF 同一套骨架程式輸出的去背圖，一格都沒重畫。圖只分左右，攻擊照實際方向打
   · 水晶、刀刃、晶彈：場上真的東西，每一片有自己的腳底位置 → 跟角色一起排前後（轉到背後會被身體擋住），2D / 3D 都對
   · 時間點直接抄 GIF 的關鍵格（下面的 T_xxx），畫面和傷害才對得上；距離是在遊戲裡重新量的
   一階段三招：晶雨（遠）、晶彈（中）、光環飛刃（貼身；光環離開頭的時候是破綻，受傷 ×1.5）
   用區域 Boss 的系統（world/regionBoss.ts）：def.draw / def.ground / def.items 是給這種「自己畫」的 Boss 用的掛勾 */
import { G } from '../core/state';
import { TAU, clamp, pick, rr } from '../core/util';
import { HK, ctx, snapF } from '../core/canvas';
import { ANIM, DT } from '../art/usurperArt';
import { SPR } from '../art/monsters';
import { AI } from '../world/bossAI';
import { RBDEF, keepIn, rbWind, rbs, reviveRB } from '../world/regionBoss';
import { ROAD, TS } from '../world/map';
import { solidT, tileAt } from '../world/gen';
import { DG, makeGear } from '../data/items';
import { quakeFx, shake } from '../game/worldUpdate';
import { collides, moveEnt } from '../game/collision';
import { drawShadow } from '../render/player';
import { artDot, artPath } from '../render/fx';
import { ground } from '../render/groundAt';
import { sfx } from '../core/audio';
import { COL, GOLD, ID, SC, WARN, beside, bits, body, dirOf, frameNo, front, gather, gem, hit, hoverOf, load, look, lp, near, play, ready, rest, star, tipOf, track, warmUp } from './usurperKit';
import { MOVES2, ai2, ground2, init2, items2, lift2, morph, onDie, rate2, tick2 } from './usurperP2';
export { ID };

/* ---------- 時間點（秒，抄 GIF） ---------- */
const T_RAIN = { mark: .6, slam: 1.05, fall: 1.32, gap: .1, end: 2.7 }, T_BOLT = { fire: .8, end: 1.95 }, T_HALO = { spin: .42, out: .84, stop: 1.92, back: 2.22, home: 2.52, end: 3.12 };
const HALO_R = 76, HALO_N = 10, BOLT_N = 5, BOLT_A = .2, WALK_RATE = 1.4, WALK_SPD = WALK_RATE * SC * HK / DT;   // 走路：地面速度跟動畫配好，杖不會滑


/* ---------- 光環飛刃：第 n 片在哪 ---------- k：0 = 還立在頭後面、1 = 倒下來繞著腰轉 */
function blade(e, n: number, t = e.at) {
  const k = lp(t, [[T_HALO.out, 0, 'lin'], [1.08, 1, 'io'], [2.34, 1, 'lin'], [T_HALO.home, 0, 'io']]);
  const r = lp(t, [[T_HALO.spin, 11.4, 'lin'], [T_HALO.out, 13.4, 'in'], [1.08, 32, 'out'], [T_HALO.stop, HALO_R, 'io'], [T_HALO.back, HALO_R + 2, 'lin'], [T_HALO.home, 11.4, 'in']]);
  const a = -Math.PI / 2 + n * TAU / HALO_N + lp(t, [[T_HALO.spin, -3.2, 'lin'], [T_HALO.out, 0, 'in'], [T_HALO.stop, 3.6, 'lin'], [T_HALO.back, 3.9, 'out'], [T_HALO.home, 2, 'in']]);
  const c = Math.cos(a) * r, s = Math.sin(a) * r;
  return { x: e.x + c, y: e.y + s * k - (1 - k) * .5, z: 36 * (1 - k) + 14 * k - s * (1 - k), a, k, r };   // y = 腳底（排前後用）、z = 離地多高
}

/* ---------- AI ---------- */
let only = '';                                                             // 試驗場面板：只出這一招（空的 = 自己選）
let half = false;                                                          // 面板的「二階段」：一開打就讓他變身
export function onlyMove(m: string) {
  only = m; const e = rbs.find(b => b.id === ID); if (!e) return; half = isP2(m) && e.phase === 1; if (m && !isP2(m) && e.phase === 2) reviveRB(ID);   // 選二階段的招 → 直接變身；選一階段的招 → 從頭來
}
export const goHalf = () => { half = true; };
const isP2 = (m: string) => MOVES2.includes(m as 'dash');
function choose(e, d: number, dx: number, dy: number) {
  if (only && !isP2(only)) return only as 'rain';
  const w = { rain: d > 80 ? 3 : 1.5, bolt: !beside(dx, dy) ? 0 : d < 40 ? 1 : 3, halo: d < 66 ? 6 : d < 95 ? 1 : 0 };
  if (e.last) w[e.last as 'rain'] *= e.last === 'halo' ? .15 : .35;       // 同一招不要一直用
  let r = Math.random() * (w.rain + w.bolt + w.halo); for (const k of ['rain', 'bolt', 'halo'] as const) if ((r -= w[k]) < 0) return k; return 'bolt';
}
function start(e, m: 'rain' | 'bolt' | 'halo') {
  e.last = m; play(e, m); e.done = 0; e.cd = new Map();
  if (m === 'rain') rbWind(e, 'rainWind', T_RAIN.slam);
  else if (m === 'bolt') { rbWind(e, 'boltWind', T_BOLT.fire); e.aim = front(e, Math.atan2(e.tgt.y - e.y, e.tgt.x - e.x)); }
  else rbWind(e, 'haloWind', T_HALO.out, [{ k: 'circle', r: HALO_R + 4 }]);
  sfx.skill();
}
const boltAt = (e, a: number): [number, number] => [e.x + Math.cos(a) * 34, e.y + Math.sin(a) * 22];       // 晶彈從哪裡出發（地面位置）
AI.usurper = (e, dt, d, dx, dy) => {
  if (!e.shots) { play(e, 'stand'); e.shots = []; e.shards = []; e.pend = []; e.acc = 0; e.hp0 = e.hp; e.hitCd = 0; e.pvx = e.pvy = 0; init2(e); }
  const D = e.def, t0 = e.at; e.at += dt * (e.phase === 2 ? rate2(e) : e.an === 'walk' ? WALK_RATE : 1); const t = e.at, pass = (k: number) => t0 < k && t >= k;
  { const p = e.tgt, k = Math.min(1, dt * 8), v = (a: number, b: number) => clamp((a - b) / Math.max(dt, .001), -90, 90); if (e.plx !== undefined) { e.pvx += (v(p.x, e.plx) - e.pvx) * k; e.pvy += (v(p.y, e.ply) - e.pvy) * k; } e.plx = p.x; e.ply = p.y; }      // 你現在往哪走、走多快（晶雨用）
  e.acc += Math.max(0, e.hp0 - e.hp); e.hp0 = e.hp; e.hitCd -= dt;
  tick(e, dt); tick2(e, dt);
  if (e.phase === 2) { ai2(e, dt, d, dx, dy, t0, only); return; }
  if (half && e.state === 'idle') { half = false; e.hp = Math.min(e.hp, Math.round(e.maxHp * .5) - 1); e.hp0 = e.hp; return; }   // 下一格就會變身（regionBoss.ts 看血量）
  switch (e.state) {
    case 'idle': {
      e.t -= dt; look(e, dx);
      if (e.acc > e.maxHp * .1 && e.hitCd <= 0) { e.acc = 0; e.hitCd = 5; e.state = 'hurt'; play(e, 'hit', .36); break; }   // 累積挨了一成的血才會往後仰（每刀都仰的話永遠出不了招）
      const walk = d > (e.an === 'walk' ? 96 : 118);
      if (walk) { if (e.an !== 'walk') play(e, 'walk'); moveEnt(e, dx / d * WALK_SPD * dt, dy / d * WALK_SPD * dt); } else if (e.an !== 'stand') play(e, 'stand');
      if (e.t <= 0) start(e, choose(e, d, dx, dy));
      break; }
    case 'hurt': if (t >= 1.26) { e.x -= dirOf(e) * 6 * HK * SC; rest(e, .25); } break;
    /* ---- 晶雨：舉杖 → 插地 → 從近到遠一排依序落下，另外幾顆落在你旁邊 ---- */
    case 'rainWind': case 'rain': {
      if (e.state === 'rainWind') { e.t -= dt; if (t < .5) look(e, dx); if (t > .3) { const [x, y] = tipOf(e); if (Math.random() < .8) gather(x, y, 12); } }
      if (pass(T_RAIN.mark)) { const a = Math.atan2(dy, dx), n = 7, gap = clamp(d / 3.5, 24, 36);
        const spot = (x: number, y: number, i: number) => { const q = { x, y }; keepIn(q, D, 12); const T = T_RAIN.fall - T_RAIN.mark + i * T_RAIN.gap; e.pend.push({ ...q, r: 17, t: T, T }); };
        for (let i = 0; i < n; i++) { const r = gap * (i + 1), j = i % 2 ? 7 : -7; spot(e.x + Math.cos(a) * r - Math.sin(a) * j, e.y + Math.sin(a) * r + Math.cos(a) * j, i); }
        for (let i = 0; i < 4; i++) { const b = rr(0, TAU), r = i > 1 ? rr(28, 60) : 0, k = i === 1 ? T_RAIN.fall - T_RAIN.mark + .3 : 0; spot(e.tgt.x + e.pvx * k + Math.cos(b) * r, e.tgt.y + e.pvy * k + Math.sin(b) * r, i < 2 ? 1.5 + i * 1.5 : 1.5 + i * 1.7); } }      // 第 2 顆算準你往哪走：一直往同一邊走會撞上，要換方向或用滾的
      if (pass(T_RAIN.slam)) { e.state = 'rain'; const x = e.x + dirOf(e) * 20 * HK * SC; quakeFx(x, e.y, 36); bits(x, e.y, 14, 70, 60); shake(4, .2); sfx.boom();
        for (const pl of G.players) if (near(pl, x, e.y, 32)) hit(pl, .7, x, e.y); }
      if (t >= T_RAIN.end) rest(e, rr(.7, 1.1));
      break; }
    /* ---- 晶彈：雙手握杖往後抽 → 往前刺，五發扇形 ---- */
    case 'boltWind': {
      e.t -= dt; const still = T_BOLT.fire - t; track(e, dx, dy, still, 6, dt); { const [x, y] = tipOf(e); if (Math.random() < .8) gather(x, y, 11); }
      const [x, y] = boltAt(e, e.aim); e.tele = Array.from({ length: BOLT_N }, (_, i) => ({ k: 'lane', x, y, a: e.aim + (i - 2) * BOLT_A, L: 140, W: 6, hot: still < WARN }));
      if (pass(T_BOLT.fire)) { e.tele = null; e.state = 'bolt';
        for (let i = 0; i < BOLT_N; i++) e.shots.push({ x, y, a: e.aim + (i - 2) * BOLT_A, wait: Math.abs(i - 2) * .03, life: 1.6 });
        G.kickX = -Math.cos(e.aim) * 2; sfx.fire(); shake(2, .1); }
      break; }
    case 'bolt': if (t >= T_BOLT.end) rest(e, rr(.5, .9)); break;
    /* ---- 光環飛刃 ---- */
    case 'haloWind': case 'halo': {
      if (e.state === 'haloWind') { e.t -= dt; if (Math.random() < .7) gather(e.x, e.y - 36, 20); }
      if (pass(T_HALO.out)) { e.state = 'halo'; e.tele = null; G.fx.push({ k: 'warp', x: e.x, y: e.y, r0: 16, r1: HALO_R, th: 4, t: 0, d: .4, col: COL[2] }); sfx.swing(); shake(3, .15); }
      if (pass(T_HALO.stop)) sfx.skill();
      if (pass(T_HALO.back)) { e.cd.clear(); sfx.swing(); }              // 收回來：重新算，再打一次
      e.mStun = t > T_HALO.out && t < T_HALO.home ? .1 : 0;              // 光環離開頭 = 破綻（game/combat/hit.ts：受傷 ×1.5）
      if (pass(T_HALO.home)) { bits(e.x, e.y - 40, 18, 70, 20); shake(2, .1); }
      /* 傷害：刀刃圍成的那一圈掃過你就中。散開一次、收回一次，各最多一下（翻滾的無敵躲得掉）。
         看「上一格到這一格之間掃過的範圍」，收回來很快也不會跳過去；從貼著身體的地方就開始算 */
      if (t > T_HALO.out && t0 < T_HALO.home) { const back = t >= T_HALO.back, r0 = blade(e, 0, Math.max(t0, T_HALO.out)).r, r1 = blade(e, 0, Math.min(t, T_HALO.home)).r;
        for (const pl of G.players) { if (pl.dead || e.cd.has(pl)) continue; const q = Math.hypot(pl.x - e.x, pl.y - e.y), w = 7 + pl.r - DG;
          if (q < Math.min(r0, r1) - w || q > Math.max(r0, r1) + w) continue;
          const c = (pl.x - e.x) / (q || 1), n = (pl.y - e.y) / (q || 1), k = back ? 10 : -10;       // 收回來的刀是從外面來的 → 往他那邊推
          if (hit(pl, .9, pl.x + c * k, pl.y + n * k)) e.cd.set(pl, 1); } }
      if (t >= T_HALO.end) rest(e, rr(.6, .9));
      break; }
    default: e.state = 'idle'; e.t = .5;                                 // intro 結束
  }
};
function tick(e, dt: number) {                                            // 場上的東西：不管 Boss 在做什麼都要跑
  const D = e.def;
  e.pend = e.pend.filter(m => { if ((m.t -= dt) > 0) return true;
    for (const pl of G.players) if (near(pl, m.x, m.y, m.r - 3)) hit(pl, m.k ?? 1, m.x, m.y);
    e.shards.push({ x: m.x, y: m.y, t: 0, a: rr(-.3, .3) }); bits(m.x, m.y - 2, 8, 60, 70); G.fx.push({ k: 'warp', x: m.x, y: m.y, r0: 3, r1: m.r, th: 2, t: 0, d: .25, col: COL[1] }); shake(1.5, .08); sfx.hit(); return false; });
  e.shards = e.shards.filter(s => (s.t += dt) < .75);
  e.shots = e.shots.filter(s => { if ((s.wait -= dt) > 0) return true;
    s.x += Math.cos(s.a) * 185 * dt; s.y += Math.sin(s.a) * 185 * dt; s.life -= dt;
    for (const pl of G.players) if (!pl.dead && near(pl, s.x, s.y, 5) && (hit(pl, .8, s.x - Math.cos(s.a) * 6, s.y - Math.sin(s.a) * 6) || pl.iframe <= 0)) { bits(s.x, s.y - 8, 6, 50, 20); return false; }
    if (s.life <= 0 || Math.hypot(s.x - D.x, s.y - D.y) > D.R || solidT(tileAt(Math.floor(s.x / TS), Math.floor(s.y / TS)))) { bits(s.x, s.y - 8, 5, 40, 20); return false; }
    return true; });
}

/* ---------- 畫 ---------- */
function draw(e) {                                                         // 身體（render/enemy.ts 的 drawEnemy 呼叫）
  if (!ready()) return; if (!e.an) play(e, 'stand'); if (e.state === 'sleep' || e.state === 'intro') e.at = G.time;
  const hv = hoverOf(e);
  drawShadow(e.x, e.y + 1, 38 * (1 - .35 * lift2(e) - .025 * hv));
  const m = G.me, hid = m.y < e.y && e.y - m.y < 46 && Math.abs(m.x - e.x) < 24; e.fade = clamp((e.fade ?? 1) + (hid ? -.08 : .08), .45, 1);   // 女巫在他背後：變半透明，才看得到自己
  const a0 = ctx.globalAlpha; ctx.globalAlpha = a0 * e.fade; body(ANIM[e.an][frameNo(e)], e.x, e.y - hv, e.flip, e.flash > 0 || (e.state === 'hurt' && e.at < .42), true); ctx.globalAlpha = a0;
}
function groundFx(e) {                                                     // 貼在地上的：光環飛刃最遠到哪（虛線圈）
  if (e.phase === 2) { if (e.cuts) ground2(e); return; }
  if (e.state !== 'halo' || e.at > T_HALO.home) return;
  const blink = e.at > T_HALO.stop && e.at < T_HALO.back && Math.floor(G.time * 12) % 2;
  ground.at(e.x, e.y, () => { artPath(); const n = 480; for (let i = 0; i < n; i++) if (i % 12 < 7) { const a = i / n * TAU; artDot(e.x + Math.cos(a) * (HALO_R + 4), e.y + Math.sin(a) * (HALO_R + 4), 2); } ctx.fillStyle = blink ? '#ffffff' : '#d660e0'; ctx.fill(); });
}
function items(e, list) {                                                  // 有腳底位置的東西：跟角色一起排前後
  if (!ready() || !e.shots) return; const put = (x: number, y: number, f: () => void) => list.push({ x, y, f });
  if (e.phase === 2) items2(e, put);
  for (const m of e.pend) if (!m.star) { const q = 1 - m.t / .24; if (q > 0) { const z = 95 * (1 - (q * q * .85 + q * .15)); put(m.x, m.y, () => { ctx.fillStyle = COL[1]; ctx.fillRect(snapF(m.x - HK), snapF(m.y - z - 30), HK * 2, 16); gem(m.x, m.y - z - 8, Math.PI / 2, 4); }); } }
  for (const s of e.shards) put(s.x, s.y, () => gem(s.x, s.y - 5, -Math.PI / 2 + s.a, 3, s.t < .08, 1 - Math.max(0, s.t - .35) * 2));
  for (const s of e.shots) if (s.wait <= 0) put(s.x, s.y, () => { const c = Math.cos(s.a), n = Math.sin(s.a); drawShadow(s.x, s.y + 1, 11);
    for (let m = 1; m < 6; m++) { ctx.fillStyle = m < 3 ? COL[1] : COL[0]; ctx.fillRect(snapF(s.x - c * (m * 2.4 + 6)), snapF(s.y - 8 - n * (m * 2.4 + 6)), HK * (m < 3 ? 4 : 2), HK * (m < 3 ? 4 : 2)); } gem(s.x, s.y - 8, s.a, 3); });
  const t = e.at; if (e.phase === 2) return;
  if ((e.state === 'haloWind' || e.state === 'halo') && t >= T_HALO.spin && t < T_HALO.home) {
    const hot = (t > T_HALO.out - .1 && t < T_HALO.out + .07) || (t > T_HALO.stop + .06 && t < T_HALO.back + .1);
    for (let n = 0; n < HALO_N; n++) { const b = blade(e, n), p = blade(e, n, t + (t < T_HALO.back ? .02 : -.02));
      const rad = b.a, tan = Math.atan2((p.y - p.z) - (b.y - b.z), p.x - b.x), m = Math.min(1, b.k * 1.6); let da = (tan - rad) % TAU; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;   // 立著時水晶朝外，倒下來後順著轉的方向
      put(b.x, b.y, () => { if (b.k > .5) drawShadow(b.x, b.y + 1, 11);
        if (t > .6 && !(t > T_HALO.stop && t < T_HALO.back)) for (let j = 1; j < 6; j++) { const g = blade(e, n, Math.max(T_HALO.spin, t - j * .018)); ctx.fillStyle = j < 2 ? COL[2] : j < 4 ? COL[1] : COL[0]; const w = HK * (j < 4 ? 3 : 2); ctx.fillRect(snapF(g.x - w / 2), snapF(g.y - g.z - w / 2), w, w); }
        gem(b.x, b.y - b.z, rad + da * m, (n % 2 ? 0 : 1) + (b.k > 0 ? 2 : 0), hot, b.k > 0 ? .66 + .34 * b.k : 1); }); } }   // 離開頭的時候再長大一點
  const flash = (x: number, y: number, r: number, col?: string) => put(e.x, e.y + .6, () => star(x, y, r, col));   // 杖頭、光環的閃光
  if (e.state === 'rainWind' && t > .3 || e.state === 'boltWind' && t > .25) { const [x, y] = tipOf(e); flash(x, y, 7 + Math.floor(G.time * 16) % 2); }
  if (e.state === 'rain' && t < T_RAIN.slam + .1) flash(e.x + dirOf(e) * 20 * HK * SC, e.y, 12);
  if (e.state === 'bolt' && t < T_BOLT.fire + .12) { const [x, y] = tipOf(e); flash(x, y, 14); }
  if ((e.state === 'halo' && t < T_HALO.out + .1) || (e.state === 'halo' && t >= T_HALO.home && t < T_HALO.home + .12)) flash(e.x, e.y - 48, 14, t > 2 ? GOLD : COL[2]);
}

/* ---------- 放到場上：離你最近、夠寬夠平的空地 ---------- */
function findSpot(px: number, py: number, tr: number): [number, number] {
  const ok = (cx: number, cy: number) => { let bad = 0; for (let y = -tr; y <= tr; y++) for (let x = -tr; x <= tr; x++) if (x * x + y * y <= tr * tr) bad += collides((cx + x) * TS + 8, (cy + y) * TS + 8, 5) ? 1 : tileAt(cx + x, cy + y) === ROAD ? .5 : 0; return bad; };
  const tx = Math.floor(px / TS), ty = Math.floor(py / TS); let best = 1e9, at: [number, number] = [tx, ty - tr - 4];
  for (let r = tr + 4; r < 60; r += 2) for (let i = 0; i < 28; i++) { const a = i / 28 * TAU, cx = Math.round(tx + Math.cos(a) * r), cy = Math.round(ty + Math.sin(a) * r), s = ok(cx, cy) * 4 + r; if (s < best) { best = s; at = [cx, cy]; } }
  return at;
}
export async function putUsurper() {
  await load(); warmUp(); const tr = 11, [tx, ty] = findSpot(G.me.x, G.me.y, tr);
  SPR[ID] = { ...SPR.boss, w: 40, h: 68 }; SPR[ID + '2'] = { ...SPR[ID], h: 56 };                                 // 只用到高度（驚嘆號、圖示擺哪裡）
  RBDEF[ID] = { id: ID, name: '蝕星篡奪者', short: '蝕星篡奪者', sub: '那圈光環，是他自己拼上去的', tx, ty, tr, x: tx * TS + 8, y: ty * TS + 8, R: tr * TS, lv: 10, hp: 900, kind: ID, ai: ID, region: true, r: 20, morph, onDie,
    ring: ['#a066e0', '#e6c8fa'], aura: ['#6a34a4', '#ac6ce8', '#e6c8fa'], souls: 200, gold: 100, star: false, reward: () => makeGear('ring', 6, 2), draw, ground: groundFx, items };
  reviveRB(ID);
  let dead = 0; setInterval(() => { const e = rbs.find(b => b.id === ID); if (!e?.dead) dead = 0; else if (++dead > 6) { dead = 0; reviveRB(ID); } }, 1000);   // 打倒 6 秒後自己回來，方便一直試
}
