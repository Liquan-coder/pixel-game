/* ================= 角色選單（黑曜星典 · HD-2D 暗金典籍 × 背包式格子換裝） =================
   · 屬性：星盤祭壇立繪，右欄三大核心數值＋負重刻規＋六維補正＋戰鬥詳情彈窗
   · 武裝：總覽銘牌（武器／防具）；點擊展開平鋪典藏格子＋完整圖卡對比與換裝
   · 星飾：四象星環與套裝共鳴（Ⅱ/Ⅳ，支援 2+2 與虹光百搭）；點擊部位展開平鋪格子＋圖卡＋套裝預覽
   · 行囊：分類篩選＋100 格平鋪（長按 0.6 秒批量分解），右欄完整典藏圖卡與操作鈕 */
import { $, onTap } from '../../core/util';
import { HERO, HERO_W } from '../../art/hero';
import { G } from '../../core/state';
import { WT, slotOf, INV_MAX, RAR, ICON_URL, itemName, gearValue, armorStats, effOf } from '../../data/items';
import { drawWeapon } from '../../art/weapon';
import { T_SLOTS_MAX, fmtW, LOAD_TIERS, W_WEIGHT, A_WEIGHT, ACLS } from '../../data/gear';
import { type Item } from '../../types';
import { curEq, calcStats, recalc } from '../../game/player';
import { unmet, ATTRS, scaleOf, grade, reqOf, ATTR_NAME } from '../../data/attrs';
import { WFXD } from '../../game/weaponFx';
import { hudIcon, setMenu, toast, openMenu } from '../hud';
import { MAT_KEYS, ORE_URL, MATS } from '../../data/forge';
import { sfx } from '../../core/audio';
import { save } from '../../game/save';
import { itemCard } from './card';
import { PARTS, SSETS, SSET_KEYS, SET_C, SQ, STAT_META, STAT_KEYS, partIdx, setStates, setState, setEmb, rbEmb, starColor, starDesc, otherRainbow } from '../../data/stars';

const PART_SVG: Record<string, string> = {
  ring: '<circle cx="8" cy="9.6" r="4.1" fill="none" stroke="currentColor" stroke-width="1.5"/><polygon points="8,1.8 10.2,4.4 8,6.2 5.8,4.4" fill="currentColor"/>',
  pendant: '<path d="M3.2 2.2L8 6.8L12.8 2.2" fill="none" stroke="currentColor" stroke-width="1.3"/><polygon points="8,5.8 11.4,10.2 8,14.6 4.6,10.2" fill="none" stroke="currentColor" stroke-width="1.3"/><polygon points="8,8.1 9.5,10.2 8,12.3 6.5,10.2" fill="currentColor"/>',
  crest: '<path d="M3.2 3H12.8V8.4C12.8 11.8 8 14.4 8 14.4C8 14.4 3.2 11.8 3.2 8.4Z" fill="none" stroke="currentColor" stroke-width="1.4"/><polygon points="8,5.4 9.3,8 8,10.6 6.7,8" fill="currentColor"/>',
  relic: '<path d="M6.2 2H9.8M8 2V4.2M5.2 4.4H10.8L12.6 10.4C12.6 12.8 10.6 14.2 8 14.2C5.4 14.2 3.4 12.8 3.4 10.4Z" fill="none" stroke="currentColor" stroke-width="1.35"/><circle cx="8" cy="10.2" r="1.6" fill="currentColor"/>',
  armor: '<path d="M5 2L8 4L11 2L14 5L12 7V14.5H4V7L2 5Z" fill="currentColor"/>',
  weapon: '<path d="M12.5 2L14 3.5L6 11.5L4.5 10Z" fill="currentColor"/><path d="M3 9L7 13" stroke="currentColor" stroke-width="1.5"/>',
};
const PKEY = ['ring', 'pendant', 'crest', 'relic'];
const PPOS = ['p-top', 'p-right', 'p-bottom', 'p-left'];
const partSvg = (k: string, sz = 12, cls = 'spart', c = '') => '<svg class="' + cls + '"' + (c ? ' style="color:' + c + '"' : '') + ' width="' + sz + '" height="' + sz + '" viewBox="0 0 16 16">' + PART_SVG[k] + '</svg>';

function drawDoll() {                                                   // 中央像素角色站姿＋手持當前武器（3 倍大）
  const cv = $<HTMLCanvasElement>('doll'), g = cv.getContext('2d'), S = 3; g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height);
  g.fillStyle = 'rgba(0,0,0,.38)'; g.beginPath(); g.ellipse(26 * S, 64 * S, 13 * S, 3 * S, 0, 0, Math.PI * 2); g.fill();
  const body = HERO.walk[0]; g.drawImage(body.n, 0, 0, HERO_W * S, body.h / (body.w / HERO_W) * S);
  const type = G.me.weapon.type, ranged = WT[type].ranged, ang = type === 'bow' || type === 'elfbow' ? .5 : ranged ? -Math.PI / 2 + .35 : -.9, hx = 41 * S, hy = 44.5 * S;
  if (type === 'wolfblade') drawWeapon(g, 'wolfblade', 11.5 * S, 48.5 * S, ang + .5, S);
  drawWeapon(g, type, hx, hy, ang, S);
  const hs = HERO.hand; g.drawImage(hs.n, 39, 38, 5, 6, hx - 2.5 * S, hy - 2.5 * S, 5 * S, 6 * S);
}

export function tSlots() { return T_SLOTS_MAX; }
const colOf = (it: Item) => starColor(it) || RAR[it.rarity].c;
const rbCls = (it: Item | null) => it && it.st && it.st.rb ? ' rbow' : '';
const redCls = (it: Item | null) => it && it.st && it.st.q >= 4 ? ' redglow' : '';
const setCls = (it: Item | null) => it && it.st && it.st.set ? ' tset' : '';
const setVar = (it: Item | null) => it && it.st && it.st.set ? ';--sc:' + SET_C[it.st.set] : '';
function setMarks(it: Item) {
  if (slotOf(it) !== 'trinket') return '';
  const s = it.st, emb = !s ? '' : s.rb ? '<em class="srb" title="虹光百搭">' + rbEmb(13) + '</em>' : '<em class="sem" style="--ec:' + SET_C[s.set] + '">' + setEmb(s.set, 12) + '</em>';
  return emb + partSvg(PKEY[partIdx(it)], 11);
}

/* ---- 狀態 ---- */
type Nav = 'attr' | 'gear' | 'trinket' | 'bag';
let nav: Nav = 'attr';
let gearSwap: 'weapon' | 'armor' | null = null;
let tSlot: number | null = null;
let bagFilter = 'all';
let detOpen = false;
let lastView = '';
let lastAnimKey = '';
let lastSelId: number | null = null;
let salvArm = 0;
let batch: Set<number> | null = null, batchArm = false;

