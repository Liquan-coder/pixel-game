// 從 menus.ts 拆出來的（只搬位置，邏輯沒改）
import { $, onTap } from '../../core/util';
import { HERO, HERO_W } from '../../art/hero';
import { G } from '../../core/state';
import { WT, slotOf, INV_MAX, RAR, ICON_URL, itemName, gearValue } from '../../data/items';
import { drawWeapon } from '../../art/weapon';
import { T_SLOTS_MAX, fmtW, LOAD_TIERS } from '../../data/gear';
import { type Item } from '../../types';
import { curEq, calcStats, recalc } from '../../game/player';
import { unmet, ATTRS } from '../../data/attrs';
import { WFXD } from '../../game/weaponFx';
import { coinChip, soulChip, hudIcon, setMenu, toast, openMenu } from '../hud';
import { MAT_KEYS, ORE_URL, MATS } from '../../data/forge';
import { sfx } from '../../core/audio';
import { save } from '../../game/save';
import { itemCard } from './card';
import { PARTS, SSETS, SSET_KEYS, SET_C, SQ, partIdx, ptsOf, setState, setGauge, setEmb, starColor } from '../../data/stars';
import type { AttrKey } from '../../data/attrs';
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
/** 飾品欄：4 個固定部位（星戒 / 星墜 / 星印 / 星燈，data/stars.ts），一開始就全開 */
export function tSlots() { return T_SLOTS_MAX; }
/** 物品的顏色：新制飾品用品質色（藍紫金緋紅、虹光），其他照舊 */
const colOf = (it: Item) => starColor(it) || RAR[it.rarity].c;
const rbCls = (it: Item | null) => it && it.st && it.st.rb ? ' rbow' : '';
type Sel = { where: 'bag' | 'eq'; it: Item; slot?: string; ti?: number } | null;
function selected(): Sel {
  const id = G.selItem; if (id == null) return null;
  const b = G.me.inv.find(x => x.id === id); if (b) return { where: 'bag', it: b };
  if (G.me.weapon && G.me.weapon.id === id) return { where: 'eq', it: G.me.weapon, slot: 'weapon' };
  if (G.me.armor && G.me.armor.id === id) return { where: 'eq', it: G.me.armor, slot: 'armor' };
  const ti = G.me.trinkets.findIndex(t => t && t.id === id); if (ti >= 0) return { where: 'eq', it: G.me.trinkets[ti], slot: 'trinket', ti };
  return null;
}
/** 換上這件之後的裝備（給預覽用）。飾品：放進它自己的部位那一格 */
function eqWith(it: Item) {
  const e = curEq(G.me), sl = slotOf(it), out = { weapon: e.weapon, armor: e.armor, trinkets: e.trinkets.slice() };
  if (sl === 'weapon') out.weapon = it; else if (sl === 'armor') out.armor = it;
  else if (sl === 'trinket') out.trinkets[partIdx(it)] = it;
  return out;
}
/* 負重條：三個大數字下面一整排。寫「負重 19 / 30 · 普通」+ 這一段的效果；有預覽時顯示換上後的樣子（變重 = 紅字） */
function loadBar(now, nx) {
  const v = nx || now, T = LOAD_TIERS[v.loadTier], up = nx && nx.load > now.load + 1e-6, dn = nx && nx.load < now.load - 1e-6, tc = nx && nx.loadTier !== now.loadTier;
  return '<div class="loadbar"><div class="lh"><small>負重</small><b style="color:' + T.c + '">' + fmtW(v.load) + ' / ' + fmtW(v.loadCap) + ' · ' + T.n + '</b>' +
    (up || dn ? '<span class="' + (up ? 'down' : 'up') + '">' + (up ? '▲' : '▼') + fmtW(Math.abs(nx.load - now.load)) + '</span>' : '') + '</div>' +
    '<div class="lt"><i style="width:' + Math.min(100, v.load / v.loadCap * 100) + '%;background:' + T.c + '"></i><u style="left:30%"></u><u style="left:70%"></u></div>' +
    '<div class="ld">' + (tc ? '<span class="' + (up ? 'down' : 'up') + '">' + LOAD_TIERS[now.loadTier].n + ' → ' + T.n + '：</span>' : '') + T.d + (v.loadTier >= 2 ? '　<small>（耐力越高，能背越重）</small>' : '') + '</div></div>';
}
/* ---- 新制飾品（data/stars.ts） ---- */
/* 格子上的記號：左上角 = 套裝圖騰（虹光寫「虹」），右下角 = 部位剪影（不用讀字就知道是戒指還是燈）；空的裝備欄也畫剪影 */
const PART_SVG: Record<string, string> = {
  ring: '<circle cx="8" cy="10" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="6.5" y="2.5" width="3" height="3" fill="currentColor"/>',
  pendant: '<path d="M3 2 L8 8 L13 2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M8 7 C11 10 11 14 8 15 C5 14 5 10 8 7Z" fill="currentColor"/>',
  crest: '<path d="M3 3 H13 V8 C13 12 8 15 8 15 C8 15 3 12 3 8Z" fill="currentColor"/>',
  relic: '<rect x="6" y="1.5" width="4" height="2" fill="currentColor"/><path d="M5 4 H11 V6 C13 7 13.5 9 13.5 11 C13.5 14 11 15 8 15 C5 15 2.5 14 2.5 11 C2.5 9 3 7 5 6Z" fill="currentColor"/>',
  armor: '<path d="M5 2 L8 4 L11 2 L14 5 L12 7 V15 H4 V7 L2 5Z" fill="currentColor"/>',
  weapon: '<path d="M12.5 1.5 L14.5 3.5 L6 12 L4 10Z" fill="currentColor"/><path d="M3 9 L7 13 M2.5 13.5 L4.5 11.5" stroke="currentColor" stroke-width="1.6"/>',
};
const PKEY = ['ring', 'pendant', 'crest', 'relic'];
const partSvg = (k: string, sz = 12, cls = 'spart') => '<svg class="' + cls + '" width="' + sz + '" height="' + sz + '" viewBox="0 0 16 16">' + PART_SVG[k] + '</svg>';
function setMarks(it: Item) {
  if (slotOf(it) !== 'trinket') return '';
  const s = it.st, emb = !s ? '' : s.rb ? '<em class="srb">虹</em>' : '<em class="sem" style="border-color:' + SET_C[s.set] + '">' + setEmb(s.set, 1.2) + '</em>';
  return emb + partSvg(PKEY[partIdx(it)]);
}
/** 有套裝的格子：底部帶一點點套裝色（框的顏色還是品質） */
const setCls = (it: Item | null) => it && it.st && it.st.set ? ' tset' : '';
const setVar = (it: Item | null) => it && it.st && it.st.set ? ';--sc:' + SET_C[it.st.set] : '';
/** 左欄的套裝：三階各一個圖騰（從下往上亮，跟頭上的異常累積一樣），旁邊直接寫現在是什麼樣子、下一件會變怎樣
 *  換裝預覽：套裝會整個失效 / 啟動 → 上面一句話講完（三階一起變暗 / 變亮），不每列重複；只有某一階變了 → 那一列寫「換上後：…」 */
