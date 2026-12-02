// 從 menus.ts 拆出來的（只搬位置，邏輯沒改）
import { effLines, fmtW, W_WEIGHT, ACLS, A_UP_MAX, A_WEIGHT, ARMORS } from '../../data/gear';
import { RAR, slotOf, SLOTN, WT, UP_MAX, AFFIX, armorStats, effOf, ICON_URL, itemName } from '../../data/items';
import { scaleOf, atkSplit, ATTR_NAME, grade, reqOf, unmet } from '../../data/attrs';
import { fxOf, WFXD } from '../../game/weaponFx';
import { UQ, UQSIG, UG } from '../../data/uniques';
import { G } from '../../core/state';
import { PARTS, SSETS, partIdx, starColor, starPts, starQName, starDesc } from '../../data/stars';
/* ---- 物品卡：名字、類型、主要數值、效果、需求、背景故事 ---- */
const effHtml = (e: Record<string, number>) => effLines(e).map(t => '<div class="aff">' + t + '</div>').join('');
export function itemCard(it, cmp?, cls = '') {
  const R = { c: starColor(it) || RAR[it.rarity].c }, sl = slotOf(it), c = cmp && cmp !== it ? cmp : null;
  const dv = (a, b) => { const d = a - b; return d > 0 ? ' <span class="up">▲' + d + '</span>' : d < 0 ? ' <span class="down">▼' + (-d) + '</span>' : ''; };
  let head = SLOTN[sl], main = '', tail = '';
  if (sl === 'weapon') { const W = WT[it.type], S = scaleOf(it), fx = fxOf(it), U = it.uq && UQ[it.uq];
    head += ' · 強化 +' + (it.up || 0) + '/' + UP_MAX + (U ? ' · 獨特' : '') + ' · 重量 ' + fmtW(W_WEIGHT[it.type] || 4);
    const A = atkSplit(G.me, it), B = c && slotOf(c) === 'weapon' ? atkSplit(G.me, c) : null;            // 攻擊 = 武器本身 + 你的能力值給的；▲▼ 比總攻擊
    main = '攻擊 ' + A.base + ' <span class="bn">+ ' + A.bonus + '</span>' + (B ? dv(A.total, B.total) : '') + ' <small style="color:var(--muted)">· ' + W.trait + '</small>';
    const affs = Object.keys(it.aff || {}).map(k => '＋' + it.aff[k] + AFFIX[k].u + ' ' + AFFIX[k].n);
    tail = (affs.length ? '<div class="aff">' + affs.join('　') + '</div>' : '') +
      '<div class="scal">加成 ' + Object.keys(S).map(k => ATTR_NAME[k] + ' ' + grade(S[k])).join(' · ') + '</div>' +
      (U && UQSIG[it.uq] ? '<div class="sk">招牌 <b style="color:' + UQSIG[it.uq].cols[1] + '">' + UQSIG[it.uq].n + '</b>：' + UQSIG[it.uq].d + '</div>' :   // 獨特武器：招牌能力（不裝刻印）
       fx ? '<div class="sk">刻印 <b style="color:' + WFXD[fx].c + '">' + WFXD[fx].n + '</b>：' + WFXD[fx].d + '</div>' : '<div class="sk" style="color:var(--muted)">沒有刻印（村莊的鐵匠可以把刻印敲上去）</div>') +
      '<div class="sk">技能 <b>' + W.sn + '</b>：' + W.sd + '</div>' + (U ? '<div class="sk lore">' + U.lore + '<br><small>來源：' + U.from + '</small></div>' : ''); }
  else if (sl === 'armor') { const A = armorStats(it), C = ACLS[A.cls], B = c ? armorStats(c) : null;
    head += ' · ' + C.n + ' · 強化 +' + (it.up || 0) + '/' + A_UP_MAX + ' · 重量 ' + A_WEIGHT[A.cls];
    main = '防禦 ' + A.def + (B ? dv(A.def, B.def) : '') + ' · 生命 +' + A.hp + (B ? dv(A.hp, B.hp) : '');
    tail = '<div class="sk" style="color:var(--muted)">' + C.d + '</div>' + effHtml(effOf(it)); }
  else if (sl === 'trinket' && it.st) {                                      // 新制飾品：最大的字是能力值點數，下面寫套裝、專屬效果、一句氛圍
    const p = starPts(it), ks = Object.keys(p), D = starDesc(it), S = it.st.set && SSETS[it.st.set];
    head = starQName(it) + ' · ' + PARTS[partIdx(it)].n + (S ? ' · 【' + S.n + '】套裝' : ' · 不算任何套裝');
    main = ks.length === 6 ? '全能力值 <span class="pt">+3</span>' : ks.map(k => ATTR_NAME[k] + ' <span class="pt">+' + p[k] + '</span>').join('　');
    tail = (D.d ? '<div class="sk"><b style="color:' + R.c + '">' + (it.st.rb ? '虹光' : '專屬') + '</b>：' + D.d + '</div>' : '') +
      (S ? '<div class="sk srule" style="color:var(--muted)">湊滿 4 件【' + S.n + '】啟動套裝；每件紫讓 2 階更強、每件金讓 3 階更強</div>' : '<div class="sk srule" style="color:var(--muted)">戴了它，這一格就不算套裝</div>') +
      (D.flav ? '<div class="sk lore">' + D.flav + '<br><small>來源：' + (it.st.uq ? '探索地牢' : it.st.rb ? '星隙秘境（極少見）' : S.src) + '</small></div>' : ''); }
  else if (sl === 'trinket') { main = effLines(effOf(it))[0] || ''; tail = effHtml(Object.fromEntries(Object.entries(effOf(it)).slice(1))); }
  else { const F = WFXD[it.fx]; main = '<b style="color:' + F.c + '">' + F.n + '</b>：' + F.d; tail = '<div class="sk" style="color:var(--muted)">裝到一般武器上才有效果，可以隨時拆下來換到別把。獨特武器不能裝。</div>'; }
  const UGd = it.ug && UG[it.ug]; if (UGd) tail += '<div class="sk lore">' + UGd.lore + '<br><small>來源：' + UGd.from + '</small></div>';
  const A2 = sl === 'armor' && it.ak && ARMORS[it.ak]; if (A2 && A2.d) tail += '<div class="sk lore">' + A2.d + '</div>';
  return '<div class="card' + (cls ? ' ' + cls : '') + '" style="border-color:' + R.c + '"><div class="iname" style="color:' + R.c + '"><img alt="" src="' + ICON_URL[it.type] + '">' + itemName(it) + '</div>' +
    '<div class="rar" style="color:' + R.c + '">' + head + '</div><div class="atk">' + main + '</div>' + reqLine(it) + tail + '</div>';
}
export function reqLine(it) {                                                  // 需求：夠的白字、不夠的紅字
  const r = reqOf(it), ks = Object.keys(r); if (!ks.length || !G.me) return '';
  const bad = unmet(G.me, it);
  return '<div class="req">需求 ' + ks.map(k => '<b class="' + (bad.includes(k as any) ? 'no' : '') + '">' + ATTR_NAME[k] + ' ' + r[k] + '</b>').join('') + (bad.length ? '<small class="reqno">（能力值不夠，不能裝備）</small>' : '') + '</div>';
}
export function statRows(now, nxt) {                                           // 屬性表；有預覽時顯示「現在 → 換上後」
  const pct = v => Math.round(v * 100) + '%';
  const rows: [string, any, ((v: number) => string)?][] = [['體力', 'maxSt'],
    ['減傷', 'defRed', pct], ['暴擊', 'crit', v => v + '%'], ['吸血', 'ls', pct], ['攻速', 'aspd', v => '+' + Math.round((v - 1) * 100) + '%'], ['冷卻縮短', 'cdr', pct]];   // 兩欄：左 體力 / 暴擊 / 攻速，右 減傷 / 吸血 / 冷卻
  return rows.map(([n, k, f]) => { if (typeof k !== 'string' || !(k in now)) return '<span>' + n + '</span><b>' + k + '</b>';
    const fmt = f || (v => String(v)), a = now[k], b = nxt ? nxt[k] : a, d = b - a;
    const pctK = k === 'ls' || k === 'aspd' || k === 'cdr' || k === 'defRed', dd = pctK ? Math.round(Math.abs(d) * 100) + '%' : Math.round(Math.abs(d));
    return '<span>' + n + '</span><b>' + fmt(b) + (nxt && Math.abs(d) > 1e-6 ? ' <span class="' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲' : '▼') + dd + '</span>' : '') + '</b>'; }).join('');
}