type Sel = { where: 'bag' | 'eq'; it: Item; slot?: string; ti?: number } | null;
function selected(): Sel {
  const id = G.selItem; if (id == null) return null;
  const b = G.me.inv.find(x => x.id === id); if (b) return { where: 'bag', it: b };
  if (G.me.weapon && G.me.weapon.id === id) return { where: 'eq', it: G.me.weapon, slot: 'weapon' };
  if (G.me.armor && G.me.armor.id === id) return { where: 'eq', it: G.me.armor, slot: 'armor' };
  const ti = G.me.trinkets.findIndex(t => t && t.id === id); if (ti >= 0) return { where: 'eq', it: G.me.trinkets[ti], slot: 'trinket', ti };
  return null;
}
function eqWith(it: Item) {
  const e = curEq(G.me), sl = slotOf(it), out = { weapon: e.weapon, armor: e.armor, trinkets: e.trinkets.slice() };
  if (sl === 'weapon') out.weapon = it; else if (sl === 'armor') out.armor = it;
  else if (sl === 'trinket') out.trinkets[partIdx(it)] = it;
  return out;
}
const eqAt = (k: string): Item | null => k === 'weapon' ? G.me.weapon : k === 'armor' ? G.me.armor : G.me.trinkets[+k.slice(1)] || null;
const keyOf = (it: Item) => { const sl = slotOf(it); return sl === 'trinket' ? 't' + partIdx(it) : sl; };
const canUnequip = (sel: Sel) => !!sel && sel.where === 'eq' && sel.slot !== 'weapon' && G.me.inv.length < INV_MAX;
const sealOn = (it: Item | null) => !!it && slotOf(it) === 'weapon' && !!it.fx && !it.uq;
const sealBadge = (it: Item) => sealOn(it) ? '<img class="sealb" alt="" title="' + WFXD[it.fx].n + '刻印" src="' + ICON_URL.seal + '" style="border-color:' + WFXD[it.fx].c + '">' : '';
const salvValue = (it: Item) => Math.round(3 * gearValue(it) * (slotOf(it) === 'weapon' ? .5 : 1));
const salvGold = (it: Item) => Math.round(gearValue(it) / 2);
const salvSum = (L: Item[]) => ({ s: L.reduce((a, it) => a + salvValue(it), 0), g: L.reduce((a, it) => a + salvGold(it), 0) });
const gainHtml = (L: Item[]) => { const { s, g } = salvSum(L); return '<span class="gain">' + hudIcon('魂晶') + '+' + s + ' ' + hudIcon('金幣') + '+' + g + '</span>'; };
const junk = (it: Item) => { const sl = slotOf(it); return (sl === 'weapon' || sl === 'armor') && it.rarity === 0 && !it.up; };
const precious = (it: Item) => !!(it.up || it.uq || it.ug || it.rarity >= 3 || (it.st && (it.st.q >= 3 || it.st.uq || it.st.rb)));
const batchItems = () => batch ? G.me.inv.filter(it => batch.has(it.id)) : [];
export const badge = (it: Item) => (slotOf(it) === 'weapon' || slotOf(it) === 'armor') && it.up ? '+' + it.up : '';
export const matLine = () => MAT_KEYS.map(k => '<span title="' + MATS[k].d + '" style="color:' + MATS[k].c + '">' + MATS[k].n + ' <b>' + (G.me.mats[k] || 0) + '</b></span>').join('');
export function startBatch(id: number) { nav = 'bag'; gearSwap = null; tSlot = null; batch = new Set([id]); batchArm = false; G.selItem = null; salvArm = 0; renderInv(); }

/** 匯總身上飾品的所有實戰詞條與專屬效果 */
function trinketSummary(ts: (Item | null)[]) {
  const sum: Record<string, number> = {};
  const mechs: { t: string; d: string; c: string }[] = [];
  for (const t of ts) {
    if (!t) continue;
    const e = effOf(t);
    for (const k in e) sum[k] = (sum[k] || 0) + e[k];
    if (t.st) {
      const D = starDesc(t);
      if (D.d) mechs.push({ t: t.name, d: D.d, c: starColor(t) || '#ddd0ee' });
    }
  }
  return { sum, mechs };
}

/** 凹雕典藏格子（換裝 / 行囊共用） */
function cellHtml(it: Item, attr: string, cls = '') {
  return '<button type="button" class="slot' + cls + (G.selItem === it.id ? ' sel' : '') + (unmet(G.me, it).length ? ' bad' : '') + (sealOn(it) ? ' sl' : '') + setCls(it) + rbCls(it) + redCls(it) + '" ' + attr +
    ' style="--qc:' + colOf(it) + setVar(it) + '" aria-label="' + it.name + '"><img alt="" src="' + ICON_URL[it.type] + '">' + sealBadge(it) + setMarks(it) + '<i>' + badge(it) + '</i></button>';
}

/* ---- 共用負重閾值條（直接標出 輕盈／普通／沉重／超重 區間與精確重量切點） ---- */
function loadBarHtml(now) {
  const L = LOAD_TIERS[now.loadTier], cap = now.loadCap || 1;
  const pct = Math.min(100, (now.load / cap / 1.2) * 100);
  const ticks = [0.3, 0.7, 1].map(r =>
    '<span class="ltk" style="left:' + (r / 1.2 * 100).toFixed(2) + '%"><small>' + fmtW(cap * r) + '</small></span>'
  ).join('');
  return '<div class="load-block" title="' + L.n + '：' + L.d + '" style="--lc:' + L.c + '">' +
    '<div class="load-r"><span class="lw">負重 <b class="lval">' + fmtW(now.load) + '</b></span></div>' +
    '<div class="lbar-wrap"><div class="ltrack">' +
    '<span class="lseg s0"></span><span class="lseg s1"></span><span class="lseg s2"></span><span class="lseg s3"></span>' +
    '<i class="lfill" style="width:' + pct.toFixed(1) + '%"></i>' + ticks + '</div>' +
    '<div class="ltier">' + LOAD_TIERS.map((T, i) => '<i' + (i === now.loadTier ? ' class="on" style="--lc:' + T.c + '"' : '') + '>' + T.n + '</i>').join('') + '</div></div></div>';
}

