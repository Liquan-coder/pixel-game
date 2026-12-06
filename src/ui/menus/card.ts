// 從 menus.ts 拆出來的（新制飾品圖卡改為去死框頂光＋大字詞條，零重複規則廢話）
import { effLines, fmtW, W_WEIGHT, ACLS, A_UP_MAX, A_WEIGHT, ARMORS } from '../../data/gear';
import { RAR, slotOf, SLOTN, WT, UP_MAX, AFFIX, armorStats, effOf, ICON_URL, itemName } from '../../data/items';
import { scaleOf, atkSplit, ATTR_NAME, grade, reqOf, unmet } from '../../data/attrs';
import { fxOf, WFXD } from '../../game/weaponFx';
import { UQ, UQSIG, UG } from '../../data/uniques';
import { G } from '../../core/state';
import { PARTS, SSETS, STAT_META, partIdx, starColor, starLines, starQName, starDesc } from '../../data/stars';

const DICE_SVG = '<svg class="sdice" width="11" height="11" viewBox="0 0 14 14" aria-hidden="true"><polygon points="3,1.5 11,1.5 12.5,3 12.5,11 11,12.5 3,12.5 1.5,11 1.5,3" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="4.8" cy="4.8" r="1.15" fill="currentColor"/><circle cx="9.2" cy="9.2" r="1.15" fill="currentColor"/></svg>';

