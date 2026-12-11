/* ================= 開發用：刻印測試場 =================
   打開 http://localhost:5173/?lab 就直接進遊戲，不用從頭玩：
   · 主角打不死、體力 / 藥水無限
   · 跟 ?test 一樣全開：地圖、地名、營火（可以傳送）、背包有全部武器、星狼、4 格飾品欄
   · 畫面上方一排按鈕：換刻印、換武器、叫怪（一群小怪 / 精英 / 打不死的沙包 / 會打人的沙包）、傳送到任一隻 Boss 的結界外面（那隻 Boss 會復活、血補滿）、換流派飾品、鐵匠（直接打開刻印分頁）
   · **不會存檔**（G.lab = true 時 game/save.ts 的 save / clearSave 什麼都不做），你的存檔格完全不動
   只有開發模式（npm run dev）才會載入這個檔案（main.ts 用 import.meta.env.DEV 判斷），上線的版本裡沒有它。 */
import { PARTS, SRAIN, makeStar, makeStarRain } from '../data/stars';
import { G } from '../core/state';
import { perf } from '../render/isoState';
import { setRoughCliffs, stand } from '../render/three3d';
import { gpuGround } from '../render/gpuGround';
let US: typeof import('./usurper') | null = null;                        // 蝕星篡奪者（載入好之後直接呼叫，選單一選就生效）
const BILLN = () => ({ half: '立牌：半立', up: '立牌：直立', cam: '立牌：面向鏡頭' })[stand.mode];
import { cliffOpt } from '../render/cliff3d';
import { rr } from '../core/util';
import { INV_MAX, WT, makeSeal, makeWeapon } from '../data/items';
import { SEAL_COST } from '../data/forge';
import { NPCS } from '../world/towns';
import { openShop } from '../ui/shop';
import { WFXD, fxOf } from '../game/weaponFx';
import { makeEnemy } from '../game/enemies';
import { recalc } from '../game/player';
import { RBDEF, rbs, reviveRB } from '../world/regionBoss';
import { resetBoss, reviveWolf } from '../game/boss';
import { makeUnique, makeUniqueGear } from '../data/items';
import { UG, UQ, UQSIG } from '../data/uniques';
import { LOAD_TIERS, effLines } from '../data/gear';
import { toast } from '../ui/hud';
import { openAll } from './test';
import { collides } from '../game/collision';
import { solidT, tileAt } from '../world/gen';
import { ARENA, TS, BIG } from '../world/map';

const SEALS: [string, string][] = [['bleed', '出血'], ['burn', '燃燒'], ['frost', '寒霜'], ['shock', '雷鳴'], ['soul', '噬魂'], ['poison', '劇毒'], ['impact', '衝擊'], ['gravity', '引力'], ['mark', '標記'], ['echo', '迴響'], ['star', '星辰'], ['', '無']];
const FOE = { alive: true, timer: 0 };                                  // 假的生怪點：死了不會在這裡重生

export function startLab(startGame: (cont: boolean) => void) {
  G.lab = true;                                                         // 先關掉存檔，startGame 裡的 clearSave / save 才不會動到存檔格
  startGame(false);
  G.me.x -= 150; G.me.y += 10;                                         // 離開營火（站在營火旁按攻擊會變成「休息」）
  setWeapon('sword', 'frost');
  openAll();                                                            // 地圖、營火、全部武器全開（跟 ?test 一樣）
  god();
  starTrinkets();                                                       // 新制飾品：身上一套疾影（金金金紫），背包放各種品質、虹光
  setTimeout(() => { if (!BIG) { pack(); sandbag(); }   /* 新地圖先不要怪：不自動叫練習用的怪，要測再按面板的按鈕 */ toast('刻印測試場：地圖、武器、能力全開，不會存檔，主角打不死', '#c8a8ff'); }, 300);
  panel();
  import('./usurper').then(u => { US = u; u.putUsurper(); });                          // 第 1 幕 Boss 試打：放在重生點附近的空地
}