/* ---- 1. 屬性頁右欄 ---- */
function attrPageHtml(now) {
  const w = G.me.weapon, S = scaleOf(w), req = reqOf(w), bad = unmet(G.me, w);
  const attrsHtml = ATTRS.map(A => {
    const sc = S[A.k], miss = bad.includes(A.k);
    return '<div class="attr' + (miss ? ' bad' : sc ? ' scaled' : '') + '" title="' + A.d + '"><span>' + A.n + (sc ? '<i class="gr">' + grade(sc) + '</i>' : '') + (miss ? '<i class="need">需' + req[A.k] + '</i>' : '') + '</span><b>' + G.me[A.k] + '</b></div>';
  }).join('');
  return '<div class="sec-hd top-hd"><span>基礎能力</span><b class="wref' + (bad.length ? ' bad' : '') + '">' + itemName(w) + '</b></div>' +
    '<div class="big3">' +
    '<div class="b3-item" style="--kc:var(--crimson-hi)"><span>生命</span><b>' + now.maxHp + '</b></div>' +
    '<div class="b3-item" style="--kc:var(--gold-hi)"><span>攻擊</span><b>' + now.atk + '</b></div>' +
    '<div class="b3-item" style="--kc:var(--steel)"><span>防禦</span><b>' + now.def + '</b></div></div>' +
    loadBarHtml(now) + '<div class="cx-rule gem"></div>' +
    '<div class="attr-sec"><div id="attrList" class="attr2col">' + attrsHtml + '</div></div>' +
    '<button type="button" class="det-cta" data-det-open><span>戰鬥詳情</span><em>›</em></button>';
}

/* ---- 2. 武裝頁總覽（點銘牌直接展開平鋪格子＋即時攻防與負重摘要） ---- */
function gearOverviewHtml(now) {
  const w = G.me.weapon, a = G.me.armor, bad = unmet(G.me, w), A = a ? armorStats(a) : null;
  const wPool = G.me.inv.filter(it => slotOf(it) === 'weapon').length;
  const aPool = G.me.inv.filter(it => slotOf(it) === 'armor').length;
  const wCard = '<div class="gear-card' + (bad.length ? ' bad' : '') + '" data-gear-swap="weapon" style="--gc:' + colOf(w) + '">' +
    '<div class="gi-ico"><img alt="" src="' + ICON_URL[w.type] + '">' + sealBadge(w) + (w.up ? '<i class="gup">+' + w.up + '</i>' : '') + '</div>' +
    '<div class="gi-info"><div class="gi-top"><span class="gi-tag">武器</span><b style="color:' + colOf(w) + '">' + itemName(w) + '</b></div>' +
    '<div class="gi-nums"><span>攻擊<em>' + now.atk + '</em></span><span>重量<em>' + fmtW(W_WEIGHT[w.type] || 4) + '</em></span>' + (bad.length ? '<span class="bad">能力未達</span>' : '') + '</div>' +
    '<div class="gi-meta">' + Object.entries(scaleOf(w)).map(([k, v]) => ATTR_NAME[k] + ' ' + grade(v)).join(' · ') + ' ｜ ' + WT[w.type].sn + '</div></div>' +
    '<div class="gp-arrow"><span>換裝 ›</span><small>' + wPool + ' 件</small></div></div>';
  const aCard = a && A
    ? '<div class="gear-card" data-gear-swap="armor" style="--gc:' + colOf(a) + '">' +
      '<div class="gi-ico"><img alt="" src="' + ICON_URL[a.type] + '">' + (a.up ? '<i class="gup">+' + a.up + '</i>' : '') + '</div>' +
      '<div class="gi-info"><div class="gi-top"><span class="gi-tag">防具</span><b style="color:' + colOf(a) + '">' + itemName(a) + '</b></div>' +
      '<div class="gi-nums"><span>防禦<em>' + A.def + '</em></span><span>生命<em>+' + A.hp + '</em></span><span>重量<em>' + A_WEIGHT[A.cls] + '</em></span></div>' +
      '<div class="gi-meta">' + ACLS[A.cls].n + ' · ' + ACLS[A.cls].d + '</div></div>' +
      '<div class="gp-arrow"><span>換裝 ›</span><small>' + aPool + ' 件</small></div></div>'
    : '<div class="gear-card empty-g" data-gear-swap="armor" style="--gc:#6d768c">' +
      '<div class="gi-ico no-gear">' + partSvg('armor', 24, 'ghost') + '</div>' +
      '<div class="gi-info"><div class="gi-top"><span class="gi-tag">防具</span><b class="dim">未裝備防具</b></div>' +
      '<div class="gi-nums"><span>防禦<em>0</em></span><span>重量<em>0</em></span></div>' +
      '<div class="gi-meta">輕裝狀態 · 翻滾輕快</div></div>' +
      '<div class="gp-arrow"><span>著裝 ›</span><small>' + aPool + ' 件</small></div></div>';
  const gearFoot = '<div class="gear-foot">' +
    '<div class="big3 compact">' +
    '<div class="b3-item" style="--kc:var(--crimson-hi)"><span>生命</span><b>' + now.maxHp + '</b></div>' +
    '<div class="b3-item" style="--kc:var(--gold-hi)"><span>攻擊</span><b>' + now.atk + '</b></div>' +
    '<div class="b3-item" style="--kc:var(--steel)"><span>防禦</span><b>' + now.def + '</b></div></div>' +
    loadBarHtml(now) + '</div>';
  return '<div class="sec-hd top-hd"><span>隨身武裝</span></div>' + wCard + '<div class="cx-rule soft"></div>' + aCard + '<div class="cx-rule soft"></div>' + gearFoot;
}

