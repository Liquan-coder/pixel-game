// 從 menus.ts 拆出來的（只搬位置，邏輯沒改）
import { $, onTap } from '../../core/util';
import { HERO, HERO_W } from '../../art/hero';
import { G } from '../../core/state';
import { WT, slotOf, armorStats, effOf, INV_MAX, RAR, ICON_URL, itemName, SLOTN, gearValue } from '../../data/items';
import { drawWeapon } from '../../art/weapon';
import { T_SLOTS_MAX, MAIN_BOSSES, fmtW, LOAD_TIERS, effLines } from '../../data/gear';
import { rbDead } from '../../world/regionBoss';
import { type Item } from '../../types';
import { curEq, calcStats, level, recalc } from '../../game/player';
import { reqOf, unmet, atkSplit, ATTR_NAME, ATTR_BASE, ATTRS } from '../../data/attrs';
import { WFXD, fxOf } from '../../game/weaponFx';
import { UQSIG } from '../../data/uniques';
import { coinChip, soulChip, hudIcon, setMenu, toast, openMenu } from '../hud';
import { MAT_KEYS, ORE_URL, MATS } from '../../data/forge';
import { sfx } from '../../core/audio';
import { save } from '../../game/save';
import { itemCard, reqLine, statRows } from './card';
let bagFilter = 'all';
function keyTile(cls, name, k, now, nxt, fmt = v => String(v)) {        // 三個大數字（有預覽時顯示變化）
  const d = nxt ? nxt[k] - now[k] : 0;
  return '<div class="' + cls + '"><small>' + name + '</small><b>' + fmt(nxt ? nxt[k] : now[k]) + '</b>' + (d ? '<span class="' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲' : '▼') + Math.abs(d) + '</span>' : '') + '</div>';
}
function drawDoll() {                                                   // 中間的角色：站姿 + 拿著現在的武器（3 倍大）
  const cv = $<HTMLCanvasElement>('doll'), g = cv.getContext('2d'), S = 3; g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(26 * S, 64 * S, 13 * S, 3 * S, 0, 0, Math.PI * 2); g.fill();
  const body = HERO.walk[0]; g.drawImage(body.n, 0, 0, HERO_W * S, body.h / (body.w / HERO_W) * S);
  const type = G.me.weapon.type, ranged = WT[type].ranged, ang = type === 'bow' || type === 'elfbow' ? .5 : ranged ? -Math.PI / 2 + .35 : -.9, hx = 41 * S, hy = 44.5 * S;
  if (type === 'wolfblade') drawWeapon(g, 'wolfblade', 11.5 * S, 48.5 * S, ang + .5, S);
  drawWeapon(g, type, hx, hy, ang, S);
  const hs = HERO.hand; g.drawImage(hs.n, 39, 38, 5, 6, hx - 2.5 * S, hy - 2.5 * S, 5 * S, 6 * S);
}
/** 飾品欄開放幾格：一開始 2 格，打倒 2 隻主線 Boss（含狼王）→ 3 格，4 隻 → 4 格 */
export function tSlots() { if (G.lab) return T_SLOTS_MAX; const n = MAIN_BOSSES.filter(id => rbDead.has(id)).length + (G.bossDead ? 1 : 0); return Math.min(T_SLOTS_MAX, 2 + (n >= 2 ? 1 : 0) + (n >= 4 ? 1 : 0)); }
type Sel = { where: 'bag' | 'eq'; it: Item; slot?: string; ti?: number } | null;
function selected(): Sel {
  const id = G.selItem; if (id == null) return null;
  const b = G.me.inv.find(x => x.id === id); if (b) return { where: 'bag', it: b };
  if (G.me.weapon && G.me.weapon.id === id) return { where: 'eq', it: G.me.weapon, slot: 'weapon' };
  if (G.me.armor && G.me.armor.id === id) return { where: 'eq', it: G.me.armor, slot: 'armor' };
  const ti = G.me.trinkets.findIndex(t => t && t.id === id); if (ti >= 0) return { where: 'eq', it: G.me.trinkets[ti], slot: 'trinket', ti };
  return null;
}
/** 換上這件之後的裝備（給預覽用）。飾品：放進第一個空格；滿了就換掉第一格 */
function eqWith(it: Item) {
  const e = curEq(G.me), sl = slotOf(it), out = { weapon: e.weapon, armor: e.armor, trinkets: e.trinkets.slice() };
  if (sl === 'weapon') out.weapon = it; else if (sl === 'armor') out.armor = it;
  else if (sl === 'trinket') { const n = tSlots(), k = out.trinkets.slice(0, n).findIndex(t => !t); out.trinkets[k >= 0 ? k : 0] = it; }
  return out;
}
/* 左上的「選中物品」卡：圖示、名字、一行重點（換上後的變化）。沒有按鈕：裝備 = 點發亮的欄位、取消 = 再點一次、分解 = 右上角的按鈕 */
function statDiff(now, nx) {                                            // 換上後變了什麼：攻擊 +5、暴擊 +3%
  const out = [], pct = (k: string) => k === 'ls' || k === 'aspd' || k === 'cdr' || k === 'defRed';
  for (const [n, k] of [['生命', 'maxHp'], ['攻擊', 'atk'], ['防禦', 'def'], ['體力', 'maxSt'], ['暴擊', 'crit'], ['減傷', 'defRed'], ['吸血', 'ls'], ['攻速', 'aspd'], ['冷卻', 'cdr']]) {
    const d = nx[k] - now[k]; if (Math.abs(d) < 1e-6) continue;
    const v = pct(k) ? Math.round(Math.abs(d) * 100) + '%' : k === 'crit' ? Math.abs(d) + '%' : String(Math.round(Math.abs(d)));
    out.push('<span class="' + (d > 0 ? 'up' : 'down') + '">' + n + ' ' + (d > 0 ? '+' : '−') + v + '</span>'); }
  if (Math.abs(nx.load - now.load) > 1e-6) { const up = nx.load > now.load, tc = nx.loadTier !== now.loadTier;      // 負重：變重是紅字；換段直接寫出效果
    out.push('<span class="' + (up ? 'down' : 'up') + '">負重 ' + (up ? '+' : '−') + fmtW(Math.abs(nx.load - now.load)) + (tc ? '（' + LOAD_TIERS[now.loadTier].n + ' → ' + LOAD_TIERS[nx.loadTier].n + '：' + LOAD_TIERS[nx.loadTier].d + '）' : '') + '</span>'); }
  return out.length ? out.join('，') : '<span>基本數值不變</span>';
}
/* 負重條：三個大數字下面一整排。寫「負重 19 / 30 · 普通」+ 這一段的效果；有預覽時顯示換上後的樣子（變重 = 紅字） */
function loadBar(now, nx) {
  const v = nx || now, T = LOAD_TIERS[v.loadTier], up = nx && nx.load > now.load + 1e-6, dn = nx && nx.load < now.load - 1e-6, tc = nx && nx.loadTier !== now.loadTier;
  return '<div class="loadbar"><div class="lh"><small>負重</small><b style="color:' + T.c + '">' + fmtW(v.load) + ' / ' + fmtW(v.loadCap) + ' · ' + T.n + '</b>' +
    (up || dn ? '<span class="' + (up ? 'down' : 'up') + '">' + (up ? '▲' : '▼') + fmtW(Math.abs(nx.load - now.load)) + '</span>' : '') + '</div>' +
    '<div class="lt"><i style="width:' + Math.min(100, v.load / v.loadCap * 100) + '%;background:' + T.c + '"></i><u style="left:30%"></u><u style="left:70%"></u></div>' +
    '<div class="ld">' + (tc ? '<span class="' + (up ? 'down' : 'up') + '">' + LOAD_TIERS[now.loadTier].n + ' → ' + T.n + '：</span>' : '') + T.d + (v.loadTier >= 2 ? '　<small>（耐力越高，能背越重）</small>' : '') + '</div></div>';
}
function selSummary(sel, now, pv) {
  const it = sel.it, sl = slotOf(it), r = reqOf(it), bad = sl === 'weapon' || sl === 'armor' ? unmet(G.me, it) : [];
  if (bad.length) {                                                     // 裝不上 → 不做換裝預覽：秀能力夠了之後的數值（跟身上那件比），再說差多少
    const d = (a: number, b: number) => a > b ? ' <span class="up">▲' + (a - b) + '</span>' : a < b ? ' <span class="down">▼' + (b - a) + '</span>' : '';
    const head = sl === 'weapon' ? (A => '攻擊 ' + A.total + d(A.total, atkSplit(G.me, G.me.weapon).total))(atkSplit(G.me, it)) : (A => '防禦 ' + A.def + d(A.def, armorStats(G.me.armor)?.def || 0))(armorStats(it));
    return head + ' · ' + bad.map(k => '<span class="down">' + ATTR_NAME[k] + '還差 ' + (r[k] - (G.me[k] ?? ATTR_BASE)) + ' 點</span>').join('，');
  }
  if (pv) return statDiff(now, pv);
  if (sl === 'weapon') { const A = atkSplit(G.me, it); return '攻擊 ' + A.total + ' · ' + WT[it.type].trait; }
  if (sl === 'armor') { const A = armorStats(it); return '防禦 ' + A.def + ' · 生命 +' + A.hp; }
  if (sl === 'trinket') return '<span>飾品</span>';
  return '<span>拿去村莊的鐵匠，敲到武器上才有效果</span>';
}
/* 選中卡直接寫出這件的效果（不用點問號）：刻印、飾品 / 防具的特殊效果（像「打倒敵人時回復 4% 生命」這種不會改數值的，上面那行看不到） */
function selEffect(it: Item) {
  const sl = slotOf(it), line = (h: string) => '<div class="seleff">' + h + '</div>';
  if (sl === 'seal') { const F = WFXD[it.fx]; return F ? line(F.d) : ''; }
  if (sl === 'weapon') { const S = it.uq && UQSIG[it.uq]; if (S) return line('<b style="color:' + S.cols[1] + '">' + S.n + '</b>：' + S.d);   // 獨特武器：招牌
    const fx = fxOf(it); return fx ? line('<b style="color:' + WFXD[fx].c + '">' + WFXD[fx].n + '</b>：' + WFXD[fx].d) : ''; }
  const ls = effLines(effOf(it)); return ls.length ? line(ls.join('，')) : '';
}
let salvArm = 0;                                                         // 分解要按兩次（強化過 / 刻印 / 獨特的那種）：按過一次的那一件
/* 批量分解：按住背包裡的東西 0.6 秒進入，之後點一下 = 勾 / 取消勾；右上角的按鈕一次分解勾起來的全部 */
let batch: Set<number> | null = null, batchArm = false;
const batchItems = () => batch ? G.me.inv.filter(it => batch.has(it.id)) : [];
export function startBatch(id: number) { batch = new Set([id]); batchArm = false; G.selItem = null; salvArm = 0; renderInv(); }
export function renderInv() {
  $('invCount').textContent = G.me.inv.length + '/' + INV_MAX; $('invGold').innerHTML = coinChip(G.me.gold); $('invSouls').innerHTML = soulChip(G.me.souls);
  const eq = curEq(G.me), sel = selected(), bagIt = sel && sel.where === 'bag' ? sel.it : null, nSlots = tSlots();
  // 左欄：上面是選中的物品（有選才出現）＋ 按鈕；下面一直是角色數值（選了背包的東西 → 顯示換上後的變化）
  const info = $('cInfo'), keepY = info.querySelector('.cscroll')?.scrollTop || 0;
  const now = calcStats(G.me, eq), sl = sel ? slotOf(sel.it) : '', pv = bagIt && sl !== 'seal' && !(sl !== 'trinket' && unmet(G.me, bagIt).length) ? calcStats(G.me, eqWith(bagIt)) : null;
  if (sel && salvArm && salvArm !== sel.it.id) salvArm = 0;
  if (!sel || sel.it.id !== lastSelId) infoMode = false;                  // 換選別件 → 回到數值
  const R = sel ? RAR[sel.it.rarity] : null, U = sel && sel.it.uq;
  const head = sel ? '<div class="selcard" style="border-color:' + R.c + '"><button type="button" class="sico' + (infoMode ? ' on' : '') + '" data-act="info" aria-label="說明"><img alt="" src="' + ICON_URL[sel.it.type] + '"><i>' + (infoMode ? '↩' : '?') + '</i></button><div class="selmid"><div class="selname"><b style="color:' + R.c + '">' + itemName(sel.it) + '</b><i>' + (U ? '獨特' : SLOTN[sl]) + '</i></div>' +
    '<div class="selsum">' + selSummary(sel, now, pv) + '</div>' + (infoMode ? '' : selEffect(sel.it) + reqLine(sel.it)) + '</div></div>'
    : batch ? batchCard() : '';
  info.innerHTML = head + '<div class="cscroll">' + (sel && infoMode ? itemCard(sel.it, null, 'det') :   // 「說明」：這件的刻印、技能、需求、背景故事（取代下面的數值，不用往下捲）
    '<div class="keystats">' + keyTile('hp', '生命', 'maxHp', now, pv) + keyTile('atk', '攻擊', 'atk', now, pv) + keyTile('df', '防禦', 'def', now, pv) + '</div>' + loadBar(now, pv) +
    '<div class="cbox"><div class="lbl">詳細屬性</div><div class="stattbl">' + statRows(now, pv) + '</div></div>' +
    '<div class="cbox"><div class="lbl">能力值<small class="lvhint">在營火用魂晶升級</small></div><div id="attrList">' + ATTRS.map(a => '<div class="attr" title="' + a.d + '"><span>' + a.n + '</span><div class="bar2"><i style="width:' + Math.min(100, G.me[a.k] / 40 * 100) + '%"></i></div><b>' + G.me[a.k] + '</b></div>').join('') + '</div></div>') + '</div>';
  const sc = info.querySelector('.cscroll'); if (sc && sel && sel.it.id === lastSelId) sc.scrollTop = keepY; lastSelId = sel ? sel.it.id : null;
  $('dollLv').textContent = 'Lv ' + level(G.me); drawDoll();
  // 中間：武器、防具、4 個飾品欄（還沒開放的鎖著）
  const drop = dropTargets(sel, nSlots);
  const slotBtn = (it: Item | null, key: string, label: string, locked = false) => locked
    ? '<div class="eqslot lock" title="打倒更多主線 Boss 解鎖"><div class="ph0">🔒</div><small>' + label + '</small><span>未開放</span></div>'
    : '<button type="button" class="eqslot' + (it && G.selItem === it.id ? ' sel' : '') + (drop.has(key) ? ' drop' : '') + (sealOn(it) ? ' sl' : '') + (it && unmet(G.me, it).length ? ' bad' : '') + '" data-eq="' + key + '"' + (it ? ' style="border-color:' + RAR[it.rarity].c + '"' : '') + '>' +
      (it ? '<img alt="" src="' + ICON_URL[it.type] + '">' + sealBadge(it) : '<div class="ph0">＋</div>') + '<small>' + label + '</small><span' + (it ? ' style="color:' + RAR[it.rarity].c + '"' : '') + '>' + (it ? itemName(it) : '空') + '</span></button>';
  $('eqSlots').innerHTML = slotBtn(eq.weapon, 'weapon', '武器') + slotBtn(eq.armor, 'armor', '防具') + '<div class="eqgap"></div>' +
    [0, 1, 2, 3].map(i => slotBtn(eq.trinkets[i], 't' + i, '飾品 ' + (i + 1), i >= nSlots)).join('');
  // 右邊：背包（或素材清單）
  for (const b of document.querySelectorAll<HTMLElement>('#bagTabs button')) b.classList.toggle('on', b.dataset.f === bagFilter);
  // 右上角的按鈕：平常是空的；點了背包裡的東西 → 分解這一件；點了身上的防具 / 飾品 → 脫下；點了武器 → 空的（不能空手，要換就點背包裡的另一把）；批量模式 → 分解勾起來的全部
  const sb = $('salvAll') as HTMLButtonElement, B = batchItems(), off = !batch && sel && sel.where === 'eq' && sel.slot !== 'weapon';
  sb.hidden = !batch && !bagIt && !off; sb.disabled = batch ? !B.length : !!off && !canUnequip(sel); sb.classList.toggle('salv', !off);
  sb.classList.toggle('arm', batch ? batchArm : !!bagIt && salvArm === bagIt.id);
  sb.innerHTML = batch ? (!B.length ? '勾選要分解的' : batchArm ? '確定分解 ' + B.length + ' 件？' : '分解 ' + B.length + ' 件 ' + gainHtml(B))
    : off ? (canUnequip(sel) ? '脫下' : '背包滿了') : bagIt ? (salvArm === bagIt.id ? '確定分解？' : '分解 ' + gainHtml([bagIt])) : '';
  if (bagFilter === 'mat') { $('bagGrid').innerHTML = '<div class="matlist">' + MAT_KEYS.map(k => '<div class="matrow"><img alt="" src="' + ORE_URL[k] + '"><span style="color:' + MATS[k].c + '">' + MATS[k].n + '<small>' + MATS[k].d + '</small></span><b>' + (G.me.mats[k] || 0) + '</b></div>').join('') + '</div>'; return; }
  const list = G.me.inv.map((it, i) => ({ it, i })).filter(o => bagFilter === 'all' || slotOf(o.it) === bagFilter);
  const cells = list.map(({ it, i }) => '<button type="button" class="slot' + (G.selItem === it.id ? ' sel' : '') + (batch && batch.has(it.id) ? ' pick' : '') + (unmet(G.me, it).length ? ' bad' : '') + (sealOn(it) ? ' sl' : '') + '" data-i="' + i + '" style="border-color:' + RAR[it.rarity].c + '" aria-label="' + it.name + '"><img alt="" src="' + ICON_URL[it.type] + '">' + sealBadge(it) + '<i style="color:' + RAR[it.rarity].c + '">' + badge(it) + '</i></button>');
  const blank = drop.has('bag') ? '<button type="button" class="slot blank drop" data-drop="1" aria-label="卸下"></button>' : '<div class="slot blank"></div>';
  if (bagFilter === 'all') while (cells.length < INV_MAX) cells.push(blank);   // 空格子也全部畫出來（100 格，往下捲），一眼看出背包還剩多少
  else if (drop.has('bag')) cells.push(blank);                                // 篩選中：多放一個空格讓你卸下
  $('bagGrid').innerHTML = cells.length ? cells.join('') : '<div class="empty">這一類還沒有東西。</div>';
}
let lastSelId = null, infoMode = false;                                 // infoMode = 左欄顯示物品說明（不是數值）
/* 點一下選、再點目標放進去：選了背包裡的東西 → 能放的欄位發亮；選了身上的防具 / 飾品 → 背包空格發亮（卸下） */
const canUnequip = (sel) => !!sel && sel.where === 'eq' && sel.slot !== 'weapon' && G.me.inv.length < INV_MAX;   // 武器不能空手
function dropTargets(sel, nSlots: number) {
  const out = new Set<string>(); if (!sel) return out;
  if (sel.where === 'bag') { const sl = slotOf(sel.it);
    if (sl === 'weapon' || sl === 'armor') out.add(sl);
    else if (sl === 'trinket') for (let i = 0; i < nSlots; i++) out.add('t' + i); }
  else if (canUnequip(sel)) out.add('bag');
  return out;
}
/* 武器右上角的小刻印：裝了哪種刻印（外框是那種刻印的顏色）。獨特武器的效果是本身的，不算 */
const sealOn = (it: Item | null) => !!it && slotOf(it) === 'weapon' && !!it.fx && !it.uq;
const sealBadge = (it: Item) => sealOn(it) ? '<img class="sealb" alt="" title="' + WFXD[it.fx].n + '刻印" src="' + ICON_URL.seal + '" style="border-color:' + WFXD[it.fx].c + '">' : '';
const salvValue = it => Math.round(3 * gearValue(it) * (slotOf(it) === 'weapon' ? .5 : 1));   // 分解拿到的魂晶
const salvGold = it => Math.round(gearValue(it) / 2);                   // 分解也拿一點金幣：賣給商人的一半（要全部的金幣就去賣）
const salvSum = (L: Item[]) => ({ s: L.reduce((a, it) => a + salvValue(it), 0), g: L.reduce((a, it) => a + salvGold(it), 0) });
const gainHtml = (L: Item[]) => { const { s, g } = salvSum(L); return '<span class="gain">' + hudIcon('魂晶') + '+' + s + ' ' + hudIcon('金幣') + '+' + g + '</span>'; };   // 右上角按鈕：魂晶 +18 金幣 +6
const junk = (it: Item) => { const sl = slotOf(it); return (sl === 'weapon' || sl === 'armor') && it.rarity === 0 && !it.up; };   // 批量的「勾沒強化的」：沒強化、沒刻印的一般武器 / 防具
/* 批量分解時左上角的卡：勾了幾件、能拿多少魂晶和金幣（最大的字）＋ 快速勾選 / 離開 */
function batchCard() {
  const B = batchItems(), { s, g } = salvSum(B), b = (act: string, label: string) => '<button type="button" class="sact" data-act="' + act + '">' + label + '</button>';
  return '<div class="selcard batchcard"><div class="selmid"><div class="selname"><b>批量分解</b></div><div class="selsum">點背包裡的東西勾選 / 取消</div>' +
    '<div class="bnums"><span>已選 <b>' + B.length + '</b> 件</span><span>魂晶 <b class="soul">+' + s + '</b></span><span>金幣 <b class="gold">+' + g + '</b></span></div></div>' +
    '<div class="sacts">' + b('bjunk', '勾沒強化的') + b('bclear', '全部取消') + b('bexit', '離開') + '</div></div>';
}
const precious = (it: Item) => !!(it.up || it.uq || it.ug || it.rarity >= 3);   // 分解前要再按一次確認
export const badge = it => (slotOf(it) === 'weapon' || slotOf(it) === 'armor') && it.up ? '+' + it.up : '';    // 背包格子左上角的小字：強化等級
export const matLine = () => MAT_KEYS.map(k => '<span title="' + MATS[k].d + '" style="color:' + MATS[k].c + '">' + MATS[k].n + ' <b>' + (G.me.mats[k] || 0) + '</b></span>').join('');
$('invMenu').addEventListener('click', e => {
  const t = (e.target as HTMLElement).closest('button'); if (!t || (t as HTMLButtonElement).disabled) return;
  if (t.id !== 'salvAll') batchArm = false;
  if (holdFired && t.dataset.i !== undefined) { holdFired = false; return; }       // 剛剛是按住（進批量），放開時的那一下不算點
  if (t.hasAttribute('data-close')) { setMenu(null); return; }
  if (t.dataset.i !== undefined && batch) { const it = G.me.inv[+t.dataset.i]; if (it) { if (batch.has(it.id)) batch.delete(it.id); else batch.add(it.id); } renderInv(); return; }
  if (t.dataset.act && batch) { const a = t.dataset.act;
    if (a === 'bjunk') for (const it of G.me.inv) if (junk(it)) batch.add(it.id);
    if (a === 'bclear') batch.clear();
    if (a === 'bexit') batch = null;
    renderInv(); return; }
  if (batch && t.dataset.eq) return;                                                  // 批量中不能換裝
  if (t.dataset.i !== undefined) { const it = G.me.inv[+t.dataset.i]; G.selItem = it && G.selItem !== it.id ? it.id : null; salvArm = 0; renderInv(); return; }
  if (t.dataset.f) { bagFilter = t.dataset.f; renderInv(); return; }
  const sel = selected(), done = () => { recalc(G.me); G.selItem = null; salvArm = 0; sfx.pick(); renderInv(); save(); };
  const put = (k: string) => {                                                         // 把選著的背包物品放進欄位 k
    const it = sel.it, sl = slotOf(it), idx = G.me.inv.indexOf(it);
    if (sl === 'seal') return;                                                         // 刻印要找鐵匠敲（ui/shop.ts）
    if (sl !== 'trinket' && unmet(G.me, it).length) { toast('能力值不夠，還不能裝備', '#ff8a8a'); return; }
    if (sl === 'trinket') { const ti = +k.slice(1), old = G.me.trinkets[ti]; G.me.inv.splice(idx, 1, ...(old ? [old] : [])); G.me.trinkets[ti] = it; }
    else { const old = G.me[sl]; G.me.inv.splice(idx, 1, ...(old ? [old] : [])); G.me[sl] = it; }   // 換下來的放回原本那一格
    return done(); };
  if (t.dataset.act === 'info' && sel) { infoMode = !infoMode; renderInv(); return; }   // 點選中卡的圖示：說明 ↔ 數值
  if (t.dataset.eq) { const k = t.dataset.eq;
    if (sel && sel.where === 'bag' && dropTargets(sel, tSlots()).has(k)) return put(k);   // 選著背包裡的東西 → 放進這一格
    const it = k === 'weapon' ? G.me.weapon : k === 'armor' ? G.me.armor : G.me.trinkets[+k.slice(1)];
    G.selItem = it && G.selItem !== it.id ? it.id : null; salvArm = 0; renderInv(); return; }
  if (t.dataset.drop && canUnequip(sel)) {                                            // 選著身上的防具 / 飾品 → 點背包空格 = 卸下
    if (sel.slot === 'armor') G.me.armor = null; else G.me.trinkets[sel.ti] = null; G.me.inv.push(sel.it); return done(); }
  if (t.id === 'salvAll' && !batch && canUnequip(sel)) {                            // 右上角的「脫下」：身上的防具 / 飾品放回背包
    if (sel.slot === 'armor') G.me.armor = null; else G.me.trinkets[sel.ti] = null; G.me.inv.push(sel.it); return done(); }
  if (t.id === 'salvAll') {                                                           // 右上角的分解
    const gone = batch ? batchItems() : sel && sel.where === 'bag' ? [sel.it] : []; if (!gone.length) return;
    if (batch ? !batchArm : precious(gone[0]) && salvArm !== gone[0].id) { if (batch) batchArm = true; else salvArm = gone[0].id; renderInv(); return; }   // 先按一次確認
    const { s, g } = salvSum(gone); G.me.inv = G.me.inv.filter(it => !gone.includes(it)); G.me.souls += s; G.me.gold += g;
    toast('分解 ' + gone.length + ' 件，獲得 ' + s + ' 魂晶、' + g + ' 金幣', '#b49cff'); batch = null; batchArm = false; return done(); }
});
/* 按住背包裡的東西 0.6 秒 → 批量分解（那一件先勾起來）。手指移動、捲動、放開都會取消；按著的時候格子慢慢變紅 */
const HOLD_MS = 600;
let holdT = 0, holdX = 0, holdY = 0, holdFired = false;
const bagEl = $('bagGrid'), holdEnd = () => { clearTimeout(holdT); bagEl.querySelector('.slot.hold')?.classList.remove('hold'); };
bagEl.addEventListener('pointerdown', e => {
  holdFired = false; holdEnd(); const c = (e.target as HTMLElement).closest<HTMLElement>('.slot[data-i]'); if (!c || batch) return;
  holdX = e.clientX; holdY = e.clientY; c.classList.add('hold');
  holdT = window.setTimeout(() => { const it = G.me.inv[+c.dataset.i]; if (!it) return; holdFired = true; sfx.pick(); startBatch(it.id); }, HOLD_MS);
});
bagEl.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - holdX, e.clientY - holdY) > 8) holdEnd(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bagEl.addEventListener(ev, holdEnd);
bagEl.addEventListener('contextmenu', e => e.preventDefault());                    // 手機長按不要跳出選單
export function toggleInv() { if (openMenu === 'inv') setMenu(null); else if (!openMenu && G.started && !G.me.dead) { G.selItem = null; batch = null; renderInv(); setMenu('inv'); } }
onTap($('bagBtn'), toggleInv);
$('veil').addEventListener('click', () => setMenu(null));
