import './style.css';
import { G } from './core/state';
import { $ } from './core/util';
import { isTouch, resize, ECO } from './core/canvas';
import './art/sprite';
import './art/hero';
import { SPR } from './art/monsters';
import './art/weapon';
import { makeGear, makeItem } from './data/items';
import { ARENA, BIG, CAMPS, DOOR, SUBS, discovered, explored, map, reg, spawns } from './world/map';
import { RBDEF, rbDead, rbs } from './world/regionBoss';
import './world/bossAI';
import './world/bossAI3';
import './art/dungeonMonsters';
import './art/elfMonsters';
import './art/dungeonBosses';
import { genWorld, reachable } from './world/gen';
import './world/tileArt';
import { bakeChunk, bakeCount, chunks } from './world/chunks';
import { bakeFullMap, redrawMini, reveal } from './world/minimap';
import { sightReveal } from './world/sight';
import { calcStats, cam, curEq, held, input, keys, resetPlayers, pressed, recalc } from './game/player';
import './game/collision';
import { initAudio } from './core/audio';
import { respawnAll } from './game/enemies';
import { resetBoss } from './game/boss';
import { dressEntrances, dungeonAt } from './world/dungeons';
import { puzzleDark, setupPuzzles } from './world/puzzles';
import './world/puz2'; import './world/puz3'; import './world/puz4'; import './world/puz5';                        // 各地城的招牌機關（要在 setupPuzzles 之前登記好）
import { placeStatues } from './world/statues';
import { hurtPlayer } from './game/combat';
import { placeAtCamp, restoreWorld } from './game/playerUpdate';
import { update, updateMotes } from './game/worldUpdate';
import './render/player';
import { drawSmear, drawWarp } from './render/fx';
import { teleCircle, teleLane, teleSector } from './render/enemy';
import { render } from './render/render';
import { renderBigMap, renderMini } from './render/map';
import { openMenu, setMenu, toast, updateHUD } from './ui/hud';
import { merchant, openShop, placeMerchant } from './ui/shop';
import { mapTab, renderInv, restAt, toggleMap } from './ui/menus';
import { readInput } from './ui/input';
import './ui/pause';
import './game/heights';                                                // 斜視角 demo 的高度試驗場（要在其他 game 模組之後）
import { CHESTS, genChests } from './world/chests';
import { placeTablets, resetQuest } from './game/quest';
import { applySave, clearSave, loadSave, placeFromSave, save, serialize, setSlot, slot } from './game/save';
import { initTitle } from './ui/title';
import { hitchFrame } from './dev/hitch';
import { warmSprites } from './art/sprite';

/* ================= FLOW ================= */
export function startGame(cont) {
  initAudio();
  const d = cont ? loadSave() : null;
  if (d) applySave(d); else { clearSave(); resetPlayers(); G.coins = []; rbDead.clear(); placeMerchant('start'); G.bossDead = false; G.lost = null; G.lastCamp = 'start'; explored.fill(0); discovered.clear(); redrawMini(); for (const c of CAMPS) c.lit = c.id === 'start'; for (const c of CHESTS) { c.opened = false; c.foe = null; } resetQuest(); }
  if (d) placeFromSave(d); else placeAtCamp(G.me, G.lastCamp); restoreWorld();   // 繼續 → 回到上次站的地方
  G.started = true; $('title').hidden = true; setMenu(null); G.region = ''; save();
  $('keyHint').hidden = false; setTimeout(() => { $('keyHint').hidden = true; }, cont ? 15000 : 180000);   // 電腦版下方的按鍵說明：新遊戲顯示 3 分鐘，繼續遊戲 15 秒（暫停選單裡有「操作說明」）
  if (!cont) setTimeout(() => toast(isTouch ? '左下角搖桿移動，右手按攻擊。點小地圖看世界地圖' : 'WASD 移動，J 攻擊，K 翻滾，M 看地圖', '#f1e7d0'), 2800);
}
if (isTouch) $('tkeys').hidden = true;