/* ---- 3. 星飾頁總覽：中央四象星環（動態星座連線＋能量弧光）＋ 右欄套裝共鳴（Ⅱ/Ⅳ）與詞條 ---- */
const RING_PT: [number, number][] = [[120, 28], [212, 120], [120, 212], [28, 120]];
function ringArc(a: number, b: number) {
  const pa = RING_PT[a], pb = RING_PT[b], cw = (b - a + 4) % 4 === 1;
  return 'M' + pa[0] + ' ' + pa[1] + 'A92 92 0 0 ' + (cw ? 1 : 0) + ' ' + pb[0] + ' ' + pb[1];
}
function ringStageHtml(ts: (Item | null)[]) {
  const list = setStates(ts), active = list.filter(s => s.on2), main = active[0] || list[0];
  const isDual = active.length > 1, isFull = !!(active[0] && active[0].on4);
  const centerLabel = isDual ? '雙星共鳴' : main ? SSETS[main.set].n : '未銘星紋';
  const centerSub = isDual ? '2 + 2' : main ? main.n + ' / 4' : '0 / 4';
  const centerIcon = isDual
    ? '<span class="dual-emb">' + setEmb(active[0].set, 26) + '<i class="dual-spark"></i>' + setEmb(active[1].set, 26) + '</span>'
    : main ? setEmb(main.set, 38) : partSvg('crest', 26, 'ghost');

  // 記錄各槽位所屬的啟動套裝色，用來點亮該槽位與星座連線
  const slotCol: (string | null)[] = [null, null, null, null];
  let fx = '<circle cx="120" cy="120" r="92" class="rf-base"/>' +
    '<circle cx="120" cy="120" r="56" class="rf-inner"/>' +
    '<path d="M120 44V58M120 182V196M44 120H58M182 120H196" class="rf-tick"/>';

  if (isFull) {
    const s = active[0], c = SET_C[s.set];
    for (let i = 0; i < 4; i++) slotCol[i] = c;
    fx += '<g class="rf-grp full" style="--fc:' + c + '">' +
      '<circle cx="120" cy="120" r="92" class="rf-glow"/>' +
      '<circle cx="120" cy="120" r="92" class="rf-core"/>' +
      '<circle cx="120" cy="120" r="92" class="rf-flow"/>' +
      '<polygon points="120,28 212,120 120,212 28,120" class="rf-star-glow"/>' +
      '<polygon points="120,28 212,120 120,212 28,120" class="rf-star"/>' +
      '<polygon points="120,28 212,120 120,212 28,120" class="rf-star-flow"/>' +
      '<path d="M120 28L120 212M28 120L212 120" class="rf-tether"/>' +
      '<g class="rf-spin"><circle cx="120" cy="120" r="56" class="rf-rune"/>' +
      '<polygon points="120,59 123,64 120,69 117,64" class="rf-node"/><polygon points="120,171 123,176 120,181 117,176" class="rf-node"/>' +
      '<polygon points="59,120 64,123 69,120 64,117" class="rf-node"/><polygon points="171,120 176,123 181,120 176,117" class="rf-node"/></g>' +
      (s.rb ? '<circle cx="120" cy="120" r="64" class="rf-rb"/>' : '') + '</g>';
  } else if (active.length) {
    active.forEach((s, gi) => {
      const c = SET_C[s.set], idxs = [0, 1, 2, 3].filter(i => s.qs[i] > 0);
      for (const i of idxs) slotCol[i] = c;
      let g = '';
      for (let m = 0; m < idxs.length; m++) {
        for (let k = m + 1; k < idxs.length; k++) {
          const a = idxs[m], b = idxs[k], pa = RING_PT[a], pb = RING_PT[b], diff = Math.abs(b - a);
          if (diff === 2) {
            const d = 'M' + pa[0] + ' ' + pa[1] + 'L' + pb[0] + ' ' + pb[1];
            g += '<path d="' + d + '" class="rf-glow"/><path d="' + d + '" class="rf-core"/><path d="' + d + '" class="rf-flow"/>';
          } else {
            const arc = ringArc(a, b), chord = 'M' + pa[0] + ' ' + pa[1] + 'L' + pb[0] + ' ' + pb[1];
            const mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2;
            g += '<path d="' + arc + '" class="rf-glow"/><path d="' + arc + '" class="rf-core"/><path d="' + arc + '" class="rf-flow"/>' +
              '<path d="' + chord + '" class="rf-chord"/>' +
              '<polygon points="' + mx + ',' + (my - 4) + ' ' + (mx + 4) + ',' + my + ' ' + mx + ',' + (my + 4) + ' ' + (mx - 4) + ',' + my + '" class="rf-node"/>';
          }
        }
      }
      for (const i of idxs) {
        const p = RING_PT[i];
        g += '<path d="M' + p[0] + ' ' + p[1] + 'L120 120" class="rf-tether"/>';
      }
      // 內圈共鳴符文弧：單套繞一圈，2+2 雙星各自佔半圈對稱旋轉
      if (isDual) {
        const half = gi === 0 ? 'M120 64A56 56 0 0 1 176 120' : 'M120 176A56 56 0 0 1 64 120';
        g += '<g class="rf-spin' + (gi ? ' rev' : '') + '"><path d="' + half + '" class="rf-rune-arc"/></g>';
      } else {
        g += '<g class="rf-spin"><circle cx="120" cy="120" r="56" class="rf-rune"/></g>';
      }
      fx += '<g class="rf-grp" style="--fc:' + c + '">' + g + '</g>';
    });
  }

  const slots = [0, 1, 2, 3].map(i => {
    const t = ts[i], c = t ? colOf(t) : '#5f564a', rc = slotCol[i];
    const mark = !t || !t.st ? '' : t.st.rb ? '<em class="srb" title="虹光百搭">' + rbEmb(14) + '</em>' : t.st.set ? '<em class="sem" style="--ec:' + SET_C[t.st.set] + '">' + setEmb(t.st.set, 13) + '</em>' : '';
    return '<button type="button" class="rslot ' + PPOS[i] + setCls(t) + rbCls(t) + redCls(t) + (rc ? ' lit' : '') + (t ? '' : ' empty') + '" data-tslot="' + i + '" style="--qc:' + c + setVar(t) + (rc ? ';--rc:' + rc : '') + '" aria-label="' + PARTS[i].n + '">' +
      '<span class="rei">' + mark + (t ? '<img alt="" src="' + ICON_URL[t.type] + '">' : partSvg(PKEY[i], 22, 'ghost')) + '</span>' +
      '<small style="color:' + (t ? c : 'var(--ash)') + '">' + (t ? itemName(t) : PARTS[i].n) + '</small></button>';
  }).join('');

  const c1 = active[0] ? SET_C[active[0].set] : '#7cb4ff';
  const c2 = active[1] ? SET_C[active[1].set] : c1;
  const stCls = isFull ? ' is-full' : isDual ? ' is-dual' : active.length ? ' is-on' : '';
  return '<div class="ring-stage' + stCls + '" style="--c1:' + c1 + ';--c2:' + c2 + '">' +
    '<div class="ring-aura"></div>' +
    '<svg class="ring-fx" viewBox="0 0 240 240" fill="none" aria-hidden="true">' + fx + '</svg>' +
    '<div class="ring-totem">' + centerIcon + '<b>' + centerLabel + '</b><span>' + centerSub + '</span></div>' + slots + '</div>';
}

