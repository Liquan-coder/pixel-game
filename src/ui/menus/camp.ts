// 從 menus.ts 拆出來的（只搬位置，邏輯沒改）
import { moveMerchant } from '../shop';
import { restockSmiths } from '../../world/towns';
import { G } from '../../core/state';
import { restoreWorld, placeAtCamp } from '../../game/playerUpdate';
import { save } from '../../game/save';
import { sfx } from '../../core/audio';
import { burst } from '../../game/worldUpdate';
import { setMenu, toast, hudIcon } from '../hud';
import { ATTRS, type AttrKey, soft, ATTR_BASE, perks, scaleOf } from '../../data/attrs';
import { lvCost, calcStats, curEq, level, recalc } from '../../game/player';
import { $ } from '../../core/util';
import { CAMPS, REGIONS, reg, MW } from '../../world/map';

export function restAt(c) {
  moveMerchant(); restockSmiths();
  G.lastCamp = c.id; restoreWorld(); save(); sfx.level();
  burst(G.me.x, G.me.y - 6, 14, '#f2c14e', 40); G.curCamp = c; G.campTab = 'lv'; clearPend(); renderCamp(); setMenu('camp');
  toast('生命和藥水補滿了，' + (c.dg ? '地城裡' : '野外') + '的怪物也全部復活', '#f2c14e');
}
/* 升級：先按 ＋／－ 分配（還沒花魂晶），按「確定」才一次扣掉。離開或切分頁就取消 */
const pend: Record<string, number> = {};
const clearPend = () => { for (const a of ATTRS) pend[a.k] = 0; };
clearPend();
const pendN = () => ATTRS.reduce((n, a) => n + pend[a.k], 0);
function pendCost(extra = 0) {                                          // 分配中的 n 點（再多 extra 點）總共要多少魂晶：每一級的價錢都不一樣，要一級一級加
  const tmp = { ...G.me }, n = pendN() + extra; let c = 0;
  for (let i = 0; i < n; i++) { if (tmp.freePts > 0) tmp.freePts--; else c += lvCost(tmp); tmp.vit++; }   // 重生水滴洗出來的點數先用（免費、等級不變）
  return c;
}
const withPend = () => { const p = { ...G.me }; for (const a of ATTRS) p[a.k] += pend[a.k]; p.freePts = Math.max(0, p.freePts - pendN()); return p; };
/* 升級畫面：每個能力值「現在給你什麼」直接寫數字（不用自己算）。攻擊只算現在拿的這把武器（不吃這個能力值就不寫） */
function attrLine(p, k: AttrKey) {
  const s = soft(p[k] ?? ATTR_BASE), P = perks(p), w = G.me.weapon, S = w ? scaleOf(w) : {}, pc = (v: number) => Math.round(v) + '%';
  const atk = S[k] ? '攻擊 +' + Math.round(w.atk * S[k] * .06 * s) : '';
  const L: Record<AttrKey, string[]> = {
    vit: ['生命 +' + Math.round(22 * s), '回血 +' + pc(P.heal)],
    end: ['體力 +' + Math.round(8 * s), '防禦 +' + Math.round(.5 * s), '反擊 +' + pc(P.retal)],
    str: [atk, '蓄力 +' + pc(P.charge), '蓄滿一擊 +' + pc(P.chargeDmg)],
    dex: [atk, '攻速 +' + pc(Math.min(15, .6 * s)), '翻滾體力 −' + pc(P.dodgeSave)],
    int: [atk, '冷卻 −' + pc(Math.min(15, .6 * s)), '刻印 +' + pc(P.fxBuild)],
    luk: ['暴擊率 +' + Math.round(P.crit * 10) / 10 + '%', '掉素材 +' + pc(.8 * s)] };   // 幸運也會讓暴擊更痛，但不寫出來
  return L[k].filter(Boolean).join('・');
}
function renderCamp() {
  $('campName').textContent = G.curCamp ? G.curCamp.name : '營火';
  for (const b of document.querySelectorAll<HTMLElement>('#campMenu .tabs button')) b.classList.toggle('on', b.dataset.tab === G.campTab);
  const body = $('campBody'), foot = $('campFoot');
  foot.hidden = G.campTab !== 'lv';
  if (G.campTab === 'lv') {
    const nxtCost = pendCost(1), canAdd = G.me.souls >= nxtCost, after = withPend();
    const now = calcStats(after, curEq(G.me));
    const keepY = body.scrollTop;                                       // 重畫時記住捲到哪裡（按 ＋ 不會跳回最上面）
    const free = Math.max(0, G.me.freePts - pendN());
    body.innerHTML = '<div class="lvgrid">' + ATTRS.map(a => '<div class="statrow' + (pend[a.k] ? ' pend' : '') + '"><div class="nm">' + a.n + '</div><small class="ds">' + attrLine(after, a.k) + '</small>' +   // 一格一行：名字、說明、－ 數字 ＋
      '<button type="button" class="minus" data-dec="' + a.k + '"' + (pend[a.k] ? '' : ' disabled') + ' aria-label="減少' + a.n + '">−</button>' +
      '<div class="val">' + (G.me[a.k] + pend[a.k]) + (pend[a.k] ? '<small>+' + pend[a.k] + '</small>' : '') + '</div>' +
      '<button type="button" class="plus" data-stat="' + a.k + '"' + (canAdd ? '' : ' disabled') + ' aria-label="提升' + a.n + '">+</button></div>').join('') + '</div>';
    body.scrollTop = keepY;
    const n = pendN(), cost = pendCost(), base = calcStats(G.me, curEq(G.me)), d = [];
    if (n) { if (now.maxHp !== base.maxHp) d.push('生命 +' + (now.maxHp - base.maxHp)); if (now.maxSt !== base.maxSt) d.push('體力 +' + (now.maxSt - base.maxSt)); if (now.atk !== base.atk) d.push('攻擊 +' + (now.atk - base.atk)); if (now.def !== base.def) d.push('防禦 +' + (now.def - base.def));
      if (now.crit !== base.crit) d.push('暴擊率 +' + (now.crit - base.crit) + '%'); }
    // 底下三格大字：等級、魂晶（扣完剩多少）、升級需要 → 最重要的資訊放最顯眼，不用自己算
    const S = hudIcon('魂晶'), left = G.me.souls - cost, paid = Math.max(0, n - G.me.freePts), lv0 = level(G.me);   // 用重生水滴洗出來的免費點數不會升級
    const nx1 = nxtCost - cost, tile = (cls: string, lbl: string, val: string, sub = '') => '<div class="kt ' + cls + '"><small>' + lbl + '</small><b>' + val + (sub ? '<s>' + sub + '</s>' : '') + '</b></div>';
    const tiles = tile('klv', '等級', paid ? lv0 + '<em>→</em><span>' + (lv0 + paid) + '</span>' : String(lv0)) +
      tile('sl', '魂晶', S + left, cost ? '−' + cost : '') +
      (free ? tile('need', '免費點數', String(free), '不花魂晶') : tile('need' + (canAdd ? '' : ' no'), '升級需要', S + nx1));
    foot.innerHTML = '<div class="lvfoot"><div class="lvk">' + tiles + (d.length ? '<span class="gain">' + d.join('<br>') + '</span>' : '') + '</div></div>' +
      '<button type="button" class="sec" data-reset' + (n ? '' : ' disabled') + '>重設</button><button type="button" class="pri" data-confirm' + (n ? '' : ' disabled') + '>確定</button>';
  } else {
    body.innerHTML = '<div class="camplist">' + CAMPS.filter(c => !c.dg || c.lit).map(c => '<button type="button" data-tp="' + c.id + '"' + (c.lit && c !== G.curCamp ? '' : ' disabled') + '><span>' + c.name + '<small> · ' + REGIONS[reg[c.ty * MW + c.tx]].name + '</small></span><small>' +
      (c === G.curCamp ? '你在這裡' : c.lit ? '傳送' : '尚未點燃') + '</small></button>').join('') + '</div><p class="hintp">靠近營火就會點燃它，之後就能傳送過去。</p>';
  }
}
$('campMenu').addEventListener('click', e => {
  const t = (e.target as HTMLElement).closest('button'); if (!t) return;
  if (t.dataset.tab) { G.campTab = t.dataset.tab; clearPend(); renderCamp(); }
  else if (t.dataset.stat) { if (G.me.souls < pendCost(1)) return; pend[t.dataset.stat]++; sfx.pick(); renderCamp(); }
  else if (t.dataset.dec) { if (pend[t.dataset.dec] > 0) pend[t.dataset.dec]--; renderCamp(); }
  else if (t.hasAttribute('data-reset')) { clearPend(); renderCamp(); }
  else if (t.hasAttribute('data-confirm')) { const cost = pendCost(); if (!pendN() || G.me.souls < cost) return;
    G.me.souls -= cost; G.me.freePts = Math.max(0, G.me.freePts - pendN()); for (const a of ATTRS) G.me[a.k] += pend[a.k]; clearPend(); recalc(G.me); G.me.hp = G.me.maxHp; G.me.st = G.me.maxSt; sfx.level(); renderCamp(); save(); }
  else if (t.dataset.tp) { const c = CAMPS.find(c => c.id === t.dataset.tp); G.lastCamp = c.id; placeAtCamp(G.me, c.id); restoreWorld(); save(); setMenu(null); G.region = ''; }
  else if (t.hasAttribute('data-close')) setMenu(null);
});