/* ---- 物品卡：名字、類型、主要數值、效果、需求、背景故事 ---- */
const effHtml = (e: Record<string, number>) => effLines(e).map(t => '<div class="aff">' + t + '</div>').join('');
export function itemCard(it, cmp?, cls = '') {
  const R = { c: starColor(it) || RAR[it.rarity].c }, sl = slotOf(it), c = cmp && cmp !== it ? cmp : null;
  const dv = (a, b) => { const d = a - b; return d > 0 ? ' <span class="up">▲' + d + '</span>' : d < 0 ? ' <span class="down">▼' + (-d) + '</span>' : ''; };
  let head = SLOTN[sl], main = '', tail = '', qCls = '';
  if (sl === 'weapon') { const W = WT[it.type], S = scaleOf(it), fx = fxOf(it), U = it.uq && UQ[it.uq];
    head += ' · 強化 +' + (it.up || 0) + '/' + UP_MAX + (U ? ' · 獨特' : '') + ' · 重量 ' + fmtW(W_WEIGHT[it.type] || 4);
    const A = atkSplit(G.me, it), B = c && slotOf(c) === 'weapon' ? atkSplit(G.me, c) : null;
    main = '攻擊 ' + A.base + ' <span class="bn">+ ' + A.bonus + '</span>' + (B ? dv(A.total, B.total) : '') + ' <small style="color:var(--muted)">· ' + W.trait + '</small>';
    const affs = Object.keys(it.aff || {}).map(k => '＋' + it.aff[k] + AFFIX[k].u + ' ' + AFFIX[k].n);
    tail = (affs.length ? '<div class="aff">' + affs.join('　') + '</div>' : '') +
      '<div class="scal">加成 ' + Object.keys(S).map(k => ATTR_NAME[k] + ' ' + grade(S[k])).join(' · ') + '</div>' +
      (U && UQSIG[it.uq] ? '<div class="sk">招牌 <b style="color:' + UQSIG[it.uq].cols[1] + '">' + UQSIG[it.uq].n + '</b>：' + UQSIG[it.uq].d + '</div>' :
       fx ? '<div class="sk">刻印 <b style="color:' + WFXD[fx].c + '">' + WFXD[fx].n + '</b>：' + WFXD[fx].d + '</div>' : '<div class="sk dim">未銘刻印</div>') +
      '<div class="sk">技能 <b>' + W.sn + '</b>：' + W.sd + '</div>' + (U ? '<div class="sk lore">' + U.lore + '<br><small>來源：' + U.from + '</small></div>' : ''); }
  else if (sl === 'armor') { const A = armorStats(it), C = ACLS[A.cls], B = c ? armorStats(c) : null;
    head += ' · ' + C.n + ' · 強化 +' + (it.up || 0) + '/' + A_UP_MAX + ' · 重量 ' + A_WEIGHT[A.cls];
    main = '防禦 ' + A.def + (B ? dv(A.def, B.def) : '') + ' · 生命 +' + A.hp + (B ? dv(A.hp, B.hp) : '');
    tail = '<div class="sk" style="color:var(--muted)">' + C.d + '</div>' + effHtml(effOf(it)); }
  else if (sl === 'trinket' && it.st) {                                      // 新制飾品：去死框頂光卡（主詞條大字 ＋ 隨機／固定副詞條 ＋ 專屬效果 ＋ 短氛圍）
    const L = starLines(it), D = starDesc(it), S = it.st.set && SSETS[it.st.set];
    qCls = it.st.rb ? ' stcard tc-rbow' : it.st.uq ? ' stcard tc-uq' : it.st.q >= 4 ? ' stcard tc-red' : it.st.q === 3 ? ' stcard tc-gold' : ' stcard';
    head = starQName(it) + ' · ' + PARTS[partIdx(it)].n + (S ? ' · ' + S.n : ' · 虹光百搭');
    const l0 = L[0], M0 = l0 && STAT_META[l0.k];
    main = M0 ? '<div class="st-main"><span>' + M0.n + '</span><b>' + M0.fmt(l0.v) + '</b></div>' : '';
    const subs = L.slice(1).map(l => { const M = STAT_META[l.k]; if (!M) return '';
      return '<div class="st-sub' + (M.mech ? ' mech' : '') + '"><span>' + (l.random ? DICE_SVG : '') + '<em class="sn">' + M.n + '</em></span><b>' + M.fmt(l.v) + '</b></div>'; }).join('');   // 主詞條名稱大白字、副詞條名稱小灰字（style.css .st-main / .st-sub）
    tail = subs +
      (D.d ? '<div class="st-excl"><div class="xh"><i></i><span>' + (it.st.rb ? '虹光效果' : '專屬效果') + '</span><i></i></div><p>' + D.d + '</p></div>' : '') +   // 專屬效果：獨立一區，不跟詞條排在一起
      (D.flav ? '<div class="sk lore">' + D.flav + '</div>' : ''); }
  else if (sl === 'trinket') { main = effLines(effOf(it))[0] || ''; tail = effHtml(Object.fromEntries(Object.entries(effOf(it)).slice(1))); }
  else { const F = WFXD[it.fx]; main = '<b style="color:' + F.c + '">' + F.n + '</b> · ' + F.d; tail = '<div class="sk dim">可交予鐵匠銘刻於一般武器</div>'; }
  const UGd = it.ug && UG[it.ug]; if (UGd) tail += '<div class="sk lore">' + UGd.lore + '<br><small>來源：' + UGd.from + '</small></div>';
  const A2 = sl === 'armor' && it.ak && ARMORS[it.ak]; if (A2 && A2.d) tail += '<div class="sk lore">' + A2.d + '</div>';
  head = head.split(/ · |・/).join('<i class="dm">◆</i>');                     // 標籤分隔：小菱形取代圓點
  return '<div class="card' + (cls ? ' ' + cls : '') + qCls + '" style="--qc:' + R.c + ';border-color:' + R.c + '"><div class="iname" style="color:' + R.c + '"><img alt="" src="' + ICON_URL[it.type] + '"><span class="nm">' + itemName(it) + '</span></div>' +
    '<div class="rar" style="color:' + R.c + '">' + head + '</div><div class="atk">' + main + '</div>' + reqLine(it) + tail + '</div>';
}
export function reqLine(it) {                                                  // 需求：夠的白字、不夠的紅字
  const r = reqOf(it), ks = Object.keys(r); if (!ks.length || !G.me) return '';
  const bad = unmet(G.me, it);
  return '<div class="req">需求 ' + ks.map(k => '<b class="' + (bad.includes(k as any) ? 'no' : '') + '">' + ATTR_NAME[k] + ' ' + r[k] + '</b>').join('') + (bad.length ? '<small class="reqno">未達</small>' : '') + '</div>';
}
export function statRows(now, nxt) {                                           // 屬性表；有預覽時顯示「現在 → 換上後」
  const pct = v => Math.round(v * 100) + '%';
  const rows: [string, any, ((v: number) => string)?][] = [['體力', 'maxSt'],
    ['減傷', 'defRed', pct], ['暴擊', 'crit', v => v + '%'], ['吸血', 'ls', pct], ['攻速', 'aspd', v => '+' + Math.round((v - 1) * 100) + '%'], ['技能冷卻', 'haste', v => '+' + Math.round(v * 100) + '%']];
  return rows.map(([n, k, f]) => { if (typeof k !== 'string' || !(k in now)) return '<span>' + n + '</span><b>' + k + '</b>';
    const fmt = f || (v => String(v)), a = now[k], b = nxt ? nxt[k] : a, d = b - a;
    const pctK = k === 'ls' || k === 'aspd' || k === 'haste' || k === 'defRed', dd = pctK ? Math.round(Math.abs(d) * 100) + '%' : Math.round(Math.abs(d));
    return '<span>' + n + '</span><b>' + fmt(b) + (nxt && Math.abs(d) > 1e-6 ? ' <span class="' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲' : '▼') + dd + '</span>' : '') + '</b>'; }).join('');
}