function setAuraHtml(s: ReturnType<typeof setStates>[number], ts: (Item | null)[], compact = false, titlePrefix = '') {
  const S = SSETS[s.set];
  const parts = !compact ? '<span class="sparts">' + PKEY.map((k, i) => {
    const it = ts[i];
    const match = it && it.st && (it.st.rb || it.st.set === s.set);
    return match ? partSvg(k, 13, 'on', starColor(it) || SQ[it.st.q]?.c || '#efe8d8') : partSvg(k, 13, 'off');
  }).join('') + '</span>' : '';
  return '<div class="set-aura' + (s.on2 ? ' lit' : '') + (compact ? ' compact' : '') + '" style="--sc:' + SET_C[s.set] + '">' +
    '<div class="sa-hd">' + setEmb(s.set, compact ? 16 : 20) + '<span class="sa-nm">' + titlePrefix + S.n + '</span>' + parts + '<span class="sa-cnt">' + s.n + ' / 4</span></div>' +
    '<div class="tlines">' +
    '<div class="tline' + (s.on2 ? ' on' : '') + (s.on4 ? ' lit-link' : '') + '"><span class="roman">Ⅱ</span><div class="tcopy"><b>' + S.t2[0] + '</b><span>' + S.t2[1] + '</span></div></div>' +
    '<div class="tline' + (s.on4 ? ' on' : '') + (s.rb && s.on4 ? ' rb' : '') + '"><span class="roman">Ⅳ</span><div class="tcopy"><b>' + S.t4[0] + '</b><span>' + S.t4[1] + '</span></div></div>' +
    '</div></div>';
}

function trinketOverviewHtml() {
  const ts = G.me.trinkets;
  const sets = setStates(ts), { sum, mechs } = trinketSummary(ts);
  const ks = Object.keys(sum).filter(k => STAT_META[k]);
  const setsHtml = sets.length
    ? sets.map(s => setAuraHtml(s, ts, sets.length > 1)).join('')
    : '<div class="set-empty">尚未銘刻星紋</div>';
  const afHtml = ks.length
    ? '<div class="affix-2col">' + ks.slice(0, 6).map(k => { const M = STAT_META[k]; return '<div class="af-row" style="--ac:' + M.c + '"><span>' + M.n + '</span><b>' + M.fmt(sum[k]) + '</b></div>'; }).join('') + '</div>'
    : '';
  const mechHtml = mechs.slice(0, 1).map(m => '<div class="mech-line" style="--mc:' + m.c + '"><b>' + m.t + '</b><span>' + m.d + '</span></div>').join('');
  return '<div class="sec-hd top-hd"><span>星紋共鳴</span></div>' + setsHtml + (afHtml || mechHtml ? '<div class="cx-rule soft"></div>' + afHtml + mechHtml : '');
}

/* ---- 4. 換裝模式：中欄篩選條 ＋ 平鋪格子 ---- */
function swapTabsHtml() {
  if (nav === 'gear') {
    return '<button type="button" class="sw-back" data-gear-back>‹ 返回</button>' +
      '<div class="sw-chips">' +
      '<button type="button" class="sw-chip' + (gearSwap === 'weapon' ? ' on' : '') + '" data-gear-swap="weapon">' + partSvg('weapon', 12, 'cpart') + '武器</button>' +
      '<button type="button" class="sw-chip' + (gearSwap === 'armor' ? ' on' : '') + '" data-gear-swap="armor">' + partSvg('armor', 12, 'cpart') + '防具</button></div>';
  }
  return '<button type="button" class="sw-back" data-tslot-reset>‹ 返回</button>' +
    '<div class="sw-chips">' +
    [0, 1, 2, 3].map(i => '<button type="button" class="sw-chip' + (tSlot === i ? ' on' : '') + '" data-tslot="' + i + '">' + partSvg(PKEY[i], 12, 'cpart') + PARTS[i].n + '</button>').join('') + '</div>';
}

function swapGridHtml() {
  const isT = nav === 'trinket';
  const targetSlot = isT ? 't' + tSlot : gearSwap!;
  const worn = eqAt(targetSlot);
  const cand = G.me.inv.map((it, i) => ({ it, i })).filter(o => isT ? slotOf(o.it) === 'trinket' && partIdx(o.it) === tSlot : slotOf(o.it) === gearSwap);
  const L: { it: Item; i: number }[] = [...(worn ? [{ it: worn, i: -1 }] : []), ...cand];
  if (!L.length) return '<div class="empty">行囊中無對應物件</div>';
  const curSet = setState(G.me.trinkets).set, order = [...(curSet ? [curSet] : []), ...SSET_KEYS.filter(k => k !== curSet), 'rb', 'old'];
  const grp = (it: Item) => isT ? order.indexOf(!it.st ? 'old' : it.st.rb ? 'rb' : it.st.set) : worn && it.type === worn.type ? -1 : it.type.charCodeAt(0);
  const rank = (it: Item) => isT ? (it.st ? (it.st.rb ? 5 : it.st.q) : 0) : it.rarity * 100 + (it.up || 0);
  L.sort((a, b) => (a.i < 0 ? -1 : b.i < 0 ? 1 : grp(a.it) - grp(b.it) || rank(b.it) - rank(a.it)));
  const cells = L.map(o => o.i < 0 ? cellHtml(o.it, 'data-worn="' + keyOf(o.it) + '"', ' cur') : cellHtml(o.it, 'data-i="' + o.i + '"'));
  while (cells.length < 20) cells.push('<div class="slot blank"></div>');
  return cells.join('');
}

/* ---- 5. 換裝／行囊共用：右側飾品套裝預覽 ＋ 典藏詳情卡 ---- */
function trinketSetPreviewHtml(sel: NonNullable<Sel>, now) {
  const it = sel.it;
  if (slotOf(it) !== 'trinket' || !it.st) return '';
  const ts = G.me.trinkets, pi = partIdx(it);
  if (sel.where === 'eq') {
    const list = setStates(ts);
    const target = it.st.set ? list.find(s => s.set === it.st!.set) : list[0];
    return target ? setAuraHtml(target, ts, true) : '';
  }
  const rbConflict = it.st.rb ? otherRainbow(ts, pi) : null;
  if (rbConflict) return '<div class="prev-banner" style="--pc:var(--opal)"><span>虹光限一件 · 已戴 ' + rbConflict.name + '</span><b>須先卸下</b></div>';

  const pvEq = eqWith(it), nxt = calcStats(G.me, pvEq);
  const oldSets = setStates(ts), newSets = setStates(pvEq.trinkets);
  const old4 = oldSets.find(s => s.on4)?.set, new4 = newSets.find(s => s.on4)?.set;
  const dAtk = nxt.atk - now.atk, dHp = nxt.maxHp - now.maxHp;
  const diffTxt = [dAtk ? '攻 ' + (dAtk > 0 ? '+' : '') + dAtk : '', dHp ? '血 ' + (dHp > 0 ? '+' : '') + dHp : ''].filter(Boolean).join(' · ');
  let banner = '';
  if (old4 && !new4) banner = '<div class="prev-banner" style="--pc:var(--crimson-hi)"><span>' + SSETS[old4].n + ' Ⅳ 階將中斷</span>' + (diffTxt ? '<b>' + diffTxt + '</b>' : '') + '</div>';
  else if (!old4 && new4) banner = '<div class="prev-banner" style="--pc:var(--jade)"><span>' + SSETS[new4].n + ' Ⅳ 階全開 ✦</span>' + (diffTxt ? '<b>' + diffTxt + '</b>' : '') + '</div>';
  else if (diffTxt) banner = '<div class="prev-banner" style="--pc:var(--gold)"><span>換裝後</span><b>' + diffTxt + '</b></div>';

  const showKey = it.st.set || newSets[0]?.set;
  const target = showKey ? (newSets.find(s => s.set === showKey) || { set: showKey, n: 0, on2: false, on4: false, rb: false, qs: [0, 0, 0, 0], rbIdx: -1 }) : null;
  return banner + (target ? setAuraHtml(target, pvEq.trinkets, true, '換裝後 · ') : '');
}