/* 新制飾品（data/stars.ts）全部拿得到：身上戴疾影 金金金紫（3 階開 3 成），背包有第 4 件金、緋紅、虹光、其他三套全套 */
function starTrinkets() {
  G.me.trinkets = [makeStar('shadow', 'ring', 3), makeStar('shadow', 'pendant', 3), makeStar('shadow', 'crest', 3), makeStar('shadow', 'relic', 2)];
  const give = [makeStar('shadow', 'relic', 3), makeStar('shadow', 'relic', 4), makeStar('shadow', 'ring', 1), ...Object.keys(SRAIN).map(makeStarRain),
    ...['star', 'bone', 'blight'].flatMap((s, i) => PARTS.map((p, j) => makeStar(s, p.k, 1 + (i + j) % 4)))];
  for (const it of give) if (G.me.inv.length < INV_MAX) G.me.inv.push(it);
  recalc(G.me);
}
let labLoad = -1;                                                       // -1 = 照裝備自動算；0~3 = 強制負重段位（方便在 ?lab 測輕盈 / 普通 / 沉重 / 超重翻滾）
/* 打不死：每一幀補滿血、體力、藥水；真的倒下了（一擊超過最大生命）就馬上扶起來 */
function god() {
  const tick = () => { const pl = G.me; if (pl) { if (pl.dead) pl.dead = false; pl.hp = pl.maxHp; pl.st = pl.maxSt; pl.pot = Math.max(pl.pot, 3); if (labLoad >= 0) pl.loadTier = labLoad; } for (const e of bags) if (e.hp > 0) e.hp = e.maxHp; else bags.delete(e); requestAnimationFrame(tick); };
  tick();
}

function setWeapon(type: string, fx: string) {
  if (type.startsWith('uq:')) { const k = type.slice(3); G.me.weapon = makeUnique(k); recalc(G.me); G.me.skillCd = 0; refresh(); toast(UQ[k].name + '・' + UQSIG[k].n + '：' + UQSIG[k].d, UQSIG[k].cols[1], true); return; }   // 獨特武器（沒有刻印，有招牌）
  G.me.weapon = makeWeapon(type, 0, fx || undefined); recalc(G.me); G.me.skillCd = 0;
  refresh();
}
const near = (d: number) => { const a = rr(0, Math.PI * 2); return [G.me.x + Math.cos(a) * d, G.me.y + Math.sin(a) * d]; };
function add(kind: string, x: number, y: number, sp = FOE) { const e = makeEnemy(kind, 3, x, y, sp); G.enemies.push(e); return e; }
/* 一群小怪擠在一起：雷鳴要旁邊有別的怪才會跳電；噬魂要打死才看得到魂飛回來 */
function pack() { const [cx, cy] = near(70); for (let i = 0; i < 5; i++) add(i % 2 ? 'wolf' : 'slime', cx + rr(-14, 14), cy + rr(-14, 14)); }
function elite() { const [x, y] = near(70); add('skel', x, y, { ...FOE, elite: true } as any); }
/* 沙包：打不死（每一幀補滿血），用來看累積圖示慢慢變滿、爆發、凍成冰塊、身上一直燒 */
const bags = new Set<any>();
/* 流派：戴到第一格飾品（沒有就拿掉）。核心六件 + 原本就有的三件流派飾品 */
const BUILDS: [string, string][] = [['', '流派：無'], ['ghostveil', '閃避・殘影之紗'], ['ragethorn', '反傷・怒棘之心'], ['thirstfang', '吸血・渴血之牙'], ['plaguevial', '異常・瘟疫之瓶'],
  ['hawkplume', '暴擊・鷹隼之羽'], ['giantheart', '重擊・巨人的心臟'], ['shadowbell', '月影之鈴'], ['bloodpact', '血契之戒'], ['knightoath', '守光騎士的誓言']];
function setBuild(k: string) { G.me.trinkets[0] = k && UG[k] ? makeUniqueGear(k) : null; recalc(G.me); if (k) toast(UG[k].name + '：' + effLines(UG[k].eff).join('；'), '#c8a8ff', true); }
/* 會打人的沙包：練完美閃避（要戴殘影之紗，攻擊打到前一瞬間翻滾）、存怒氣 */
function brute() { const [x, y] = near(50); const e = add('skel', x, y); e.maxHp = e.hp = 300; e.dmg = 6; bags.add(e); }
function sandbag() { const [x, y] = near(55); const e = add('golem', x, y); e.maxHp = e.hp = 300; e.dmg = 1; bags.add(e); }   // 血量正常（出血爆的 15% 才是真的大小），每一幀補滿
/* 鐵匠：背包補上每種刻印各一個、一把沒刻印的長劍、夠用的星砂，然後打開鐵匠的「刻印」分頁 */
function smith() {
  for (const [k] of SEALS) if (k && !G.me.inv.some(it => it.slot === 'seal' && it.fx === k) && G.me.inv.length < INV_MAX) G.me.inv.push(makeSeal(k));
  if (G.me.inv.length < INV_MAX) G.me.inv.push(makeWeapon('sword'));
  G.me.mats[SEAL_COST.mat] = Math.max(G.me.mats[SEAL_COST.mat] || 0, SEAL_COST.n * 10);
  openShop(NPCS.find(n => n.smith), 'seal');
}
function clearFoes() { G.enemies = []; }                              // 全部清掉（野外的怪走遠再回來會自己長回來）
/* ---- 去 Boss 前：選一隻 Boss → 牠復活（打倒過也會回來、血補滿）→ 傳送到牠的結界外面（不會直接開打） ----
   從 Boss 站的位置沿著能走的地板往外找（廣度優先），第一個走出結界的位置就是落點
   → 一定跟 Boss 是連通的（地城 Boss = 停在 Boss 房的門外），不會掉進牆裡或隔壁房間 */