export let lastT = 0, camDt = 1 / 60;
let lastTs = 0, ecoAcc = 0, menuDrawT = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  // 省電：120Hz / 90Hz 的手機穩定鎖 60 格（60Hz 每幀必過、120Hz 固定兩幀畫一幀，不忽長忽短造成畫面抖動）
  if (ECO) {
    if (!lastTs) lastTs = ts;
    ecoAcc += Math.min(50, ts - lastTs); lastTs = ts;
    if (ecoAcc < 15.2) return;
    ecoAcc = Math.max(0, ecoAcc - 1000 / 60);                            // 用減的：以前用 %=，120Hz 兩格加起來 16.6ms（差一點點 16.67）時餘數留 16.6，下一格又馬上畫 → 8ms、16ms 輪流，跑快時畫面一頓一頓
  } else lastTs = ts;
  const t = ts / 1000; const dt = Math.min(.05, Math.max(0, t - lastT)); lastT = t;
  const h0 = performance.now();                                         // 卡頓記錄器（dev/hitch.ts）：量每一段花多久
  readInput();
  const frozen = G.started && !!openMenu;                               // 選單開著（角色、背包、營火、商店、地圖、暫停）：整個世界停在這一格，連動畫時鐘、飄浮的光點、鏡頭都不動
  camDt = frozen ? 0 : dt; G.uiTime += dt;
  if (!G.paused) { if (G.hitStop > 0) { G.hitStop -= dt; G.time += dt * .2; } else update(G.slowT > 0 ? (G.slowT -= dt, dt * .3) : dt); } else if (!frozen) G.time += dt;   // 重擊時停頓一下（hit-stop）；標題畫面的背景照常動
  if (!frozen) updateMotes(dt);
  const h1 = performance.now();
  // 選單開著時（營火、背包、商店、地圖、暫停）遊戲停住，後面的畫面幾乎不會變 → 每秒只重畫 5 次（換裝備還是看得到），手機可以休息
  if (G.started && openMenu) { menuDrawT -= dt; if (menuDrawT <= 0) { render(); menuDrawT = .2; } } else { render(); menuDrawT = 0; }
  const h2 = performance.now();
  updateHUD();
  const h3 = performance.now();
  G.miniT -= dt; if (G.miniT <= 0) { if (G.started) { revealHere(); sightReveal(); } renderMini(); if (openMenu === 'map' && mapTab === 'map') renderBigMap(); G.miniT = .2; }   // 地圖開著時也一直更新（主線菱形會閃）
  if (!G.started || performance.now() - h0 < 12) G.spritesWarm = warmSprites(G.started ? 1.5 : 4);   // 空閒時先把圖畫好（標題畫面多畫一點；這一幀已經很久就不畫）
  hitchFrame(ts, { upd: h1 - h0, rnd: h2 - h1, hud: h3 - h2, mini: performance.now() - h3 });
  for (const k in pressed) pressed[k] = false;
}

function boot(data) {
  genWorld(); if (!BIG) { genChests(reachable); placeTablets(); dressEntrances(CHESTS); } setupPuzzles(); if (!BIG) placeStatues(); bakeFullMap();   // ?big = 空白大陸原型：沒有寶箱、石碑、神像   // dressEntrances 要在寶箱之後：只清前院的樹，其他東西的位置不變
  resetPlayers(); placeAtCamp(G.me, 'start'); respawnAll(); resetBoss();
  resize(); window.addEventListener('resize', resize);
  initTitle();                                                          // 標題畫面：三格存檔（ui/title.ts）
  if (data && data.save && data.started) { if (data.slot >= 0) setSlot(data.slot); applySave(data.save); placeFromSave(data.save); restoreWorld(); G.started = true; $('title').hidden = true; setMenu(null); }
  requestAnimationFrame(frame);
  const LAB = import.meta.env.DEV && new URLSearchParams(location.search).has('lab');
  if (LAB && !BIG) import('./dev/lab').then(m => m.startLab(startGame));   // 開發用：?lab = 刻印測試場（不存檔）
  if (import.meta.env.DEV) import('./dev/moveDebug').then(m => m.startMoveDebug());   // 開發用：角色連續移動 3 秒以上，畫面上方顯示是什麼在推她（找「自己一直走」的問題）
  if (import.meta.env.DEV && !BIG && new URLSearchParams(location.search).has('test')) import('./dev/test').then(m => m.startTest(startGame));
  if (BIG) Promise.all([import('./dev/bigmap'), LAB ? import('./dev/lab') : null]).then(([b, l]) => b.startBig(l ? () => l.startLab(startGame) : startGame));   // ?lab 也開新地圖：試驗場的工具放在新地圖上        // 開發用：?big=1 / 1.5 / 2 = 不對稱大陸的空白原型（量走路要多久）   // 開發用：?test = 地圖全開 + 全部武器（不存檔）
}
try { window.claude && window.claude.hot && window.claude.hot.snapshot && window.claude.hot.snapshot(() => ({ save: G.started ? serialize() : null, started: G.started, slot })); } catch (e) {}
/** 小地圖揭開身邊：地城裡只揭開沿著地板走 10 步以內的地方（黑暗迷宮裡 3 步），野外是半徑 12 的圓（world/minimap.ts 的 reveal） */
export function revealHere() { reveal(dungeonAt(G.me.x, G.me.y) ? (puzzleDark(G.me) ? 3 : 10) : 0); }
const H = window.claude && window.claude.hot;
if (H && H.ready) H.ready(boot); else boot((H && H.data) || {});
window.__pw = { get P() { return G.me; }, get players() { return G.players; }, get enemies() { return G.enemies; }, get B() { return G.B; }, get drops() { return G.drops; }, input, keys, held, pressed, update, startGame, setMenu, CAMPS, spawns, makeItem, recalc, hurtPlayer, get bossDead() { return G.bossDead; }, get lost() { return G.lost; }, map, reg, ARENA, DOOR, cam, SUBS, toggleMap, bakeChunk, get merchant() { return merchant; }, get coins() { return G.coins; }, makeGear, serialize, applySave, restAt, calcStats, curEq, openShop, renderInv, get rbs() { return rbs; }, RBDEF, SPR, render, get fx() { return G.fx; }, get parts() { return G.parts; }, get bakeCount() { return bakeCount; }, get chunkN() { return chunks.size; }, drawSmear, drawWarp, teleCircle, teleSector, teleLane };