function detailPaneHtml(sel: Sel, now, inSwap: boolean) {
  const btn = (act: string, label: string, cls = '', dis = false) => '<button type="button" data-act="' + act + '" class="' + cls + '"' + (dis ? ' disabled' : '') + '>' + label + '</button>';
  if (!sel) return { body: '<div class="sec-hd top-hd"><span>典藏詳情</span></div>', btns: '' };
  const sl = slotOf(sel.it);
  const cmp = sel.where === 'bag' ? (sl === 'weapon' ? G.me.weapon : sl === 'armor' ? G.me.armor : null) : null;
  const body = '<div class="sec-hd top-hd"><span>' + (sel.where === 'eq' ? '佩戴中' : '典藏詳情') + '</span></div>' +
    itemCard(sel.it, cmp, 'det') + trinketSetPreviewHtml(sel, now);
  let btns = '';
  if (sel.where === 'bag') {
    const bad = sl !== 'trinket' && unmet(G.me, sel.it).length > 0;
    const rbBlock = sl === 'trinket' && !!sel.it.st?.rb && !!otherRainbow(G.me.trinkets, partIdx(sel.it));
    const putLabel = bad ? '能力未達' : rbBlock ? '虹光限一件' : inSwap ? '換裝' : '裝備';
    const putBtn = sl === 'seal' ? '' : btn('equip', putLabel, 'go', bad || rbBlock);
    btns = '<button type="button" id="salvAll" class="salv' + (salvArm === sel.it.id ? ' arm' : '') + '">' + (salvArm === sel.it.id ? '確認分解' : '分解 ' + gainHtml([sel.it])) + '</button>' + putBtn;
  } else if (canUnequip(sel)) {
    btns = btn('off', '脫下', 'off');
  }
  return { body, btns };
}

/* ---- 6. 詳細戰鬥屬性彈窗 ---- */
function renderDetModal(now) {
  const { sum, mechs } = trinketSummary(G.me.trinkets);
  const T = now.tfx || {}, pc = (v: number) => (Math.round(v) > 0 ? '+' : '') + Math.round(v) + '%';
  const ks = STAT_KEYS.filter(k => sum[k]);                              // 照 13 條的順序
  /* 13 條核心詞條全部列出（數字 = 能力值、裝備、飾品加起來的總和；沒有加成就顯示 0%，玩家才知道這條還能堆） */
  const row = (n: string, v: string, c = '') => '<div class="drow"><span>' + n + '</span><b' + (c ? ' style="color:' + c + '"' : '') + '>' + v + '</b></div>';
  const cap = (n: string, v: number, txt: string, max: number, cc: string) => '<div class="drow"><span>' + n + '</span><div class="capw"><b>' + txt + '</b><div class="capb"><i style="width:' + Math.min(100, v / max * 100) + '%;--cc:' + cc + '"></i></div><span class="capm">' + max + '</span></div></div>';
  const sec = (h: string, body: string) => '<div class="det-sec"><h4>' + h + '</h4>' + body + '</div>';
  const defPct = Math.round(now.defRed * 100), cdrPct = Math.round(now.cdr * 100), aspdPct = Math.round((now.aspd - 1) * 100);
  const out = sec('輸出',
    row('攻擊力', String(now.atk), 'var(--gold-hi)') +
    row('攻擊速度', pc(aspdPct)) +
    cap('暴擊率', now.crit, now.crit + '%', 60, 'var(--gold)') +
    row('技能傷害', pc(T.skillPct || 0)) +
    cap('技能冷卻', cdrPct, '-' + cdrPct + '%', 50, 'var(--jade)') +
    row('蓄力速度', pc(T.charge || 0)));
  const ail = sec('異常',
    row('異常累積', pc(T.fxBuild || 0)) +
    row('異常傷害', pc(T.ailPct || 0)));
  const live = sec('生存',
    '<div class="drow"><span>防禦力</span><div class="capw"><b>' + now.def + '</b><span class="capm">減傷 ' + defPct + '%</span><div class="capb"><i style="width:' + Math.min(100, defPct / 40 * 100) + '%;--cc:var(--steel)"></i></div><span class="capm">40</span></div></div>' +
    row('最大生命', String(now.maxHp)) +
    row('吸血', pc(now.ls * 100)) +
    row('體力回復速度', pc(T.stRegen || 0)) +
    row('反傷', Math.round(T.thorns || 0) + '%') +
    row('體力上限', String(now.maxSt)));
  const star = sec('星飾詞條',
    (ks.length ? '<div class="affix-2col">' + ks.map(k => { const M = STAT_META[k]; return '<div class="af-row" style="--ac:' + M.c + '"><span>' + M.n + '</span><b>' + M.fmt(sum[k]) + '</b></div>'; }).join('') + '</div>' : '<div class="dim-note">尚未佩戴詞條星飾</div>') +   // 兩欄並排，跟星飾頁一樣
    mechs.map(m => '<div class="mech-line" style="--mc:' + m.c + ';margin-top:6px"><b>' + m.t + '</b><span>' + m.d + '</span></div>').join(''));
  const col = '<div class="det-col" style="display:flex;flex-direction:column;gap:14px;min-width:0">';   // 左欄 輸出＋異常、右欄 生存＋星飾詞條（不動 style.css：別的視窗在改）
  const body = $('invDetBody'); body.style.maxHeight = 'calc(100vh - 160px)'; body.style.overflowY = 'auto';   // 小螢幕放不下就捲動
  body.innerHTML = col + out + ail + '</div>' + col + live + star + '</div>';
}

/* ---- 批量分解卡 ---- */
function batchCard() {
  const B = batchItems(), { s, g } = salvSum(B), b = (act: string, label: string) => '<button type="button" class="sact" data-act="' + act + '">' + label + '</button>';
  return '<div class="sec-hd top-hd"><span>批量分解</span></div>' +
    '<div class="batchcard"><div class="bnums"><span>已選 <b>' + B.length + '</b> 件</span><span>魂晶 <b class="soul">+' + s + '</b></span><span>金幣 <b class="gold">+' + g + '</b></span></div>' +
    '<div class="sacts">' + b('bjunk', '選未強化') + b('bclear', '全取消') + b('bexit', '結束') + '</div></div>';
}