function setBox(ts: (Item | null)[], nts: (Item | null)[] | null, force?: string, isNew = false) {   // force + isNew：換到別套 → 標題寫「換上後」，內容是新那套湊了幾件
  const s = setState(ts, force), n = nts ? setState(nts) : null;
  if (!s.set) return '<div class="cbox setbox"><div class="lbl">套裝</div><div class="snone">同一套的星戒、星墜、星印、星燈湊齊 4 件，套裝就會啟動</div></div>';
  const S = SSETS[s.set], same = n && n.set === s.set;
  const lose = n && s.open && !(same && n.open), gainAll = n && !s.open && same && n.open;
  const banner = lose ? '<span class="sban down">換上後只剩 ' + (same ? n.n : s.n - 1) + ' 件，套裝效果全部消失</span>'   // 放在標題列右邊，不另外佔一行
    : gainAll ? '<span class="sban up">換上後湊滿 4 件，套裝啟動 ✦</span>' : '';
  const rows = [0, 1, 2].map(i => {
    const k = s.k[i], q = i + 1, L = i === 1 ? S.lv2 : S.lv3;
    const on = i === 0 ? s.open : k > 0, f = i === 0 ? (s.open ? 1 : s.n / 4) : k / 4;
    const ttl = i === 0 ? (s.open ? '已啟動' : s.n + ' / 4 件') : k ? L[k - 1] : '還沒開';
    const nk = n && same && n.open && i > 0 ? n.k[i] : k;
    let foot = '';
    if (n && !lose && !gainAll && i > 0 && nk !== k) foot = '<em class="' + (nk > k ? 'up' : 'down') + '">換上後：' + (nk ? L[nk - 1] : '這階沒了') + '</em>';
    else if (!n && i === 0 && !s.open) foot = '<em>還差 ' + (4 - s.n) + ' 件【' + S.n + '】</em>';
    else if (!n && i > 0 && s.open && k < 4) foot = '<em>再 1 件' + SQ[q].n + '：' + L[k] + '</em>';
    return '<div class="srow' + (on ? ' on' : '') + (foot && nk > k ? ' gain' : '') + (lose ? ' lose' : '') + '"><i>' + setGauge(s.set, f, q) + '</i><div><b style="' + (on ? 'color:' + SQ[q].c : '') + '">' + q + ' 階・' + ttl +
      (i && !n ? '<small>' + SQ[q].n + ' ' + k + '/4</small>' : '') + '</b><small>' + S.t[i] + '</small>' + foot + '</div></div>'; }).join('');
  return '<div class="cbox setbox' + (isNew ? ' snew" style="--sc:' + SET_C[s.set] : '') + '"><div class="lbl">' + (isNew ? '換上後' : '套裝') + '【' + S.n + '】<small class="lvhint">' + (banner || s.n + '/4 件・出自' + S.src + (s.red ? '・<span style="color:' + SQ[4].c + '">緋紅 ' + s.red + '/4</span>' : '')) + '</small></div>' + rows + '</div>';
}
/** 能力值：白字 = 自己點的、藍字 = 飾品給的、右邊大字 = 加起來（換裝預覽時寫變化） */
function attrBox(eq, pvEq) {
  const a = ptsOf(eq.trinkets), b = pvEq ? ptsOf(pvEq.trinkets) : null;
  return '<div class="cbox"><div class="lbl">能力值<small class="lvhint">白字自己點的 <span class="pt">+藍字飾品</span></small></div><div id="attrList">' + ATTRS.map(A => {
    const base = G.me[A.k], add = a[A.k as AttrKey] || 0, d = b ? (b[A.k as AttrKey] || 0) - add : 0, tot = base + add;
    return '<div class="attr" title="' + A.d + '"><span>' + A.n + '</span><div class="bar2"><i style="width:' + Math.min(100, base / 40 * 100) + '%"></i><i class="ptb" style="left:' + Math.min(100, base / 40 * 100) + '%;width:' + Math.max(0, Math.min(100 - base / 40 * 100, add / 40 * 100)) + '%"></i></div>' +
      '<small>' + base + (add ? ' <span class="pt">+' + add + '</span>' : '') + '</small><b>' + tot + (d ? '<span class="' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲' : '▼') + Math.abs(d) + '</span>' : '') + '</b></div>'; }).join('') + '</div></div>';
}
/* ================= 角色面板：上面切「角色 / 背包」 =================
   · 角色：左邊角色＋裝備欄，右邊三個大數字、負重、套裝（完整說明）、能力值。不用捲
   · 換裝：在角色頁點一格裝備欄 → 中間只剩能放進那格的東西（飾品照套裝分組），右邊是「換上後」的比較＋新套裝的效果
   · 背包：整理、分解（按住 0.6 秒 = 批量分解）、直接裝備 */
let tab: 'char' | 'bag' = 'char';
let swap: string | null = null;                                          // 換裝中的欄位：weapon / armor / t0～t3
let swapAll = false;                                                     // 飾品換裝：「全部飾品」（不篩部位）
let lastView = '';
const SLOT_KEYS = ['weapon', 'armor', 't0', 't1', 't2', 't3'];
const eqAt = (k: string): Item | null => k === 'weapon' ? G.me.weapon : k === 'armor' ? G.me.armor : G.me.trinkets[+k.slice(1)] || null;
const slotName = (k: string) => k === 'weapon' ? '武器' : k === 'armor' ? '防具' : PARTS[+k.slice(1)].n;
const ghostKey = (k: string) => k[0] === 't' ? PKEY[+k.slice(1)] : k;
const keyOf = (it: Item) => { const sl = slotOf(it); return sl === 'trinket' ? 't' + partIdx(it) : sl; };
/** 換裝清單裡能放的東西：同一種欄位；飾品再看部位（「全部飾品」就不看） */
const fits = (it: Item) => { const sl = slotOf(it); if (!swap) return false;
  if (swap[0] === 't') return sl === 'trinket' && (swapAll || 't' + partIdx(it) === swap);
  return sl === swap; };
function enterSwap(k: string) { tab = 'char'; swap = k; swapAll = false; const it = eqAt(k); G.selItem = it ? it.id : null; salvArm = 0; }

let salvArm = 0;                                                         // 分解要按兩次（強化過 / 刻印 / 獨特的那種）：按過一次的那一件
/* 批量分解：背包頁按住一件 0.6 秒進入，之後點一下 = 勾 / 取消勾；右邊的按鈕一次分解勾起來的全部 */
let batch: Set<number> | null = null, batchArm = false;
const batchItems = () => batch ? G.me.inv.filter(it => batch.has(it.id)) : [];
export function startBatch(id: number) { tab = 'bag'; swap = null; batch = new Set([id]); batchArm = false; G.selItem = null; salvArm = 0; renderInv(); }

/** 背包格子（背包頁、換裝清單共用） */
function cellHtml(it: Item, attr: string, cls = '') {
  return '<button type="button" class="slot' + cls + (G.selItem === it.id ? ' sel' : '') + (unmet(G.me, it).length ? ' bad' : '') + (sealOn(it) ? ' sl' : '') + setCls(it) + rbCls(it) + '" ' + attr +
    ' style="border-color:' + colOf(it) + setVar(it) + '" aria-label="' + it.name + '"><img alt="" src="' + ICON_URL[it.type] + '">' + sealBadge(it) + setMarks(it) + '<i style="color:' + colOf(it) + '">' + badge(it) + '</i></button>';
}
/** 裝備欄：圖示（空的 = 部位剪影）＋ 下面的名字。hot = 正在換的那格（白色虛線框在跑＋▼），dim = 換裝時其他格變暗 */
function slotBtn(k: string, hot: boolean, dim: boolean) {
  const it = eqAt(k);
  return '<button type="button" class="eqslot' + (it ? '' : ' empty') + (hot ? ' hot' : '') + (dim ? ' dim' : '') + (sealOn(it) ? ' sl' : '') + (it && unmet(G.me, it).length ? ' bad' : '') + '" data-eq="' + k + '" aria-label="' + slotName(k) + '">' +
    '<span class="ei' + setCls(it) + rbCls(it) + '"' + (it ? ' style="border-color:' + colOf(it) + setVar(it) + '"' : '') + '>' +
    (it ? '<img class="ic" alt="" src="' + ICON_URL[it.type] + '">' + sealBadge(it) + setMarks(it) : partSvg(ghostKey(k), 30, 'ghost')) + (hot ? '<b class="arr">▼</b>' : '') + '</span>' +
    '<small' + (it ? ' style="color:' + colOf(it) + '"' : '') + '>' + (it ? itemName(it) : slotName(k)) + '</small></button>';
}
/** 左欄六格下面：身上帶的補給。現在只有藥水（紅瓶）；之後的藍瓶、魔力照這個格式多加一行 */
function supplyRows() {
  const row = (ico: string, n: string, v: number, max: number, c: string) => '<div class="sup"><img alt="" src="' + ico + '"><span>' + n + '</span><b style="color:' + c + '">' + v + ' <small>/ ' + max + '</small></b>' +
    '<i class="supbar"><u style="width:' + (max ? v / max * 100 : 0) + '%;background:' + c + '"></u></i></div>';
  return row(ICON_URL.potion, '藥水', G.me.pot, G.potMax, '#ff7a84');
}
/** 換裝清單上面的篩選鈕：飾品 = 全部飾品 / 星戒 / 星墜 / 星印 / 星燈（正在篩的那顆有 ✕，按了 = 看全部）；武器、防具 = 兩顆互切 */
function swapChips() {
  const chip = (k: string, label: string, on: boolean) => '<button type="button" data-sw="' + k + '" class="' + (on ? 'on' : '') + '">' + label + (on && k !== 'all' ? ' ✕' : '') + '</button>';
  if (swap[0] === 't') return chip('all', '全部飾品', swapAll) + [0, 1, 2, 3].map(i => chip('t' + i, partSvg(PKEY[i], 13, 'cpart') + PARTS[i].n, !swapAll && swap === 't' + i)).join('');
  return chip('weapon', partSvg('weapon', 13, 'cpart') + '武器', swap === 'weapon') + chip('armor', partSvg('armor', 13, 'cpart') + '防具', swap === 'armor');
}
/** 換裝清單：像背包一樣平鋪。同類排一起（飾品 = 同套裝，身上那套最前面；武器 / 防具 = 同種類），再照品階高到低；空格補到一整面 */
function swapList() {
  const isT = swap[0] === 't', cand = G.me.inv.map((it, i) => ({ it, i })).filter(o => fits(o.it));
  const worn = (isT ? (swapAll ? [0, 1, 2, 3] : [+swap.slice(1)]).map(i => G.me.trinkets[i]) : [eqAt(swap)]).filter(Boolean) as Item[];
  const L: { it: Item; i: number }[] = [...worn.map(it => ({ it, i: -1 })), ...cand];
  if (!L.length) return '<div class="empty">背包裡沒有能放進「' + (swapAll ? '飾品' : slotName(swap)) + '」的東西。</div>';
  const cur = setState(curEq(G.me).trinkets).set, order = [...(cur ? [cur] : []), ...SSET_KEYS.filter(k => k !== cur), 'rb', 'old'];
  const grp = (it: Item) => isT ? order.indexOf(!it.st ? 'old' : it.st.rb ? 'rb' : it.st.set) : it.type === (worn[0] && worn[0].type) ? -1 : it.type.charCodeAt(0);
  const rank = (it: Item) => isT ? (it.st ? it.st.q : 0) : it.rarity * 100 + (it.up || 0);
  L.sort((a, b) => grp(a.it) - grp(b.it) || rank(b.it) - rank(a.it) || (a.i < 0 ? -1 : b.i < 0 ? 1 : 0));
  const cells = L.map(o => o.i < 0 ? cellHtml(o.it, 'data-worn="' + keyOf(o.it) + '"', ' cur') : cellHtml(o.it, 'data-i="' + o.i + '"'));
  while (cells.length < 30) cells.push('<div class="slot blank"></div>');
  return cells.join('');
}
/** 飾品的套裝區：換到別套 → 直接秀新那套（湊了幾件、每階做什麼）；同一套 / 虹光 → 現在這套換上後怎麼變；選著身上那件 → 它那套現在的樣子 */
function setPart(it: Item, pvEq) {
  if (!it.st) return '';
  const ts = curEq(G.me).trinkets, cur = setState(ts).set;
  if (!pvEq) return it.st.set ? setBox(ts, null, it.st.set) : '';
  if (it.st.set && it.st.set !== cur) return setBox(pvEq.trinkets, null, it.st.set, true);
  return setBox(ts, pvEq.trinkets);
}
/** 右邊：選中物品的詳細資訊（以前按 ? 才看得到的那張）＋ 飾品的套裝區。不寫「換上後」的數值對比 */
function itemSide(sel: Sel) {
  const it = sel.it, pvEq = sel.where === 'bag' && slotOf(it) === 'trinket' ? eqWith(it) : null;
  return itemCard(it, null, 'det') + (slotOf(it) === 'trinket' ? setPart(it, pvEq) : '');
}
export function renderInv() {
  $('invCount').textContent = G.me.inv.length + '/' + INV_MAX; $('invGold').innerHTML = coinChip(G.me.gold); $('invSouls').innerHTML = soulChip(G.me.souls);
  const view = tab === 'bag' ? 'bag' : swap ? 'swap' : 'char';
  $('cWrap').className = 'cwrap v-' + view;
  for (const b of document.querySelectorAll<HTMLElement>('#invTabs [data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
  $('invCrumb').innerHTML = view === 'swap' ? '› 換 <b>' + (swapAll ? '飾品' : slotName(swap)) + '</b>' : '';
  const eq = curEq(G.me), now = calcStats(G.me, eq), sel = view === 'char' ? null : selected();
  if (sel && salvArm && salvArm !== sel.it.id) salvArm = 0;
  // 左：角色＋裝備欄（背包頁沒有）
  if (view !== 'bag') {
    drawDoll(); const hot = view === 'swap' ? (sel && sel.where === 'bag' ? keyOf(sel.it) : swap) : null;
    $('eqSlots').innerHTML = SLOT_KEYS.map(k => slotBtn(k, k === hot, !!hot && k !== hot)).join('');
    $('supply').innerHTML = supplyRows();
  }
  // 中：換裝清單 / 背包
  const bg = $('bagGrid'), bagY = view === lastView ? bg.scrollTop : 0;  // 重畫時記住捲到哪裡（點一件不會跳回最上面）
  if (view === 'swap') { $('swapTabs').innerHTML = swapChips(); bg.innerHTML = swapList(); }
  else if (view === 'bag') {
    for (const b of document.querySelectorAll<HTMLElement>('#bagTabs button')) b.classList.toggle('on', b.dataset.f === bagFilter);
    if (bagFilter === 'mat') bg.innerHTML = '<div class="matlist">' + MAT_KEYS.map(k => '<div class="matrow"><img alt="" src="' + ORE_URL[k] + '"><span style="color:' + MATS[k].c + '">' + MATS[k].n + '<small>' + MATS[k].d + '</small></span><b>' + (G.me.mats[k] || 0) + '</b></div>').join('') + '</div>';
    else {
      const cells = G.me.inv.map((it, i) => ({ it, i })).filter(o => bagFilter === 'all' || slotOf(o.it) === bagFilter).map(({ it, i }) => cellHtml(it, 'data-i="' + i + '"', batch && batch.has(it.id) ? ' pick' : ''));
      if (bagFilter === 'all') while (cells.length < INV_MAX) cells.push('<div class="slot blank"></div>');   // 空格子也全部畫出來（100 格，往下捲），一眼看出背包還剩多少
      bg.innerHTML = cells.length ? cells.join('') : '<div class="empty">這一類還沒有東西。</div>';
    }
  }
  bg.scrollTop = bagY; lastView = view;
  // 右：角色數值 / 比較卡 / 物品說明＋按鈕
  const info = $('cInfo'), keepY = info.querySelector('.cscroll')?.scrollTop || 0, btn = (act: string, label: string, cls = '', dis = false) => '<button type="button" data-act="' + act + '" class="' + cls + '"' + (dis ? ' disabled' : '') + '>' + label + '</button>';
  let body = '', btns = '';
  if (view === 'char') body = '<div class="keystats">' + keyTile('hp', '生命', 'maxHp', now, null) + keyTile('atk', '攻擊', 'atk', now, null) + keyTile('df', '防禦', 'def', now, null) + '</div>' + loadBar(now, null) + setBox(eq.trinkets, null) + attrBox(eq, null);
  else if (view === 'bag' && batch) { const B = batchItems(); body = batchCard();
    btns = '<button type="button" id="salvAll" class="salv' + (batchArm ? ' arm' : '') + '"' + (B.length ? '' : ' disabled') + '>' + (!B.length ? '勾選要分解的' : batchArm ? '確定分解 ' + B.length + ' 件？' : '分解 ' + B.length + ' 件 ' + gainHtml(B)) + '</button>'; }
  else if (!sel) body = '<div class="chint">' + (view === 'swap' ? '點中間的東西，看換上後會差多少。' : '點一件看說明、裝備或分解。<br>按住一件 = 批量分解。') + '</div>';
  else {
    body = itemSide(sel);
    const sl = slotOf(sel.it), bad = sl !== 'trinket' && unmet(G.me, sel.it).length > 0;
    const putBtn = sl === 'seal' ? '' : btn('equip', bad ? '能力值不夠' : view === 'swap' ? '換上' : '裝備', 'go', bad);
    if (sel.where === 'bag') btns = (view === 'bag' ? '<button type="button" id="salvAll" class="salv' + (salvArm === sel.it.id ? ' arm' : '') + '">' + (salvArm === sel.it.id ? '確定分解？' : '分解 ' + gainHtml([sel.it])) + '</button>' : '') + putBtn;
    else if (sel.slot !== 'weapon') btns = btn('off', canUnequip(sel) ? '脫下' : '背包滿了', '', !canUnequip(sel));   // 武器不能空手：要換就點另一把
  }
  if (view === 'swap') btns = btn('back', '返回') + btns;
  info.innerHTML = '<div class="cscroll">' + body + '</div>' + (btns ? '<div class="cbtns">' + btns + '</div>' : '');
  const sc = info.querySelector('.cscroll'); if (sc && sel && sel.it.id === lastSelId) sc.scrollTop = keepY; lastSelId = sel ? sel.it.id : null;
}
let lastSelId = null;
const canUnequip = (sel: Sel) => !!sel && sel.where === 'eq' && sel.slot !== 'weapon' && G.me.inv.length < INV_MAX;   // 武器不能空手
/* 武器右上角的小刻印：裝了哪種刻印（外框是那種刻印的顏色）。獨特武器的效果是本身的，不算 */
const sealOn = (it: Item | null) => !!it && slotOf(it) === 'weapon' && !!it.fx && !it.uq;
const sealBadge = (it: Item) => sealOn(it) ? '<img class="sealb" alt="" title="' + WFXD[it.fx].n + '刻印" src="' + ICON_URL.seal + '" style="border-color:' + WFXD[it.fx].c + '">' : '';
const salvValue = it => Math.round(3 * gearValue(it) * (slotOf(it) === 'weapon' ? .5 : 1));   // 分解拿到的魂晶
const salvGold = it => Math.round(gearValue(it) / 2);                   // 分解也拿一點金幣：賣給商人的一半（要全部的金幣就去賣）
const salvSum = (L: Item[]) => ({ s: L.reduce((a, it) => a + salvValue(it), 0), g: L.reduce((a, it) => a + salvGold(it), 0) });
const gainHtml = (L: Item[]) => { const { s, g } = salvSum(L); return '<span class="gain">' + hudIcon('魂晶') + '+' + s + ' ' + hudIcon('金幣') + '+' + g + '</span>'; };   // 分解按鈕：魂晶 +18 金幣 +6
const junk = (it: Item) => { const sl = slotOf(it); return (sl === 'weapon' || sl === 'armor') && it.rarity === 0 && !it.up; };   // 批量的「勾沒強化的」：沒強化、沒刻印的一般武器 / 防具
/* 批量分解時右邊的卡：勾了幾件、能拿多少魂晶和金幣（最大的字）＋ 快速勾選 / 離開 */
function batchCard() {
  const B = batchItems(), { s, g } = salvSum(B), b = (act: string, label: string) => '<button type="button" class="sact" data-act="' + act + '">' + label + '</button>';
  return '<div class="selcard batchcard"><div class="selmid"><div class="selname"><b>批量分解</b></div><div class="selsum">點背包裡的東西勾選 / 取消</div>' +
    '<div class="bnums"><span>已選 <b>' + B.length + '</b> 件</span><span>魂晶 <b class="soul">+' + s + '</b></span><span>金幣 <b class="gold">+' + g + '</b></span></div></div>' +
    '<div class="sacts">' + b('bjunk', '勾沒強化的') + b('bclear', '全部取消') + b('bexit', '離開') + '</div></div>';
}
const precious = (it: Item) => !!(it.up || it.uq || it.ug || it.rarity >= 3);   // 分解前要再按一次確認
export const badge = it => (slotOf(it) === 'weapon' || slotOf(it) === 'armor') && it.up ? '+' + it.up : '';    // 背包格子左上角的小字：強化等級
export const matLine = () => MAT_KEYS.map(k => '<span title="' + MATS[k].d + '" style="color:' + MATS[k].c + '">' + MATS[k].n + ' <b>' + (G.me.mats[k] || 0) + '</b></span>').join('');
/** 把背包裡的這件裝上（換下來的放回它原本那一格）。換裝頁：留在同一頁、選著剛換上的那件 */
function equipIt(it: Item) {
  const sl = slotOf(it), idx = G.me.inv.indexOf(it); if (sl === 'seal' || idx < 0) return;   // 刻印要找鐵匠敲（ui/shop.ts）
  if (sl !== 'trinket' && unmet(G.me, it).length) { toast('能力值不夠，還不能裝備', '#ff8a8a'); return; }
  if (sl === 'trinket') { const ti = partIdx(it), old = G.me.trinkets[ti]; G.me.inv.splice(idx, 1, ...(old ? [old] : [])); G.me.trinkets[ti] = it; }
  else { const old = G.me[sl]; G.me.inv.splice(idx, 1, ...(old ? [old] : [])); G.me[sl] = it; }
  if (swap) swap = keyOf(it);
  G.selItem = swap ? it.id : null; salvArm = 0; recalc(G.me); sfx.pick(); renderInv(); save();
}
$('invMenu').addEventListener('click', e => {
  const t = (e.target as HTMLElement).closest('button'); if (!t || (t as HTMLButtonElement).disabled) return;
  if (t.id !== 'salvAll') batchArm = false;
  if (holdFired && t.dataset.i !== undefined) { holdFired = false; return; }       // 剛剛是按住（進批量），放開時的那一下不算點
  if (t.hasAttribute('data-close')) { setMenu(null); return; }
  if (t.dataset.tab) { tab = t.dataset.tab as 'char' | 'bag'; swap = null; batch = null; G.selItem = null; salvArm = 0; renderInv(); return; }
  if (t.dataset.f) { tab = 'bag'; swap = null; bagFilter = t.dataset.f; renderInv(); return; }
  if (t.dataset.i !== undefined && batch) { const it = G.me.inv[+t.dataset.i]; if (it) { if (batch.has(it.id)) batch.delete(it.id); else batch.add(it.id); } renderInv(); return; }
  if (t.dataset.act && batch) { const a = t.dataset.act;
    if (a === 'bjunk') for (const it of G.me.inv) if (junk(it)) batch.add(it.id);
    if (a === 'bclear') batch.clear();
    if (a === 'bexit') batch = null;
    renderInv(); return; }
  if (t.dataset.i !== undefined) { const it = G.me.inv[+t.dataset.i]; G.selItem = it && G.selItem !== it.id ? it.id : null; salvArm = 0; renderInv(); return; }
  if (t.dataset.worn) { const it = eqAt(t.dataset.worn); G.selItem = it ? it.id : null; salvArm = 0; renderInv(); return; }   // 換裝清單裡身上那件
  if (t.dataset.sw) { const k = t.dataset.sw;                                         // 篩選鈕：點正在篩的那顆（✕）= 看全部飾品
    if (k === 'all' || (k === swap && !swapAll)) swapAll = true; else enterSwap(k);
    renderInv(); return; }
  if (t.dataset.eq) { const k = t.dataset.eq;                                         // 點裝備欄：進換裝；換裝中點同一格 = 回去
    if (swap === k && !swapAll) { swap = null; G.selItem = null; } else enterSwap(k);
    renderInv(); return; }
  const sel = selected();
  if (t.dataset.act === 'back') { swap = null; G.selItem = null; renderInv(); return; }
  if (t.dataset.act === 'equip' && sel && sel.where === 'bag') { equipIt(sel.it); return; }
  if (t.dataset.act === 'off' && canUnequip(sel)) {                                  // 脫下：防具 / 飾品放回背包
    if (sel.slot === 'armor') G.me.armor = null; else G.me.trinkets[sel.ti] = null; G.me.inv.push(sel.it);
    recalc(G.me); G.selItem = null; salvArm = 0; sfx.pick(); renderInv(); save(); return; }
  if (t.id === 'salvAll') {                                                           // 分解
    const gone = batch ? batchItems() : sel && sel.where === 'bag' ? [sel.it] : []; if (!gone.length) return;
    if (batch ? !batchArm : precious(gone[0]) && salvArm !== gone[0].id) { if (batch) batchArm = true; else salvArm = gone[0].id; renderInv(); return; }   // 先按一次確認
    const { s, g } = salvSum(gone); G.me.inv = G.me.inv.filter(it => !gone.includes(it)); G.me.souls += s; G.me.gold += g;
    toast('分解 ' + gone.length + ' 件，獲得 ' + s + ' 魂晶、' + g + ' 金幣', '#b49cff'); batch = null; batchArm = false;
    recalc(G.me); G.selItem = null; salvArm = 0; sfx.pick(); renderInv(); save(); return; }
});
/* 背包頁按住一件 0.6 秒 → 批量分解（那一件先勾起來）。手指移動、捲動、放開都會取消；按著的時候格子慢慢變紅 */
const HOLD_MS = 600;
let holdT = 0, holdX = 0, holdY = 0, holdFired = false;
const bagEl = $('bagGrid'), holdEnd = () => { clearTimeout(holdT); bagEl.querySelector('.slot.hold')?.classList.remove('hold'); };
bagEl.addEventListener('pointerdown', e => {
  holdFired = false; holdEnd(); const c = (e.target as HTMLElement).closest<HTMLElement>('.slot[data-i]'); if (!c || batch || tab !== 'bag') return;
  holdX = e.clientX; holdY = e.clientY; c.classList.add('hold');
  holdT = window.setTimeout(() => { const it = G.me.inv[+c.dataset.i]; if (!it) return; holdFired = true; sfx.pick(); startBatch(it.id); }, HOLD_MS);
});
bagEl.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - holdX, e.clientY - holdY) > 8) holdEnd(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bagEl.addEventListener(ev, holdEnd);
bagEl.addEventListener('contextmenu', e => e.preventDefault());                    // 手機長按不要跳出選單
export function toggleInv() { if (openMenu === 'inv') setMenu(null); else if (!openMenu && G.started && !G.me.dead) { tab = 'char'; swap = null; G.selItem = null; batch = null; renderInv(); setMenu('inv'); } }
onTap($('bagBtn'), toggleInv);
$('veil').addEventListener('click', () => setMenu(null));