type BossPick = { id: string; name: string; lv: number; group: string; x: number; y: number; inside: (x: number, y: number) => boolean };
function bossList(): BossPick[] {
  const out: BossPick[] = [];
  for (const d of Object.values(RBDEF) as any[]) out.push({ id: d.id, name: d.name || d.id, lv: d.lv, group: d.dg ? '地城 Boss' : d.region ? '區域 Boss' : '主線 Boss',
    x: d.x, y: d.y, inside: (x, y) => Math.hypot(x - d.x, y - d.y) < d.R + 28 });   // 結界 = 半徑 R（Boss 區多算 8 px），再多留一點距離
  const ax = (ARENA.x0 + ARENA.x1 + 1) / 2 * TS, ay = (ARENA.y0 + ARENA.y1 + 1) / 2 * TS;   // 狼王：巢穴是一整塊方形
  out.push({ id: 'wolf', name: '狼王', lv: 0, group: '主線 Boss', x: ax, y: ay,
    inside: (x, y) => x > (ARENA.x0 - 2) * TS && x < (ARENA.x1 + 3) * TS && y > (ARENA.y0 - 2) * TS && y < (ARENA.y1 + 3) * TS });
  return out.sort((p, q) => p.lv - q.lv);
}
function outsideOf(b: BossPick): [number, number] | null {
  const sx = Math.floor(b.x / TS), sy = Math.floor(b.y / TS), seen = new Set<number>([sy * 4096 + sx]), q: number[][] = [[sx, sy]];
  for (let i = 0; i < q.length && i < 60000; i++) { const [tx, ty] = q[i], x = tx * TS + 8, y = ty * TS + 8;
    if (!b.inside(x, y) && !collides(x, y, 7)) return [x, y];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = tx + dx, ny = ty + dy, k = ny * 4096 + nx;
      if (seen.has(k) || solidT(tileAt(nx, ny))) continue; seen.add(k); q.push([nx, ny]); } }
  return null;
}
function toBoss(id: string) {
  const b = bossList().find(b => b.id === id); if (!b) return;
  const at = outsideOf(b); if (!at) { toast('找不到 ' + b.name + ' 外面能站的地方', '#ff8a8a'); return; }
  if (id === 'wolf') reviveWolf(); else { reviveRB(id); if (G.B && !G.bossDead && G.B.state !== 'sleep') resetBoss(); }   // 狼王打到一半就跑去別隻：狼王也回去睡
  const pl = G.me; pl.x = at[0]; pl.y = at[1]; pl.kx = pl.ky = 0; pl.face = Math.atan2(b.y - pl.y, b.x - pl.x); pl.flip = b.x < pl.x;
  G.enemies = G.enemies.filter(e => e.rb || e.boss);                    // 原本身邊叫出來的怪清掉
  toast(b.name + '復活了，你在結界外面，往前走就會開打', '#c8a8ff');
}

