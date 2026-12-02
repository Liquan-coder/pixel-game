// 從 menus.ts 拆出來的（只搬位置，邏輯沒改）
import { $, onTap } from '../../core/util';
import { mapPick, renderBigMap, type MapPick, onMapPick, centerMap, zoomAt, mv, clearMapSel, setMapPick, renderMini } from '../../render/map';
import { renderJournal, navT, MARK_MAX, marks, setNav } from '../../game/quest';
import { fightingRB } from '../../world/regionBoss';
import { G } from '../../core/state';
import { REGIONS, reg, MW, CAMPS, TS } from '../../world/map';
import { setMenu, toast, openMenu } from '../hud';
import { sfx } from '../../core/audio';
import { placeAtCamp, restoreWorld } from '../../game/playerUpdate';
import { save } from '../../game/save';
import { burst } from '../../game/worldUpdate';
import { mini } from '../../world/minimap';
export let mapTab = 'map';
function showMapTab() { for (const b of document.querySelectorAll<HTMLElement>('#mapTabs button')) b.classList.toggle('on', b.dataset.mt === mapTab);
  $('mapPane').hidden = mapTab !== 'map'; $('journal').hidden = mapTab !== 'journal'; renderMapFoot(mapTab === 'map' ? mapPick() : null); if (mapTab === 'journal') renderJournal(); else renderBigMap(); }
/* 地圖快速傳送：點營火 → 底部出現「傳送」。跟強敵戰鬥中、或附近有正在追你的敵人時不能傳 */
function travelBlock() {
  if (fightingRB() || (G.B && !G.bossDead && G.B.state !== 'sleep')) return '正在和強敵戰鬥，不能傳送';
  if (G.enemies.some(e => !e.dead && e.state !== 'idle' && e.state !== 'return' && Math.hypot(e.x - G.me.x, e.y - G.me.y) < 160)) return '附近有敵人在追你，不能傳送';
  return '';
}
function renderMapFoot(p: MapPick | null) {                              // 點了地圖上的圖示：營火 → 名字 + 傳送；其他 → 名字 + 說明
  const f = $('mapFoot'); f.hidden = !p; if (!p) return;
  const rg = REGIONS[reg[Math.floor(p.ty) * MW + Math.floor(p.tx)]];
  const navOn = navT && navT.key === p.kind + ':' + p.id, navB = p.kind === 'me' ? '' : '<button type="button" class="sec" data-nav>' + (navOn ? '取消導航' : '導航') + '</button>';   // 導航：角色旁邊出現箭頭指過去
  if (p.kind === 'spot' || p.kind === 'mark') { const isM = p.kind === 'mark';   // 點了空地 → 可以插一面標記；點了標記 → 可以拔掉
    f.innerHTML = '<span class="lvfoot"><b>' + p.name + '</b>' + (rg ? ' · ' + rg.name : '') + '<span class="gain">' + (isM ? '小地圖上也看得到這面旗子' : '插一面紅旗，記住想回來的地方（最多 ' + MARK_MAX + ' 面）') + '</span></span>' +
      '<button type="button" class="sec" data-mapx>關閉</button>' + navB + (isM ? '<button type="button" class="sec" data-unmark>拔掉標記</button>' : '<button type="button" class="pri" data-mark>標記</button>'); return; }
  if (p.kind !== 'camp') { f.innerHTML = '<span class="lvfoot"><b>' + p.name + '</b>' + (rg && p.kind !== 'quest' ? ' · ' + rg.name : '') + (p.desc ? '<span class="gain">' + p.desc + '</span>' : '') + '</span><button type="button" class="sec" data-mapx>關閉</button>' + navB; return; }
  const c = CAMPS.find(c => c.id === p.id); if (!c) { f.hidden = true; return; }
  const blk = !c.lit ? '還沒點燃：走到那裡點燃後才能傳送' : travelBlock();
  f.innerHTML = '<span class="lvfoot"><b>' + p.name + '</b> · ' + REGIONS[reg[c.ty * MW + c.tx]].name + (blk ? '<span class="gain" style="color:#ff8a7a">' + blk + '</span>' : '<span class="gain">傳送後會在營火休息（補滿、怪物復活）</span>') + '</span>' +
    '<button type="button" class="sec" data-mapx>取消</button>' + navB + '<button type="button" class="pri" data-travel="' + c.id + '"' + (blk ? ' disabled' : '') + '>傳送</button>';
}
onMapPick(renderMapFoot);
$('mapMenu').addEventListener('click', e => { const t = (e.target as HTMLElement).closest('button'); if (!t || (t as HTMLButtonElement).disabled) return;
  if (t.hasAttribute('data-close')) setMenu(null);
  else if (t.dataset.mt) { mapTab = t.dataset.mt; showMapTab(); }
  else if (t.dataset.mz) { if (t.dataset.mz === 'me') centerMap(); else zoomAt(mv.w / 2, mv.h / 2, mv.z * (t.dataset.mz === 'in' ? 1.5 : 1 / 1.5)); renderBigMap(); }
  else if (t.hasAttribute('data-mapx')) { clearMapSel(); renderMapFoot(null); renderBigMap(); }
  else if (t.hasAttribute('data-mark')) { const p = mapPick(); if (!p) return; if (marks.length >= MARK_MAX) { toast('標記太多了，先拔掉幾面（最多 ' + MARK_MAX + ' 面）', '#ff8a7a'); return; }
    marks.push({ tx: p.tx, ty: p.ty }); sfx.pick(); const m = { kind: 'mark', id: p.tx + ',' + p.ty, name: '你的標記', desc: '', tx: p.tx, ty: p.ty }; setMapPick(m); renderMapFoot(m); renderBigMap(); renderMini(); }
  else if (t.hasAttribute('data-unmark')) { const p = mapPick(); if (!p) return; const i = marks.findIndex(m => m.tx === p.tx && m.ty === p.ty); if (i >= 0) marks.splice(i, 1);
    if (navT && navT.key === 'mark:' + p.id) setNav(null); clearMapSel(); renderMapFoot(null); renderBigMap(); renderMini(); }
  else if (t.hasAttribute('data-nav')) { const p = mapPick(); if (!p) return; const key = p.kind + ':' + p.id;
    if (navT && navT.key === key) { setNav(null); renderMapFoot(p); return; }
    setNav({ x: (p.tx + .5) * TS, y: (p.ty + .5) * TS, name: p.kind === 'rumor' ? '傳聞的地方' : p.kind === 'mark' ? '標記的地方' : p.kind === 'spot' ? '地圖上選的地方' : p.name, key }); clearMapSel(); setMenu(null); }
  else if (t.dataset.travel) { const c = CAMPS.find(c => c.id === t.dataset.travel); if (!c || !c.lit || travelBlock()) return;
    clearMapSel(); G.lastCamp = c.id; placeAtCamp(G.me, c.id); restoreWorld(); save(); setMenu(null); G.region = ''; sfx.level(); burst(G.me.x, G.me.y - 6, 14, '#f2c14e', 40); }
});
export function toggleMap() { if (openMenu === 'map') setMenu(null); else if (!openMenu && G.started && !G.me.dead) { clearMapSel(); mapTab = 'map'; setMenu('map'); showMapTab(); centerMap(); renderBigMap(); } }
onTap(mini, toggleMap);