/* ---- 進入換裝預設選中 ---- */
function openGearSwap(which: 'weapon' | 'armor') {
  nav = 'gear'; gearSwap = which; tSlot = null; salvArm = 0;
  const cur = eqAt(which), first = G.me.inv.find(it => slotOf(it) === which);
  G.selItem = cur ? cur.id : first ? first.id : null;
  renderInv();
}
function openTrinketSwap(pi: number) {
  nav = 'trinket'; tSlot = pi; gearSwap = null; salvArm = 0;
  const cur = G.me.trinkets[pi], first = G.me.inv.find(it => slotOf(it) === 'trinket' && partIdx(it) === pi);
  G.selItem = cur ? cur.id : first ? first.id : null;
  renderInv();
}

/* ---- 主渲染 ---- */
export function renderInv() {
  $('invCount').textContent = G.me.inv.length + '/' + INV_MAX;
  $('invGold').innerHTML = hudIcon('金幣') + '<span>金幣</span><b>' + G.me.gold + '</b>';
  $('invSouls').innerHTML = hudIcon('魂晶') + '<span>魂晶</span><b>' + G.me.souls + '</b>';

  const inSwap = (nav === 'gear' && gearSwap !== null) || (nav === 'trinket' && tSlot !== null);
  const view = inSwap ? 'swap' : nav;
  $('cWrap').className = 'cwrap v-' + view;
  for (const b of document.querySelectorAll<HTMLElement>('#invTabs [data-nav]')) b.classList.toggle('on', b.dataset.nav === nav);

  const eq = curEq(G.me), now = calcStats(G.me, eq), sel = selected();
  if (sel && salvArm && salvArm !== sel.it.id) salvArm = 0;

  const mainSet = setStates(eq.trinkets)[0];
  $('invMenu').style.setProperty('--aura', mainSet ? SET_C[mainSet.set] : '#7cb4ff');

  // 中欄
  if (!inSwap && (nav === 'attr' || nav === 'gear')) {
    $('midStage').hidden = false; $('bagSec').hidden = true;
    ($('midStage').querySelector('.dollbox') as HTMLElement).hidden = false;
    $('heroSub').hidden = false; $('ringWrap').hidden = true;
    drawDoll();
    $('heroSub').innerHTML = '<b>' + itemName(G.me.weapon) + '</b><small>' + (G.me.armor ? itemName(G.me.armor) : '輕裝旅人') + '</small>';
  } else if (!inSwap && nav === 'trinket') {
    $('midStage').hidden = false; $('bagSec').hidden = true;
    ($('midStage').querySelector('.dollbox') as HTMLElement).hidden = true;
    $('heroSub').hidden = true; $('ringWrap').hidden = false;
    $('ringWrap').innerHTML = ringStageHtml(eq.trinkets);
  } else {
    $('midStage').hidden = true; $('bagSec').hidden = false;
    const bg = $('bagGrid'), viewKey = inSwap ? 'swap:' + nav + ':' + (gearSwap ?? tSlot) : 'bag:' + bagFilter;
    const bagY = viewKey === lastView ? bg.scrollTop : 0;
    if (inSwap) {
      $('swapTabs').hidden = false; $('bagTabs').hidden = true;
      $('swapTabs').innerHTML = swapTabsHtml();
      bg.innerHTML = swapGridHtml();
    } else {
      $('swapTabs').hidden = true; $('bagTabs').hidden = false;
      for (const b of document.querySelectorAll<HTMLElement>('#bagTabs button')) b.classList.toggle('on', b.dataset.f === bagFilter);
      if (bagFilter === 'mat') bg.innerHTML = '<div class="matlist">' + MAT_KEYS.map(k => '<div class="matrow"><img alt="" src="' + ORE_URL[k] + '"><span style="color:' + MATS[k].c + '">' + MATS[k].n + '<small>' + MATS[k].d + '</small></span><b>' + (G.me.mats[k] || 0) + '</b></div>').join('') + '</div>';
      else {
        const cells = G.me.inv.map((it, i) => ({ it, i })).filter(o => bagFilter === 'all' || slotOf(o.it) === bagFilter).map(({ it, i }) => cellHtml(it, 'data-i="' + i + '"', batch && batch.has(it.id) ? ' pick' : ''));
        if (bagFilter === 'all') while (cells.length < INV_MAX) cells.push('<div class="slot blank"></div>');
        bg.innerHTML = cells.length ? cells.join('') : '<div class="empty">尚無物件</div>';
      }
    }
    bg.scrollTop = bagY;
    lastView = viewKey;
  }
  if (!inSwap && nav !== 'bag') lastView = nav;

  // 右欄
  const info = $('cInfo'), keepY = info.querySelector('.cscroll')?.scrollTop || 0;
  const animKey = view + ':' + (gearSwap ?? '') + ':' + (tSlot ?? '');
  const animate = animKey !== lastAnimKey;
  lastAnimKey = animKey;
  info.classList.toggle('top-align', inSwap || nav === 'bag');

  let body = '', btns = '';
  if (nav === 'attr') body = attrPageHtml(now);
  else if (nav === 'gear' && !inSwap) body = gearOverviewHtml(now);
  else if (nav === 'trinket' && !inSwap) body = trinketOverviewHtml();
  else if (nav === 'bag' && batch) {
    const B = batchItems(); body = batchCard();
    btns = '<button type="button" id="salvAll" class="salv' + (batchArm ? ' arm' : '') + '"' + (B.length ? '' : ' disabled') + '>' + (!B.length ? '勾選物件' : batchArm ? '確認分解 ' + B.length + ' 件' : '分解 ' + B.length + ' 件 ' + gainHtml(B)) + '</button>';
  } else {
    const useSel = nav === 'bag' ? (sel && sel.where === 'bag' ? sel : null) : sel;
    const d = detailPaneHtml(useSel, now, inSwap);
    body = d.body; btns = d.btns;
  }

  info.innerHTML = '<div class="cscroll' + (animate ? ' anim-in' : '') + '">' + body + '</div>' + (btns ? '<div class="cbtns">' + btns + '</div>' : '');
  const sc = info.querySelector('.cscroll'); if (sc && sel && sel.it.id === lastSelId) sc.scrollTop = keepY; lastSelId = sel ? sel.it.id : null;

  const det = $('invDet');
  det.hidden = !detOpen;
  if (detOpen) renderDetModal(now);
}