let bar: HTMLDivElement;
function refresh() {
  if (!bar) return; const fx = fxOf(G.me.weapon) || '';
  bar.querySelectorAll<HTMLButtonElement>('[data-fx]').forEach(b => b.classList.toggle('on', b.dataset.fx === fx));
  const sel = bar.querySelector<HTMLSelectElement>('select.w'); if (sel) sel.value = G.me.weapon.uq ? 'uq:' + G.me.weapon.uq : G.me.weapon.type;
}
function panel() {
  bar = document.createElement('div'); bar.id = 'labBar';
  bar.innerHTML = `<style>
    #labBar{position:fixed;top:6px;left:0;right:0;margin:0 auto;width:fit-content;z-index:50;display:flex;flex-wrap:wrap;gap:4px;justify-content:center;align-items:center;
      max-width:min(820px,calc(100vw - 32px));padding:6px;border-radius:8px;background:rgba(14,11,20,.86);border:1px solid #6a4ad0;font:12px system-ui,sans-serif;color:#f1e7d0}
    #labBar button,#labBar select{font:inherit;color:inherit;background:#2a2040;border:1px solid #4a3a70;border-radius:5px;padding:4px 7px;cursor:pointer}
    #labBar button.on{background:#6a4ad0;border-color:#c8a8ff}
    #labBar .sep{width:1px;height:18px;background:#4a3a70}
    #labBar.min > :not(.keep){display:none}
  </style>
  <b class="keep" style="color:#c8a8ff">刻印</b>
  ${SEALS.map(([k, n]) => `<button type="button" tabindex="-1" data-fx="${k}" style="${k ? 'color:' + WFXD[k].c : ''}">${n}</button>`).join('')}
  <span class="sep"></span>
  <select class="w" tabindex="-1">${Object.keys(WT).map(k => `<option value="${k}">${WT[k].name}</option>`).join('')}<optgroup label="獨特武器">${Object.keys(UQSIG).map(k => `<option value="uq:${k}">${UQ[k].name}・${UQSIG[k].n}</option>`).join('')}</optgroup></select>
  <span class="sep"></span>
  <button type="button" tabindex="-1" data-a="pack">一群小怪</button>
  <button type="button" tabindex="-1" data-a="elite">精英</button>
  <button type="button" tabindex="-1" data-a="bag">沙包</button>
  <button type="button" tabindex="-1" data-a="brute">會打人的沙包</button>
  <button type="button" tabindex="-1" data-a="clear">清掉怪</button>
  <span class="sep"></span>
  <select class="b" tabindex="-1">${BUILDS.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>
  <select class="ld" tabindex="-1"><option value="-1">負重：自動</option>${LOAD_TIERS.map((T, i) => `<option value="${i}">負重：${T.n}（滾速 ${Math.round(T.rollSpd * 100)}% / 硬直 ${T.roll}s）</option>`).join('')}</select>
  <button type="button" tabindex="-1" data-a="usurper" style="color:#e6c8fa">蝕星篡奪者</button>
  <button type="button" tabindex="-1" data-a="usurper2" style="color:#e6c8fa">直接看二階段</button>
  <select tabindex="-1" class="um"><option value="">他的招：自己選</option><option value="rain">只放晶雨</option><option value="bolt">只放晶彈</option><option value="halo">只放光環飛刃</option><option value="beam">只放星光旋掃</option><option value="dash">二階段：只放晶翼突進</option><option value="throw">二階段：只放斷杖飛擲</option><option value="cleave">二階段：只放六翼連劈</option><option value="claw">二階段：只放連爪三段</option><option value="spin">二階段：只放迴身翼掃</option><option value="storm">二階段：只放星雨突襲</option></select>
  <select tabindex="-1" class="boss"><option value="">去 Boss 前…</option>${(() => { const L = bossList(), G2 = ['主線 Boss', '區域 Boss', '地城 Boss'];
    return G2.map(g => `<optgroup label="${g}">` + L.filter(b => b.group === g).map(b => `<option value="${b.id}">${b.name}</option>`).join('') + '</optgroup>').join(''); })()}</select>
  <span class="sep"></span>
  <button type="button" tabindex="-1" data-a="cliff" class="${cliffOpt.rough ? 'on' : ''}">${cliffOpt.rough ? '懸崖：不規則' : '懸崖：方正'}</button><button type="button" tabindex="-1" data-a="bill" class="${stand.mode !== 'cam' ? 'on' : ''}">${BILLN()}</button><span class="perf" style="font-variant-numeric:tabular-nums;opacity:.85"></span>
  <button type="button" tabindex="-1" data-a="smith">鐵匠・刻印</button>
  <button type="button" tabindex="-1" data-a="min" class="keep">－</button>`;
  document.body.appendChild(bar);
  { const pe = bar.querySelector<HTMLElement>('.perf'); let n = 0, t = performance.now();   // 效能：每秒幾幀、畫一幀幾毫秒（16.7ms = 60 幀的上限）
    const cnt = () => { n++; requestAnimationFrame(cnt); }; requestAnimationFrame(cnt);
    let wn = 0;
    setInterval(() => { const now = performance.now(), fps = n * 1000 / (now - t); n = 0; t = now; const ms = perf.render;
      pe.textContent = Math.round(fps) + ' 幀 · 畫面 ' + ms.toFixed(1) + 'ms' + (perf.calls ? ' · 繪圖 ' + perf.calls + ' 次 · 擷取 ' + perf.cap.toFixed(1) + ' / 新圖 ' + perf.up.toFixed(2) + 'MB / 3D ' + perf.gl.toFixed(1) + 'ms（' + perf.ents + ' 個）' : ''); const w = perf.worst; if (perf.calls) pe.textContent += ' ｜ 最卡 ' + w.ms.toFixed(0) + 'ms（擷取 ' + w.cap.toFixed(0) + ' / 新圖 ' + w.up.toFixed(1) + 'MB / 3D ' + w.gl.toFixed(0) + ' / 烤地面 ' + w.bake.toFixed(0) + ' / 新地形 ' + w.tb.toFixed(0) + (w.sh ? ' / 重畫影子' : '') + '，' + w.ents + ' 個、光 ' + w.lights + '）' + (gpuGround.compileMs ? ' ｜ 地面著色器 ' + gpuGround.compileMs + 'ms' : ''); if (++wn % 4 === 0) perf.worst = { ms: 0, cap: 0, up: 0, gl: 0, ents: 0, lights: 0, bake: 0, tb: 0, sh: 0 };
      pe.style.color = ms > 12 ? '#ff8a8a' : ms > 8 ? '#ffd27a' : '#9affb0'; }, 500); }
  const stop = (ev: Event) => ev.stopPropagation();                    // 點按鈕不要變成搖桿 / 攻擊
  for (const t of ['pointerdown', 'touchstart', 'mousedown']) bar.addEventListener(t, stop);
  bar.addEventListener('click', ev => {
    const b = (ev.target as HTMLElement).closest('button'); if (!b) return; b.blur();
    if (b.dataset.fx !== undefined && !G.me.weapon.uq) setWeapon(G.me.weapon.type, b.dataset.fx);   // 獨特武器不能裝刻印
    const a = b.dataset.a;
    if (a === 'pack') pack(); else if (a === 'elite') elite(); else if (a === 'bag') sandbag(); else if (a === 'brute') brute(); else if (a === 'clear') clearFoes(); else if (a === 'smith') smith(); else if (a === 'usurper') toBoss('usurper'); else if (a === 'usurper2') { toBoss('usurper'); US?.goHalf(); }
    else if (a === 'bill') { stand.mode = ({ half: 'up', up: 'cam', cam: 'half' } as const)[stand.mode]; b.classList.toggle('on', stand.mode !== 'cam'); b.textContent = BILLN(); }   // 3D 立牌：半立 → 直立 → 面向鏡頭（docs/11-30討論.md）
    else if (a === 'cliff') { setRoughCliffs(!cliffOpt.rough); b.classList.toggle('on', cliffOpt.rough); b.textContent = cliffOpt.rough ? '懸崖：不規則' : '懸崖：方正'; }   // 3D 懸崖：方正方塊 ↔ 岩壁 + 石頭
    else if (a === 'min') { bar.classList.toggle('min'); b.textContent = bar.classList.contains('min') ? '＋' : '－'; }
  });
  const sel = bar.querySelector<HTMLSelectElement>('select.w'); sel.addEventListener('change', () => { setWeapon(sel.value, fxOf(G.me.weapon) || ''); sel.blur(); });
  const bs = bar.querySelector<HTMLSelectElement>('select.b'); bs.addEventListener('change', () => { setBuild(bs.value); bs.blur(); });
  const lds = bar.querySelector<HTMLSelectElement>('select.ld'); lds.addEventListener('change', () => { labLoad = Number(lds.value); if (labLoad < 0) { recalc(G.me); toast('負重恢復依裝備計算（目前：' + LOAD_TIERS[G.me.loadTier ?? 1].n + '）', '#c8a8ff'); } else { G.me.loadTier = labLoad; const T = LOAD_TIERS[labLoad]; toast('負重強制切為「' + T.n + '」：' + T.d + '（站穩 ' + T.roll + ' 秒）', T.c, true); } lds.blur(); });
  const um = bar.querySelector<HTMLSelectElement>('select.um'); um.addEventListener('change', () => { US?.onlyMove(um.value); um.blur(); });
  const bo = bar.querySelector<HTMLSelectElement>('select.boss'); bo.addEventListener('change', () => { if (bo.value) toBoss(bo.value); bo.value = ''; bo.blur(); });   // 選完回到「去 Boss 前…」，同一隻可以再選一次
  refresh();
}