/** 裝備背包裡的一件物品（含虹光限戴 1 件檢查） */
function equipIt(it: Item, keepSel = false) {
  const sl = slotOf(it), idx = G.me.inv.indexOf(it); if (sl === 'seal' || idx < 0) return;
  if (sl !== 'trinket' && unmet(G.me, it).length) { toast('能力未達門檻', '#eb838b'); return; }
  if (sl === 'trinket') {
    const ti = partIdx(it), other = it.st?.rb ? otherRainbow(G.me.trinkets, ti) : null;
    if (other) { toast('虹光遺物僅限佩戴一件（已戴 ' + other.name + '）', '#ddd0ee'); return; }
    const old = G.me.trinkets[ti]; G.me.inv.splice(idx, 1, ...(old ? [old] : [])); G.me.trinkets[ti] = it;
  } else {
    const old = G.me[sl]; G.me.inv.splice(idx, 1, ...(old ? [old] : [])); G.me[sl] = it;
  }
  G.selItem = keepSel ? it.id : null; salvArm = 0; recalc(G.me); sfx.pick(); renderInv(); save();
}

/* ---- 點擊事件 ---- */
$('invMenu').addEventListener('click', e => {
  if ((e.target as HTMLElement).id === 'invDet') { detOpen = false; renderInv(); return; }
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-nav],[data-f],[data-i],[data-worn],[data-act],[data-close],[data-det-open],[data-det-close],[data-gear-swap],[data-gear-back],[data-tslot],[data-tslot-reset],#salvAll');
  if (!t || (t as HTMLButtonElement).disabled) return;
  if (t.id !== 'salvAll') batchArm = false;
  if (holdFired && t.dataset.i !== undefined) { holdFired = false; return; }
  if (t.hasAttribute('data-close')) { detOpen = false; setMenu(null); return; }
  if (t.hasAttribute('data-det-open')) { detOpen = true; renderInv(); return; }
  if (t.hasAttribute('data-det-close')) { detOpen = false; renderInv(); return; }
  if (t.dataset.nav) { nav = t.dataset.nav as Nav; gearSwap = null; tSlot = null; batch = null; detOpen = false; G.selItem = null; salvArm = 0; renderInv(); return; }
  if (t.dataset.gearSwap) { openGearSwap(t.dataset.gearSwap as 'weapon' | 'armor'); return; }
  if (t.hasAttribute('data-gear-back')) { gearSwap = null; G.selItem = null; salvArm = 0; renderInv(); return; }
  if (t.dataset.tslot !== undefined) { openTrinketSwap(+t.dataset.tslot); return; }
  if (t.hasAttribute('data-tslot-reset')) { tSlot = null; G.selItem = null; salvArm = 0; renderInv(); return; }
  if (t.dataset.f) { nav = 'bag'; gearSwap = null; tSlot = null; bagFilter = t.dataset.f; renderInv(); return; }
  if (t.dataset.worn) { const it = eqAt(t.dataset.worn); G.selItem = it ? it.id : null; salvArm = 0; renderInv(); return; }
  if (t.dataset.i !== undefined && batch) { const it = G.me.inv[+t.dataset.i]; if (it) { if (batch.has(it.id)) batch.delete(it.id); else batch.add(it.id); } renderInv(); return; }
  if (t.dataset.act && batch) { const a = t.dataset.act;
    if (a === 'bjunk') for (const it of G.me.inv) if (junk(it)) batch.add(it.id);
    if (a === 'bclear') batch.clear();
    if (a === 'bexit') batch = null;
    renderInv(); return; }
  if (t.dataset.i !== undefined) { const it = G.me.inv[+t.dataset.i]; const inSwap = gearSwap !== null || tSlot !== null; G.selItem = it && (inSwap || G.selItem !== it.id) ? it.id : null; salvArm = 0; renderInv(); return; }
  const sel = selected(), inSwap = gearSwap !== null || tSlot !== null;
  if (t.dataset.act === 'equip' && sel && sel.where === 'bag') { equipIt(sel.it, inSwap); return; }
  if (t.dataset.act === 'off' && canUnequip(sel)) {
    if (sel.slot === 'armor') G.me.armor = null; else G.me.trinkets[sel.ti] = null; G.me.inv.push(sel.it);
    recalc(G.me); G.selItem = inSwap ? sel.it.id : null; salvArm = 0; sfx.pick(); renderInv(); save(); return; }
  if (t.id === 'salvAll') {
    const gone = batch ? batchItems() : sel && sel.where === 'bag' ? [sel.it] : []; if (!gone.length) return;
    if (batch ? !batchArm : precious(gone[0]) && salvArm !== gone[0].id) { if (batch) batchArm = true; else salvArm = gone[0].id; renderInv(); return; }
    const { s, g } = salvSum(gone); G.me.inv = G.me.inv.filter(it => !gone.includes(it)); G.me.souls += s; G.me.gold += g;
    toast('分解 ' + gone.length + ' 件 · 魂晶 +' + s + '、金幣 +' + g, '#c9ae74'); batch = null; batchArm = false;
    recalc(G.me); G.selItem = null; salvArm = 0; sfx.pick(); renderInv(); save(); return; }
});

/* 行囊長按 0.6 秒 → 批量分解 */
const HOLD_MS = 600;
let holdT = 0, holdX = 0, holdY = 0, holdFired = false;
const bagEl = $('bagGrid'), holdEnd = () => { clearTimeout(holdT); bagEl.querySelector('.slot.hold')?.classList.remove('hold'); };
bagEl.addEventListener('pointerdown', e => {
  holdFired = false; holdEnd(); const c = (e.target as HTMLElement).closest<HTMLElement>('.slot[data-i]'); if (!c || batch || nav !== 'bag') return;
  holdX = e.clientX; holdY = e.clientY; c.classList.add('hold');
  holdT = window.setTimeout(() => { const it = G.me.inv[+c.dataset.i]; if (!it) return; holdFired = true; sfx.pick(); startBatch(it.id); }, HOLD_MS);
});
bagEl.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - holdX, e.clientY - holdY) > 8) holdEnd(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bagEl.addEventListener(ev, holdEnd);
bagEl.addEventListener('contextmenu', e => e.preventDefault());

export function toggleInv() {
  if (openMenu === 'inv') { detOpen = false; setMenu(null); }
  else if (!openMenu && G.started && !G.me.dead) { nav = 'attr'; gearSwap = null; tSlot = null; batch = null; batchArm = false; detOpen = false; G.selItem = null; salvArm = 0; lastAnimKey = ''; renderInv(); setMenu('inv'); }
}
onTap($('bagBtn'), toggleInv);
$('veil').addEventListener('click', () => { detOpen = false; setMenu(null); });
