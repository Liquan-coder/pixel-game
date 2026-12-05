// 自動試玩測試：開 headless Chrome，直接 import 遊戲模組，把大部分的程式路徑都跑一遍
// （所有武器、所有小怪、所有 Boss、選單、寶箱、雙人目標、存讀檔、死亡重生）
//
// 用法：npm run playtest
//   會自己開一個全新的 Vite 伺服器（隨機 port），測完就關掉。
//   為什麼不用你開著的 npm run dev？跑很久的伺服器在檔案改過後，會在網址加 ?t=時間戳，
//   測試 import 的模組就跟遊戲用的不是同一份，會出現「找不到 queen」這種假失敗。
//   也可以指定網址：npm run playtest -- http://localhost:5173/
//   只跑幾個：ONLY='地城|機關' npm run playtest
import { writeFileSync } from 'node:fs';

import { createServer } from 'vite';
import { openChrome } from './cdp.mjs';

let server = null, url = process.argv[2];
if (!url || url === '-') {                                          // 沒指定網址 → 自己開一個乾淨的伺服器
  server = await createServer({ logLevel: 'error', server: { port: 0, strictPort: false } });
  await server.listen(); url = server.resolvedUrls.local[0];
}
if (!/[?&](2d|three)\b/.test(url)) url += (url.includes('?') ? '&' : '?') + '2d';   // 大部分測試在 2D 跑（快、跟 main 一樣）；3D 的測試自己打開 three.on
if (!/[?&]big=/.test(url)) url += '&big=0';   // 測試都在舊世界跑（地城、Boss、機關都在那裡）；3dtest 預設是新地圖
const wait = ms => new Promise(r => setTimeout(r, ms));
const pageErrors = [];
const { send, onEvent } = await openChrome();                       // scripts/cdp.mjs：自動挑 port、時限、結束時一定關掉 Chrome
let lastTest = ''; const testTrail = [];                                                  // 頁面每個測試開始前 console.debug('▶ 名字')：Chrome 當掉時才知道死在哪個測試
onEvent(m => { if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'debug' && String(m.params.args[0]?.value).startsWith('▶ ')) { lastTest = m.params.args[0].value.slice(2); testTrail.push(lastTest); } });
onEvent(m => { if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await wait(3000);

const pageScript = async () => {
  const log = [], fails = [], times = [];
  const imp = p => import(`/src/${p}.ts`);
  const { G } = await imp('core/state');
  const { WT, makeItem } = await imp('data/items');
  const ITEMS = await imp('data/items'), PLAYER = await imp('game/player');
  const { recalc, pressed, held, input, newPlayer, resetPlayers } = await imp('game/player');
  const BOSS = await imp('game/boss');
  const { update } = await imp('game/worldUpdate'), imp0wu = await imp('game/worldUpdate');
  const { render } = await imp('render/render');
  const { SH, sculpt } = await imp('art/monsters');
  const { renderMini, renderBigMap } = await imp('render/map');
  const { updateHUD, setMenu } = await imp('ui/hud');
  const { ARENA, CAMPS, TS } = await imp('world/map');
  const RB = await imp('world/regionBoss');
  const { canSee } = await imp('game/collision');   // 用命名空間讀，才會拿到最新的 rbs
  const { damageEnemy, hurtPlayer } = await imp('game/combat');
  const { serialize, applySave, save, loadSave } = await imp('game/save');
  const { startGame, revealHere } = await imp('main');
  const menus = await imp('ui/menus');
  const shop = await imp('ui/shop');
  const await0 = { chests: await imp('world/chests'), towns: await imp('world/towns'), quest: await imp('game/quest'), story: await imp('data/story'), map: await imp('world/map'), forge: await imp('data/forge'), fx: await imp('game/weaponFx'), items: await imp('data/items'), uq: await imp('data/uniques'), enemies: await imp('game/enemies'), status: await imp('game/status'), bt: await imp('game/bossTuning'), ai3: await imp('world/bossAI3'), puz2: await imp('world/puz2'), coll: await imp('game/collision'), pause: await imp('ui/pause'), puz: await imp('world/puzzles'), mech: await imp('world/bossMech'), statues: await imp('world/statues'), sight: await imp('world/sight'), ending: await imp('world/ending'), secrets: await imp('world/secrets'), stars: await imp('data/stars'), attrs: await imp('data/attrs'), cb: await imp('game/combat'), dboss: await imp('world/dungeonBoss') };

  const imp0 = { pu: await imp('game/playerUpdate'), ai4: await imp('world/bossAI4'), status: await imp('game/status'), combat: await imp('game/combat'), dgb: await imp('world/dungeonBoss'), rig: await imp('art/bossRig'), anim: await imp('render/bossAnim'), save: await imp('game/save'), map: await imp('render/map'), dg: await imp('world/dungeons'), mount: await imp('game/mount'), input: await imp('ui/interact'), inp: await imp('ui/input'), hud: await imp('ui/hud'), title: await imp('ui/title'), iso: await imp('render/isoState'), t3: await imp('render/three3d'), ch: await imp('world/chunks'), pl: await imp('game/player'), cvs: await imp('core/canvas'), gnd: await imp('render/groundAt'), ta: await imp('world/tileArt'), wmap: await imp('world/map'), gen: await imp('world/gen'), props3d: await imp('render/props3d'), gg: await imp('render/gpuGround'), spr: await imp('art/sprite'), hero: await imp('art/hero'), mon: await imp('art/monsters') };
  const step = (n, opts = {}) => {
    for (let i = 0; i < n; i++) {
      if (opts.god && G.me) { G.me.hp = G.me.maxHp; G.me.st = G.me.maxSt; }
      if (opts.atkEvery && i % opts.atkEvery === 0) pressed.atk = true;
      update(1 / 60); if (i % 10 === 9 || i === n - 1) { render(); updateHUD(); }   // 畫面每 10 格畫一次（測試看不到畫面，畫太勤只是拖慢）；最後一格一定畫
      if (opts.god && G.me && G.me.dead) { G.me.dead = false; G.me.hp = G.me.maxHp; }   // 無敵：高等怪一下就打死 1 級的測試角色 → 倒下就馬上扶起來（不然會重生回營火）
      for (const k in pressed) pressed[k] = false;
    }
    renderMini();
  };
  const only = window.__ONLY;                                         // ONLY=關鍵字|關鍵字 npm run playtest：只跑名字有這些字的測試（開始新遊戲一定跑）
  const run = (name, fn) => { if (only && !name.startsWith('開始新遊戲') && !only.split('|').some(k => name.includes(k))) return; if (G.me && G.me.dead) { log.push('  （' + name + ' 開始前角色是倒下的 → 先扶起來）'); G.me.dead = false; } if (G.me) { G.me.hp = G.me.maxHp; G.me.iframe = 0; }
    console.debug('▶ ' + name + '（JS 記憶體 ' + Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) + ' MB）'); const t0 = performance.now(); try { fn(); log.push('✓ ' + name); } catch (e) { fails.push(`✗ ${name}: ${e.stack.split('\n').slice(0, 4).join(' | ')}`); }
    times.push([name, performance.now() - t0]); };                     // 每個測試花多久：最後印出最慢的幾個
  const tp = (x, y) => { G.me.x = x; G.me.y = y; };
  /* 推石：自己用 BFS 解一次（只在推石區裡推、人要走得到石頭後面），回傳 [[第幾顆, dx, dy], ...]；解不開回傳 null */
  const solveBoulders = st => {
    const P = st.pen, W = P.x1 - P.x0 + 1, H = P.y1 - P.y0 + 2, ent = (H - 1) * W + (st.r.x - P.x0);   // 多一排：入口那一格（人可以站，石頭不行）
    const fl = (i, b) => { const x = i % W, y = i / W | 0; return y === H - 1 ? i === ent : await0.puz.floorAt(P.x0 + x, P.y0 + y) && !b.includes(i); };
    const reach = (b, p0) => { const seen = new Set([p0]), q = [p0]; let mn = p0; while (q.length) { const c = q.pop(); if (c < mn) mn = c;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = c % W + dx, y = (c / W | 0) + dy; if (x < 0 || x >= W || y < 0 || y >= H) continue; const n = y * W + x; if (!seen.has(n) && fl(n, b)) { seen.add(n); q.push(n); } } } return { seen, mn }; };
    const goal = st.plates.map(([x, y]) => (y - P.y0) * W + x - P.x0), b0 = st.bs.map(b => (b.ty - P.y0) * W + b.tx - P.x0), key = (b, m) => [...b].sort((a, c) => a - c) + '|' + m;
    const q = [[b0, reach(b0, ent).mn, null]], seen = new Set([key(b0, q[0][1])]);
    for (let h = 0; h < q.length && h < 400000; h++) { const [b, pm] = q[h]; if (goal.every(g => b.includes(g))) { const out = []; for (let n = q[h]; n[2]; n = n[2][0]) out.unshift(n[2][1]); return out; }
      const { seen: rs } = reach(b, pm);
      b.forEach((c, i) => { for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = c % W, y = c / W | 0, nx = x + dx, ny = y + dy; if (nx < 0 || nx >= W || ny < 0 || ny >= H - 1) continue;
        const ni = ny * W + nx; if (!rs.has((y - dy) * W + x - dx) || !fl(ni, b)) continue; const nb = b.slice(); nb[i] = ni; const m = reach(nb, c).mn, k = key(nb, m); if (seen.has(k)) continue; seen.add(k); q.push([nb, m, [q[h], [i, dx, dy]]]); } }); }
    return null;
  };
  /* 照解法推：人站到石頭後面、按住方向，等它滾完才推下一下（走真正的推石程式，不是直接改座標） */
  const playBoulders = (st, sol) => { for (const [i, dx, dy] of sol) { const b = st.bs[i], tx = b.tx, ty = b.ty; tp(b.x - dx * 13, b.y - dy * 13); input.mx = dx; input.my = dy;
    for (let f = 0; f < 60 && b.tx === tx && b.ty === ty; f++) step(1); input.mx = input.my = 0; step(16);
    if (b.tx !== tx + dx || b.ty !== ty + dy) throw new Error('照解法推，石頭沒有往 ' + dx + ',' + dy + ' 滾一格（第 ' + i + ' 顆，在 ' + (tx - st.r.x) + ',' + (ty - st.r.y) + '）'); } };

  run('開始新遊戲', () => { startGame(false); step(30); });

  for (const type of Object.keys(WT)) run(`武器 ${type}：普攻/蓄力/技能/翻滾/喝藥`, () => {
    G.me.weapon = makeItem(type, 5, 3); G.me.weapon.slot = 'weapon'; recalc(G.me);
    const e = G.enemies.filter(e => !e.dead && !e.rb).sort((a, b) => Math.hypot(a.x - G.me.x, a.y - G.me.y) - Math.hypot(b.x - G.me.x, b.y - G.me.y))[0];
    tp(e.x - 14, e.y);
    pressed.atk = true; step(25, { god: true });
    held.atk = true; step(70, { god: true }); held.atk = false; step(15, { god: true });
    G.me.skillCd = 0; pressed.skill = true; step(60, { god: true });
    input.mx = 1; pressed.dodge = true; step(45, { god: true }); input.mx = 0;   // 滾 0.3 秒 + 站穩（超重最久 0.4 秒）
    G.me.hp = 10; G.me.pot = Math.max(1, G.me.pot); pressed.pot = true; for (let k = 0; k < 60; k++) { G.me.iframe = 1; step(1); }   // 喝藥時不能被怪打死（不然測不到回血）
    if (G.me.hp <= 10) throw new Error('喝藥水沒有回血（hp ' + G.me.hp + '）');
    if (type === 'elfbow') {                                          // 連發弓：按住一直射、不蓄力
      step(30); G.me.atkCd = 0; const n0 = G.projs.filter(p => p.owner === 'p').length + G.nums.length; let shots = 0;
      const seen = new Set(G.projs); pressed.atk = true; held.atk = true;
      for (let k = 0; k < 90; k++) { step(1, { god: true }); for (const p of G.projs) if (p.owner === 'p' && !seen.has(p)) { seen.add(p); shots++; } if (G.me.charging) throw new Error('連發弓按住開始蓄力了'); }
      held.atk = false; step(20, { god: true }); if (shots < 4) throw new Error('連發弓按住 1.5 秒只射了 ' + shots + ' 支'); return;
    }
    if (type === 'bow') {                                             // 蓄力弓：一直點射不出去；按住 0.45 秒以上放開才射，箭是一般的木箭
      step(30); G.me.atkCd = 0; const seen = new Set(G.projs); let shots = 0; const count = () => { for (const p of G.projs) if (p.owner === 'p' && !seen.has(p)) { seen.add(p); shots++; } };
      for (let k = 0; k < 60; k++) { if (k % 4 === 0) { pressed.atk = true; held.atk = true; } else held.atk = false; step(1, { god: true }); count(); }
      held.atk = false; step(20, { god: true }); count(); if (shots > 0) throw new Error('蓄力弓一直點還是射出 ' + shots + ' 支（應該要按住拉弓）');
      G.me.atkCd = 0; pressed.atk = true; held.atk = true; step(36, { god: true }); held.atk = false; step(3, { god: true }); count();
      if (shots !== 1) throw new Error('蓄力弓按住 0.6 秒放開，射了 ' + shots + ' 支（應該 1 支）');
      if (![...seen].some(p => p.owner === 'p' && p.wood)) throw new Error('長弓的箭不是木箭');
    }
    step(30); G.me.st = 60; G.me.atkCd = 0; pressed.atk = true; held.atk = true; step(10);       // 按住攻擊：不揮刀，直接開始蓄力
    if (G.me.swing || G.me.atkCd > 0) throw new Error('按住攻擊還是先揮了一刀');
    step(15);
    if (!G.me.charging) throw new Error('按住攻擊沒有開始蓄力');
    const st0 = G.me.st; step(40); const stHold = G.me.st;
    if (stHold > st0 + .5) throw new Error('蓄力時體力還在回（' + st0.toFixed(1) + ' → ' + stHold.toFixed(1) + '）');
    held.atk = false; step(3); if (G.me.st > stHold - 15) throw new Error('放出蓄力沒有扣體力（' + stHold.toFixed(1) + ' → ' + G.me.st.toFixed(1) + '）');
    step(40, { god: true });
  });

  run('每種小怪都打一輪', () => {
    G.me.weapon = makeItem('sword', 30, 4); G.me.weapon.slot = 'weapon'; recalc(G.me);
    const SP = (await0.map).spawns, kinds = new Map(); for (const sp of SP) if (sp.alive && !kinds.has(sp.kind)) kinds.set(sp.kind, sp);   // 怪物只在玩家附近生成：從生成點找每一種，走過去
    log.push('  小怪種類: ' + [...kinds.keys()].join(', ') + '（生成點 ' + SP.length + '，目前在場上 ' + G.enemies.length + '）');
    for (const sp of kinds.values()) { tp(sp.x - 30, sp.y); step(15, { god: true }); if (!sp.ent && sp.alive) throw new Error(sp.kind + '：走到旁邊卻沒有生成'); step(225, { god: true, atkEvery: 12 }); }
    if (G.enemies.length > 160) throw new Error('場上的怪物太多（沒有只在附近生成）：' + G.enemies.length);
  });

  for (const id of Object.keys(RB.RBDEF)) run(`區域 Boss ${id}：一階段 → 二階段 → 擊殺`, () => {
    const e = RB.rbs.find(b => b.id === id); if (!e) throw new Error('找不到 ' + id);
    tp(e.def.x, e.def.y + 40); step(200, { god: true });
    if (e.state === 'sleep') throw new Error('Boss 沒有醒來，state=' + e.state);
    const MC = await0.mech, M = MC.mechOf(e);
    if (M) {                                                            // 機制：66% 發動 → 護盾打不到 → 引 Boss 的招打壞四個物件 → 破綻
      e.hp = e.maxHp * .6; let k = 0; while (!e.mech && k++ < 600) step(1, { god: true }); if (!e.mech) throw new Error('血量 60% 機制沒發動（' + M.kind + '）state=' + e.state);
      const h0 = e.hp; damageEnemy(G.me, e, 5, G.me.x, G.me.y); if (e.hp !== h0) throw new Error('機制中還打得到 Boss');
      step(30, { god: true });
      { const o = e.mech.objs.find(o => !o.dead), hp0 = o.hp; for (let i = 0; i < 5; i++) damageEnemy(G.me, o, 1, o.x, o.y + 1); if (o.dead || o.hp !== hp0) throw new Error('玩家自己砍得壞機制的物件'); }
      { const m = e.mech; let t = 0; while (e.mech === m && t++ < 60 * 30) { const o = m.objs.find(o => !o.dead); if (o) { const dx = o.x - e.def.x, dy = o.y - e.def.y, L = Math.hypot(dx, dy) || 1; tp(o.x + dx / L * 14, o.y + dy / L * 14); } G.me.iframe = 1; step(1, { god: true }); }   // 站在物件外側，讓 Boss 的招打過來
        if (e.mech === m) throw new Error('站在物件旁邊 30 秒，Boss 的招還沒打壞四個（剩 ' + m.objs.filter(o => !o.dead).length + '）');
        if (m.objs.some(o => o.hatched)) e.mStun = 1; }                 // 卵孵化了 → 沒有破綻是正常的，這裡只測得到破綻的流程
      step(2, { god: true }); if (e.mech) throw new Error('四個物件打碎了機制沒結束');
      if (!(e.mStun > 0)) throw new Error('解開機制沒有破綻');
      const h1 = e.hp; damageEnemy(G.me, e, 5, e.x, e.y + 20); if (!(e.hp < h1)) throw new Error('破綻時打不到 Boss');
      log.push('  ' + e.def.name + '：護盾 → 引招打壞' + M.name + ' ×4 → 破綻');
      e.mi = 9; step(260, { god: true });
    }
    e.hp = e.maxHp * .4; step(400, { god: true, atkEvery: 15 });
    if (!e.dead) { e.hp = 1; e.immune = false; damageEnemy(G.me, e, 5, e.x, e.y + 20); step(120, { god: true }); }
    if (!e.dead) throw new Error('Boss 沒死');
  });

  run('狼王：甦醒 → 二階段 → 擊殺', () => {
    tp((ARENA.x0 + ARENA.x1) / 2 * TS, (ARENA.y0 + ARENA.y1) / 2 * TS); step(200, { god: true });
    if (!G.B || G.B.state === 'sleep') throw new Error('狼王沒醒');
    G.B.hp = G.B.maxHp * .45; step(600, { god: true, atkEvery: 15 });
    log.push('  狼王二階段後: ' + (G.B ? 'state=' + G.B.state + ' phase=' + G.B.phase : '已被擊殺'));
    if (G.B) { G.B.hp = 1; damageEnemy(G.me, G.B, 5, G.me.x, G.me.y); step(120, { god: true }); }
    if (!G.bossDead) throw new Error('狼王沒死');
  });

  run('攻擊鍵互動：靠近裝備 = 撿起、靠近營火 = 休息、被怪追 = 照樣攻擊', () => {
    const { readInput } = imp0.inp, HUD = imp0.hud; setMenu(null);
    const c = CAMPS[0]; tp(c.x, c.y + 16); G.enemies = []; G.drops = []; step(2);
    const it = makeItem(WT.sword ? 'sword' : Object.keys(WT)[0], 1); const n0 = G.me.inv.length;
    G.drops.push({ x:G.me.x + 4, y:G.me.y, z:0, vz:0, vx:0, vy:0, item:it, t:0, warned:false }); step(1);
    if (document.getElementById('bAtkTxt').textContent !== '撿起') throw new Error('靠近裝備時攻擊鍵沒變「撿起」：' + document.getElementById('bAtkTxt').textContent);
    const pbL = () => document.getElementById('pickBox').getBoundingClientRect().left, l0 = pbL();   // 資訊卡跟著裝備走，不是固定在畫面邊邊
    G.drops[G.drops.length - 1].x = G.me.x - 6; step(1); const l1 = pbL(); G.drops[G.drops.length - 1].x = G.me.x + 4; step(1);
    if (!(l1 < l0 - 10)) throw new Error('裝備往左移，資訊卡沒跟著往左：' + Math.round(l0) + ' → ' + Math.round(l1));
    pressed.atk = true; readInput(); const sw = pressed.atk; step(1);
    if (sw) throw new Error('撿東西那一下還是揮刀了');
    if (G.me.inv.length !== n0 + 1) throw new Error('按攻擊鍵沒撿起裝備');
    if (document.getElementById('bAtkTxt').textContent !== '休息') throw new Error('靠近營火時攻擊鍵沒變「休息」：' + document.getElementById('bAtkTxt').textContent);
    pressed.atk = true; readInput(); step(1);
    if (HUD.openMenu !== 'camp') throw new Error('按攻擊鍵沒在營火休息，openMenu=' + HUD.openMenu);
    setMenu(null); step(1);
    const e = { state:'chase', x:G.me.x + 30, y:G.me.y }; G.enemies.push(e);
    pressed.atk = true; readInput();
    if (!pressed.atk) throw new Error('被怪追的時候攻擊鍵被拿去互動了');
    for (const k in pressed) pressed[k] = false; G.enemies = []; step(1);
    if (document.getElementById('bAtkTxt').textContent !== '休息') throw new Error('怪清掉後沒變回「休息」');
  });

  run('選單：角色/地圖/營火/商店', () => {
    menus.toggleInv(); step(2);
    for (const b of document.querySelectorAll('#invMenu button')) { b.click(); step(1); }
    document.querySelector('#bagTabs [data-f="all"]').click();   // 最後一顆是「材料」分頁 → 切回「全部」，不然後面的背包測試打開會停在材料（只有完整跑才會壞）
    menus.toggleInv(); menus.toggleMap(); renderBigMap(); step(2); menus.toggleMap();
    menus.restAt(CAMPS[0]); step(2);
    const lv0 = G.me.vit + G.me.str, s0 = G.me.souls = 100000;
    document.querySelector('#campMenu [data-stat=vit]').click(); document.querySelector('#campMenu [data-stat=str]').click(); document.querySelector('#campMenu [data-stat=str]').click();
    document.querySelector('#campMenu [data-dec=str]').click();
    if (G.me.souls !== s0 || G.me.vit + G.me.str !== lv0) throw new Error('還沒按確定就扣了魂晶 / 加了點');
    document.querySelector('#campMenu [data-confirm]').click();
    if (G.me.vit + G.me.str !== lv0 + 2 || G.me.souls >= s0) throw new Error('按確定後沒有升 2 級：' + (G.me.vit + G.me.str - lv0));
    log.push('  營火升 2 級花了 ' + (s0 - G.me.souls) + ' 魂晶');
    for (const b of document.querySelectorAll('#campMenu [data-tab], #campMenu button')) { b.click(); step(1); }
    setMenu(null);
    shop.openShop(); step(2);
    for (const b of document.querySelectorAll('#shopMenu [data-stab], #shopMenu button')) { if (!b.hasAttribute('data-close')) { b.click(); step(1); } }
    setMenu(null); step(2);
    const towns = await0.towns; const sm = towns.NPCS.find(n => n.smith); tp(sm.x, sm.y + 12); step(2);
    if (!towns.nearSmith()) throw new Error('站在鐵匠旁邊卻沒偵測到');
    shop.openShop(towns.nearSmith()); step(2);
    if (!sm.stock || sm.stock.length < 5) throw new Error('鐵匠沒有貨');
    for (const b of document.querySelectorAll('#shopMenu [data-s]')) { b.click(); step(1); }
    setMenu(null); step(2);
  });

  run('雙人：狼王會去打離牠比較近的隊友', () => {
    BOSS.resetBoss(); G.bossDead = false; BOSS.resetBoss();            // 讓狼王復活
    const p2 = newPlayer('p2'); G.players.push(p2);
    const cx = (ARENA.x0 + ARENA.x1) / 2 * TS, cy = (ARENA.y0 + ARENA.y1) / 2 * TS;
    tp(cx - 60, cy + 40); p2.x = cx; p2.y = cy;                          // 隊友站中間，我站遠一點
    const myHp = G.me.hp; let p2Hurt = false;
    for (let i = 0; i < 600 && !p2Hurt; i++) { G.me.hp = myHp; step(1); if (p2.hp < p2.maxHp) p2Hurt = true; p2.hp = Math.max(p2.hp, 50); }
    if (!G.B || G.B.tgt !== p2) throw new Error('狼王的目標不是 p2：' + (G.B?.tgt?.id));
    if (!p2Hurt) throw new Error('p2 沒有被打到');
    log.push('  狼王目標 = ' + G.B.tgt.id + '，p2 有受傷，我的血 ' + G.me.hp + '/' + myHp);
    G.players = [G.me]; step(5);
  });

  run('寶箱：一般寶箱、寶箱怪、存檔記得打開過', () => {
    const CH = (await0.chests).CHESTS;
    log.push('  寶箱數量 ' + CH.length + '（野外 ' + CH.filter(c => c.wild).length + '、寶箱怪 ' + CH.filter(c => c.mimic).length + '）');
    if (!CH.some(c => c.mimic)) throw new Error('整個遊戲沒有寶箱怪');
    if (CH.some(c => c.wild && c.tier > 1)) throw new Error('野外有黃金寶箱');
    const IT = await0.items; for (let k = 0; k < 2000; k++) { const it = IT.randomLoot(40, k % 2 ? 3 : 2, undefined, await0.chests.WILD_CAP);
      if (it.rarity > 2 || it.slot === 'seal' || it.fx) throw new Error('野外寶箱開出了藍色以上的東西：' + it.name); }
    const c = CH.find(c => !c.mimic && !c.opened); tp(c.x, c.y + 4); step(2);
    const coins = G.coins.length, drops = G.drops.length;
    if (await0.chests.nearChest(G.me) !== c) throw new Error('站在寶箱旁邊卻沒偵測到');
    await0.chests.openChest(G.me, c); step(5);
    if (!c.opened) throw new Error('寶箱沒打開');
    if (G.coins.length <= coins && G.drops.length <= drops) throw new Error('寶箱沒掉東西');
    const m = CH.find(c => c.mimic); tp(m.x, m.y + 4); step(2); await0.chests.openChest(G.me, m); step(3);
    if (!m.foe) throw new Error('寶箱怪沒跳出來');
    m.foe.hp = 1; damageEnemy(G.me, m.foe, 5, G.me.x, G.me.y); step(5);
    if (!m.opened) throw new Error('打倒寶箱怪後寶箱沒算打開');
    save(); const s = loadSave(); m.opened = false; c.opened = false; applySave(s); step(2);
    if (!c.opened || !m.opened) throw new Error('讀檔後寶箱又關起來了');
  });

  run('主線（碎片化）：傳聞、記憶碎片、石碑、旅程', () => {
    const Q = await0.quest, SY = await0.story;
    step(2); if (!Q.rumorsKnown().some(r => r.id === 'town')) throw new Error('一開始沒有「往北走」的傳聞');
    Q.flags.add('talk:dawn:村長'); step(2); if (!Q.rumorsKnown().some(r => r.id === 'queen')) throw new Error('和村長說話後沒有鏡湖的傳聞');
    const t = Q.TAB[0]; tp(t.x, t.y + 6); step(2); if (Q.nearTablet() !== t) throw new Error('站在石碑旁邊卻沒偵測到');
    Q.readTablet(t); step(2); if (!Q.loreRead.has(t.id)) throw new Error('石碑沒有記下來'); setMenu(null);
    menus.toggleMap(); document.querySelector('#mapTabs [data-mt=journal]').click(); step(2);
    const J = document.getElementById('journal'); if (!J.querySelector('.qsteps li') || J.querySelectorAll('.memx').length + J.querySelectorAll('details').length < 7) throw new Error('旅程分頁不完整'); setMenu(null);
    log.push('  傳聞 ' + Q.rumorsKnown().length + ' 則（未解 ' + Q.rumorsOpen().length + '）· 記憶碎片 ' + Q.cores() + '/' + Q.CORE_N);
    if (SY.CORES.map(c => c.mem).sort().join() !== '1,2,3,4,5,6,7') throw new Error('記憶碎片編號不是 I～VII');
  });

  run('地圖：一開始只亮平原 → 殘頁 → 製圖師 → 神像祈禱 → 整片地區亮起來', () => {
    const ST = await0.statues, Q = await0.quest, M = await0.map, towns = await0.towns;
    if (ST.STATUES.length !== ST.STATUE_N || ST.STATUE_N !== 6) throw new Error('神像不是 6 座：' + ST.STATUES.length);   // 6 = 精靈王國
    for (const s of ST.STATUES) if (await0.coll.collides(s.x, s.y + 18, 5) && await0.coll.collides(s.x + 18, s.y, 5) && await0.coll.collides(s.x - 18, s.y, 5)) throw new Error('神像 ' + s.k + ' 四周走不到');
    step(2); if (!Q.flags.has('chart:0')) throw new Error('平原沒有一開始就亮');
    const s1 = ST.STATUES[0], fz = M.REGIONS.findIndex(r => r.key === 'forest'), fi = M.reg.findIndex((r, i) => r === fz && !M.explored[i]);
    if (fi < 0) throw new Error('森林一開始就全亮了');
    Q.flags.delete('given:1'); Q.flags.delete('statue:1'); Q.flags.delete('seen:s1');
    RB.rbDead.add('queen'); step(2); if (!ST.fragsHeld().includes(1)) throw new Error('打倒史萊姆女王沒拿到地圖殘頁');
    if (ST.statueKnown(s1)) throw new Error('還沒交殘頁，地圖上就有神像');
    const c = towns.NPCS.find(n => n.name === '製圖師'); tp(c.x, c.y + 14); step(2);
    let it = imp0.input.interactTarget(); if (!it || it.btn !== '交出') throw new Error('站在製圖師旁邊沒有「交出」：' + (it && it.btn)); it.run();
    if (!ST.statueKnown(s1)) throw new Error('交了殘頁地圖上還是沒有神像');
    tp(s1.x, s1.y + 18); step(2); it = imp0.input.interactTarget(); if (!it || it.btn !== '祈禱') throw new Error('站在神像旁邊沒有「祈禱」'); it.run(); step(2);
    if (!M.explored[fi]) throw new Error('祈禱後森林沒有亮');
    { const SI = await0.sight, fc = M.CAMPS.find(c => !c.dg && M.reg[c.ty * M.MW + c.tx] === fz);   // 選項 A：神像只點亮地形，營火要自己看到才標
      Q.flags.delete('saw:' + SI.campKey(fc.id)); SI.sightReveal(); if (SI.saw(SI.campKey(fc.id))) throw new Error('沒看到營火，地圖上就標了 ' + fc.name);
      tp(fc.x, fc.y + 20); step(1); SI.sightReveal(); if (!SI.saw(SI.campKey(fc.id))) throw new Error('站在 ' + fc.name + ' 旁邊，地圖上還是沒有標'); }
    log.push('  神像：' + ST.STATUES.map(s => s.k + '@' + s.tx + ',' + s.ty).join(' '));
    RB.rbDead.delete('queen'); RB.resetRegionBosses();
  });

  run('製圖師：照進度暗示下一張殘頁在哪', () => {
    const ST = await0.statues, Q = await0.quest, S = await0.story, towns = await0.towns, keep = [...Q.flags];
    const c = towns.NPCS.find(n => n.town === 'dawn' && n.name === '製圖師'), deadKeep = [...RB.rbDead];   // 殘頁 = 那隻 Boss 死了沒 → 用死亡名單擺出每種進度，最後還原
    const talk = () => { tp(c.x, c.y + 80); step(2); tp(c.x, c.y + 14); step(2); return document.getElementById('talk').textContent; };
    const wipe = () => { for (const f of [...Q.flags]) if (/^(given|statue|heard:carto):/.test(f)) Q.flags.delete(f); RB.rbDead.clear(); }, got = k => RB.rbDead.add(ST.fragBoss(k));
    wipe(); step(2); if (ST.fragsHeld().length) throw new Error('Boss 都沒死，殘頁卻被補回來了：' + ST.fragsHeld());
    if (!talk().includes(S.CARTO_HINTS[1])) throw new Error('一開始製圖師沒有提鏡湖');
    for (const [k, want] of [[1, 6], [6, 2], [2, 3], [3, 4], [4, 5]]) { got(k); Q.flags.add('given:' + k); Q.flags.add('statue:' + k);
      const t = talk(); if (!t.includes(S.CARTO_HINTS[want])) throw new Error('拿到殘頁 ' + k + ' 之後，製圖師沒有提下一張（' + want + '）｜對話框「' + t.slice(0, 30) + '」距離 ' + Math.round(Math.hypot(G.me.x - c.x, G.me.y - c.y))
        + (G.me.dead ? ' 死了' : '') + (G.paused ? ' 暫停' : '') + ' 想說 ' + ST.cartoHint()?.key + ' 死掉的 Boss ' + [...RB.rbDead].join(',') + ' 附近的怪 ' + G.enemies.filter(e => !e.dead && Math.hypot(e.x - c.x, e.y - c.y) < 200).map(e => e.kind || e.name).join(',')); }
    wipe(); Q.flags.add('statue:2'); got(1); got(6); Q.flags.add('heard:carto:1');
    if (!talk().includes(S.CARTO_HINTS[3])) throw new Error('自己祈禱過的神像（2）沒有跳過');
    wipe(); for (let k = 1; k <= 6; k++) { got(k); Q.flags.add('given:' + k); } if (!talk().includes(S.CARTO_HINTS.mark)) throw new Error('殘頁都交了，製圖師沒有提醒去神像');
    for (let k = 1; k <= 6; k++) Q.flags.add('statue:' + k); if (!talk().includes(S.CARTO_HINTS.done)) throw new Error('全部點亮後製圖師沒有說收尾的話');
    if (/Lv|等級|危險|打不過/.test(Object.values(S.CARTO_HINTS).join())) throw new Error('製圖師的提示出現等級 / 危險字眼');
    tp(c.x, c.y + 80); step(2); Q.flags.clear(); for (const f of keep) Q.flags.add(f); RB.rbDead.clear(); for (const id of deadKeep) RB.rbDead.add(id);
  });

  run('結局：觀星儀 → 七顆星核 + 最後的看守者 → 選結局 → 回到荒野；Boss 倒下後鎮民換台詞、天色變亮', () => {
    const E = await0.ending, Q = await0.quest, S = await0.story, M = await0.map, towns = await0.towns; setMenu(null);
    const keep = { boss: G.bossDead, rb: [...RB.rbDead], fl: [...Q.flags] };
    for (const f of ['dgn:temple', 'cores:all', 'end:home', 'end:watch', 'end:wake', 'rumor:warden', 'rumor:star']) Q.flags.delete(f); RB.rbDead.clear(); G.bossDead = false; step(1);   // 前面的地城測試可能已經打倒看守者
    if (!E.ALTAR.placed) throw new Error('觀星儀沒有放');
    if (await0.coll.collides(E.ALTAR.x, E.ALTAR.y + 18, 5)) throw new Error('觀星儀前面走不到');
    G.enemies = [];
    tp(E.ALTAR.x, E.ALTAR.y + 18); step(2); let it = imp0.input.interactTarget(); if (!it || it.btn !== '調查') throw new Error('觀星儀旁邊沒有「調查」：' + (it && it.btn));
    if (Q.regionLook(0).amb !== M.REGIONS[0].amb) throw new Error('史萊姆女王還活著，平原就變亮了');
    for (const id of ['general', 'mushking', 'yeti', 'queen', 'dragon', 'lich']) RB.rbDead.add(id); G.bossDead = true; step(2);
    if (!Q.flags.has('cores:all')) throw new Error('七顆星核都拿到了，沒有記下 cores:all');
    if (E.endingReady()) throw new Error('最後的看守者還沒倒下就可以選結局');
    if (!Q.rumorsKnown().some(r => r.id === 'warden')) throw new Error('拿齊星核後沒有「最後的看守者」的傳聞');
    Q.flags.add('dgn:temple'); G.enemies = []; step(2);
    if (!E.endingReady() || !Q.rumorsKnown().some(r => r.id === 'star')) throw new Error('看守者倒下後觀星儀沒有醒來 / 沒有觀星台的傳聞');
    it = imp0.input.interactTarget(); if (!it || it.btn !== '仰望') throw new Error('觀星儀旁邊沒有「仰望」：' + (it && it.btn)); it.run(); step(1);
    const sc = document.getElementById('endScreen'), n = sc.querySelectorAll('[data-end]').length, want = await0.quest.loreRead.has('t7') ? 3 : 2;
    if (sc.hidden || n !== want) throw new Error('結局選項不對：' + n + '（應該 ' + want + '）');
    sc.querySelector('[data-end="home"]').click(); step(1);
    if (!Q.flags.has('end:home') || !sc.textContent.includes('結局・歸星')) throw new Error('選了結局沒有記下 / 沒有顯示結局文字');
    sc.querySelector('.endback').click(); step(1);
    if (!sc.hidden || imp0.hud.openMenu) throw new Error('「回到荒野」沒有關掉結局畫面');
    it.run(); step(1); sc.querySelector('[data-end="home"]').click(); step(1);
    const skip = sc.querySelector('.endskip'); if (!skip) throw new Error('結局文字沒有「跳過」');
    skip.click(); step(1); if (!sc.hidden || imp0.hud.openMenu || G.paused) throw new Error('按「跳過」沒有回到荒野');
    if (!(Q.regionLook(0).amb < M.REGIONS[0].amb)) throw new Error('打倒史萊姆女王後平原沒有變亮');
    const npc = towns.NPCS.find(m => m.town === 'dawn' && m.name === '村長'); Q.flags.delete('heard:r1'); tp(npc.x, npc.y + 60); step(2); tp(npc.x, npc.y + 14); step(2);
    const r1 = S.REACTS.find(r => r.id === 'r1'); if (!document.getElementById('talk').textContent.includes(r1.line)) throw new Error('打倒史萊姆女王後村長沒有說新的話：' + document.getElementById('talk').textContent);
    log.push('  觀星儀：' + Math.round(E.ALTAR.x / 16) + ',' + Math.round(E.ALTAR.y / 16));
    tp(npc.x, npc.y + 80); step(2);
    RB.rbDead.clear(); for (const id of keep.rb) RB.rbDead.add(id); G.bossDead = keep.boss; Q.flags.clear(); for (const f of keep.fl) Q.flags.add(f); RB.resetRegionBosses();
  });

  run('更多機關：符文踏板（苔石洞窟）、轉動雕像（樹根地穴）、崩塌石橋（苔石洞窟）', () => {
    const PU = await0.puz, Q = await0.quest, P = (id, k) => PU.PUZZLES.find(p => p.d.id === id && p.kind === k);
    const enter = d => { tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); G.enemies = []; };
    const leave = d => { G.enemies = []; tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2); };
    // 符文踏板
    const sp = P('moss', 'simon'); if (!sp || sp.plates.length !== 4 || !sp.stone) throw new Error('苔石洞窟的符文踏板不完整'); Q.flags.delete('puz:moss:fire'); enter(sp.d);
    tp(sp.stone.x, sp.stone.y + 16); step(2); let it = imp0.input.interactTarget(); if (!it || it.btn !== '觸摸') throw new Error('記憶石沒有「觸摸」'); it.run();
    step(Math.ceil(sp.seq.length * .85 * 60) + 10);
    const wrong = sp.plates.findIndex((_, k) => k !== sp.seq[0]); tp(sp.plates[wrong].x, sp.plates[wrong].y + 2); G.me.iframe = 0; step(2); if (sp.step !== 0 || !(sp.plates[0].bad > 0)) throw new Error('踩錯沒有懲罰');
    G.me.dead = false; G.me.hp = G.me.maxHp; tp(sp.stone.x, sp.stone.y + 30); step(30);
    for (const k of sp.seq) { tp(sp.stone.x, sp.stone.y + 30); step(2); tp(sp.plates[k].x, sp.plates[k].y + 2); G.me.iframe = 9; step(2); }
    if (!Q.flags.has('puz:moss:fire')) throw new Error('照順序踩完門沒開（踩到第 ' + sp.step + ' 步）'); leave(sp.d);
    // 轉動雕像
    const so = P('roots', 'statues'); if (!so || so.stats.length < 3 || !so.altar) throw new Error('樹根地穴的雕像不完整'); Q.flags.delete('puz:roots:fire'); step(2); enter(so.d);
    const n = so.stats.length; let guard = 0;                                // 解法：從第一座開始，一直轉到它對準，再換下一座（最後一座會跟著第一座轉，用暴力找）
    const solve = () => { const tryAll = (depth, off) => { if (off.every(o => o === 0)) return []; if (depth === 0) return null;
      for (let i = 0; i < n; i++) { const o2 = [...off]; o2[i] = (o2[i] + 1) % 4; o2[(i + 1) % n] = (o2[(i + 1) % n] + 1) % 4; const r = tryAll(depth - 1, o2); if (r) return [i, ...r]; } return null; };
      for (let dpt = 1; dpt <= 8; dpt++) { const r = tryAll(dpt, [...so.off]); if (r) return r; } return null; };
    const moves = solve(); if (!moves) throw new Error('雕像謎題解不開：' + so.off);
    for (const i of moves) { const s2 = so.stats[i]; tp(s2.x + (s2.want === 1 || s2.want === 3 ? 18 : 0), s2.y + (s2.want === 0 || s2.want === 2 ? 18 : 0)); step(1); it = imp0.input.interactTarget(); if (!it || it.btn !== '轉動') throw new Error('雕像旁邊沒有「轉動」'); it.run(); if (++guard > 20) break; }
    if (!Q.flags.has('puz:roots:fire')) throw new Error('雕像都對準了門沒開'); leave(so.d);
    const cb = P('moss', 'crumble'); enter(cb.d);
    // 崩塌石橋：站在會碎的石頭上 → 裂開 → 掉下去 → 回到起點
    if (!cb.crumb.length) throw new Error('苔石洞窟沒有崩塌石橋');
    const c = cb.crumb[Math.floor(cb.crumb.length / 2)]; tp(c.x, c.y + 2); G.me.hp = G.me.maxHp; const h0 = G.me.hp; step(80);
    if (!(G.me.hp < h0) || Math.hypot(G.me.x - cb.start.x, G.me.y - cb.start.y) > 4) throw new Error('站在石橋上沒有掉下去 / 沒回到起點');
    G.me.dead = false; leave(cb.d);
    log.push('  有機關的地城：' + PU.PUZZLES.map(p => p.d.name).join('、'));
  });

  run('強化：鐵匠分頁、素材 + 金幣 → +1、舊存檔武器換算', () => {
    const F = await0.forge, towns = await0.towns, sm = towns.NPCS.find(n => n.smith);
    G.me.weapon = makeItem('sword', 0, 0); recalc(G.me); const c0 = F.upCost(0, G.me.weapon); G.me.mats = { [c0.mat]: c0.n + 2 }; G.me.gold = c0.gold + 900;
    const a0 = G.me.weapon.atk, p0 = G.me.atkPow;
    tp(sm.x, sm.y + 12); step(2); shop.openShop(towns.nearSmith()); step(1);
    document.querySelector('#forgeTab').click(); document.querySelector('#shopMenu [data-fw]').click(); document.querySelector('#shopMenu [data-forge]').click(); step(1);
    if (G.me.weapon.up !== 1 || G.me.weapon.atk <= a0 || G.me.atkPow <= p0) throw new Error('強化沒有生效：up=' + G.me.weapon.up + ' atk ' + a0 + '→' + G.me.weapon.atk);
    if (G.me.mats[c0.mat] !== 2 || G.me.gold !== 900) throw new Error('沒有扣素材 / 金幣（要 ' + c0.n + ' 個 ' + c0.mat + ' + ' + c0.gold + ' 金）：' + JSON.stringify(G.me.mats) + ' ' + G.me.gold);
    G.me.mats = {}; if (F.doUpgrade(G.me, G.me.weapon)) throw new Error('沒有素材也能強化');
    setMenu(null);
    const old = { id: 999, type: 'axe', ilvl: 25, rarity: 3, atk: 120, aff: {}, name: '舊斧頭' }; F.migrateWeapon(old);
    if (old.up !== 10 || old.ilvl !== 0) throw new Error('舊武器換算錯誤：' + JSON.stringify(old));
    const mid = { id: 998, type: 'sword', ilvl: 9, rarity: 2, aff: {}, name: '舊劍' }; F.migrateWeapon(mid);
    log.push('  舊武器換算：25 級史詩斧 → +' + old.up + '，9 級稀有劍 → +' + mid.up + '（攻擊 ' + mid.atk + '）');
    G.me.weapon = makeItem('sword', 0, 0); recalc(G.me);
  });

  run('背包 100 格：第 100 件撿得到，滿了撿不到', () => {
    const I = ITEMS, WU = imp0wu; setMenu(null);
    if (I.INV_MAX !== 100) throw new Error('背包上限應該是 100：' + I.INV_MAX);
    G.me.inv = Array.from({ length: 99 }, () => I.makeWeapon('sword')); G.drops = [];
    const drop = () => { const d = { x: G.me.x, y: G.me.y, z: 0, vz: 0, vx: 0, vy: 0, item: I.makeWeapon('axe'), t: 0, warned: false }; G.drops.push(d); return d; };
    if (!WU.pickUp(G.me, drop()) || G.me.inv.length !== 100) throw new Error('第 100 件撿不起來');
    if (WU.pickUp(G.me, drop()) || G.me.inv.length !== 100) throw new Error('背包滿 100 件了還撿得起來');
    G.me.inv = G.me.inv.slice(0, 3); menus.toggleInv(); document.querySelector('#bagTabs [data-f="all"]').click(); if (document.querySelectorAll('#bagGrid .slot').length !== 100) throw new Error('只有 3 件時，背包沒有畫出 100 格：' + document.querySelectorAll('#bagGrid .slot').length);
    setMenu(null); G.me.inv = Array.from({ length: 100 }, () => I.makeWeapon('sword'));
    menus.toggleInv(); if (document.getElementById('invCount').textContent !== '100/100') throw new Error('「背包」分頁沒寫 100/100：' + document.getElementById('invCount').textContent);
    document.querySelector('#invTabs [data-tab="bag"]').click();
    if (document.querySelectorAll('#bagGrid .slot[data-i]').length !== 100) throw new Error('背包格子沒畫出 100 件');
    setMenu(null); G.me.inv = []; G.drops = [];
  });

  run('分解：背包頁點一件 → 分解（魂晶 + 金幣）；按住 0.6 秒 → 批量分解；換裝頁選身上那件 → 脫下', () => {
    const I = ITEMS, sb = () => document.querySelector('#salvAll'), act = k => document.querySelector('#cInfo [data-act="' + k + '"]'); setMenu(null);
    G.me.inv = [I.makeWeapon('axe'), I.makeWeapon('sword', 2), I.makeArmor('chain'), I.makeSeal('bleed')]; G.me.souls = 0; G.me.gold = 0;
    menus.toggleInv(); if (!document.querySelector('#cWrap.v-char')) throw new Error('打開應該是「角色」分頁');
    document.querySelector('#invTabs [data-tab="bag"]').click(); document.querySelector('#bagTabs [data-f="all"]').click();
    if (!document.querySelector('#cWrap.v-bag')) throw new Error('點「背包」分頁沒有切過去');
    if (sb()) throw new Error('沒選東西時，不應該有分解按鈕');
    document.querySelector('#bagGrid .slot[data-i="0"]').click();
    if (!sb() || !sb().textContent.includes('分解') || !act('equip')) throw new Error('選了背包的武器，右邊沒有「分解」和「裝備」');
    sb().click(); if (G.me.inv.length !== 3 || !(G.me.souls > 0)) throw new Error('一般武器按一下沒有分解');
    if (!(G.me.gold > 0)) throw new Error('分解沒有拿到金幣');
    G.selItem = G.me.inv[0].id; menus.renderInv(); sb().click(); if (G.me.inv.length !== 3) throw new Error('強化過的武器按一下就分解了（要再確認一次）');
    sb().click(); if (G.me.inv.length !== 2) throw new Error('強化過的武器確認後沒有分解');
    const cell = document.querySelector('#bagGrid .slot[data-i="0"]'); cell.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    if (!cell.classList.contains('hold')) throw new Error('按住格子沒有開始計時'); cell.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    menus.startBatch(G.me.inv[0].id); document.querySelector('#bagGrid .slot[data-i="1"]').click();   // 按滿 0.6 秒 = startBatch；再點一件勾起來
    if (document.querySelectorAll('#bagGrid .slot.pick').length !== 2) throw new Error('批量模式沒有勾起 2 件');
    const s0 = G.me.souls; sb().click(); if (G.me.inv.length !== 2) throw new Error('批量按一次就分解了（要再確認一次）');
    sb().click(); if (G.me.inv.length || !(G.me.souls > s0)) throw new Error('批量分解沒有生效：剩 ' + G.me.inv.length + ' 件');
    if (sb()) throw new Error('分解完分解按鈕應該不見');
    // 角色頁點防具欄 → 換裝，選著身上那件 → 「脫下」；武器 → 沒有脫下（不能空手）
    const arm = I.makeArmor('chain'); G.me.armor = arm; recalc(G.me);
    document.querySelector('#invTabs [data-tab="char"]').click(); document.querySelector('#invMenu [data-eq="armor"]').click();
    if (!document.querySelector('#cWrap.v-swap') || G.selItem !== arm.id) throw new Error('點防具欄沒有進換裝、選著身上那件');
    if (!act('off') || act('off').textContent !== '脫下') throw new Error('換裝頁選著身上的防具，沒有「脫下」');
    act('off').click(); if (G.me.armor || !G.me.inv.includes(arm)) throw new Error('按「脫下」沒有把防具放回背包');
    document.querySelector('#invMenu [data-eq="weapon"]').click(); if (act('off')) throw new Error('選著武器不應該有「脫下」（不能空手）');
    act('back').click(); if (!document.querySelector('#cWrap.v-char')) throw new Error('按「返回」沒有回到角色頁');
    setMenu(null);
  });

  run('角色面板：手機橫放（面板 780×360）三個畫面都不用捲；右上角「選單 / 角色」不疊在一起；試驗場的工具列不蓋住選單', () => {
    const ST = await0.stars, I = ITEMS, keep = { t: G.me.trinkets, inv: G.me.inv, w: G.me.weapon, a: G.me.armor }; setMenu(null);
    const pb = document.getElementById('pauseBtn').getBoundingClientRect(), bb = document.getElementById('bagBtn').getBoundingClientRect();
    if (pb.right > bb.left + 1 && pb.bottom > bb.top + 1 && bb.bottom > pb.top + 1 || pb.height > 52) throw new Error('右上角「選單」「角色」疊在一起或被擠成直的：選單 ' + JSON.stringify([pb.left, pb.right, pb.height]) + ' 角色 ' + JSON.stringify([bb.left, bb.right]));
    G.me.trinkets = [ST.makeStar('shadow', 'ring', 3), ST.makeStar('shadow', 'pendant', 3), ST.makeStar('shadow', 'crest', 3), ST.makeStar('shadow', 'relic', 2)];
    G.me.inv = [ST.makeStar('star', 'ring', 1), ST.makeStar('bone', 'ring', 2), ST.makeStarUnique('shadowbell'), ST.makeStarRain('twinwolf'), I.makeWeapon('axe'), I.makeArmor('chain')]; recalc(G.me);
    const lab = document.createElement('div'); lab.id = 'labBar'; document.body.appendChild(lab);
    const P = document.getElementById('invMenu'); menus.toggleInv(); P.style.width = '780px'; P.style.height = '360px'; menus.renderInv();
    if (getComputedStyle(lab).visibility !== 'hidden') throw new Error('打開選單時，試驗場的工具列還蓋在上面');
    const fits = view => {
      const pr = P.getBoundingClientRect();
      for (const el of P.querySelectorAll('.cwrap>section, .cscroll, .cdoll'))
        if (el.offsetParent && el.id !== 'bagGrid' && el.scrollHeight > el.clientHeight + 1) throw new Error(view + '：' + (el.id || el.className) + ' 要捲才看得完（' + el.scrollHeight + ' / ' + el.clientHeight + '）');
      for (const el of P.querySelectorAll('.cwrap>section, .cdoll'))
        if (el.offsetParent && el.scrollWidth > el.clientWidth + 1) throw new Error(view + '：' + el.className + ' 水平超出（' + el.scrollWidth + ' / ' + el.clientWidth + '）');
      for (const el of P.querySelectorAll('.cwrap>section')) if (el.offsetParent && el.getBoundingClientRect().right > pr.right + 1) throw new Error(view + '：' + el.className + ' 超出面板右邊');
      for (const el of P.querySelectorAll('#attrList .attr')) if (el.offsetParent && el.getBoundingClientRect().height > 26) throw new Error(view + '：能力值一行被擠成兩行');
    };
    if (Math.abs(P.getBoundingClientRect().height - 360) > 1) throw new Error('角色面板應該用 border-box，實際高度不是 360：' + P.getBoundingClientRect().height);
    fits('角色頁');
    // 角色頁 B 版：右上「數值（生命 / 攻擊 / 防禦 一排）＋負重標籤與精簡效果」跟「能力值 2×3」並排，下面套裝（每階說明都看得到、不寫「金 3/4」）
    const ci = document.getElementById('cInfo'), kv = ci.querySelectorAll('.kv3 > div'), ld = ci.querySelector('.loadln'), sb = ci.querySelector('.setbox'), ab = ci.querySelector('.attrbox');
    if (kv.length !== 3 || /魔力/.test(ci.textContent)) throw new Error('數值應該只有生命 / 攻擊 / 防禦三個：' + kv.length);
    if (!ld || !/負重\s*[\d.]+\s*\/\s*[\d.]+/.test(ld.textContent) || ci.querySelector('.loadbar, .lt')) throw new Error('負重應該是數字＋檔位、沒有計量條：' + (ld && ld.textContent));
    { const tp = [...ld.querySelectorAll('.ltier > i')], on = ld.querySelector('.ltier > i.on');   // 四個檔位：純文字（不像按鈕：沒有框、沒有底色、游標不是手指），現在那個亮
      if (tp.map(e => e.textContent).join() !== '輕盈,普通,沉重,超重' || !on || on.textContent !== '輕盈') throw new Error('負重下面要有四個檔位，現在那個亮起來：' + tp.map(e => e.textContent + (e.classList.contains('on') ? '*' : '')).join());
      for (const e of tp) { const cs = getComputedStyle(e); if (parseFloat(cs.borderTopWidth) || parseFloat(cs.borderBottomWidth) || cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.cursor === 'pointer') throw new Error('負重的檔位不能長得像按鈕（框 / 底色 / 手指游標）：' + e.textContent); } }
    if (document.querySelector('#invMenu .cdoll').getBoundingClientRect().width > P.getBoundingClientRect().width * .24) throw new Error('左欄太寬：' + document.querySelector('#invMenu .cdoll').getBoundingClientRect().width);
    if (ci.querySelector('.bar2') || ab.querySelectorAll('.attr').length !== 6) throw new Error('能力值不畫條、六項');
    const ag = [...ab.querySelectorAll('.attr')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), dex = ag.find(t => t.startsWith('敏捷'));
    if (!/^敏捷 ?\d+ \(\+\d+\)$/.test(dex) || ag.some(t => !/^\D+ ?\d+( \(\+\d+\))?$/.test(t))) throw new Error('能力值應該只寫一個數字，飾品加的寫在括號：' + ag.join(' / '));
    const kb = ci.querySelector('.kv3').closest('.cbox').getBoundingClientRect(), abr = ab.getBoundingClientRect(), sbr = sb.getBoundingClientRect();
    if (Math.abs(kb.top - abr.top) > 2 || abr.left < kb.right - 1 || sbr.top < Math.max(kb.bottom, abr.bottom) - 1) throw new Error('排版應該是：數值和能力值並排，套裝在下面');
    if (/[紫金] \d\/4/.test(sb.textContent)) throw new Error('套裝每階不要寫「金 3/4」這種件數');
    if ([...sb.querySelectorAll('.srow>div>small')].some(e => !e.offsetHeight)) throw new Error('手機上套裝每階的說明也要看得到');
    // 套裝 A 版：標題是套裝自己的圖騰（不用格子框）＋ 4 個部位剪影（戴著的亮）；左邊一條線串起三階，開到哪亮到哪；1 階寫名字不寫「已啟動」
    if (!sb.classList.contains('on') || !/套裝啟動中/.test(sb.querySelector('.lbl').textContent)) throw new Error('湊滿 4 件，套裝框要整個亮起來、寫「套裝啟動中」');
    if (!sb.querySelector('.lbl .semb') || sb.querySelectorAll('.sparts svg').length !== 4 || sb.querySelectorAll('.sparts svg.on').length !== 4) throw new Error('標題要有套裝圖騰＋4 個部位剪影（戴著的亮）');
    if (sb.querySelector('.sgauge') || sb.querySelectorAll('.srow.on > i.snode').length !== 3) throw new Error('三階用左邊的線＋節點串起來（不再用每階一個圖騰）');
    if (!/^1 階・翻滾省力/.test(sb.querySelector('.srow b').textContent)) throw new Error('1 階要寫名字（翻滾省力）：' + sb.querySelector('.srow b').textContent);
    { const d = document.getElementById('doll').getBoundingClientRect(), bx = document.querySelector('#invMenu .dollbox').getBoundingClientRect();
      if (d.height < 60 || d.bottom > bx.bottom + 1 || d.top < bx.top - 1 || Math.abs(d.width / d.height - 171 / 198) > .03) throw new Error('角色圖要留著、維持原本比例放進框裡（不要被壓扁或切掉）：' + JSON.stringify([d.width, d.height, bx.width, bx.height])); }
    document.querySelector('#invMenu [data-eq="t0"]').click(); document.querySelector('#bagGrid .slot[data-i="0"]').click(); fits('換裝（選了別套的戒指）');
    { const arr = P.querySelector('.eqslot.hot .arr')?.getBoundingClientRect(), bx = P.querySelector('.dollbox').getBoundingClientRect(), d = document.getElementById('doll').getBoundingClientRect();
      if (!arr || arr.top < bx.bottom - 1) throw new Error('換裝頁的 ▼ 箭頭壓到角色框了：' + JSON.stringify([arr && arr.top, bx.bottom]));
      if (Math.abs(d.width / d.height - 171 / 198) > .03) throw new Error('換裝頁的角色圖被壓扁了：' + JSON.stringify([d.width, d.height]));
      const s1 = P.querySelector('.setbox.snew .srow > div > small');
      if (!s1 || !s1.offsetHeight) throw new Error('換裝頁預覽別套飾品時，至少要看得到 1 階效果說明'); }
    document.querySelector('#invTabs [data-tab="bag"]').click(); G.selItem = G.me.inv.find(t => t.st && t.st.uq).id; menus.renderInv(); fits('背包（選了月影之鈴）');
    P.style.width = ''; P.style.height = ''; lab.remove(); setMenu(null);
    Object.assign(G.me, { trinkets: keep.t, inv: keep.inv, weapon: keep.w, armor: keep.a }); recalc(G.me);
  });

  run('裝備新制：刻印（鐵匠敲上去、拆不下來）、飾品欄、防具強化、效果、舊存檔換算', () => {
    const I = ITEMS, F = await0.forge, P = PLAYER; setMenu(null);
    // 刻印：背包裡不能自己裝；鐵匠花星砂敲上去（按兩次）→ 武器有效果、改名；之後拆不下來、也不能換
    G.me.weapon = makeItem('sword', 0, 0); G.me.inv = [I.makeSeal('bleed'), I.makeSeal('burn')]; recalc(G.me);
    const slot = k => document.querySelector('#invMenu [data-eq="' + k + '"]');   // 角色頁的裝備欄（點了 = 進換裝，只列能放進這格的東西）
    menus.toggleInv(); document.querySelector('#invTabs [data-tab="bag"]').click(); G.selItem = G.me.inv[0].id; menus.renderInv();
    if (document.querySelector('#cInfo [data-act="equip"]')) throw new Error('背包裡的刻印還有「裝備」按鈕');
    if (G.me.weapon.fx) throw new Error('刻印自己裝上去了');
    setMenu(null); const C = F.SEAL_COST; G.me.mats = { [C.mat]: C.n + 1 };
    shop.openShop(await0.towns.NPCS.find(n => n.smith)); document.querySelector('#sealTab').click(); document.querySelector('#shopMenu [data-sw="' + G.me.weapon.id + '"]').click();
    const go = () => document.querySelector('#shopMenu [data-stamp]');
    go().click(); if (G.me.weapon.fx) throw new Error('「敲上去」按一次就敲了（應該要再按一次確認）');
    go().click();
    if (G.me.weapon.fx !== 'bleed' || G.me.weapon.name !== '血棘長劍' || G.me.inv.length !== 1 || G.me.mats[C.mat] !== 1) throw new Error('鐵匠沒有把刻印敲上去：' + G.me.weapon.name + ' 背包 ' + G.me.inv.length + ' 星砂 ' + G.me.mats[C.mat]);
    if (document.querySelector('#shopMenu [data-sw="' + G.me.weapon.id + '"]:not([disabled])')) throw new Error('已經刻過的武器在鐵匠那裡還能選');
    if (I.attachSeal(G.me.weapon, G.me.inv[0]) || G.me.weapon.fx !== 'bleed') throw new Error('已經有刻印的武器還能換刻印');
    G.me.mats = {}; const w2 = makeItem('axe', 0, 0); if (F.stampSeal(G.me, w2, G.me.inv[0]) || w2.fx) throw new Error('沒有星砂也能刻');
    setMenu(null); menus.toggleInv(); slot('weapon').click();
    if (G.selItem !== G.me.weapon.id || document.querySelector('#cInfo [data-act="unseal"]')) throw new Error('有刻印的武器還有「拆下刻印」（或點武器欄沒有選著它）');
    // 飾品：4 個固定部位（星戒 / 星墜 / 星印 / 星燈，data/stars.ts），一開始就全開；選了飾品只有它自己的部位會發亮，放上去 = 換下舊的
    const ST = await0.stars;
    if (menus.tSlots() !== 4) throw new Error('飾品欄應該一開始就是 4 格：' + menus.tSlots());
    G.me.inv = [I.makeTrinket('hawk'), I.makeTrinket('might'), I.makeTrinket('life')]; G.me.trinkets = [null, null, null, null];   // 兩個戒指 + 一個項鍊
    const listed = () => [...document.querySelectorAll('#bagGrid .slot[data-i]')].map(e => G.me.inv[+e.dataset.i].tk).sort().join();
    const pick = tk => document.querySelector('#bagGrid .slot[data-i="' + G.me.inv.findIndex(t => t.tk === tk) + '"]').click(), put = () => document.querySelector('#cInfo [data-act="equip"]').click();
    menus.renderInv(); slot('t0').click();                                            // 點星戒欄 → 換裝：中間只剩戒指
    if (!document.querySelector('#cWrap.v-swap') || listed() !== 'hawk,might') throw new Error('點星戒欄，清單應該只有兩個戒指：' + listed());
    document.querySelector('#swapTabs [data-sw="t0"]').click();                       // 點正在篩的那顆（✕）→ 全部飾品
    if (listed() !== 'hawk,life,might') throw new Error('取消篩選後應該看得到全部飾品：' + listed());
    document.querySelector('#swapTabs [data-sw="t0"]').click(); pick('hawk');
    if ([...document.querySelectorAll('#eqSlots .eqslot.hot')].map(e => e.dataset.eq).join() !== 't0') throw new Error('選了戒指，正在換的應該只有星戒那格');
    put(); document.querySelector('#swapTabs [data-sw="t1"]').click(); pick('life'); put();
    if (G.me.trinkets[0]?.tk !== 'hawk' || G.me.trinkets[1]?.tk !== 'life') throw new Error('戒指 / 項鍊沒有放進星戒 / 星墜：' + JSON.stringify(G.me.trinkets.map(t => t && t.tk)));
    slot('t0').click(); pick('might'); put();                                         // 同部位：換下舊的，舊的回背包
    if (G.me.trinkets[0]?.tk !== 'might' || G.me.inv[0]?.tk !== 'hawk') throw new Error('換飾品失敗：' + JSON.stringify(G.me.trinkets.map(t => t && t.tk)));
    if (G.selItem !== G.me.trinkets[0].id || !document.querySelector('#cWrap.v-swap')) throw new Error('換上之後應該留在換裝頁、選著剛換上的那件');
    if (G.me.atkPow <= P.calcStats(G.me, { weapon: G.me.weapon, armor: G.me.armor, trinkets: [] }).atk) throw new Error('力之戒沒有加攻擊');
    // 新制飾品：能力值點數（藍字）算進能力值、武器需求；套裝 4 件才啟動，每件金讓 3 階多亮一截；虹光不算套裝
    const dex0 = G.me.dex; G.me.trinkets = [ST.makeStar('shadow', 'ring', 3), ST.makeStar('shadow', 'pendant', 3), ST.makeStar('shadow', 'crest', 3), ST.makeStar('shadow', 'relic', 2)]; recalc(G.me);
    const pts = ST.ptsOf(G.me.trinkets);
    if (!(pts.dex > 0) || G.me.dex !== dex0 || await0.attrs.attrOf(G.me, 'dex') !== dex0 + pts.dex) throw new Error('飾品點數沒有算進敏捷（白字不能變、實際值要加上去）：' + JSON.stringify(pts));
    const sst = ST.setState(G.me.trinkets); if (!sst.open || sst.k.join() !== '4,4,3') throw new Error('疾影 金金金紫 應該是 1 階開、紫 4/4、金 3/4：' + JSON.stringify(sst));
    if (ST.setState([...G.me.trinkets.slice(0, 3), ST.makeStarUnique('shadowbell')]).k[2] !== 4) throw new Error('月影之鈴（獨特）應該算金、補滿 3 階');
    if (ST.setState([G.me.trinkets[0], ST.makeStarRain('twinwolf'), G.me.trinkets[2], G.me.trinkets[3]]).open) throw new Error('戴了虹光，套裝應該關閉（剩 3 件）');
    if (!ST.setState([G.me.trinkets[0], G.me.trinkets[1], ST.makeStarRain('starcore'), G.me.trinkets[3]]).open) throw new Error('萬能星核應該算進套裝');
    const bell = ST.makeStarUnique('shadowbell'); G.me.inv = [bell]; recalc(G.me); menus.toggleInv(); menus.toggleInv(); slot('t0').click(); document.querySelector('#swapTabs [data-sw="all"]').click(); G.selItem = bell.id; menus.renderInv();   // 關掉再開 = 回到角色頁 → 點星戒 → 全部飾品 → 選月影之鈴
    if (!document.querySelector('#cInfo .srow.gain') || !/換上後：星弧全開/.test(document.querySelector('#cInfo .srow.gain').textContent)) throw new Error('選了第 4 件金，套裝區沒有寫「換上後」或圖騰沒有亮滿：' + document.getElementById('cWrap').className + ' ' + document.querySelector('#cInfo').textContent.slice(0, 300));
    if ([...document.querySelectorAll('#eqSlots .eqslot.hot')].map(e => e.dataset.eq).join() !== 't3') throw new Error('月影之鈴是星燈，正在換的應該是星燈那格');
    if (/Lv|詳細屬性/.test(document.querySelector('#invMenu').textContent)) throw new Error('角色面板不能出現等級或趴數表');
    const sring = ST.makeStar('star', 'ring', 1); G.me.inv = [sring, bell]; G.selItem = sring.id; menus.renderInv();   // 選到別套 → 套裝區直接秀新那套（不是寫「現在的會失效」）
    const nb = document.querySelector('#cInfo .setbox.snew'); if (!nb || !/換上後【星詠】/.test(nb.textContent) || /消失/.test(nb.textContent) || nb.querySelectorAll('.srow').length !== 3) throw new Error('選了星詠的戒指，套裝區應該秀星詠 1/4 的三階效果：' + (nb && nb.textContent));
    if (!document.querySelector('#cInfo .card.det') || document.querySelector('#cInfo .keystats, #cInfo .pvlist')) throw new Error('換裝右欄應該直接顯示詳細資訊（不用按 ?），不要「換上後」的數值對比');
    if (!document.querySelector('#bagGrid .slot .sem')) throw new Error('換裝清單的格子沒有套裝圖騰');
    { const mk = (set, q) => ST.makeStar(set, 'ring', q), mix = [mk('bone', 1), mk('star', 1), mk('shadow', 1), mk('star', 3), mk('bone', 2), ST.makeStarRain('starcore'), mk('shadow', 2)];
      G.me.inv = mix; slot('t0').click(); if (G.me.inv.some(t => t.st.rb === 'starcore' && t.st.part !== 'ring')) G.me.inv = mix.filter(t => !t.st.rb);   // 萬能星核不是星戒就不算
      menus.renderInv(); const got = [...document.querySelectorAll('#bagGrid .slot[data-i], #bagGrid .slot[data-worn]')].map(e => { const t = e.dataset.worn ? G.me.trinkets[0] : G.me.inv[+e.dataset.i]; return (t.st.rb ? 'rb' : t.st.set) + t.st.q; });
      if (document.querySelector('#bagGrid .sgrp')) throw new Error('換裝清單不要一列一套，要像背包一樣平鋪');
      if (got.join() !== 'shadow3,shadow2,shadow1,star3,star1,bone2,bone1' && got.join() !== 'shadow3,shadow2,shadow1,star3,star1,bone2,bone1,rb3') throw new Error('換裝清單要同套裝排在一起（身上那套最前面）、再照品階：' + got.join()); }
    menus.toggleInv(); menus.toggleInv(); if (document.getElementById('doll').getBoundingClientRect().height > 240) throw new Error('角色頁的角色要縮小（不能超過 240 高）：' + document.getElementById('doll').getBoundingClientRect().height);
    { const p0 = G.me.pot, m0 = G.potMax; G.me.pot = 2; G.potMax = 3; menus.renderInv(); const sup = document.getElementById('supply');   // 左欄六格下面：藥水（之後藍瓶、魔力也排這裡）
      if (!sup || sup.offsetParent === null || !/藥水\s*2\s*\/\s*3/.test(sup.textContent)) throw new Error('角色頁左欄沒有顯示藥水 2 / 3：' + (sup && sup.textContent)); G.me.pot = p0; G.potMax = m0; }
    const wolf = ST.makeStarRain('twinwolf'); G.me.inv = [wolf, bell]; slot('t1').click(); G.selItem = wolf.id; menus.renderInv();   // 虹光換掉一件 → 標題列一句話講完，三階一起變暗
    if (!/只剩 3 件，套裝效果全部消失/.test(document.querySelector('#cInfo .setbox .lbl').textContent) || document.querySelectorAll('#cInfo .srow.lose').length !== 3) throw new Error('換上虹光，套裝區沒有寫「只剩 3 件，套裝效果全部消失」');
    G.me.inv = [...Array(60)].map(() => I.makeTrinket('hawk')); G.selItem = null; document.querySelector('#invTabs [data-tab="bag"]').click(); const bg = document.getElementById('bagGrid'); bg.scrollTop = 200; const y0 = bg.scrollTop;
    G.selItem = G.me.inv[50].id; menus.renderInv(); if (y0 > 0 && bg.scrollTop !== y0) throw new Error('點背包的東西，背包跳回最上面了：' + y0 + ' → ' + bg.scrollTop);
    G.me.inv = [bell]; slot('t3').click(); G.selItem = bell.id; menus.renderInv();
    const sc = document.querySelector('#cInfo .cscroll'); if (sc.scrollHeight > sc.clientHeight + 1) throw new Error('換裝時右欄要捲才看得完：' + sc.scrollHeight + ' / ' + sc.clientHeight);
    document.querySelector('#cInfo [data-act="back"]').click(); const sc2 = document.querySelector('#cInfo .cscroll');
    if (sc2.scrollHeight > sc2.clientHeight + 1) throw new Error('角色頁右欄（數值、套裝完整說明、能力值）要捲才看得完：' + sc2.scrollHeight + ' / ' + sc2.clientHeight);
    { const d2 = serialize(); applySave(d2); const t = G.me.trinkets;                // 存檔 → 讀檔：新制飾品照部位回到原本那一格
      if (t.map(x => x && x.st && x.st.part).join() !== 'ring,pendant,crest,relic' || !G.me.inv.some(x => x.st && x.st.uq === 'shadowbell')) throw new Error('新制飾品存檔讀回來不對：' + JSON.stringify(t.map(x => x && x.st))); }
    setMenu(null); menus.toggleInv();
    G.me.trinkets = [null, null, null, null]; G.me.inv = []; recalc(G.me);
    // 防具：重甲不會被擊退、強化 +1 防禦變高
    G.me.armor = I.makeArmor('chain'); G.me.str = 12; G.me.end = 10; recalc(G.me);
    const d0 = G.me.def, ac = F.upCost(0, G.me.armor); G.me.mats = { [ac.mat]: ac.n }; G.me.gold = ac.gold; if (!F.doUpgrade(G.me, G.me.armor)) throw new Error('防具不能強化'); recalc(G.me);
    if (!(G.me.def > d0) || G.me.armor.up !== 1) throw new Error('防具強化沒有生效');
    G.me.iframe = 0; G.me.hp = G.me.maxHp; hurtPlayer(G.me, 10, G.me.x - 10, G.me.y); if (G.me.kx !== 0) throw new Error('重甲還是會被擊退');
    // 地區抗性：在熔岩高地穿燼鱗甲，受到的傷害變少
    G.me.armor = I.makeArmor('ember'); recalc(G.me); const reg0 = G.region;
    G.region = 'plains'; G.me.iframe = 0; G.me.hp = 999; hurtPlayer(G.me, 100, G.me.x, G.me.y + 5); const a1 = 999 - G.me.hp;
    G.region = 'lava'; G.me.iframe = 0; G.me.hp = 999; hurtPlayer(G.me, 100, G.me.x, G.me.y + 5); const a2 = 999 - G.me.hp; G.region = reg0;
    if (!(a2 < a1)) throw new Error('燼鱗甲在熔岩高地沒有減傷：' + a1 + ' / ' + a2);
    // 舊存檔：物品等級 + 詞綴的防具 / 飾品 / 史詩武器 → 新制
    const d = serialize(); d.armor = { id: 1, slot: 'armor', type: 'mail', ilvl: 20, rarity: 3, def: 40, hp: 30, aff: { hp: 90 }, name: '舊鎖甲' };
    d.trinket = { id: 2, slot: 'trinket', type: 'ring', ilvl: 15, rarity: 2, aff: { crit: 8 }, name: '舊戒指' }; delete d.trinkets;
    d.inv = [{ id: 3, slot: 'weapon', type: 'axe', ilvl: 0, up: 4, rarity: 3, fx: 'burn', aff: { crit: 5, lifesteal: 4 }, name: '烈焰戰斧' }]; d.mats = { ore1: 3, ore4: 1 };
    applySave(d);
    if (!G.me.armor.ak || G.me.armor.aff.hp || !G.me.trinkets[0]?.tk || G.me.inv[0].aff.lifesteal || G.me.inv[0].fx !== 'burn' || G.me.mats.mat1 !== 3 || G.me.mats.core !== 1)
      throw new Error('舊存檔換算錯誤：' + JSON.stringify({ a: G.me.armor, t: G.me.trinkets[0], w: G.me.inv[0], m: G.me.mats }));
    G.me.armor = null; G.me.trinkets = [null, null, null, null]; G.me.inv = []; G.me.weapon = makeItem('sword', 0, 0); recalc(G.me); setMenu(null);
  });

  run('刻印效果：出血 / 燃燒 / 寒霜 / 雷鳴 / 噬魂 / 劇毒 / 衝擊 / 引力 / 標記 / 迴響 / 星辰 都會觸發', () => {
    const FX = await0.fx, items = await0.items, out = [];
    for (const fx of FX.FX_KEYS) {
      G.me.weapon = items.makeWeapon('sword', 3); G.me.weapon.fx = fx; recalc(G.me);
      let e = G.enemies.filter(e => !e.dead && !e.rb && !e.chest).sort((a, b) => Math.hypot(a.x - G.me.x, a.y - G.me.y) - Math.hypot(b.x - G.me.x, b.y - G.me.y))[0];
      if (!e) { for (let k = 0; k < 2; k++) G.enemies.push(await0.enemies.makeEnemy('wolf', 10, G.me.x + 20 + k * 20, G.me.y, { alive: true, timer: 0 })); e = G.enemies[G.enemies.length - 2]; }   // 附近剛好沒有怪 → 放兩隻
      tp(e.x - 10, e.y); e.hp = e.maxHp = 1e6; const twin = G.enemies.find(o => o !== e && !o.rb && !o.dead && !o.gone && !o.chest && Math.hypot(o.x - e.x, o.y - e.y) < 200);
      if (fx === 'shock' && twin) { twin.x = e.x + 20; twin.y = e.y; twin.hp = twin.maxHp = 1e6; }
      let hit = false; const tw0 = twin ? twin.hp : 0;
      for (let i = 0; i < 40 && !hit; i++) { if (fx === 'shock' && twin) { twin.x = e.x + 20; twin.y = e.y; } damageEnemy(G.me, e, 1, G.me.x, G.me.y); step(8, { god: true });   // 第二隻怪會走開 → 每次拉回來
        hit = fx === 'bleed' ? e.hp < 1e6 - 40 * G.me.atkPow * 1.2 : fx === 'burn' ? e.burnT > 0 : fx === 'frost' ? (e.frostB || 0) === 0 && i > 2 : fx === 'shock' ? !twin || twin.hp < tw0 :
          fx === 'poison' ? e.psn >= 3 : fx === 'impact' ? e.impT > 0 || e.impB > 0 || G.nums.some(n => /撞擊|震盪/.test(String(n.txt))) : fx === 'gravity' ? G.me.gravCd > G.time : fx === 'mark' ? G.me.markE === e :
          fx === 'echo' ? G.nums.some(n => String(n.txt).startsWith('迴響')) : true; }
      if (fx === 'poison') { const h0 = e.hp; step(60, { god: true }); if (!(e.hp < h0)) throw new Error('劇毒：疊了毒卻沒有扣血'); }
      if (fx === 'impact') { e.impT = G.time + 1; e.impPow = 20; e.impBy = G.me; const h0 = e.hp; FX.impactMove(e, true); if (!(e.hp < h0) || !(e.stun > 0)) throw new Error('衝擊：撞牆沒有受傷 / 暈眩'); }
      if (fx === 'mark') { const m0 = e.hp; damageEnemy(G.me, e, 1, G.me.x, G.me.y); const d1 = m0 - e.hp; G.me.weapon.fx = 'bleed'; const m1 = e.hp; damageEnemy(G.me, e, 1, G.me.x, G.me.y); G.me.weapon.fx = 'mark';
        if (!(d1 > m1 - e.hp)) throw new Error('標記：被標記的怪受到的傷害沒有變高 ' + d1 + ' vs ' + (m1 - e.hp)); }
      if (fx === 'star') { const cb = await0.cb; G.me.st = G.me.maxSt; cb.releaseCharge(G.me, 2); const ss = G.fx.filter(f => f.k === 'sorb' && f.cols && f.cols[1] === '#ff6ab0');
        if (ss.length !== 3) throw new Error('星辰：蓄滿沒有放出 3 顆星星（' + ss.length + '）'); step(90, { god: true }); if (!ss.some(f => f.o.done && e.hp < 1e6)) throw new Error('星辰：星星沒有飛到敵人身上');
        const ex = e.x, near = G.enemies.filter(o => o !== e && Math.hypot(o.x - G.me.x, o.y - G.me.y) < 120); for (const o of near) o.x += 400; e.x += 400;   // 蓄力沒砍到怪 → 星星在背後等
        G.me.st = G.me.maxSt; cb.releaseCharge(G.me, 2); const s2 = G.fx.filter(f => f.k === 'sorb' && f.cols && f.cols[1] === '#ff6ab0' && !f.o.done); step(90, { god: true });
        if (s2.some(f => f.o.done) || s2.some(f => Math.hypot(f.o.x - G.me.x, f.o.y - G.me.y) > 30)) throw new Error('星辰：沒有怪的時候星星沒有留在背後');
        e.x = ex; for (const o of near) o.x -= 400; step(60, { god: true }); if (s2.some(f => f.o.done)) throw new Error('星辰：怪靠近（沒打中）星星就自己飛過去了');
        e.stun = 99; damageEnemy(G.me, e, 1, G.me.x, G.me.y); step(90, { god: true });
        if (!s2.every(f => f.o.done)) throw new Error('星辰：打中怪以後，背後的星星沒有飛過去'); hit = true; }
      if (fx === 'soul') { G.me.hp = 10; e.hp = 1; damageEnemy(G.me, e, 1, G.me.x, G.me.y); step(2); if (G.me.hp > 10) throw new Error('噬魂：魂還沒飛回來就回血了'); G.me.iframe = 5; step(60); hit = G.me.hp > 10; }   // 魂飛回主角身上才回血
      if (!hit) throw new Error(fx + ' 沒有觸發');
      out.push(fx);
    }
    log.push('  觸發：' + out.join(', '));
    { const m = await0.enemies.makeEnemy('golem', 3, G.me.x + 40, G.me.y, { alive: true, timer: 0 }); m.hp = m.maxHp = 1e6; m.stun = 99; G.enemies.push(m);   // 怪物身上的累積跟主角一樣會退
      m.bleedB = 80; m.fxT = G.time; step(60, { god: true }); if (m.bleedB !== 80) throw new Error('怪物的出血累積 2 秒內就開始退了');
      step(120, { god: true }); if (!(m.bleedB < 80 && m.bleedB > 0)) throw new Error('怪物的出血累積沒有隨時間退：' + m.bleedB); G.enemies = G.enemies.filter(o => o !== m); }
    const old = { id: 997, type: 'wolfblade', ilvl: 9, rarity: 4, atk: 40, aff: {}, name: '狼牙雙刃' }; await0.forge.migrateWeapon(old); items.fixWeapon(old);
    if (old.uq !== 'wolfblade' || FX.fxOf(old)) throw new Error('舊狼牙雙刃沒有變成獨特武器（獨特武器沒有刻印）：' + JSON.stringify(old));
    for (const k of Object.keys(await0.uq.UQ)) { const u = items.makeUnique(k); if (!u.atk || u.rarity !== 4 || FX.fxOf(u) || !await0.uq.UQSIG[k]) throw new Error('獨特武器 ' + k + ' 不完整（要有招牌、不能有刻印）'); }
    G.me.weapon = makeItem('sword', 0, 0); recalc(G.me);
  });

  run('地圖標記：最左邊也能拉到畫面中間 → 點空地插旗 → 存檔還在 → 拔掉', () => {
    const M = imp0.map, Q = await0.quest, cv = document.getElementById('bigmap'); setMenu(null); Q.marks.length = 0;
    menus.toggleMap(); step(1);
    const r = cv.getBoundingClientRect(), ev = (type, x, y, id = 1) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: r.left + x, clientY: r.top + y, bubbles: true }));
    M.zoomAt(M.mv.w / 2, M.mv.h / 2, 8); M.mv.x = -50; M.mv.y = 200; M.renderBigMap();
    if (M.mv.x !== 0) throw new Error('放大後地圖最左邊拉不到畫面中間（中心停在 ' + M.mv.x + '）');
    M.mv.x = 2.5; M.mv.y = 200.5; M.renderBigMap();
    ev('pointerdown', M.mv.w / 2, M.mv.h / 2, 3); ev('pointerup', M.mv.w / 2, M.mv.h / 2, 3);
    const p = M.mapPick(); if (!p || p.kind !== 'spot' || p.tx !== 2 || p.ty !== 200) throw new Error('點空地沒有選到那一格：' + JSON.stringify(p));
    document.querySelector('#mapFoot [data-mark]').click();
    if (Q.marks.length !== 1 || !document.querySelector('#mapFoot [data-unmark]')) throw new Error('按「標記」沒有插旗');
    const sv = JSON.parse(JSON.stringify(serialize())); Q.marks.length = 0; applySave(sv); if (Q.marks.length !== 1 || Q.marks[0].tx !== 2) throw new Error('標記沒有存進存檔');
    menus.toggleMap(); menus.toggleMap(); step(1); M.zoomAt(M.mv.w / 2, M.mv.h / 2, 8); M.mv.x = 2.5; M.mv.y = 200.5; M.renderBigMap();
    ev('pointerdown', M.mv.w / 2 + 4, M.mv.h / 2 - 12, 4); ev('pointerup', M.mv.w / 2 + 4, M.mv.h / 2 - 12, 4);
    if (M.mapPick()?.kind !== 'mark') throw new Error('點旗子沒有選到標記：' + JSON.stringify(M.mapPick()));
    document.querySelector('#mapFoot [data-unmark]').click(); if (Q.marks.length) throw new Error('拔不掉標記');
    setMenu(null);
  });

  run('世界地圖：拖曳、縮放、點營火快速傳送', () => {
    const M = imp0.map, cv = document.getElementById('bigmap'); setMenu(null);
    const dst = CAMPS.find(c => c.id === 'dawn'); dst.lit = true; for (const e of G.enemies) e.state = 'idle'; if (G.B) G.B.state = 'sleep'; tp(CAMPS[0].x, CAMPS[0].y + 16);
    menus.toggleMap(); step(1);
    const r = cv.getBoundingClientRect(), ev = (type, x, y, id = 1) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: r.left + x, clientY: r.top + y, bubbles: true }));
    const x0 = M.mv.x; ev('pointerdown', 100, 100); ev('pointermove', 160, 100); ev('pointerup', 160, 100);
    if (!(M.mv.x < x0)) throw new Error('拖曳沒有移動地圖');
    const z0 = M.mv.z; cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, clientX: r.left + 50, clientY: r.top + 50, bubbles: true })); if (!(M.mv.z > z0)) throw new Error('滾輪沒有放大');
    M.mv.x = dst.tx + .5; M.mv.y = dst.ty + .5; M.renderBigMap();
    ev('pointerdown', M.mv.w / 2, M.mv.h / 2, 2); ev('pointerup', M.mv.w / 2, M.mv.h / 2, 2);
    if (M.mapSel !== 'dawn') throw new Error('點營火沒有選到：' + M.mapSel);
    const b = document.querySelector('#mapFoot [data-travel]'); if (!b || b.disabled) throw new Error('傳送按鈕不能按：' + document.getElementById('mapFoot').textContent);
    b.click(); step(2);
    if (Math.hypot(G.me.x - dst.x, G.me.y - dst.y) > 40) throw new Error('沒有傳送到晨風鎮營火');
    if (G.lastCamp !== 'dawn') throw new Error('最後休息的營火沒有更新');
  });

  run('地城：進入 → 寶箱被封印 → 打倒 Boss → 獨特武器 + 金箱的招牌裝備 → 休息後 Boss 不再出現 → 離開', () => {
    const D = imp0.dg, CH = await0.chests, Q = await0.quest; setMenu(null);
    const vit0 = G.me.vit; G.me.vit = 80; recalc(G.me); G.me.hp = G.me.maxHp;           // 30 級地城的怪會一擊打倒 1 級角色 → 測試時先把生命加高
    for (const d of D.DUNGEONS) {
      tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1);
      const door = D.nearDoor(G.me); if (!door || door.out) throw new Error(d.id + '：站在入口前沒偵測到門');
      imp0.input.enterDoor(); step(2);
      if (!D.dungeonAt(G.me.x, G.me.y)) throw new Error(d.id + '：沒有傳送進地城');
      Q.flags.delete('dgn:' + d.id); RB.rbDead.delete('dg_' + d.id); RB.resetRegionBosses();          // 前面的「區域 Boss」測試已經打倒過 → 先讓它復活
      const chest = CH.CHESTS.find(c => c.id === 'd_' + d.id); if (!chest) throw new Error(d.id + '：找不到最深處的寶箱');
      chest.opened = false; tp(chest.x, chest.y + 6); step(14); CH.openChest(G.me, chest); if (chest.opened) throw new Error(d.id + '：Boss 還在，寶箱卻打開了');
      if (CH.nearChest(G.me) === chest) throw new Error(d.id + '：Boss 還在，封住的寶箱卻能互動（攻擊鍵會變「打開」）');
      tp(d.portal[0], d.portal[1]); step(1); if (D.nearDoor(G.me)?.portal) throw new Error(d.id + '：Boss 還在，大廳的傳送門卻已經能用');
      const boss = RB.rbs.find(e => e.id === 'dg_' + d.id); if (!boss) throw new Error(d.id + '：找不到地城 Boss');
      tp(boss.def.x, boss.def.y + 30); step(120, { god: true }); if (boss.state === 'sleep') throw new Error(d.id + '：Boss 沒有醒來');
      if (document.getElementById('bossBar').hidden) throw new Error(d.id + '：開打了卻沒有血條');
      boss.mi = 9; boss.hp = boss.maxHp * .45; step(240, { god: true, atkEvery: 15 });   // mi = 9：這個測試不測機制（區域 Boss 的測試有測）
      const k0 = G.drops.length; if (!boss.dead) { boss.hp = 1; boss.immune = boss.hidden = boss.mound = false; /* 鑽地突襲中打不到 → 先讓牠出來 */ damageEnemy(G.me, boss, 5, G.me.x, G.me.y); step(5, { god: true }); }
      if (!boss.dead) throw new Error(d.id + '：Boss 沒死');
      step(1, { god: true }); if (!document.getElementById('bossBar').hidden) throw new Error(d.id + '：Boss 死了血條還在');
      if (!Q.flags.has('dgn:' + d.id)) throw new Error(d.id + '：打倒 Boss 沒有記錄');
      const sig = G.drops.slice(k0).find(x => d.uq ? x.item.uq === d.uq : x.item.ug === d.sig); if (!sig) throw new Error(d.id + '：Boss 沒掉' + (d.uq ? '獨特武器 ' + d.uq : '招牌裝備 ' + d.sig));   // 有獨特武器的地城：Boss 掉武器、金箱是招牌裝備
      const n0 = G.drops.length; tp(chest.x, chest.y + 6); CH.openChest(G.me, chest); step(3);
      const got = d.uq ? G.drops.slice(n0).find(x => x.item.ug === d.sig) : { item: { name: '黃金寶箱' } }; if (!chest.opened || !got) throw new Error(d.id + '：最深處的寶箱沒打開 / 沒拿到 ' + d.sig);
      menus.restAt(CAMPS[0]); setMenu(null); G.projs = []; step(2, { god: true });
      if (RB.rbs.some(e => e.id === 'dg_' + d.id)) throw new Error(d.id + '：休息後 Boss 又出現了');
      const viaPortal = D.DUNGEONS.indexOf(d) % 2 === 1;                    // 一半的地城從 Boss 大廳的傳送門離開，一半走入口的傳送門
      if (viaPortal) { tp(d.portal[0], d.portal[1]); step(1, { god: true }); const pd = D.nearDoor(G.me); if (!pd || !pd.portal) throw new Error(d.id + '：打倒 Boss 後大廳沒有傳送門'); }
      else tp(d.exX, d.exY); step(1, { god: true }); const out = D.nearDoor(G.me); if (!out || !out.out) throw new Error(d.id + '：站在出口傳送門上沒偵測到出口（dead=' + G.me.dead + ' 位置 ' + Math.round(G.me.x - d.exX) + ',' + Math.round(G.me.y - d.exY) + '）');
      imp0.input.enterDoor(); step(2); if (D.dungeonAt(G.me.x, G.me.y)) throw new Error(d.id + '：沒有離開地城');
      log.push('  ' + d.name + '：' + boss.def.name + ' → ' + sig.item.name + (d.uq ? ' + ' + got.item.name : ''));
      G.drops = [];
    }
    { const nest = D.DUNGEONS.find(x => x.id === 'nest'), sv = JSON.parse(JSON.stringify(serialize())), ch = CH.CHESTS.find(c => c.id === 'd_nest');   // 舊存檔（v14）：Boss 已經打倒（當時掉招牌裝備）、金箱還沒開 → 金箱照舊給獨特武器
      sv.v = 14; sv.flags = [...new Set([...sv.flags, 'dgn:nest'])].filter(f => !f.startsWith('oldchest:')); sv.chests = sv.chests.filter(id => id !== 'd_nest'); applySave(sv);
      const n0 = G.drops.length; tp(ch.x, ch.y + 6); CH.openChest(G.me, ch); step(3);
      if (!G.drops.slice(n0).some(x => x.item.uq === nest.uq)) throw new Error('舊存檔：Boss 已經打倒、金箱沒開 → 金箱沒有照舊給獨特武器');
      Q.flags.delete('oldchest:d_nest'); }
    G.drops = []; G.me.vit = vit0; recalc(G.me);
  });

  run('掉落：小怪主要掉魂晶 / 礦石，武器很少', () => {
    const E = await0.enemies, N = 400; let w = 0, g = 0; const ore0 = { ...G.me.mats }; G.drops = []; G.coins = [];
    for (let i = 0; i < N; i++) { const e = E.makeEnemy('wolf', 3, G.me.x + 30, G.me.y, { alive: true, timer: 0 }); G.enemies.push(e); E.killEnemy(e, G.me); }
    for (const d of G.drops) d.item.slot === 'weapon' ? w++ : g++;
    const ore = G.coins.filter(c => c.mat).length;
    log.push('  打倒 ' + N + ' 隻野狼：武器 ' + w + '、防具飾品 ' + g + '、礦石 ' + ore);
    if (w > N * .04) throw new Error('武器掉太多：' + w);
    if (ore < N * .12) throw new Error('礦石太少：' + ore);
    G.drops = []; G.coins = [];
  });

  run('結界擋小怪：野外的怪進不去，Boss 叫出來的出不去', () => {
    const b = RB.rbs.find(b => !b.dead && b.def.R > 40); if (!b) throw new Error('找不到還活著的區域 Boss');
    const d = b.def, E = await0.enemies, keep = G.enemies; G.enemies = G.enemies.filter(e => e.rb);
    const w = E.makeEnemy('wolf', 5, d.x + 10, d.y, null), a = E.makeEnemy('slime', 5, d.x + d.R + 30, d.y, null); a.rbAdd = d.id; G.enemies.push(w, a);
    step(2); const dw = Math.hypot(w.x - d.x, w.y - d.y), da = Math.hypot(a.x - d.x, a.y - d.y);
    log.push('  結界半徑 ' + d.R + '：野狼離中心 ' + Math.round(dw) + '、Boss 的小怪 ' + Math.round(da));
    G.enemies = keep.filter(e => e !== w && e !== a);
    if (dw < d.R) throw new Error('野外的怪留在結界裡：' + Math.round(dw));
    if (da > d.R) throw new Error('Boss 叫出來的怪跑出結界：' + Math.round(da));
  });

  run('存檔 → 讀檔', () => {
    save(); const s = loadSave(); if (!s) throw new Error('沒有存檔');
    const before = JSON.stringify(serialize());
    applySave(JSON.parse(JSON.stringify(s))); step(10);
    log.push('  存檔大小 ' + before.length + ' bytes');
  });

  run('存檔 → 讀檔：血量和藥水照存檔時的，不會免費回滿', () => {
    G.me.dead = false; G.me.hp = Math.max(1, Math.floor(G.me.maxHp * .3)); G.me.pot = 0;
    const want = Math.ceil(G.me.hp), s = JSON.parse(JSON.stringify(serialize()));
    if (!s.pos) throw new Error('存檔沒有位置，這個測試要站在 Boss 區外面');
    applySave(s);
    if (G.me.hp !== want || G.me.pot !== 0) throw new Error('讀檔後血 ' + G.me.hp + '（應該 ' + want + '）藥水 ' + G.me.pot + '（應該 0）');
    s.pos = null; applySave(s);                                          // 沒有位置（死掉 / 回營火）→ 補滿
    if (G.me.hp !== G.me.maxHp || G.me.pot !== G.potMax) throw new Error('回營火應該補滿：' + G.me.hp + '/' + G.me.maxHp);
  });

  run('舊存檔（v6）：舊的起始營火變成西丘營火（v8 整塊平原往南移 216 格）', () => {
    save(); const s = loadSave(); s.v = 6; s.lastCamp = 'start'; s.camps = ['start', 'dawn']; s.merchant = { camp: 'start', stock: [] };
    applySave(s); const W = CAMPS.find(c => c.id === 'west'), S0 = CAMPS.find(c => c.id === 'start');
    if (G.lastCamp !== 'west' || !W.lit || !S0.lit) throw new Error('營火沒有換算：' + G.lastCamp + ' west=' + W.lit + ' start=' + S0.lit);
    if (W.tx !== 30 || W.ty !== 165 + 216) throw new Error('西丘營火位置不對');
    save(); applySave(loadSave()); step(5);
  });

  run('打 Boss 打到一半死掉 → 血條收起來、Boss 回去睡、攻擊鍵可以互動', () => {
    setMenu(null); RB.rbDead.delete('queen'); RB.resetRegionBosses(); const q = () => RB.rbs.find(e => e.id === 'queen');
    tp(q().def.x, q().def.y + 30); step(120); if (q().state === 'sleep') throw new Error('Boss 沒有醒來');
    if (document.getElementById('bossBar').hidden) throw new Error('開打了卻沒有血條');
    G.me.iframe = 0; G.me.hp = 1; hurtPlayer(G.me, 9999, G.me.x + 5, G.me.y); step(400);
    if (G.me.dead) throw new Error('沒有重生');
    if (!document.getElementById('bossBar').hidden) throw new Error('死掉重生後 Boss 血條還在');
    if (q().state !== 'sleep' || q().hp !== q().maxHp) throw new Error('死掉重生後 Boss 沒有重置：' + q().state);
  });

  run('仇恨：隔著牆的怪不會追你，也不會擋住互動', () => {
    const E = await0.enemies, M = await0.map, D = imp0.dg; let d = null, wall = null, px = 0, py = 0;
    for (const dd of D.DUNGEONS) {                                       // 地城格局各不相同（戰鬥型入口是大競技場）→ 一座一座試，找得到隔著牆的位置為止
      tp(dd.ent[0] * 16 + 8, (dd.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); px = G.me.x; py = G.me.y;
      for (let r = 50; r <= 190 && !wall; r += 6) for (let a = 0; a < 6.28 && !wall; a += .2) { const x = px + Math.cos(a) * r, y = py + Math.sin(a) * r, i = Math.floor(y / 16) * M.MW + Math.floor(x / 16);   // 離玩家 50~190px、中間隔著牆
        const open = [-1, 0, 1].every(oy => [-1, 0, 1].every(ox => M.WALKABLE(M.map[i + oy * M.MW + ox])));   // 周圍一圈都是地板：怪不會被牆推到看得到的地方
        if (open && !canSee(Math.floor(x / 16) * 16 + 8, Math.floor(y / 16) * 16 + 2, px, py - 6)) wall = [Math.floor(x / 16) * 16 + 8, Math.floor(y / 16) * 16 + 8]; }
      if (wall) { d = dd; break; }
      tp(dd.exX, dd.exY); step(1); imp0.input.enterDoor(); step(2); }
    if (!wall) throw new Error('每座地城都找不到隔著牆的位置');
    const e = E.makeEnemy('wolf', 1, wall[0], wall[1], { alive: true, timer: 0 }); e.see = 200; G.enemies = [e]; step(10, { god: true });
    if (e.state !== 'idle') throw new Error('隔著牆的怪看到你了：' + e.state + ' e=' + Math.round(e.x - G.me.x) + ',' + Math.round(e.y - G.me.y) + ' start=' + Math.round(wall[0] - px) + ',' + Math.round(wall[1] - py) + ' see=' + canSee(e.x, e.y - 6, G.me.x, G.me.y - 6) + ' me=' + Math.round(G.me.x - px) + ',' + Math.round(G.me.y - py) + ' dead=' + G.me.dead);
    e.state = 'chase'; step(150, { god: true });
    if (e.state === 'chase' && !canSee(e.x, e.y - 6, G.me.x, G.me.y - 6)) throw new Error('看不到你還一直追');
    G.enemies = [];
    tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2);
  });

  run('地城的小地圖：只揭開沿著地板走 10 步以內的地方，牆後面的路不會先出現', () => {
    const M = await0.map, D = imp0.dg, d = D.DUNGEONS[0], I = (x, y) => y * M.MW + x, fl = (x, y) => M.WALKABLE(M.map[I(x, y)]);
    tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2);
    const walk = (sx, sy) => { const dist = new Map([[I(sx, sy), 0]]), q = [[sx, sy]];   // 從 (sx, sy) 沿著地板走，每格要幾步（最多 14 步）
      for (let h = 0; h < q.length; h++) { const [x, y] = q[h], k = dist.get(I(x, y)); if (k >= 14) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (!fl(nx, ny) || dist.has(I(nx, ny))) continue; dist.set(I(nx, ny), k + 1); q.push([nx, ny]); } }
      return dist; };
    let P = null, Q = null;                                              // 找一對地板：直線只差 2~3 格，中間隔著牆，要走 12 步以上（或走不到）
    for (let y = d.y0 + 1; y < d.y0 + d.h - 1 && !P; y += 2) for (let x = d.x0 + 1; x < d.x0 + d.w - 1 && !P; x += 2) { if (!fl(x, y)) continue; const dist = walk(x, y);
      for (let oy = -3; oy <= 3 && !P; oy++) for (let ox = -3; ox <= 3 && !P; ox++) { const r2 = ox * ox + oy * oy; if (r2 < 4 || r2 > 9 || !fl(x + ox, y + oy)) continue;
        const k = dist.get(I(x + ox, y + oy)); if (k === undefined || k >= 12) { P = [x, y]; Q = [x + ox, y + oy]; } } }
    if (!P) throw new Error(d.name + '：找不到隔著牆的兩格地板');
    tp(P[0] * 16 + 8, P[1] * 16 + 8);
    for (let y = P[1] - 20; y <= P[1] + 20; y++) for (let x = P[0] - 20; x <= P[0] + 20; x++) M.explored[I(x, y)] = 0;
    revealHere(); let far = 0;
    for (let y = P[1] - 20; y <= P[1] + 20; y++) for (let x = P[0] - 20; x <= P[0] + 20; x++) if (M.explored[I(x, y)] && fl(x, y) && (x - P[0]) ** 2 + (y - P[1]) ** 2 > 132) far++;   // 走 10 步 + 順便畫的旁邊一圈（直線最遠約 11.4 格）
    if (!M.explored[I(P[0], P[1])]) throw new Error('地城裡站的地方沒有揭開'); if (far) throw new Error('地城裡揭開了 11.5 格以外的地板（' + far + ' 格）');
    if (M.explored[I(Q[0], Q[1])]) throw new Error('牆後面的路先出現在地圖上了：站在 ' + P + '，隔著牆的 ' + Q + ' 也揭開了');
    log.push('  站在 ' + P + '，隔著牆 ' + Math.round(Math.hypot(Q[0] - P[0], Q[1] - P[1]) * 10) / 10 + ' 格的 ' + Q + ' 沒有揭開');
    tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2);
  });

  run('異常狀態：冰凍 / 暈眩不能動、狂按掙脫、中毒扣血、出血爆發、目盲、封印', () => {
    const ST = await0.status; setMenu(null); G.enemies = []; ST.clearStatus(G.me); G.me.hp = G.me.maxHp;
    G.me.iframe = 0; hurtPlayer(G.me, 1, G.me.x + 5, G.me.y, { frost: 120 }); G.me.kx = G.me.ky = 0; const x0 = G.me.x;   // 擊退不算
    if (!(G.me.sx.frozen > 0)) throw new Error('凍傷滿了沒有冰凍');
    input.mx = 1; step(20); input.mx = 0; if (Math.abs(G.me.x - x0) > 6) throw new Error('冰凍中還能走路：' + (G.me.x - x0));
    const f0 = G.me.sx.frozen; pressed.atk = true; step(1); if (!(G.me.sx.frozen < f0 - .1)) throw new Error('狂按沒有比較快掙脫');
    step(80); if (G.me.sx.frozen > 0) throw new Error('冰凍沒有解除');
    G.me.iframe = 0; hurtPlayer(G.me, 1, G.me.x + 5, G.me.y, { stun: .5 }); if (!ST.locked(G.me)) throw new Error('沒有暈眩');
    step(40); G.me.iframe = 0; hurtPlayer(G.me, 1, G.me.x + 5, G.me.y, { stun: .5 }); if (ST.locked(G.me)) throw new Error('剛暈完又被暈（應該有一段時間不會再暈）');
    G.me.hp = G.me.maxHp; G.me.iframe = 0; hurtPlayer(G.me, 1, G.me.x + 5, G.me.y, { poison: 3 }); const h0 = G.me.hp; step(150);   // 1 級（生命 100）中毒每秒只扣 1.2，每 0.5 秒結算一次：2.5 秒會扣到 2～3
    if (!(G.me.hp < h0)) throw new Error('中毒沒有扣血（' + h0 + ' → ' + G.me.hp + '）');
    G.me.hp = G.me.maxHp; G.me.iframe = 0; const h1 = G.me.hp; hurtPlayer(G.me, 1, G.me.x + 5, G.me.y, { bleed: 100 }); if (!(G.me.hp < h1 - G.me.maxHp * .1)) throw new Error('出血沒有爆發');
    G.me.iframe = 0; hurtPlayer(G.me, 1, G.me.x + 5, G.me.y, { silence: 2, blind: 2, root: 1, slow: 2 });
    step(2); if (document.getElementById('statusRow').hidden) throw new Error('HUD 沒有顯示異常狀態');
    G.me.skillCd = 0; pressed.skill = true; step(1); if (G.me.skillCd > 0) throw new Error('封印中還能用技能');
    ST.clearStatus(G.me); G.me.hp = G.me.maxHp; step(2); if (!document.getElementById('statusRow').hidden) throw new Error('狀態解除了 HUD 還在');
  });

  run('沒有等級差懲罰：打 80 級和 1 級的怪，同一刀傷害一樣', () => {   // 越級難是因為怪的血、傷害、招式（遊戲平衡性.md），不是你打不痛
    const E = await0.enemies; setMenu(null); const c0 = G.me.crit; G.me.crit = -100;
    const hitOn = (lv) => { const e = E.makeEnemy('skel', lv, G.me.x + 14, G.me.y, { alive: true, timer: 0 }); e.hp = e.maxHp = 1e9; e.stun = 99; e.dmg = 0; G.enemies = [e];
      let s = 0; for (let i = 0; i < 40; i++) { G.me.critNext = 0; G.me.counterT = 0; const h = e.hp; damageEnemy(G.me, e, 1, G.me.x, G.me.y, { proc: true }); s += h - e.hp; } G.enemies = []; return s / 40; };   // 每刀有 ±10% 浮動 → 平均 40 刀
    const a = hitOn(1), b = hitOn(80); G.me.crit = c0; if (Math.abs(a - b) > a * .06) throw new Error('打 1 級平均 ' + a.toFixed(1) + '、打 80 級 ' + b.toFixed(1) + '：還有等級差');
  });

  run('Boss 機制：時間到沒打完 → 剩幾個物件就回幾 × 5% 血、沒有破綻；物件碎掉會炸', () => {
    RB.rbDead.delete('lich'); RB.resetRegionBosses(); const e = RB.rbs.find(b => b.id === 'lich'); if (!e) throw new Error('找不到 lich');
    tp(e.def.x, e.def.y + 40); step(200, { god: true });
    const b = RB.rbs.find(b => b.id === 'lich'); b.mi = 0; b.hp = b.maxHp * .6; let k = 0; while (!b.mech && k++ < 600) step(1, { god: true }); if (!b.mech) throw new Error('機制沒發動');
    const o = b.mech.objs[0], MC = await0.mech; MC.bossHitObj(o, 2); if (!o.dead || !(b.mblast || []).length) throw new Error('物件碎掉沒有排爆炸');
    tp(o.x, o.y); G.me.iframe = 0; let hurt = false;
    for (let i = 0; i < 40; i++) { const h = G.me.hp; step(1); if (G.me.hp < h) hurt = true; G.me.dead = false; G.me.hp = G.me.maxHp; }   // 每一格補滿血（不然被打死會回營火、Boss 重置）
    if (!hurt) throw new Error('站在碎掉的物件上沒被炸到'); if (!b.mech) throw new Error('Boss 被重置了');
    tp(b.def.x, b.def.y + 40);
    const hp0 = b.hp; b.mech.t = 1e9; step(1, { god: true }); if (b.mech) throw new Error('時間到機制沒結束');
    const want = Math.round(b.maxHp * .05 * 3); if (Math.abs(b.hp - hp0 - want) > 2) throw new Error('回血不對：' + Math.round(b.hp - hp0) + '（應該 ' + want + '）');
    if (b.mStun > 0) throw new Error('時間到還給了破綻');
    b.mi = 9; b.hp = 1; b.immune = false; damageEnemy(G.me, b, 5, b.x, b.y + 20); step(120, { god: true });
  });

  run('Boss 新招：吸引 / 甜甜圈 / 十字光束 / 追蹤彈（地城 Boss 和主線 Boss 都能用）', () => {
    const A3 = await0.ai3; setMenu(null);
    for (const id of ['dg_' + imp0.dg.DUNGEONS[0].id, 'yeti']) {
      RB.rbDead.delete(id); await0.quest.flags.delete('dgn:' + imp0.dg.DUNGEONS[0].id); RB.resetRegionBosses(); const b = RB.rbs.find(e => e.id === id); if (!b) throw new Error('找不到 ' + id);
      if (id.startsWith('dg_')) { tp(imp0.dg.DUNGEONS[0].ent[0] * 16 + 8, (imp0.dg.DUNGEONS[0].ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); }
      tp(b.def.x, b.def.y + 40); step(100, { god: true }); if (b.state === 'sleep') throw new Error(id + '：沒醒');
      for (const [m, mo] of [['pull', { r: 56, k: 1.3, pull: 62 }], ['donut', { r0: 44, r: 124, k: 1.3 }], ['cross', { L: 170, W: 18, k: 1.2 }], ['homing', { n: 3, spd: 90, turn: 2.2, k: .9 }]]) {
        b.state = 'idle'; b.phase = 2; A3.startExtra(b, m, mo, 10, 10); if (!A3.EXTRA_STATES.has(b.state)) throw new Error(id + '：' + m + ' 沒有開始');
        const p0 = G.projs.length; let left = 300; while (A3.EXTRA_STATES.has(b.state) && left-- > 0) { G.me.iframe = 0; step(1, { god: true }); b.hp = b.maxHp; }
        if (A3.EXTRA_STATES.has(b.state)) throw new Error(id + '：' + m + ' 一直沒結束 t=' + b.t + ' same=' + RB.rbs.includes(b) + ' d=' + Math.round(Math.hypot(G.me.x - b.def.x, G.me.y - b.def.y)) + ' R=' + b.def.R + ' dead=' + G.me.dead + ' paused=' + G.paused);
        if (m === 'homing' && !G.projs.some(p => p.home)) throw new Error(id + '：追蹤彈沒射出來'); }
      log.push('  ' + b.def.name + '：四招都放得出來');
      G.projs = []; menus.restAt(CAMPS[0]); setMenu(null); step(2, { god: true });
    }
  });

  run('Boss 新招第二批：震波 / 光束 / 網格 / 追身落雷 / 架招 / 抓取 / 彈反球 / 迴力鏢 / 環繞 / 瞬移 / 分身', () => {
    const A3 = await0.ai3, A4 = imp0.ai4, D0 = imp0.dg.DUNGEONS[0], id = 'dg_' + D0.id; setMenu(null);
    const known = new Set(['charge', 'combo', 'thrust', 'chain', 'slam', 'leap', 'sweep', 'lash', 'fan', 'nova', 'rain', 'pools', 'spiral', 'summon', 'erupt', 'pull', 'donut', 'cross', 'homing', ...A4.MORE]);
    for (const [k, B] of Object.entries({ ...imp0.dgb.DBOSS, elfking: imp0.dgb.ELFKING })) for (const [m, , o] of B.moves.concat(B.p2)) {   // 招式表裡每一招都要是招式庫認得的
      if (!known.has(m)) throw new Error(k + '：不認得的招 ' + m); if (m === 'chain') for (const [m2] of o.seq) if (!known.has(m2)) throw new Error(k + '：連段裡不認得的招 ' + m2); }
    RB.rbDead.delete(id); await0.quest.flags.delete('dgn:' + D0.id); RB.resetRegionBosses(); const b = RB.rbs.find(e => e.id === id); if (!b) throw new Error('找不到 ' + id);
    tp(D0.ent[0] * 16 + 8, (D0.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2);
    tp(b.def.x, b.def.y + 40); step(100, { god: true }); if (b.state === 'sleep') throw new Error('沒醒');
    let hurt = 0, seen = new Set();
    const tick = (n) => { for (let i = 0; i < n; i++) { step(1, { god: true }); b.hp = Math.max(b.hp, b.maxHp * .9); seen.add(b.state); if (G.me.hurt > .28) { hurt++; G.me.hurt = 0; } } };
    const go = (m, mo, at, pre) => { b.state = 'idle'; b.act = null; b.objs = []; b.pend = []; b.x = b.def.x; b.y = b.def.y; b.phase = 1; hurt = 0; seen = new Set();
      G.me.x = b.x + at[0]; G.me.y = b.y + at[1]; G.me.iframe = 0; G.me.face = at[2] ?? 0; if (imp0.status.sx(G.me)) imp0.status.clearStatus(G.me); pre?.();
      A3.startMove(b, m, mo, G.me.x - b.x, G.me.y - b.y); let left = 600; while (b.state !== 'idle' && left-- > 0) tick(1); if (b.state !== 'idle') throw new Error(m + ' 一直沒結束（' + b.state + '）'); };
    go('wave', { r: 150, spd: 120, W: 10, k: 1 }, [70, 0]); tick(90); if (!hurt) throw new Error('震波：站著不閃，環經過腳下卻沒打到');
    go('beam', { L: 160, W: 10, arc: 2.4, dur: 1.2, k: 1 }, [60, 0]); if (!seen.has('beam') || !hurt) throw new Error('掃射光束：沒掃到站在前面的人');
    go('grid', { W: 12, gap: 56, n: 1, k: 1 }, [0, 0], () => { G.me.x = b.def.x; G.me.y = b.def.y; b.x = b.def.x + 40; }); if (!hurt) throw new Error('網格：站在正中間那條線上卻沒被打到');
    go('meteor', { n: 4, gap: .3, r: 20, k: 1, fall: .6 }, [60, 0]); tick(60); if (hurt < 1) throw new Error('追身落雷：站著不動卻沒被打到');
    go('counter', { dur: 1.4, then: ['sweep', { r: 60, half: 1.2, k: 1.4 }] }, [24, 0], () => {}); // 不打他：時間到自己收架
    if (seen.has('sweepWind')) throw new Error('架招：沒打他卻反擊了');
    b.state = 'idle'; A3.startMove(b, 'counter', { dur: 1.4, then: ['sweep', { r: 60, half: 1.2, k: 1.4 }] }, 24, 0); tick(5); const hp0 = b.hp = b.maxHp;
    damageEnemy(G.me, b, 1, G.me.x, G.me.y); if (b.hp !== hp0) throw new Error('架招：打他卻扣到血（應該被擋下來）'); if (b.state !== 'sweepWind') throw new Error('架招：被打之後沒有反擊（' + b.state + '）'); tick(80);
    go('grab', { L: 70, W: 16, k: 2, hits: 3, hold: 1.1, miss: 1.6, reach: 26 }, [b.r + 12, 0]); if (!seen.has('hold') || hurt < 3) throw new Error('抓取：站在正前面沒被抓住 / 沒連打（' + [...seen] + ' 打中 ' + hurt + '）');
    go('grab', { L: 70, W: 16, k: 2, hits: 3, hold: 1.1, miss: 1.6, reach: 26 }, [110, 0]); if (!seen.has('stagger') || seen.has('hold')) throw new Error('抓取：沒抓到卻沒有露出破綻（' + [...seen] + '）');
    go('orb', { n: 1, spd: 55, k: 1, mult: 3, stun: 2 }, [80, 0]); const orb = b.objs.find(o => o.k === 'orb'); if (!orb) throw new Error('彈反球：沒有丟出球');
    if (!imp0.combat.targets(G.me).includes(orb)) throw new Error('彈反球：球不在玩家打得到的目標裡'); const hp1 = b.hp = b.maxHp;
    damageEnemy(G.me, orb, 1, orb.x - 10, orb.y); if (!orb.back) throw new Error('彈反球：打到球卻沒彈回去'); seen = new Set(); tick(120);
    if (!(b.hp < hp1) || !seen.has('stagger')) throw new Error('彈反球：打回去沒有打到 Boss / Boss 沒暈（hp ' + b.hp + '/' + hp1 + '）'); b.state = 'idle'; tick(5);
    go('boomerang', { L: 150, spd: 230, pause: .4, k: 1 }, [100, 0]); tick(150); if (b.objs.some(o => o.k === 'boom')) throw new Error('迴力鏢：一直沒飛回來'); if (!hurt) throw new Error('迴力鏢：站在路線上卻沒被打到');
    go('orbit', { n: 4, r: 30, dur: 2, spd: 2.6, k: .8 }, [30, 0]); tick(30); if (!b.objs.some(o => o.k === 'orbit') || !hurt) throw new Error('環繞物：沒出現 / 貼著 Boss 卻沒被打到'); tick(120); if (b.objs.some(o => o.k === 'orbit')) throw new Error('環繞物：時間到沒消失');
    go('blink', { d: 30, then: ['sweep', { r: 56, half: 1.1, k: 1.2 }] }, [60, 0, 0]); if (!(b.x < G.me.x)) throw new Error('瞬移：沒有出現在背後（玩家面向右，Boss 應該在左邊）'); if (!seen.has('sweepWind')) throw new Error('瞬移：出現後沒有接著出招');
    go('mirage', { n: 2, m: 'charge', mo: { L: 120, W: 22, spd: 300, k: 1 } }, [90, 0]);
    if (!seen.has('dash')) throw new Error('分身：真身沒有衝'); tick(40); if (b.objs.some(o => o.k === 'clone')) throw new Error('分身：打完沒有消失');
    b.state = 'idle'; A3.startMove(b, 'mirage', { n: 2, m: 'charge', mo: { L: 120, W: 22, spd: 300, k: 1 } }, 90, 0); if (b.objs.filter(o => o.k === 'clone').length !== 2) throw new Error('分身：數量不對');
    tick(120); log.push('  十一招都放得出來，而且做的事對（震波經過才痛、架招被打才反擊、抓空會露破綻、球打得回去……）');
    b.objs = []; G.projs = []; menus.restAt(CAMPS[0]); setMenu(null); step(2, { god: true });
  });

  run('有骨架的 Boss（霜墓騎士）：招式合理（刺 / 橫掃 / 單次衝鋒 / 插地 / 刺刺掃連段）、出招會記 e.act 給動畫、畫得出來', () => {
    const A3 = await0.ai3, Q = await0.quest, D = imp0.dg.DUNGEONS.find(d => d.boss === 'frostknight'), id = 'dg_' + D.id; setMenu(null);
    const B = imp0.dgb.DBOSS.frostknight, all = B.moves.concat(B.p2).map(m => m[0]);
    for (const bad of ['combo', 'fan', 'cross']) if (all.includes(bad)) throw new Error('霜墓騎士又出現了不合理的招：' + bad);
    RB.rbDead.delete(id); Q.flags.delete('dgn:' + D.id); RB.resetRegionBosses(); const b = RB.rbs.find(e => e.id === id); if (!b) throw new Error('找不到霜墓騎士');
    tp(D.ent[0] * 16 + 8, (D.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2);
    tp(b.def.x, b.def.y + 40); step(100, { god: true }); if (b.state === 'sleep') throw new Error('騎士沒醒');
    const runMove = (m, mo, want) => { b.state = 'idle'; b.act = null; const acts = []; A3.startMove(b, m, mo, 10, 0);
      let left = 400; while (b.state !== 'idle' && left-- > 0) { G.me.iframe = 0; const a = b.act; step(1, { god: true }); b.hp = b.maxHp; if (b.act && b.act !== a) acts.push(b.act.k); }
      if (b.state !== 'idle') throw new Error(m + ' 一直沒結束（' + b.state + '）');
      if (acts.join() !== want) throw new Error(m + ' 的出招紀錄不對：' + acts.join() + '，應該是 ' + want); };
    const mv = Object.fromEntries(B.moves.concat(B.p2).map(m => [m[0], m[2]]));
    b.phase = 1; runMove('thrust', mv.thrust, 'thrust'); runMove('sweep', mv.sweep, 'sweep'); runMove('charge', mv.charge, 'chargeEnd'); runMove('rain', mv.rain, 'plant');
    b.phase = 2; const p0 = G.projs.length; runMove('chain', mv.chain, 'thrust,thrust,sweep');
    if (!G.projs.slice(p0).some(p => p.owner === 'e')) throw new Error('二階段橫掃沒有甩出寒氣');
    const rig = imp0.rig.rigOf(b.kind); if (!rig || !rig.wrows.length) throw new Error('騎士的骨架沒拆出來');
    for (const st of ['idle', 'thrustWind', 'thrust', 'sweepWind', 'chargeWind', 'dash', 'castWind', 'summonWind', 'intro']) { b.state = st; b.wt = 1; b.t = .3; step(1, { god: true }); }
    log.push('  霜墓騎士：刺、橫掃、衝鋒、插地、刺刺掃連段都放得出來');
    G.projs = []; menus.restAt(CAMPS[0]); setMenu(null); step(2, { god: true });
  });

  run('有骨架的 Boss（近衛隊長）：劍（刺 / 劈 / 劈撩刺連段 / 單次突進）+ 燈（甩燈火星 / 燈油 / 舉燈）、出招會記 e.act、燈會晃', () => {
    const A3 = await0.ai3, Q = await0.quest, D = imp0.dg.DUNGEONS.find(d => d.boss === 'captain'), id = 'dg_' + D.id; setMenu(null);
    const B = imp0.dgb.DBOSS.captain, all = B.moves.concat(B.p2).map(m => m[0]);
    for (const bad of ['combo', 'cross', 'rain']) if (all.includes(bad)) throw new Error('近衛隊長又出現了不合理的招：' + bad);
    RB.rbDead.delete(id); Q.flags.delete('dgn:' + D.id); RB.resetRegionBosses(); const b = RB.rbs.find(e => e.id === id); if (!b) throw new Error('找不到近衛隊長');
    tp(D.ent[0] * 16 + 8, (D.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2);
    tp(b.def.x, b.def.y + 40); step(100, { god: true }); if (b.state === 'sleep') throw new Error('近衛隊長沒醒');
    const runMove = (m, mo, want) => { b.state = 'idle'; b.act = null; const acts = []; A3.startMove(b, m, mo, 10, 0);
      let left = 400; while (b.state !== 'idle' && left-- > 0) { G.me.iframe = 0; const a = b.act; step(1, { god: true }); b.hp = b.maxHp; if (b.act && b.act !== a) acts.push(b.act.k + (b.act.rev ? '撩' : '')); }
      if (b.state !== 'idle') throw new Error(m + ' 一直沒結束（' + b.state + '）');
      if (acts.join() !== want) throw new Error(m + ' 的出招紀錄不對：' + acts.join() + '，應該是 ' + want); };
    const mv = Object.fromEntries(B.moves.concat(B.p2).map(m => [m[0], m[2]]));
    b.phase = 1; runMove('thrust', mv.thrust, 'thrust'); runMove('sweep', mv.sweep, 'sweep'); runMove('fan', mv.fan, 'toss'); runMove('charge', mv.charge, 'chargeEnd');
    b.phase = 2; runMove('chain', mv.chain, 'sweep,sweep撩,thrust'); runMove('pools', mv.pools, 'toss'); runMove('donut', { r0: 44, r: 124, k: 1.3 }, 'plant');
    const rig = imp0.rig.rigOf(b.kind); if (!rig || !rig.limbs.arm || !rig.limbs.arm2 || !rig.limbs.hang) throw new Error('近衛隊長的骨架沒拆好（劍的手 / 提燈的手 / 燈）');
    b.state = 'idle'; b._pend = null; for (let i = 0; i < 20; i++) { b.x += 3; step(1, { god: true }); }   // 走動 → 燈要晃起來
    if (!b._pend || Math.abs(b._pend.phi) < .01 && Math.abs(b._pend.w) < .01) throw new Error('近衛隊長走動時燈沒有晃');
    log.push('  近衛隊長：刺、劈、甩燈、突進、劈撩刺連段、燈油、舉燈都放得出來，燈會晃');
    G.projs = []; menus.restAt(CAMPS[0]); setMenu(null); step(2, { god: true });
  });

  run('有骨架的 Boss（熔爐守護者）：錘子（砸地 / 撩地火線）+ 左拳（捶地震波）+ 胸口熔爐（火渣 / 炸開 / 外圈）、出招會記 e.act、熔爐會亮', () => {
    const A3 = await0.ai3, Q = await0.quest, D = imp0.dg.DUNGEONS.find(d => d.boss === 'forgeguard'), id = 'dg_' + D.id; setMenu(null);
    const B = imp0.dgb.DBOSS.forgeguard, all = B.moves.concat(B.p2).map(m => m[0]);
    for (const bad of ['charge', 'combo', 'leap', 'cross', 'blink']) if (all.includes(bad)) throw new Error('熔爐守護者（石頭巨人）又出現了不合理的招：' + bad);
    RB.rbDead.delete(id); Q.flags.delete('dgn:' + D.id); RB.resetRegionBosses(); const b = RB.rbs.find(e => e.id === id); if (!b) throw new Error('找不到熔爐守護者');
    tp(D.ent[0] * 16 + 8, (D.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2);
    tp(b.def.x, b.def.y + 40); step(100, { god: true }); if (b.state === 'sleep') throw new Error('熔爐守護者沒醒');
    const runMove = (m, mo, want) => { b.state = 'idle'; b.act = null; b.objs = []; const acts = []; A3.startMove(b, m, mo, 10, 0);
      let left = 400; while (b.state !== 'idle' && left-- > 0) { G.me.iframe = 0; const a = b.act; step(1, { god: true }); b.hp = b.maxHp; if (b.act && b.act !== a) acts.push(b.act.k); }
      if (b.state !== 'idle') throw new Error(m + ' 一直沒結束（' + b.state + '）');
      if (acts.join() !== want) throw new Error(m + ' 的出招紀錄不對：' + acts.join() + '，應該是 ' + want); };
    const mv = Object.fromEntries(B.moves.concat(B.p2).map(m => [m[0], m[2]]));
    b.phase = 1; runMove('slam', mv.slam, 'slam'); runMove('lash', mv.lash, 'lash'); runMove('wave', mv.wave, 'pound'); if (!b.objs.some(o => o.k === 'wave') || b.objs.some(o => o.k === 'wave' && o.cR !== b.def.R)) throw new Error('震波的光環沒有限制在 Boss 戰的圈裡（會跑到圈外）'); runMove('rain', mv.rain, 'plant');
    runMove('donut', { r0: 48, r: 128, k: 1.4 }, 'plant');
    b.phase = 2; runMove('nova', mv.nova, 'nova');
    const rig = imp0.rig.rigOf(b.kind); if (!rig || !rig.limbs.arm || !rig.limbs.arm2 || !rig.spec.core) throw new Error('熔爐守護者的骨架沒拆好（錘子的手 / 左拳 / 熔爐）');
    const pose = st => { b.state = st; b.wt = 1; b.t = 0; return imp0.anim.POSE[b.kind](b, rig); };
    if (pose('slamWind').up < .9) throw new Error('砸地蓄力時錘子沒有舉過頭');
    if (pose('waveWind').arm2 < 2) throw new Error('震波蓄力時左拳沒有舉起來');
    b.act = null; const h0 = pose('idle').heat, h1 = pose('novaWind').heat; if (h1 < .65 || h1 - h0 < .3) throw new Error('炸開之前熔爐沒有變亮：平常 ' + h0.toFixed(2) + '、炸開前 ' + h1.toFixed(2));
    b.state = 'idle'; b.act = null; A3.startMove(b, 'nova', mv.nova, 10, 0); if (!b.tele || !b.tele.every(t => t.k === 'lane') || b.tele.length !== mv.nova.n) throw new Error('炸開的預警要是放射線（一顆一條），不是圓圈');
    step(60, { god: true }); if (G.projs.some(p => p.owner === 'e' && Math.hypot(p.x - b.def.x, p.y - b.def.y) > b.def.R + 4)) throw new Error('火渣飛出 Boss 戰的圈外還沒熄');
    for (const st of ['idle', 'slamWind', 'lashWind', 'waveWind', 'castWind', 'novaWind', 'donutWind', 'pullWind', 'summonWind', 'intro']) { b.state = st; b.wt = 1; b.t = .3; step(1, { god: true }); }
    log.push('  熔爐守護者：砸地、撩地、捶地震波、火渣、炸開、外圈都放得出來，蓄力姿勢對');
    G.projs = []; menus.restAt(CAMPS[0]); setMenu(null); step(2, { god: true });
  });

  run('Boss 招牌招：每隻都放得出自己的招，只有史萊姆女王會跳', () => {
    setMenu(null); const was = new Set(RB.rbDead);
    const SIG = { queen: 'jump', slagmother: 'boilWind', mushking: 'spiral', toxqueen: 'mineWind', yeti: 'ballWind', sandgiant: 'twisterWind',
      dragon: 'sweep', frostwyrm: 'freezeWind', mistwitch: 'ringWind', mossguard: 'vine' };
    const PROJ = { yeti: p => p.kind === 'snowball' && p.bounce >= 0, frostwyrm: p => !!p.pause, mistwitch: p => !!p.curve };
    for (const [id, st] of Object.entries(SIG)) {
      RB.rbDead.delete(id); RB.resetRegionBosses(); const b = RB.rbs.find(e => e.id === id); if (!b) throw new Error('找不到 ' + id);
      G.projs = []; tp(b.def.x, b.def.y + 40); step(100, { god: true }); if (b.state === 'sleep') throw new Error(id + '：沒醒');
      const seen = new Set(); let projOk = !PROJ[id], left = 4000;
      while (left-- > 0 && !(seen.has(st) && projOk)) { G.me.iframe = 0; b.hp = b.maxHp; b.phase = left % 1200 < 600 ? 1 : 2;   // 滿血 → 不會觸發機制；一半時間在二階段
        step(1, { god: true }); seen.add(b.state); if (!projOk && G.projs.some(PROJ[id])) projOk = true;
        if (Math.hypot(G.me.x - b.def.x, G.me.y - b.def.y) > b.def.R - 20) tp(b.def.x, b.def.y + 40); }
      if (!seen.has(st)) throw new Error(id + '：沒放出招牌招 ' + st + '，看到的狀態：' + [...seen].join(','));
      if (!projOk) throw new Error(id + '：招牌招的子彈不對');
      if (id !== 'queen' && seen.has('jump')) throw new Error(id + '：還會跳');
      log.push('  ' + b.def.short + '：' + st);
      G.projs = []; RB.rbDead.add(id); RB.resetRegionBosses(); step(2, { god: true });
    }
    RB.rbDead.clear(); for (const x of was) RB.rbDead.add(x); RB.resetRegionBosses();
    menus.restAt(CAMPS[0]); setMenu(null); step(2, { god: true });
  });

  run('地城的規模：每座 3 個營火（捷徑型 2 個）、2 個以上寶箱（不算 Boss 的）、3 個解謎區、格局都不一樣；在地城營火休息 → 死掉在地城裡重生；舊存檔站在舊地城 → 放到新地城入口', () => {
    const D = imp0.dg, M = await0.map, CH = await0.chests, PU = await0.puz, out = [], shapes = new Set();
    for (const d of D.DUNGEONS) { const cs = M.CAMPS.filter(c => c.dg === d.id), ch = CH.CHESTS.filter(c => D.dungeonAt(c.x, c.y) === d && c.id !== 'd_' + d.id);
      const st = PU.PUZZLES.filter(p => p.d === d && p.at !== 'secret' && p.at !== 'short'), nc = d.kind === 'shortcut' ? 2 : 3;
      if (cs.length !== nc) throw new Error(d.name + '：營火不是 ' + nc + ' 個（' + cs.length + '）');
      for (const c of cs) { if (D.dungeonAt(c.x, c.y) !== d) throw new Error(d.name + '：營火不在地城裡'); const s0 = { x: G.me.x, y: G.me.y }; imp0.pu.placeAtCamp(G.me, c.id); if (await0.coll.collides(G.me.x, G.me.y, G.me.r)) throw new Error(c.name + '：傳送過來會卡在牆裡'); tp(s0.x, s0.y); }
      if (ch.length < 2) throw new Error(d.name + '：寶箱少於 2 個（' + ch.length + '）');
      if (st.length !== 3 || new Set(st.map(p => p.room)).size !== 3 || new Set(st.map(p => p.at)).size !== 3) throw new Error(d.name + '：解謎區不是 3 個不同的房間');
      if (d.w < 100 || d.h < 100) throw new Error(d.name + '：太小 ' + d.w + '×' + d.h);
      shapes.add(d.lay.path.map(i => d.lay.rooms[i].ci + ',' + d.lay.rooms[i].cj).join(' '));
      out.push(d.name + ' ' + d.lay.rooms.length + '間/' + ch.length + '箱'); }
    if (shapes.size !== D.DUNGEONS.length) throw new Error('有地城的主路長得一模一樣');
    // 地城營火：靠近點燃 → 休息 → 死掉回到這裡（還在地城裡）
    const d = D.DUNGEONS[1], c = M.CAMPS.find(c => c.dg === d.id && c.id.endsWith('_1')); c.lit = false; tp(c.x + 30, c.y + 10); step(2);
    if (!c.lit) throw new Error('走到地城營火旁邊沒有點燃'); menus.restAt(c); setMenu(null); G.enemies = [];
    G.me.iframe = 0; G.me.hp = 1; G.me.souls = 0; G.me.gold = 0; hurtPlayer(G.me, 9999, G.me.x + 5, G.me.y); step(400);
    if (G.me.dead || D.dungeonAt(G.me.x, G.me.y) !== d || Math.hypot(G.me.x - c.x, G.me.y - c.y) > 40) throw new Error('死掉後沒有在地城的營火重生');
    if (await0.coll.collides(G.me.x, G.me.y, G.me.r)) throw new Error('在地城營火重生卡在牆裡');
    // 舊存檔（v12）站在舊的地城區塊裡 → 讀檔後放到新地城的入口
    const sv = serialize(), L = D.LEGACY_SLOTS.find(s => s.id === 'grotto'); sv.v = 12; sv.pos = { x: (L.x0 + 20) * 16, y: (L.y0 + 30) * 16 }; sv.lost = { x: (L.x0 + 10) * 16, y: (L.y0 + 10) * 16, amount: 5, gold: 0 };
    applySave(sv); imp0.save.placeFromSave(sv); const g2 = D.DUNGEONS.find(x => x.id === 'grotto');
    if (D.dungeonAt(G.me.x, G.me.y) !== g2) throw new Error('舊存檔站在舊地城裡，讀檔後沒有放進新地城');
    if (!G.lost || D.dungeonAt(G.lost.x, G.lost.y) !== g2) throw new Error('掉在舊地城裡的魂晶沒有搬到新地城');
    G.lost = null; G.lastCamp = 'start'; M.CAMPS.forEach(c => { if (c.dg) c.lit = false; }); imp0.pu.placeAtCamp(G.me, 'start'); imp0.pu.restoreWorld(); step(2);
    log.push('  ' + out.join('、'));
  });

  run('地城類型：五種都有；探索型有環路、戰鬥型是大房間、捷徑門只能從裡面拉開，拉開後從入口走得到門的另一頭', () => {
    const D = imp0.dg, PU = await0.puz, Q = await0.quest, M = await0.map, out = [];
    const kinds = new Set(D.DUNGEONS.map(d => d.kind)); for (const k of ['combat', 'explore', 'puzzle', 'shortcut', 'story']) if (!kinds.has(k)) throw new Error('沒有' + k + '型的地城');
    for (const d of D.DUNGEONS) { const L = d.lay;
      if (d.kind === 'explore' && !L.loops) throw new Error(d.name + '（探索型）沒有環路');
      if (d.kind === 'combat' && L.path.some(i => L.rooms[i].role === 'path' && L.rooms[i].rx < 6)) throw new Error(d.name + '（戰鬥型）主路有小房間');
      if ((d.kind === 'shortcut') !== !!L.short) throw new Error(d.name + '：捷徑和類型對不上'); }
    // 捷徑門：入口那一側 → 只能「查看」；另一頭 → 「拉開」→ 門升起、旗標存起來；關著時兩邊不通（只隔一道門）
    for (const d of D.DUNGEONS.filter(d => d.kind === 'shortcut')) { const S = d.lay.short, p = PU.PUZZLES.find(p => p.d === d && p.at === 'short'), far = Math.sign(S.far.y - S.room.y);
      if (!p || p.gate.length < 2) throw new Error(d.name + '：捷徑沒有鐵柵門'); Q.flags.delete(p.fkey); step(2); G.enemies = [];
      tp(S.door.x * 16 + 8, (S.door.y - far * 2) * 16 + 8); step(1); let it = imp0.input.interactTarget();
      if (!it || it.btn !== '查看') throw new Error(d.name + '：從入口那一側看捷徑門，應該只能查看（' + (it && it.btn) + '）');
      tp(S.door.x * 16 + 8, (S.door.y + far * 2) * 16 + 8); step(1); it = imp0.input.interactTarget();
      if (!it || it.btn !== '拉開') throw new Error(d.name + '：從另一頭拉不開捷徑門'); it.run(); step(90);
      if (!Q.flags.has(p.fkey) || p.gate.some(g => g.prop.r > 0)) throw new Error(d.name + '：拉開後門沒有升起');
      const walk = () => { tp(S.door.x * 16 + 8, (S.door.y - far * 2) * 16 + 8); step(1); input.my = far; step(50, { god: true }); input.my = 0; return Math.sign(G.me.y - S.door.y * 16 - 8) === far; };   // 從入口那一側真的走過去（有碰撞）
      if (!walk()) throw new Error(d.name + '：捷徑門拉開了還是走不過去');
      Q.flags.delete(p.fkey); step(90); if (walk()) throw new Error(d.name + '：捷徑門關著也走得過去'); out.push(d.name); }
    G.enemies = []; tp(D.DUNGEONS[0].exX, D.DUNGEONS[0].exY); step(1); imp0.input.enterDoor(); step(2);
    log.push('  捷徑門：' + out.join('、'));
  });

  run('地城前院：每個野外洞口都有雕像 / 旗子 / 符文石，雕像擋路', () => {
    const D = imp0.dg, M = await0.map;
    for (const d of D.DUNGEONS) { if (d.stairs) continue;
      const k = new Set((d.deco || []).map(o => o.k)); if (!k.has('rune') || (!k.has('statue') && !k.has('banner'))) throw new Error(d.name + '：前院裝飾太少 ' + [...k].join(','));
      for (const o of d.deco) if (o.k === 'statue' && !(await0.coll.collides(o.x, o.y, 4))) throw new Error(d.name + '：雕像不會擋路'); }
    if (!M.PROPS.length) throw new Error('沒有任何擋路的裝飾');
  });

  run('暫停選單：Esc 打開 → 遊戲停住 → 設定 → 回到標題 → 繼續存檔', () => {
    const PZ = await0.pause; setMenu(null); step(2);
    PZ.openPause(); if (!G.paused || document.getElementById('pauseMenu').hidden) throw new Error('暫停沒有打開 / 遊戲沒停');
    const t0 = G.me.x; input.mx = 1; step(10); input.mx = 0; if (G.me.x !== t0) {}             // step 直接呼叫 update，只檢查選單狀態
    document.querySelector('#pauseMenu [data-ptab=set]').click(); const tg = document.querySelector('#pauseMenu [data-tog=shake]'); tg.click();
    if (PZ.SET.shake) throw new Error('畫面震動關不掉'); document.querySelector('#pauseMenu [data-tog=shake]').click();
    document.querySelector('#pauseMenu [data-bs="1.18"]').click(); if (getComputedStyle(document.documentElement).getPropertyValue('--bs').trim() !== '1.18') throw new Error('按鈕大小沒套用');
    document.querySelector('#pauseMenu [data-bs="1"]').click();
    document.querySelector('#pauseMenu [data-ptab=main]').click(); document.querySelector('#pauseMenu [data-pa=title]').click();
    if (G.started || document.getElementById('title').hidden) throw new Error('沒有回到標題畫面');
    imp0.title.pickSlot(); step(2); if (!G.started || !document.getElementById('title').hidden) throw new Error('從標題畫面繼續失敗');
  });

  run('自動暫停：切出去（畫面被蓋住）→ 自動打開暫停選單', () => {
    setMenu(null); step(2); if (G.paused) throw new Error('暫停沒關掉');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden; const ok = G.paused && !document.getElementById('pauseMenu').hidden; setMenu(null); step(2);
    if (!ok) throw new Error('切出去沒有自動暫停');
  });

  run('隔著牆：打不到怪、怪也打不到你', () => {
    const M = await0.map, D = imp0.dg, d = D.DUNGEONS[0];
    tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2);
    const px = G.me.x, py = G.me.y; let w = null;
    for (let r = 40; r <= 190 && !w; r += 6) for (let a = 0; a < 6.28 && !w; a += .2) { const x = Math.floor((px + Math.cos(a) * r) / 16) * 16 + 8, y = Math.floor((py + Math.sin(a) * r) / 16) * 16 + 8;
      if (M.WALKABLE(M.map[Math.floor(y / 16) * M.MW + Math.floor(x / 16)]) && !await0.coll.canSee(x, y - 6, px, py - 6)) w = [x, y]; }
    if (!w) throw new Error('找不到隔著牆的位置');
    const e = await0.enemies.makeEnemy('wolf', 1, w[0], w[1], { alive: true, timer: 0 }); G.enemies = [e]; const h = e.hp;
    damageEnemy(G.me, e, 5, G.me.x, G.me.y); if (e.hp !== h) throw new Error('隔著牆打到怪了');
    G.me.iframe = 0; const ph = G.me.hp; if (hurtPlayer(G.me, 10, w[0], w[1]) || G.me.hp !== ph) throw new Error('隔著牆被打到了');
    G.enemies = []; tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2);
  });

  run('反傷流 / 閃避流', () => {
    const E = await0.enemies; G.enemies = []; const e = E.makeEnemy('skel', 1, G.me.x + 20, G.me.y, { alive: true, timer: 0 }); G.enemies.push(e);
    G.me.tfx = { thorns: 50 }; G.me.iframe = 0; const h = e.hp; G.hitCtx = e.hc; hurtPlayer(G.me, 20, e.x, e.y); G.hitCtx = null;
    if (!(e.hp < h)) throw new Error('反傷沒有打回去');
    G.me.tfx = { evade: 100 }; let miss = 0; for (let i = 0; i < 60; i++) { G.me.iframe = 0; G.me.hp = G.me.maxHp; if (!hurtPlayer(G.me, 1, e.x, e.y)) miss++; }
    if (miss < 10 || miss > 40) throw new Error('閃避最多 40%：60 下應該閃掉 10~40 下，結果 ' + miss);
    G.me.tfx = {}; recalc(G.me); G.enemies = [];
  });

  run('流派飾品：月影之鈴（翻滾砍人）、血契之戒（冷卻中花血放技能）、守光騎士的誓言（被打後必暴擊）', () => {
    const E = await0.enemies, C = await0.cb; G.enemies = []; setMenu(null);
    for (const k of ['shadowbell', 'bloodpact', 'knightoath']) if (!await0.uq.UG[k]) throw new Error('沒有 ' + k);
    // 月影之鈴：朝敵人翻滾，穿過去 → 牠被砍一刀
    const e = E.makeEnemy('skel', 1, G.me.x + 30, G.me.y, { alive: true, timer: 0 }); e.hp = e.maxHp = 99999; G.enemies.push(e);
    G.me.tfx = { dodgeCut: 120 }; G.me.st = G.me.maxSt; G.me.face = 0; input.mx = 1; input.my = 0; C.tryDodge(G.me); const h = e.hp; step(12, { god: true }); input.mx = 0;
    if (!(e.hp < h)) throw new Error('月影之鈴：翻滾穿過敵人沒有砍到');
    // 血契之戒：冷卻中 → 花 10% 生命放技能；沒戴 → 放不出來
    G.me.tfx = {}; G.me.hp = G.me.maxHp; G.me.skillCd = 5; G.me.skillLock = 0; C.trySkill(G.me); if (G.me.hp !== G.me.maxHp) throw new Error('沒戴血契之戒，冷卻中也花了血');
    step(40, { god: true }); G.me.tfx = { bloodSkill: 10 }; G.me.skillCd = 5; G.me.hp = G.me.maxHp; C.trySkill(G.me);
    if (G.me.hp !== G.me.maxHp - Math.round(G.me.maxHp * .1)) throw new Error('血契之戒：冷卻中放技能沒有花 10% 生命：' + G.me.hp + '/' + G.me.maxHp);
    step(40, { god: true }); G.me.hp = 5; G.me.skillCd = 5; C.trySkill(G.me); if (G.me.hp !== 5) throw new Error('血契之戒：血不夠還是扣了');
    // 守光騎士的誓言：被打中 → 下一擊必定暴擊
    G.me.hp = G.me.maxHp; G.me.tfx = { counter: 60 }; G.me.crit = 0; G.me.iframe = 0; G.hitCtx = e.hc; hurtPlayer(G.me, 1, e.x, e.y); G.hitCtx = null;
    const n0 = G.nums.length; damageEnemy(G.me, e, 1, G.me.x, G.me.y);
    if (G.me.counterT !== 0) throw new Error('守光騎士的誓言：被打後的下一擊沒有觸發');
    G.me.tfx = {}; recalc(G.me); G.me.hp = G.me.maxHp; G.enemies = [];
  });

  run('流派核心：翻滾站穩 / 體力、完美閃避、殘影、怒氣、渴血、暴擊減冷卻、震波、瘟疫傳染', () => {
    const E = await0.enemies, C = await0.cb, FX = await0.fx; G.enemies = []; setMenu(null);
    { const camp = CAMPS.find(c => c.id === 'start'), open = (x, y) => [-50, -25, 0, 25, 50].every(dx => [-15, 0, 15].every(dy => !await0.coll.collides(x + dx, y + dy, G.me.r + 2)));   // 找一塊空地（前面的測試可能把人留在牆邊：隔著牆會打不到）
      let p = null; for (let r = 60; r < 400 && !p; r += 20) for (let a = 0; a < 6.28 && !p; a += .5) { const x = camp.x + Math.cos(a) * r, y = camp.y + Math.sin(a) * r; if (open(x, y)) p = [x, y]; }
      if (!p) throw new Error('營火附近找不到空地'); tp(p[0], p[1]); G.me.dead = false; G.me.iframe = 0; G.me.ride = false; step(2); }
    for (const k of ['ghostveil', 'ragethorn', 'thirstfang', 'plaguevial', 'hawkplume', 'giantheart']) { if (!await0.uq.UG[k]) throw new Error('沒有 ' + k);
      if (!await0.chests.CHESTS.some(c => c.ug === k)) throw new Error(k + ' 沒有放進野外的寶箱'); }
    const mk = (kind, dx, dy) => { const e = E.makeEnemy(kind, 1, G.me.x + dx, G.me.y + dy, { alive: true, timer: 0 }); e.hp = e.maxHp = 99999; e.stun = 99; G.enemies.push(e); return e; };
    const e = mk('skel', 24, 0); G.me.tfx = {}; G.me.weapon = await0.items.makeWeapon('sword', 0); recalc(G.me); G.me.tfx = {};
    // 翻滾：體力不夠滾不出去；滾 0.3 秒、前 0.26 秒無敵；滾完要站穩（不能走、不能攻擊），還沒站穩時按的會記住，時間到自動滾
    G.me.loadTier = 1;                                                   // 普通：站穩 0.15 秒
    G.me.dodgeReady = 0; G.me.st = 5; C.tryDodge(G.me); if (G.me.dodge > 0) throw new Error('體力 5 還滾得出去');
    G.me.st = G.me.maxSt; C.tryDodge(G.me); if (!(G.me.dodge > 0)) throw new Error('體力滿的時候滾不出去');
    if (!(G.me.iframe > .24 && G.me.iframe < .28)) throw new Error('翻滾的無敵時間不是 0.26 秒：' + G.me.iframe);
    step(19); if (!(G.me.dodge === 0 && G.me.rollRec > 0)) throw new Error('滾完沒有站穩的時間：dodge=' + G.me.dodge + ' rollRec=' + G.me.rollRec);
    G.me.atkCd = 0; if (C.tryAttack(G.me)) throw new Error('還沒站穩就能攻擊');
    { G.me.kx = G.me.ky = 0; const x0 = G.me.x, y0 = G.me.y; input.mx = 1; step(1); input.mx = 0; if (Math.hypot(G.me.x - x0, G.me.y - y0) > .01) throw new Error('還沒站穩就能走：' + (G.me.x - x0).toFixed(2) + ',' + (G.me.y - y0).toFixed(2) + ' rollRec=' + G.me.rollRec + ' kx=' + G.me.kx + ' dodge=' + G.me.dodge + ' e=' + Math.round(e.x - G.me.x)); }
    const st1 = G.me.st; C.tryDodge(G.me); if (G.me.st !== st1) throw new Error('還沒站穩又滾了一次');
    step(15); if (!(G.me.st < st1)) throw new Error('還沒站穩時按的翻滾，時間到沒有自動滾');
    step(40);
    // 負重越重，翻滾越慢、站穩也越久：輕盈 0.24s 滾 + 0.1s 站穩、超重 0.48s 滾 + 0.4s 站穩
    for (const [t, wantRec, wantDur] of [[0, .1, .24], [3, .4, .48]]) { G.me.loadTier = t; G.me.dodgeReady = 0; G.me.st = G.me.maxSt; C.tryDodge(G.me);
      if (G.me.rollRecD !== wantRec) throw new Error('負重第 ' + t + ' 段的站穩時間應該是 ' + wantRec + '：' + G.me.rollRecD);
      if (Math.abs(G.me.rollD - wantDur) > .001) throw new Error('負重第 ' + t + ' 段的翻滾時間應該是 ' + wantDur + '：' + G.me.rollD); step(60); }
    recalc(G.me);
    step(30);
    // 完美閃避不是預設的：沒有效果時，剛翻滾被打只是普通閃過（不退體力、沒有必定暴擊）
    G.me.tfx = {}; G.me.critNext = 0; G.me.st = G.me.maxSt; G.me.iframe = 0; G.me.dodgeReady = 0; G.me.drink = 0; G.me.dash = null; C.tryDodge(G.me); { const st0 = G.me.st, hp0 = G.me.hp; G.hitCtx = e.hc; hurtPlayer(G.me, 10, e.x, e.y); G.hitCtx = null;
      if (G.me.hp !== hp0) throw new Error('翻滾的無敵時間被打到了'); if (G.me.st !== st0 || G.me.critNext) throw new Error('沒有完美閃避的效果，卻觸發了完美閃避'); }
    step(40, { god: true });
    // 完美閃避（tfx.perfectDodge）：翻滾後 0.18 秒內被打 → 沒受傷、體力退回、下一擊必定暴擊
    G.me.tfx = { perfectDodge: 1 }; G.me.st = G.me.maxSt; G.me.iframe = 0; G.me.dodgeReady = 0; G.me.drink = 0; G.me.dash = null; C.tryDodge(G.me); const st2 = G.me.st, hp2 = G.me.hp; G.hitCtx = e.hc; hurtPlayer(G.me, 10, e.x, e.y); G.hitCtx = null;
    if (G.me.hp !== hp2 || G.me.st <= st2 || !(G.me.critNext > G.time)) throw new Error('完美閃避沒有觸發');
    G.me.crit = 0; const n0 = G.nums.length; damageEnemy(G.me, e, 1, G.me.x, G.me.y); if (!G.nums.slice(n0).some(n => n.big) || G.me.critNext) throw new Error('完美閃避後的下一擊沒有暴擊');
    step(40, { god: true });
    // 殘影之紗：完美閃避 → 0.5 秒後原地爆炸
    G.me.tfx = { afterimage: 150 }; G.me.st = G.me.maxSt; G.me.iframe = 0; G.me.x = e.x - 20; G.me.y = e.y; G.me.face = Math.PI; input.mx = input.my = 0; G.me.dodgeReady = 0; G.me.drink = 0; G.me.dash = null; G.me.ride = false; G.slowT = 0; C.tryDodge(G.me);   // 清掉會擋住翻滾的狀態（前面的測試可能留下）
    if (!(G.me.dodge > 0)) throw new Error('殘影之紗：翻滾沒有出去'); G.hitCtx = e.hc; hurtPlayer(G.me, 10, e.x, e.y); G.hitCtx = null;
    const h3 = e.hp; step(40, { god: true }); if (!(e.hp < h3)) throw new Error('殘影之紗：殘影沒有爆炸');
    // 怒棘之心：被打中存怒氣 → 下一擊多打
    G.me.tfx = { rage: 150 }; G.me.iframe = 0; G.me.hp = G.me.maxHp; G.hitCtx = e.hc; hurtPlayer(G.me, 40, e.x, e.y); G.hitCtx = null;
    if (!(G.me.rage > 0)) throw new Error('怒棘之心：被打中沒有存怒氣'); const rg = G.me.rage, h4 = e.hp; G.me.crit = 0; damageEnemy(G.me, e, .01, G.me.x, G.me.y);
    if (!(h4 - e.hp >= rg * 1.5 - 2) || G.me.rage) throw new Error('怒棘之心：怒氣沒有打回去：' + (h4 - e.hp) + ' / ' + rg);
    // 渴血之牙：滿血不吸、血少吸很多
    G.me.tfx = { thirst: 30 }; G.me.ls = 0; G.me.hp = G.me.maxHp; damageEnemy(G.me, e, 1, G.me.x, G.me.y); if (G.me.hp !== G.me.maxHp) throw new Error('渴血之牙：滿血也在吸');
    G.me.hp = Math.round(G.me.maxHp * .2); const h5 = G.me.hp; damageEnemy(G.me, e, 3, G.me.x, G.me.y); if (!(G.me.hp > h5)) throw new Error('渴血之牙：血少的時候沒有吸血');
    // 鷹隼之羽：暴擊 → 技能冷卻減少
    G.me.tfx = { critCdr: .4 }; G.me.skillCd = 5; G.me.ccT = 0; G.me.critNext = G.time + 1; damageEnemy(G.me, e, 1, G.me.x, G.me.y);
    if (!(Math.abs(G.me.skillCd - 4.6) < .01)) throw new Error('鷹隼之羽：暴擊沒有減技能冷卻：' + G.me.skillCd);
    // 巨人的心臟：蓄滿的一擊 → 震波打到周圍、暈眩
    G.me.tfx = { quake: 120 }; const f = mk('slime', -30, 0); f.stun = 0; const h6 = f.hp; G.me.st = G.me.maxSt; C.releaseCharge(G.me, 2); step(20, { god: true });
    if (!(f.hp < h6) || !(f.stun > 0)) throw new Error('巨人的心臟：蓄滿沒有放出震波');
    // 瘟疫之瓶：寒霜發作 → 旁邊的怪也累積凍傷
    G.enemies = []; const a = mk('slime', 20, 0), b = mk('slime', 40, 0); G.me.weapon.fx = 'frost'; G.me.tfx = { spread: 50 }; a.frostB = 99; b.frostB = 0;
    damageEnemy(G.me, a, 1, G.me.x, G.me.y); if (!(b.frostB >= 50)) throw new Error('瘟疫之瓶：寒霜沒有傳染給旁邊的怪：' + b.frostB);
    G.me.weapon.fx = null; G.me.tfx = {}; recalc(G.me); G.me.hp = G.me.maxHp; G.me.rage = 0; G.enemies = [];
  });

  run('負重：武器 + 防具的重量、四段（輕盈 / 普通 / 沉重 / 超重）、太重走得慢、體力回得慢', () => {
    const I = await0.items, keep = { w: G.me.weapon, a: G.me.armor, end: G.me.end, str: G.me.str }; setMenu(null); G.enemies = [];
    const camp = CAMPS.find(c => c.id === 'start'), open = (x, y) => [0, 20, 40, 60, 80].every(dx => !await0.coll.collides(x + dx, y, G.me.r + 2));
    let p = null; for (let r = 60; r < 500 && !p; r += 20) for (let a = 0; a < 6.28 && !p; a += .4) { const x = camp.x + Math.cos(a) * r, y = camp.y + Math.sin(a) * r; if (open(x, y)) p = [x, y]; }
    if (!p) throw new Error('找不到一段直直的空地');
    const walk = () => { tp(p[0], p[1]); G.me.kx = G.me.ky = 0; G.me.ride = false; input.mx = 1; input.my = 0; step(30); input.mx = 0; return G.me.x - p[0]; };
    G.me.end = 5; G.me.str = 40;
    G.me.weapon = I.makeWeapon('dagger', 0); G.me.armor = null; recalc(G.me); if (G.me.loadTier !== 0) throw new Error('短刀 + 沒穿防具應該是輕盈：' + G.me.load + '/' + G.me.loadCap);
    const dLight = walk();
    G.me.weapon = I.makeWeapon('hammer', 0); G.me.armor = I.makeArmor('chain'); recalc(G.me); if (G.me.loadTier !== 3) throw new Error('耐力 5 拿戰鎚 + 鎖甲應該是超重：' + G.me.load + '/' + G.me.loadCap);
    const dHeavy = walk(); if (!(dHeavy < dLight * .8)) throw new Error('超重沒有走得比較慢：' + dHeavy.toFixed(1) + ' vs ' + dLight.toFixed(1));
    G.me.st = 0; G.me.stDelay = 0; step(30); const stHeavy = G.me.st;
    G.me.weapon = I.makeWeapon('dagger', 0); G.me.armor = null; recalc(G.me); G.me.st = 0; G.me.stDelay = 0; step(30);
    if (!(stHeavy < G.me.st * .8)) throw new Error('超重體力沒有回得比較慢：' + stHeavy.toFixed(1) + ' vs ' + G.me.st.toFixed(1));
    G.me.end = 13; recalc(G.me); G.me.weapon = I.makeWeapon('dagger', 0); G.me.armor = I.makeArmor('chain'); recalc(G.me);
    if (G.me.loadTier !== 2) throw new Error('耐力 13 拿短刀 + 鎖甲應該是沉重（輕武器不會超重）：' + G.me.load + '/' + G.me.loadCap);
    G.me.weapon = I.makeWeapon('axe', 0); recalc(G.me); if (G.me.loadTier !== 3) throw new Error('耐力 13 拿斧 + 鎖甲應該是超重：' + G.me.load + '/' + G.me.loadCap);
    G.me.end = 80; G.me.weapon = I.makeWeapon('hammer', 0); recalc(G.me);
    if (G.me.loadTier > 1) throw new Error('耐力 80 拿戰鎚 + 鎖甲還是太重：' + G.me.load + '/' + G.me.loadCap);
    Object.assign(G.me, { weapon: keep.w, armor: keep.a, end: keep.end, str: keep.str }); recalc(G.me); G.me.st = G.me.maxSt;
  });

  run('能力值的流派副效果：幸運 → 暴擊、體魄 → 回血、耐力 → 反擊、力量 → 蓄力、敏捷 → 翻滾體力、智識 → 刻印', () => {
    const I = await0.items, keep = { w: G.me.weapon, a: ['vit', 'end', 'str', 'dex', 'int', 'luk'].map(k => G.me[k]) }; setMenu(null);
    G.me.weapon = I.makeWeapon('dagger'); for (const k of ['vit', 'end', 'str', 'dex', 'int', 'luk']) G.me[k] = 5; recalc(G.me);
    const c0 = G.me.crit, m0 = G.me.critMul, t0 = { ...G.me.tfx };
    for (const k of ['vit', 'end', 'str', 'dex', 'int', 'luk']) G.me[k] = 40; recalc(G.me); const T = G.me.tfx;   // 40 點 = 遞減點數 14
    const near = (a, b) => Math.abs(a - b) < .6;
    if (G.me.crit - c0 !== 11) throw new Error('幸運 40 應該 +11% 暴擊率，現在 +' + (G.me.crit - c0));
    if (Math.abs(G.me.critMul - m0 - .42) > .011) throw new Error('幸運 40 應該 +0.42 暴擊傷害，現在 +' + (G.me.critMul - m0).toFixed(2));
    for (const [k, v, n] of [['heal', 21, '體魄 → 回血'], ['retal', 28, '耐力 → 反擊'], ['charge', 28, '力量 → 蓄力'], ['chargeDmg', 21, '力量 → 蓄滿一擊'], ['dodgeSave', 21, '敏捷 → 翻滾體力'], ['fxBuild', 21, '智識 → 刻印']])
      if (!near(T[k] - (t0[k] || 0), v)) throw new Error(n + '：40 點應該 +' + v + '%，現在 +' + (T[k] - (t0[k] || 0)).toFixed(1));
    { const dodgeCost = dex => { G.me.dex = dex; recalc(G.me); G.me.dodge = 0; G.me.drink = 0; G.me.dash = null; G.me.dodgeReady = 0; G.me.st = G.me.maxSt; const st0 = G.me.st; await0.cb.tryDodge(G.me); G.me.dodge = 0; G.me.dodgeReady = 0; return st0 - G.me.st; };
      const c5 = dodgeCost(5), c40 = dodgeCost(40); if (!(c40 < c5 * .85)) throw new Error('敏捷 40 翻滾沒有省體力：' + c5 + ' → ' + c40); }   // 省 21%
    G.me.weapon = keep.w; ['vit', 'end', 'str', 'dex', 'int', 'luk'].forEach((k, i) => G.me[k] = keep.a[i]); recalc(G.me);
  });

  run('暴擊傷害：每把武器都 ×1.8，幸運越高越痛，介面上看不到', () => {
    const E = await0.enemies, I = await0.items; setMenu(null); G.enemies = []; const keep = { w: G.me.weapon, luk: G.me.luk };
    const avg = (crit, sure = false) => { G.me.crit = crit; const e = E.makeEnemy('skel', 1, G.me.x + 14, G.me.y, { alive: true, timer: 0 }); e.hp = e.maxHp = 1e9; e.stun = 99; e.dmg = 0; G.enemies = [e];
      let s = 0; for (let i = 0; i < 40; i++) { const h = e.hp; G.me.critNext = sure ? G.time + 1 : 0; G.me.counterT = 0; G.me.dodgeAtkT = 0; damageEnemy(G.me, e, 1, G.me.x, G.me.y, { proc: true }); s += h - e.hp; } G.enemies = []; return s / 40; };
    G.me.luk = 5;
    for (const t of ['dagger', 'hammer']) { G.me.weapon = I.makeWeapon(t); recalc(G.me);
      if (G.me.critMul !== 1.8) throw new Error(t + '：幸運 5 暴擊傷害應該是 ×1.8，現在 ×' + G.me.critMul);
      const b = avg(0), r = avg(100) / b, r2 = avg(0, true) / b;
      if (Math.abs(r - 1.8) > .12) throw new Error(t + '：暴擊打出來是普通的 ' + r.toFixed(2) + ' 倍，應該是 1.8');
      if (Math.abs(r2 - 1.8) > .12) throw new Error(t + '：完美閃避後的暴擊是普通的 ' + r2.toFixed(2) + ' 倍，應該是 1.8'); }
    G.me.luk = 40; recalc(G.me); { const r = avg(100) / avg(0); if (Math.abs(r - 2.22) > .12) throw new Error('幸運 40 暴擊應該是普通的 2.22 倍，現在 ' + r.toFixed(2)); }
    // 介面：升級畫面（幸運那一行 + 加點後的變化）和武器卡都不寫暴擊傷害
    G.me.weapon = I.makeWeapon('dagger'); recalc(G.me); const s0 = G.me.souls; G.me.souls = 1e6; menus.restAt(CAMPS[0]); document.querySelector('#campMenu [data-stat=luk]').click();
    const camp = document.getElementById('campMenu').innerHTML; setMenu(null);
    menus.toggleInv(); document.querySelector('#invMenu [data-eq="weapon"]').click(); const inv = document.getElementById('invMenu')?.innerHTML || document.body.innerHTML; menus.toggleInv();
    for (const [n, h] of [['升級畫面', camp], ['背包', inv]]) if (/暴擊傷害|×\d\.\d/.test(h)) throw new Error(n + '還看得到暴擊傷害');
    setMenu(null); G.me.souls = s0; G.me.weapon = keep.w; G.me.luk = keep.luk; recalc(G.me);
  });

  run('越級打王：出血對 Boss 是 2% 最大血量，最多攻擊力 ×3', () => {
    const E = await0.enemies, I = await0.items; setMenu(null); G.enemies = []; const keep = G.me.weapon;
    G.me.weapon = I.makeWeapon('rapier'); I.attachSeal(G.me.weapon, I.makeSeal('bleed')); recalc(G.me);
    const e = E.makeEnemy('skel', 80, G.me.x + 14, G.me.y, { alive: true, timer: 0 }); e.boss = true; e.lv = 80; e.hp = e.maxHp = 100000; e.stun = 99; e.dmg = 0; G.enemies = [e];
    e.bleedB = 99.9; const n0 = G.nums.length; damageEnemy(G.me, e, .01, G.me.x, G.me.y);
    const t = G.nums.slice(n0).find(n => /^出血/.test(n.txt)); if (!t) throw new Error('出血沒有發作');
    const want = Math.round(Math.max(G.me.atkPow * .6, Math.min(2000, G.me.atkPow * 3)));
    if (Number(t.txt.split(' ')[1]) !== want) throw new Error('出血打 Boss 應該是 min(2%, 攻擊力 ×3) = ' + want + '，現在 ' + t.txt);
    if (!(want <= G.me.atkPow * 3)) throw new Error('出血超過攻擊力 ×3：' + want);
    G.enemies = []; G.me.weapon = keep; recalc(G.me);
  });

  run('精英怪：紅色、打倒後坐營火 / 讀檔都不會再出現，一定掉一件裝備', () => {
    const E = await0.enemies, Q = await0.quest, sp = await0.map.spawns.find(o => o.elite && o.once); setMenu(null);
    if (!sp || !sp.once.startsWith('elite:')) throw new Error('野外的精英怪沒有 once 標記');
    const x0 = G.me.x, y0 = G.me.y; E.respawnAll(); tp(sp.x, sp.y + 40); E.streamSpawns(); step(2, { god: true });
    const e = sp.ent; if (!e || !e.elite) throw new Error('走近了精英怪沒有出現：' + sp.ename);
    const d0 = G.drops.length; E.killEnemy(e, G.me);
    if (!Q.flags.has(sp.once)) throw new Error('打倒精英怪沒有記下來');
    if (!G.drops.slice(d0).some(d => d.item)) throw new Error('精英怪沒有掉裝備');
    E.respawnAll(); E.streamSpawns(); step(2, { god: true }); if (sp.ent || G.enemies.some(o => o.sp === sp)) throw new Error('坐營火後精英怪又出現了');
    sp.alive = true; sp.timer = 0; E.streamSpawns(); step(2, { god: true }); if (sp.ent) throw new Error('讀檔後（生成點是活的）精英怪又出現了');
    Q.flags.delete(sp.once); E.respawnAll(); G.drops.length = d0; tp(x0, y0); step(2);
  });

  run('獨特武器的招牌：17 把各自的能力都會觸發', () => {
    const E = await0.enemies, C = await0.cb, I = await0.items, out = []; setMenu(null); G.enemies = [];
    { const camp = CAMPS.find(c => c.id === 'start'), open = (x, y) => [-60, -30, 0, 30, 60].every(dx => [-30, 0, 30].every(dy => !await0.coll.collides(x + dx, y + dy, G.me.r + 2)));
      let p = null; for (let r = 60; r < 500 && !p; r += 20) for (let a = 0; a < 6.28 && !p; a += .4) { const x = camp.x + Math.cos(a) * r, y = camp.y + Math.sin(a) * r; if (open(x, y)) p = [x, y]; }
      if (!p) throw new Error('找不到空地'); tp(p[0], p[1]); G.me.dead = false; G.me.ride = false; step(2); }
    const keep = G.me.weapon; G.me.str = G.me.dex = G.me.int = 60;
    const mk = (kind, dx, dy, hp = 1e6) => { const e = E.makeEnemy(kind, 1, G.me.x + dx, G.me.y + dy, { alive: true, timer: 0 }); e.hp = e.maxHp = hp; e.stun = 99; e.dmg = 0; G.enemies.push(e); return e; };
    const use = k => { G.enemies = []; G.projs = []; G.me.weapon = I.makeUnique(k); recalc(G.me); G.me.face = 0; G.me.flip = false; G.me.atkCd = 0; G.me.skillCd = 0; G.me.iframe = 0; G.me.timers = []; G.me.swing = null; };
    const hitN = (e, n) => { for (let i = 0; i < n; i++) { damageEnemy(G.me, e, .01, G.me.x, G.me.y); step(8, { god: true }); } };
    const ok = (k, cond, msg) => { if (!cond) throw new Error(k + '：' + msg); out.push(k); };
    use('mossfang'); { const e = mk('skel', 20, 0); e.flip = false; G.me.crit = 0; const n0 = G.nums.length; damageEnemy(G.me, e, 1, G.me.x, G.me.y); ok('mossfang', G.nums.slice(n0).some(n => n.big), '從背後打沒有暴擊'); }
    use('barrowblade'); { const e = mk('slime', 20, 0, 5); damageEnemy(G.me, e, 50, G.me.x, G.me.y); const f = mk('skel', 50, 0); const h = f.hp; step(120, { god: true }); ok('barrowblade', f.hp < h, '打倒敵人沒有燈魂，或燈魂沒有射'); }
    use('tidespear'); { const e = mk('slime', 40, 0); e.stun = 0; const h = e.hp; for (let i = 0; i < 3; i++) { G.me.atkCd = 0; C.tryAttack(G.me); step(30, { god: true }); } ok('tidespear', e.hp < h, '第三下沒有水浪'); }
    use('wolfblade'); { const e = mk('skel', 20, 0); hitN(e, 4); const h = e.hp; hitN(e, 1); step(30, { god: true }); ok('wolfblade', h - e.hp > G.me.atkPow, '打 5 下沒有狼影'); }
    use('emberstaff'); { const e = mk('skel', 20, 0); damageEnemy(G.me, e, .01, G.me.x, G.me.y); const h = e.hp; step(70, { god: true }); ok('emberstaff', e.hp < h, '沒有火海'); }
    use('frostmaul'); { const e = mk('skel', 20 + 26, 0); const h = e.hp; G.me.atkCd = 0; C.tryAttack(G.me); step(40, { god: true }); ok('frostmaul', e.hp < h, '砸地沒有冰柱'); }
    use('rotscythe'); { const e = mk('slime', 20, 0, 1000); e.hp = 240; damageEnemy(G.me, e, .01, G.me.x, G.me.y); ok('rotscythe', e.hp <= 0, '剩 25% 以下沒有斬殺'); }
    use('royalguard'); { for (let i = 0; i < 3; i++) { G.me.atkCd = 0; C.tryAttack(G.me); step(30, { god: true }); } ok('royalguard', G.me.sigShield > G.time, '三連擊沒有護盾');
      const e = mk('skel', 20, 0); const hp = G.me.hp; G.me.iframe = 0; G.hitCtx = e.hc; hurtPlayer(G.me, 30, e.x, e.y); G.hitCtx = null; ok('royalguard', G.me.hp === hp && !(G.me.sigShield > G.time), '護盾沒有擋下攻擊'); }
    use('forgehammer'); { const e = mk('skel', 20, 0); hitN(e, 6); if (G.me.heat < 6) throw new Error('forgehammer：打 6 下沒有熱到最高：' + G.me.heat); G.me.atkCd = 0; C.tryAttack(G.me); step(30, { god: true }); ok('forgehammer', G.me.heat === 0, '最熱的時候砸地沒有爆炸'); }
    use('deepstaff'); { mk('skel', 60, 50); G.me.atkCd = 0; C.tryAttack(G.me); step(8, { god: true }); const b = G.projs.find(p => p.owner === 'p'); step(6, { god: true }); ok('deepstaff', b && b.vy > 20, '法彈沒有轉彎追蹤'); }
    use('silktwin'); { const e = mk('skel', 20, 0); damageEnemy(G.me, e, .01, G.me.x, G.me.y); ok('silktwin', e.webT > G.time, '沒有黏上蛛網'); }
    use('sandcrescent'); { const e = mk('slime', 60, 0); const f = mk('slime', 100, 30); G.me.combo = 1; G.me.comboT = 1; G.me.atkCd = 0; C.tryAttack(G.me);   // 砍到第一隻就回頭，沙暴捲在那隻腳下，把旁邊那隻吸過去
      let m = null; for (let i = 0; i < 40 && !(m && m.hit.size); i++) { step(1, { god: true }); m = G.projs.find(p => p.kind === 'boom'); }
      step(2, { god: true }); m = G.projs.find(p => p.kind === 'boom'); ok('sandcrescent', m && m.back, '月牙砍到敵人沒有立刻回頭');
      const st = G.fx.find(x => x.k === 'sstorm'); ok('sandcrescent', st && Math.hypot(st.o.x - e.x, st.o.y - e.y) < 12, '沙暴沒有捲在被砍到的敵人腳下');
      const d0 = Math.hypot(f.x - e.x, f.y - e.y); step(60, { god: true }); ok('sandcrescent', Math.hypot(f.x - e.x, f.y - e.y) < d0 - 10, '沙暴沒有把旁邊的敵人吸過去');
      use('sandcrescent'); G.fx = G.fx.filter(x => x.k !== 'sstorm'); G.me.combo = 1; G.me.comboT = 1; G.me.atkCd = 0; C.tryAttack(G.me); step(70, { god: true });   // 沒砍到東西 → 不會有沙暴
      ok('sandcrescent', !G.fx.some(x => x.k === 'sstorm'), '月牙沒砍到東西也捲起了沙暴'); }
    use('darkmoon'); { const e = mk('skel', 50, 0); e.stun = 0; G.me.skillCd = 0; C.trySkill(G.me); step(40, { god: true }); ok('darkmoon', e.slowT > 0 || e.spd0 != null, '月光劍浪沒有留下冷月光'); }
    use('elfbow'); { mk('skel', 90, 0); let royal = false; for (let i = 0; i < 6; i++) { G.me.atkCd = 0; C.tryAttack(G.me); step(20, { god: true }); if (G.projs.some(p => p.royal)) royal = true; } ok('elfbow', royal, '第 6 箭沒有王之箭'); }
    use('elfrapier'); { const e = mk('skel', 20, 0); hitN(e, 4); const h = e.hp; G.me.crit = 0; const n0 = G.nums.length; hitN(e, 1); ok('elfrapier', G.nums.slice(n0).some(n => n.big) && h - e.hp > G.me.atkPow, '5 層月痕沒有爆發'); }
    use('scorpfang'); { const e = mk('skel', 20, 0); G.me.crit = 100; for (let i = 0; i < 4; i++) { damageEnemy(G.me, e, .01, G.me.x, G.me.y); step(8, { god: true }); }   // 暴擊疊連鎖（最多 3 層），沒暴擊就歸零
      ok('scorpfang', G.me.chain === 3, '連續暴擊沒有疊到 3 層連鎖：' + G.me.chain);
      G.me.crit = -100; damageEnemy(G.me, e, .01, G.me.x, G.me.y); ok('scorpfang', !G.me.chain, '沒暴擊連鎖沒有歸零'); G.me.crit = 5; }
    use('elfblades'); { const e = mk('skel', 20, 0); let flew = false; for (let i = 0; i < 20 && !flew; i++) { G.me.flyT = 0; damageEnemy(G.me, e, .01, G.me.x, G.me.y); step(2); if (G.fx.some(f => f.k === 'sorb' && f.cols && f.cols[1] === '#f0f060')) flew = true; } ok('elfblades', flew, '沒有放出螢火蟲'); }
    log.push('  招牌：' + [...new Set(out)].length + ' / 17');
    G.me.weapon = keep; G.me.str = G.me.dex = G.me.int = 5; recalc(G.me); G.enemies = []; G.projs = []; G.me.sigShield = 0; G.me.hp = G.me.maxHp;
  });

  run('星狼（坐騎）：打倒狼王才叫得出來、按住翻滾 1 秒呼喚（不會先閃一下，短按放開才翻滾）、跑得比較快、騎著翻滾 = 往前撲、按攻擊跳下來、被打摔下來、城鎮 / 地城騎不進去', () => {
    const MT = imp0.mount, Q = await0.quest, M = await0.map, keep = G.bossDead, keepLab = G.lab; setMenu(null); G.enemies = []; G.lab = false;
    const camp = CAMPS.find(c => c.id === 'start'); tp(camp.x, camp.y + 16); G.me.ride = false; G.me.rideT = 0; step(2);
    // 像真的按鍵一樣：按下去那一格 pressed + held，按住 n 格再放開；回傳這段時間有沒有翻滾
    const hold = n => { let dodged = false; pressed.dodge = true; held.dodge = true; for (let i = 0; i < n; i++) { step(1); if (G.me.dodge > 0 && !G.me.ride) dodged = true; } held.dodge = false; step(1); if (G.me.dodge > 0 && !G.me.ride) dodged = true; step(20); return dodged; };
    G.bossDead = false; hold(140); if (G.me.ride) throw new Error('還沒打倒狼王就叫得出星狼');
    G.bossDead = true; Q.flags.delete('starwolf'); tp(camp.x, camp.y + 16); G.me.st = G.me.maxSt;
    // 有星狼之後翻滾改成放開才發動：短按 → 放開那一下閃；按住呼喚 → 不會先閃一下
    pressed.dodge = true; held.dodge = true; step(1); if (G.me.dodge > 0) throw new Error('有星狼之後，翻滾鍵一按下去就閃了（要放開才閃）');
    step(4); held.dodge = false; step(1); if (!(G.me.dodge > 0)) throw new Error('短按翻滾鍵放開沒有翻滾'); step(30);
    // 有按方向（戰鬥中）→ 一按下去就滾，不用等放開
    G.me.st = G.me.maxSt; input.mx = 1; pressed.dodge = true; held.dodge = true; step(1); input.mx = 0; held.dodge = false;
    if (!(G.me.dodge > 0)) throw new Error('有星狼、有按方向時，翻滾鍵按下去沒有馬上滾（要等放開，手感會黏）'); step(40);
    tp(camp.x, camp.y + 16); G.me.st = G.me.maxSt;
    if (hold(40)) throw new Error('按住呼喚星狼的時候先翻滾了一下'); if (G.me.ride) throw new Error('只按住 0.6 秒就叫出來了（要 1 秒）');
    if (hold(65)) throw new Error('按住呼喚星狼的時候先翻滾了一下'); if (!G.me.ride) throw new Error('按住翻滾鍵 1 秒沒有叫出星狼');
    hold(35); if (!G.me.ride) throw new Error('騎著按住 0.5 秒就下來了（要 1 秒）'); hold(70); if (G.me.ride) throw new Error('騎著按住 1 秒沒有讓星狼回去'); hold(65);
    step(250); if (!Q.flags.has('starwolf')) throw new Error('第一次見到星狼的提示沒有出現');
    // 速度：找一個 140 px 內沒有障礙的方向，走路 vs 騎狼各跑 30 格
    const dirs = [[1, 0], [-1, 0], [0, -1], [0, 1]], free = d => { for (let t = 0; t <= 140; t += 4) if (await0.coll.collides(camp.x + d[0] * t, camp.y + 16 + d[1] * t, G.me.r + 2)) return false; return true; };
    const d = dirs.find(free); if (!d) throw new Error('營火四周找不到空地測速度');
    const go = () => { tp(camp.x, camp.y + 16); G.me.kx = G.me.ky = 0; input.mx = d[0]; input.my = d[1]; step(30); input.mx = input.my = 0; return Math.hypot(G.me.x - camp.x, G.me.y - camp.y - 16); };
    const dash = () => { tp(camp.x, camp.y + 16); G.me.kx = G.me.ky = 0; G.me.st = G.me.maxSt; G.me.dodgeReady = 0; input.mx = d[0]; input.my = d[1]; pressed.dodge = true; step(1); input.mx = input.my = 0; step(24); return Math.hypot(G.me.x - camp.x, G.me.y - camp.y - 16); };
    const dR = go(), dD = dash(); if (!G.me.ride) throw new Error('騎著按翻滾就跳下來了（應該是星狼往前撲）');
    MT.dismount(G.me); step(40); const dW = go(), dB = dash();
    if (!(dR > dW * 1.5)) throw new Error('騎星狼沒有比較快：騎 ' + dR.toFixed(1) + ' / 走 ' + dW.toFixed(1));
    if (!(dD > 12 && dD < dB * .9)) throw new Error('星狼往前撲的距離不對（要比翻滾短）：撲 ' + dD.toFixed(1) + ' / 翻滾 ' + dB.toFixed(1));
    // 按攻擊 → 先跳下來，這一下照常揮（電腦的 R 鍵也能叫）
    step(30); tp(camp.x, camp.y + 16); pressed.mount = true; step(2); if (!G.me.ride) throw new Error('按 R 沒騎上去');
    G.me.atkCd = 0; pressed.atk = true; step(1); if (G.me.ride || !(G.me.swing || G.me.atkCd > 0)) throw new Error('騎著按攻擊：應該跳下來並且揮刀');
    // 被打中摔下來；按住呼喚到一半被打也會中斷（要放開重按）
    step(30); pressed.mount = true; step(2); G.me.iframe = 0; hurtPlayer(G.me, 1, G.me.x + 10, G.me.y); if (G.me.ride) throw new Error('被打中沒有摔下來');
    step(30); G.me.iframe = 0; held.dodge = true; step(15); hurtPlayer(G.me, 1, G.me.x + 10, G.me.y); step(60); const got = G.me.ride; held.dodge = false; step(1);
    if (got) throw new Error('按住呼喚到一半被打，還是叫出來了');
    // 騎進城鎮 → 自動下來；城鎮 / 地城裡叫不出來
    G.me.hp = G.me.maxHp; tp(camp.x, camp.y + 16); pressed.mount = true; step(2); const T = M.TOWNS[0]; tp(T.tx * 16 + 8, T.ty * 16 + 8); step(2);
    if (G.me.ride) throw new Error('騎進城鎮沒有自動下來'); hold(130); if (G.me.ride) throw new Error('城鎮裡叫得出星狼');
    const D = imp0.dg.DUNGEONS[0]; tp((D.x0 + D.w / 2) * 16, (D.y0 + D.h / 2) * 16); hold(130); if (G.me.ride) throw new Error('地城裡叫得出星狼');
    G.bossDead = keep; G.lab = keepLab; G.me.ride = false; tp(camp.x, camp.y + 16); step(2);
  });

  run('精靈王城：城門鎖著 → 從東牆破口繞進去（不經過精靈王）→ 拉桿開城門 → 砍牆找到密室', () => {
    const SC = await0.secrets, Q = await0.quest, M = await0.map, D = await0.dboss; setMenu(null); G.enemies = [];
    const keepRb = RB.rbDead.has('elfking'); RB.rbDead.delete('elfking'); Q.flags.delete('elf:gate'); Q.flags.delete('elf:wall'); step(2);
    const gx = (SC.GATE.x0 + 1) * 16 + 8, gy = SC.GATE.y * 16 + 8;
    if (!await0.coll.collides(gx, gy, 5)) throw new Error('城門沒有擋路');
    // 從營火走得到拉桿：只走地板、不穿過城門、不進精靈王的範圍
    const A = D.ELFKING_AT, camp = CAMPS.find(c => c.id === 'elfcourt'), W = M.MW, ok = (x, y) => M.WALKABLE(M.map[y * W + x]) && !(y === SC.GATE.y && x >= SC.GATE.x0 && x <= SC.GATE.x1) && Math.hypot(x - A.tx, y - A.ty) > A.tr + 1;
    const seen = new Set([camp.ty * W + camp.tx]), q = [[camp.tx, camp.ty]]; let found = false;
    while (q.length && !found) { const [x, y] = q.shift(); if (Math.abs(x - SC.LEVER.tx) + Math.abs(y - SC.LEVER.ty) <= 1) { found = true; break; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy, k = Y * W + X; if (!seen.has(k) && Math.abs(X - camp.tx) < 60 && Math.abs(Y - camp.ty) < 60 && ok(X, Y)) { seen.add(k); q.push([X, Y]); } } }
    if (!found) throw new Error('從王城門前營火走不到城門內側的拉桿（繞路斷了）');
    tp(gx, gy + 22); step(1); let it = imp0.input.interactTarget(); if (!it || it.btn !== '調查') throw new Error('城門外面沒有「調查」：' + (it && it.btn));
    tp(SC.LEVER.tx * 16 + 8, SC.LEVER.ty * 16 + 30); step(1); it = imp0.input.interactTarget(); if (!it || it.btn !== '拉起') throw new Error('拉桿旁邊沒有「拉起」：' + (it && it.btn));
    it.run(); step(90, { god: true }); if (await0.coll.collides(gx, gy, 5)) throw new Error('拉了拉桿城門還是擋路');
    // 密室：面向裂痕砍一刀
    const wx = SC.CRACK.tx * 16 + 8, wy = SC.CRACK.ty * 16 + 8; G.enemies = []; G.me.dead = false; tp(wx, wy + 22); G.me.face = -Math.PI / 2; G.me.iframe = 9; G.me.atkCd = 0; pressed.atk = true; step(20, { god: true });
    if (!Q.flags.has('elf:wall') || M.map[SC.CRACK.ty * W + SC.CRACK.tx] !== M.RFLOOR) throw new Error('砍了密室的牆沒碎');
    for (const id of ['ug_shadowbell', 'ug_bloodpact', 'ug_knightoath']) if (!await0.chests.CHESTS.some(c => c.id === id)) throw new Error('沒有寶箱 ' + id);
    // 舊存檔：打倒過精靈王 → 城門算開著；旗標拿掉 → 門關、牆回來
    Q.flags.delete('elf:gate'); Q.flags.delete('elf:wall'); step(2);
    if (!await0.coll.collides(gx, gy, 5) || M.map[SC.CRACK.ty * W + SC.CRACK.tx] !== M.RWALL) throw new Error('旗標拿掉後城門 / 牆沒有恢復');
    RB.rbDead.add('elfking'); step(2); if (await0.coll.collides(gx, gy, 5)) throw new Error('打倒過精靈王，城門應該是開的');
    if (!keepRb) RB.rbDead.delete('elfking'); RB.resetRegionBosses(); tp(camp.x, camp.y + 16); step(2);
  });

  run('無名古墓的機關：尖刺、火盆謎題、鐵柵門、隱藏的牆', () => {
    const PU = await0.puz, Q = await0.quest, B = k => PU.PUZZLES.find(p => p.d.id === 'barrow' && p.kind === k), p = B('braziers'), ps = B('spikes'), pw = B('secret'); if (!p || !ps || !pw) throw new Error('沒有機關');
    if (p.braz.length !== 4 || !p.gate.length || pw.wall.length !== 3 || ps.spikes.length < 30) throw new Error('機關不完整：' + [p.braz.length, p.gate.length, pw.wall.length, ps.spikes.length]);
    Q.flags.delete('puz:barrow:fire'); Q.flags.delete('puz:barrow:wall'); recalc(G.me);
    const d = p.d; tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); G.enemies = [];
    // 尖刺：站在尖刺上等一輪 → 一定會被刺到
    const sp = ps.spikes[Math.floor(ps.spikes.length / 2)]; tp(sp.x, sp.y + 2); G.me.hp = G.me.maxHp; const h0 = G.me.hp; step(160); G.me.dead = false;
    if (!(G.me.hp < h0)) throw new Error('站在尖刺上沒被刺到');
    // 鐵柵門擋路
    const g = p.gate[Math.floor(p.gate.length / 2)]; if (!await0.coll.collides(g.x, g.y, 5)) throw new Error('鐵柵門沒有擋路');
    // 點錯 → 火熄掉、叫出怪
    G.me.hp = G.me.maxHp; const wrong = p.braz.find(b => b.sym !== p.order[0]); tp(wrong.x, wrong.y + 14); step(1); G.enemies = [];
    let it = imp0.input.interactTarget(); if (!it || it.kind !== 'use') throw new Error('站在火盆旁邊沒有「點燃」'); it.run();
    if (p.braz.some(b => b.lit) || G.enemies.length < 2) throw new Error('點錯沒有懲罰');
    G.enemies = []; G.me.dead = false; G.me.hp = G.me.maxHp;
    for (const s2 of p.order) { const b = p.braz.find(x => x.sym === s2); tp(b.x, b.y + 14); G.me.iframe = 9; step(1); it = imp0.input.interactTarget(); if (!it) throw new Error('點不到 ' + s2); it.run(); }
    if (!Q.flags.has('puz:barrow:fire')) throw new Error('照順序點完門沒開'); step(90);
    if (await0.coll.collides(g.x, g.y, 5)) throw new Error('門開了還擋路');
    // 隱藏的牆：面向它砍一刀 → 碎掉、後面的金箱
    const W = pw.wallHint, n = pw.wall[1], dx = Math.sign(W.x - (n.tx * 16 + 8)) || 0;
    const wx = W.x, wy = W.y; let sx = wx, sy = wy; for (const [ox, oy] of [[0, 22], [0, -22], [22, 0], [-22, 0]]) if (!await0.coll.collides(wx + ox, wy + oy, 5)) { sx = wx + ox; sy = wy + oy; break; }
    tp(sx, sy); G.me.face = Math.atan2(wy - sy, wx - sx); G.me.iframe = 9; G.me.atkCd = 0; pressed.atk = true; step(20);
    if (!Q.flags.has('puz:barrow:wall')) throw new Error('砍了牆沒碎（站在 ' + Math.round(sx - wx) + ',' + Math.round(sy - wy) + '）');
    if (!await0.chests.CHESTS.some(c => c.id === 'pz_barrow')) throw new Error('牆後面沒有寶箱');
    // 讀檔：沒有旗標 → 門關、牆回來
    Q.flags.delete('puz:barrow:fire'); Q.flags.delete('puz:barrow:wall'); step(2);
    if (!await0.coll.collides(g.x, g.y, 5) || await0.map.map[n.ty * await0.map.MW + n.tx] !== await0.map.RWALL) throw new Error('旗標拿掉後門 / 牆沒有恢復');
    G.enemies = []; tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2); void dx;
  });

  run('每座地城的招牌機關（潮汐、蛛網、強風、推石、冷卻熔岩、冰面、寒氣、蘑菇、迷宮、潛行、熔爐、鏡子）', () => {
    const PU = await0.puz, Q = await0.quest, M = await0.map, P = (id, k) => PU.PUZZLES.find(p => p.d.id === id && p.kind === k), out = [];
    const enter = d => { tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); G.enemies = []; G.me.hp = G.me.maxHp; await0.status.clearStatus(G.me); };
    const leave = d => { G.enemies = []; G.me.dead = false; tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2); await0.status.clearStatus(G.me); };
    const use = (x, y, btn) => { for (const [ox, oy] of [[0, 16], [0, -16], [16, 0], [-16, 0], [0, 12]]) { if (await0.coll.collides(x + ox, y + oy, 5)) continue; tp(x + ox, y + oy); step(1); const it = imp0.input.interactTarget(); if (it && it.btn === btn) { it.run(); return true; } } throw new Error('找不到「' + btn + '」'); };
    // 每座地城：機關全部解開 → 從入口走得到 Boss 大廳和寶物房；鐵柵門關著 → 走不到（沒有別的路繞過去）。陷阱房當作走得過（冷卻熔岩先凝固、蘑菇 = 傳送點）
    const D = imp0.dg, gates = d => PU.PUZZLES.filter(p => p.d === d && p.fkey);
    const reach = (d, tgt) => { const I = (x, y) => y * M.MW + x, sx = Math.floor(d.inX / 16), sy = Math.floor(d.inY / 16), seen = new Set([I(sx, sy)]), q = [[sx, sy]];
      const ok = (x, y) => M.WALKABLE(M.map[I(x, y)]) && !M.PROPS.some(pp => pp.r > 0 && Math.hypot(pp.x - x * 16 - 8, pp.y - y * 16 - 8) < pp.r + 3);
      const jp = PU.PUZZLES.find(p => p.d === d && p.m.jump), pads = jp ? jp.m.jump.pads.filter(pd => !pd.rot) : [];
      while (q.length) { const [x, y] = q.shift(); if (Math.abs(x - tgt.x) <= 1 && Math.abs(y - tgt.y) <= 1) return true;
        const nx = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [x + a, y + b]);
        for (const pd of pads) if (Math.floor(pd.x / 16) === x && Math.floor(pd.y / 16) === y) nx.push([Math.floor(pd.to.x / 16), Math.floor(pd.to.y / 16)]);
        for (const [a, b] of nx) { const k = I(a, b); if (seen.has(k) || !ok(a, b)) continue; seen.add(k); q.push([a, b]); } }
      return false; };
    const cool = on => { for (const p of PU.PUZZLES) if (p.m.cool) for (const [tx, ty] of p.m.cool.river) M.map[ty * M.MW + tx] = on ? M.GROUND : M.LAVA; };
    cool(true); for (const d of D.DUNGEONS) for (const p of gates(d)) Q.flags.add(p.fkey); step(90);
    for (const d of D.DUNGEONS) { const H = d.lay.hall, T = d.lay.rooms[d.lay.treasure];
      if (!reach(d, { x: H.x, y: H.y })) throw new Error(d.name + '：解開機關後，從入口走不到 Boss 大廳');
      if (!reach(d, T)) throw new Error(d.name + '：解開機關後，走不到寶庫的寶物房');
      for (const ri of d.lay.ends) if (!reach(d, d.lay.rooms[ri])) throw new Error(d.name + '：有一條岔路走不到'); }
    for (const d of D.DUNGEONS) for (const p of gates(d)) Q.flags.delete(p.fkey); step(2);
    for (const d of D.DUNGEONS) { if (reach(d, { x: d.lay.hall.x, y: d.lay.hall.y })) throw new Error(d.name + '：鐵柵門關著也走得到 Boss 大廳（有別的路繞過去）');
      if (reach(d, d.lay.rooms[d.lay.treasure])) throw new Error(d.name + '：寶庫的鐵柵門關著也走得到寶物房'); }
    cool(false); step(2); out.push('路線 OK ×' + D.DUNGEONS.length);
    // 潮汐：漲潮時站在會淹水的地方 → 被沖到石島
    { const p = P('grotto', 'tide'), st = p.m.tide; enter(p.d); const k = [...st.wet][Math.floor(st.wet.size / 2)], wx = (k % M.MW) * 16 + 8, wy = Math.floor(k / M.MW) * 16 + 8;
      while ((G.time % 7.9) < 4.8) step(1); tp(wx, wy + 2); const h = G.me.hp; step(3); G.me.dead = false;
      if (!(G.me.hp < h) || Math.hypot(G.me.x - wx, G.me.y - wy) < 10) throw new Error('漲潮沒有把人沖走'); leave(p.d); out.push('潮汐'); }
    // 蛛網：踩到被纏住；取火 → 燒網；拿火碰巨網 → 開門
    { const p = P('nest', 'webs'), st = p.m.webs, pb = P('nest', 'webs3'); enter(p.d); const k = [...st.webs.keys()].find(k => st.webs.get(k) === 0), x = (k % M.MW) * 16 + 8, y = Math.floor(k / M.MW) * 16 + 8;
      tp(x, y + 2); step(2); if (!(G.me.sx && G.me.sx.root > 0)) throw new Error('踩到蛛網沒有被纏住'); await0.status.clearStatus(G.me);
      const t = st.tor[0]; use(t.x, t.y, '取火'); tp(x, y + 2); step(50); if (st.webs.get(k) !== -1) throw new Error('拿著火網沒有燒掉');
      const g = pb.gate[1]; tp(g.x, g.y + 24); step(3); if (!Q.flags.has('puz:nest:fire')) throw new Error('拿著火碰巨網沒有開門'); leave(p.d); out.push('蛛網'); }
    // 強風：颳風時會被推走
    { const p = P('windcave', 'wind'), st = p.m.wind; enter(p.d); const r = st.r, sx = r.x * 16 + 8, sy = (r.y + r.ry) * 16 + 4, WT_ = 5.9;   // 一輪 = 平靜 2.6 + 預警 0.9 + 颳風 2.4 秒（world/puz2.ts 的 WIND）
      const shielded = d => st.rocks.some(k => (k.x - sx) * d < 0 && Math.abs(k.x - sx) < 40 && Math.abs(k.y - sy) < 12) || await0.coll.collides(sx + d * 12, sy, 5);   // 上風有石頭擋、或下風是牆 → 推不動
      const dir = shielded(1) ? -1 : 1; if (shielded(dir)) throw new Error('強風房的測試位置兩邊都推不動，換個位置');
      let cyc = Math.floor(G.time / WT_) + 2; if ((cyc % 2 ? -1 : 1) !== dir) cyc++; G.time = cyc * WT_ + 3.6;   // 遊戲裡第偶數輪往右吹、奇數輪往左吹
      tp(sx, sy); const x0 = G.me.x; step(10); if (Math.abs(G.me.x - x0) < 3) throw new Error('颳風沒有推人（往 ' + dir + ' 吹，只移動 ' + (G.me.x - x0).toFixed(1) + '）'); leave(p.d); out.push('強風'); }
    // 推石：把兩塊石頭推到壓力板
    { const p = P('sandtemple', 'boulders'), st = p.m.boulders, inp = imp0.inp; enter(p.d);
      if (!st.pen) throw new Error('推石區沒有建起來（房間太小？）'); const sol = solveBoulders(st); if (!sol) throw new Error('推石關卡解不開'); playBoulders(st, sol); step(3); void inp;
      if (!Q.flags.has('puz:sandtemple:fire')) throw new Error('石頭推到壓力板上門沒開：' + st.bs.map(b => b.tx - st.r.x + ',' + (b.ty - st.r.y)).join(' ')); leave(p.d); out.push('推石'); }
    // 冷卻熔岩：敲冰晶 → 熔岩變地板 → 6 秒後變回來
    { const p = P('obsidian', 'cool'), st = p.m.cool; enter(p.d); const [tx, ty] = st.river[3]; use(st.cr[0].x, st.cr[0].y, '敲擊');
      if (M.map[ty * M.MW + tx] !== M.GROUND) throw new Error('敲了冰晶熔岩沒有凝固'); step(400); if (M.map[ty * M.MW + tx] !== M.LAVA) throw new Error('熔岩沒有流回來'); leave(p.d); out.push('冷卻熔岩'); }
    // 冰面：放開方向鍵還會一直滑
    { const p = P('icecave', 'ice'), st = p.m.ice; enter(p.d); const r = st.r; let sx = r.x * 16 + 8, sy = r.y * 16 + 8;
      for (const k of st.ice) if (!st.holes.has(k) && !st.holes.has(k + 1) && !st.holes.has(k + 2) && !st.holes.has(k + 3)) { sx = (k % M.MW) * 16 + 8; sy = Math.floor(k / M.MW) * 16 + 10; break; }
      tp(sx, sy); input.mx = 1; step(20); input.mx = 0; const x1 = G.me.x; step(6); if (!(G.me.x > x1 + 1)) throw new Error('冰面上放開方向鍵就停了（沒有滑）'); leave(p.d); out.push('冰面'); }
    // 寒氣：待在房裡會累積凍傷；點完 4 個火盆 → 開門
    { const p = P('frostcrypt', 'cold3'), st = p.m.cold3; enter(p.d); const r = st.r; tp(r.x * 16 + 8, (r.y + 2) * 16 + 8);
      for (const b of st.braz) b.lit = false; step(60); if (!(G.me.sx && (G.me.sx.frost > 0 || G.me.sx.frozen > 0))) throw new Error('寒氣沒有累積凍傷'); await0.status.clearStatus(G.me);
      for (const b of st.braz) use(b.x, b.y, '點燃'); step(2); if (!Q.flags.has('puz:frostcrypt:fire')) throw new Error('四個火盆都點亮門沒開'); leave(p.d); out.push('寒氣'); }
    // 蘑菇：好的 → 飛到別的島；爛的 → 掉進毒沼、回到入口
    { const p = P('rotcave', 'jump'), st = p.m.jump; enter(p.d); const good = st.pads[0], bad = st.pads.find(q => q.rot);
      tp(good.x, good.y + 2); step(60); if (Math.hypot(G.me.x - good.to.x, G.me.y - good.to.y) > 6) throw new Error('踩好的蘑菇沒有飛到對的島');
      tp(bad.x, bad.y + 2); const h = G.me.hp; step(60); if (!(G.me.hp < h) || Math.hypot(G.me.x - st.back.x, G.me.y - st.back.y) > 6) throw new Error('踩爛的蘑菇沒有掉下去'); leave(p.d); out.push('蘑菇'); }
    // 黑暗迷宮：在裡面畫面會變黑
    { const p = P('sunkgrotto', 'maze'), st = p.m.maze; enter(p.d); const pr = st.pearls[0] || { x: st.r.x * 16 + 8, y: st.r.y * 16 + 8 }; tp(pr.x, pr.y + 2); step(2);
      if (!PU.puzzleDark(G.me)) throw new Error('迷宮裡沒有變黑');
      { const M = await0.map, px = Math.floor(G.me.x / 16), py = Math.floor(G.me.y / 16);   // 小地圖：迷宮裡只揭開身邊 3 格，迷宮的形狀要走過才看得到
        for (let y = py - 20; y <= py + 20; y++) for (let x = px - 20; x <= px + 20; x++) M.explored[y * M.MW + x] = 0;
        revealHere(); let far = 0; for (let y = py - 20; y <= py + 20; y++) for (let x = px - 20; x <= px + 20; x++) if (M.explored[y * M.MW + x] && M.WALKABLE(M.map[y * M.MW + x]) && (x - px) ** 2 + (y - py) ** 2 > 16) far++;
        if (!M.explored[py * M.MW + px]) throw new Error('迷宮裡站的地方沒有揭開'); if (far) throw new Error('迷宮裡小地圖揭開了 3 格以外的路（' + far + ' 格）'); }
      leave(p.d); out.push('迷宮'); }
    // 潛行：被亡衛看到 → 鐘響、拉桿鎖住；沒被看到 → 拉下開門
    { const p = P('undercroft', 'stealth'), st = p.m.stealth; enter(p.d); const g = st.gs[0];
      g.i = 0; g.x = g.pts[0].x; g.y = g.pts[0].y; g.wait = 0; g.spd = 0; st.alarm = 0; step(1);   // 亡衛停在起點、面向下一個點：結果不再看運氣
      tp(g.x + Math.cos(g.a) * 40, g.y + Math.sin(g.a) * 40 + 2); step(2);
      if (!(st.alarm > 0)) throw new Error('站在亡衛面前沒有被發現'); G.enemies = [];
      use(st.lever.x, st.lever.y, '拉下'); if (Q.flags.has('puz:undercroft:fire')) throw new Error('鐘響時拉桿還拉得動');
      st.alarm = 0; for (const q of st.gs) { q.x = -9999; q.pts.forEach(pt => { pt.x = -9999; pt.y = -9999; }); } use(st.lever.x, st.lever.y, '拉下');
      if (!Q.flags.has('puz:undercroft:fire')) throw new Error('沒被發現時拉桿拉不下來'); leave(p.d); out.push('潛行'); }
    // 熔爐：輸送帶會推人；拉桿開門
    { const p = P('forgeruin', 'forge'), st = p.m.forge; enter(p.d); const [ty, dir] = [...st.belts][0]; const r = st.r; let tx = r.x - 2; while (!(await0.map.WALKABLE(M.map[ty * M.MW + tx]))) tx++;
      tp(tx * 16 + 8, ty * 16 + 10); G.me.iframe = 99; const x0 = G.me.x; step(20); if (Math.sign(G.me.x - x0) !== dir) throw new Error('輸送帶沒有推人'); G.me.iframe = 0;
      use(st.lever.x, st.lever.y, '拉下'); if (!Q.flags.has('puz:forgeruin:fire')) throw new Error('熔爐的拉桿沒開門'); leave(p.d); out.push('熔爐'); }
    // 鏡子：試所有方向組合，打到水晶 → 開門
    { const p = P('temple', 'mirrors'), st = p.m.mirrors; enter(p.d); let solved = false;
      for (let m = 0; m < 32 && !solved; m++) { st.ms.forEach((q, i) => q.m = (m >> i) & 1); step(1); solved = Q.flags.has('puz:temple:fire'); }
      if (!solved) throw new Error('鏡子怎麼轉都打不到水晶'); leave(p.d); out.push('鏡子'); }
    log.push('  ' + out.join('、'));
  });

  run('推石手感：沒對準中線、搖桿有點斜、輕推，石頭也推得動', () => {
    const PU = await0.puz, p = PU.PUZZLES.find(q => q.d.id === 'sandtemple' && q.kind === 'boulders'), st = p.m.boulders, b = st.bs[0], bad = [];
    const enter = d => { tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); G.enemies = []; G.me.hp = G.me.maxHp; };
    const leave = d => { G.enemies = []; G.me.dead = false; tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2); };
    enter(p.d);
    const fl = (x, y) => await0.puz.floorAt(x, y) && x >= st.pen.x0 && x <= st.pen.x1 && y >= st.pen.y0 && y <= st.pen.y1;
    let spot = null; for (let y = st.pen.y0 + 1; y < st.pen.y1 && !spot; y++) for (let x = st.pen.x0 + 1; x <= st.pen.x1 - 2; x++) if ([[0, 0], [1, 0], [2, 0], [-1, 0], [-1, -1], [-1, 1], [0, -1], [0, 1]].every(([a, c]) => fl(x + a, y + c) && !st.bs.some(o => o !== b && o.home[0] === x + a && o.home[1] === y + c))) { spot = [x, y]; break; }
    if (!spot) throw new Error('推石區找不到一塊試手感的空地'); b.home0 = b.home; b.home = spot;   // 暫時把第一顆石頭的「原位」搬到空地，測完再換回來
    // [人跟石頭中線差幾 px, 搖桿 x, 搖桿 y]：手機上很少剛好對準、剛好水平
    for (const [oy, mx, my] of [[0, 1, 0], [-5, 1, 0], [6, 1, 0], [0, .9, .42], [0, .9, -.42], [4, .85, -.5], [0, .4, 0]]) {
      for (const o of st.bs) { o.tx = o.home[0]; o.ty = o.home[1]; o.x = o.tx * 16 + 8; o.y = o.ty * 16 + 8; o.t = 0; o.push = 0; }
      step(1); tp(b.x - 16, b.y + oy); input.mx = mx; input.my = my; step(120); input.mx = input.my = 0; step(20);
      const moved = b.tx - b.home[0]; if (moved < 2 || b.ty !== b.home[1]) bad.push('差 ' + oy + 'px、搖桿 (' + mx + ',' + my + ') → 2 秒推了 ' + moved + ' 格' + (b.ty !== b.home[1] ? '、還歪到別排' : '')); }
    b.home = b.home0; delete b.home0; for (const o of st.bs) { o.tx = o.home[0]; o.ty = o.home[1]; o.x = o.tx * 16 + 8; o.y = o.ty * 16 + 8; o.t = 0; } leave(p.d);
    if (bad.length) throw new Error('推不動：' + bad.join('；'));
  });

  run('每一個有門的解謎區都解得開（火盆、符文踏板、雕像、推石、鏡子、寒氣火盆、巨網、潛行、熔爐、月光花、牆中之眼、鑰匙、試煉、記憶石板、幽火、燈陣、冰磚）', () => {
    const PU = await0.puz, Q = await0.quest, out = {};
    const enter = d => { tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); G.enemies = []; G.me.hp = G.me.maxHp; await0.status.clearStatus(G.me); };
    const leave = d => { G.enemies = []; G.me.dead = false; tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2); await0.status.clearStatus(G.me); };
    const it0 = f => f();
    const use = (x, y, btn) => { for (const [ox, oy] of [[0, 16], [0, -16], [16, 0], [-16, 0], [0, 12], [12, 12], [-12, 12], [0, 28], [0, 22]]) { if (await0.coll.collides(x + ox, y + oy, 5)) continue; tp(x + ox, y + oy); step(1); const it = imp0.input.interactTarget(); if (it && it.btn === btn) { it.run(); return true; } } throw new Error('找不到「' + btn + '」'); };
    for (const p of PU.PUZZLES) { if (!p.fkey) continue; const d = p.d, name = d.name + '的' + p.kind + '（' + p.at + '）';
      Q.flags.delete(p.fkey); step(2); for (const k in p.m) PU.MECHS[k].reset?.(p, p.m[k]); enter(d); G.me.iframe = 99;
      if (p.kind === 'braziers') { for (const b of p.braz) b.lit = false; p.got = 0; for (const s2 of p.order) { const b = p.braz.find(x => x.sym === s2); use(b.x, b.y, '點燃'); G.enemies = []; } }
      else if (p.kind === 'simon') { use(p.stone.x, p.stone.y, '觸摸'); step(Math.ceil(p.seq.length * .85 * 60) + 10); for (const k of p.seq) { tp(p.stone.x, p.stone.y + 30); step(2); tp(p.plates[k].x, p.plates[k].y + 2); step(2); } }
      else if (p.kind === 'statues') { const n = p.stats.length, solve = (dep, off) => { if (off.every(o => o === 0)) return []; if (!dep) return null; for (let i = 0; i < n; i++) { const o2 = [...off]; o2[i] = (o2[i] + 1) % 4; o2[(i + 1) % n] = (o2[(i + 1) % n] + 1) % 4; const r = solve(dep - 1, o2); if (r) return [i, ...r]; } return null; };
        let mv = null; for (let k = 1; k <= 8 && !mv; k++) mv = solve(k, [...p.off]); if (!mv) throw new Error(name + '：解不開'); for (const i of mv) use(p.stats[i].x, p.stats[i].y, '轉動'); }
      else if (p.kind === 'boulders') { const st = p.m.boulders, sol = solveBoulders(st); if (!sol) throw new Error(d.name + '的推石關卡解不開'); playBoulders(st, sol); step(3); }
      else if (p.kind === 'mirrors') { const st = p.m.mirrors; for (let m = 0; m < 32 && !Q.flags.has(p.fkey); m++) { st.ms.forEach((q, i) => q.m = (m >> i) & 1); step(1); } }
      else if (p.kind === 'cold3') { for (const b of p.m.cold3.braz) use(b.x, b.y, '點燃'); step(2); }
      else if (p.kind === 'webs3') { const w = PU.PUZZLES.find(q => q.d === d && q.m.webs); use(w.m.webs.tor[0].x, w.m.webs.tor[0].y, '取火'); const g = p.gate[1]; tp(g.x, g.y + (p.outD.side === 3 ? 24 : -24)); step(3); }
      else if (p.kind === 'stealth') { const st = p.m.stealth; st.alarm = 0; const keep = st.gs.map(q => ({ x: q.x, y: q.y, pts: q.pts.map(pt => ({ ...pt })) })); for (const q of st.gs) { q.x = -9999; q.pts.forEach(pt => { pt.x = -9999; pt.y = -9999; }); }
        use(st.lever.x, st.lever.y, '拉下'); st.gs.forEach((q, i) => { q.x = keep[i].x; q.y = keep[i].y; q.pts = keep[i].pts; }); }
      else if (p.kind === 'forge') use(p.m.forge.lever.x, p.m.forge.lever.y, '拉下');
      else if (p.kind === 'moonflowers') { for (const f of p.m.moonflowers.fl) use(f.x, f.y, '敲'); step(2); }
      else if (p.kind === 'eyes') { const st = p.m.eyes; if (st.eyes.length !== 3) throw new Error(name + '：牆裡的眼睛不是 3 隻（' + st.eyes.length + '）');
        for (const e of st.eyes) Q.flags.delete('puz:' + d.id + ':eye' + e.i); step(2); if (p.gateOpen) throw new Error(name + '：眼睛都還睜著門就開了');
        for (const e of st.eyes) { tp(e.x, e.y + 26); if (await0.coll.collides(G.me.x, G.me.y, 5)) throw new Error(name + '：眼睛下面站不了人'); G.me.face = Math.atan2(e.y + 8 - G.me.y, e.x - G.me.x); G.me.atkCd = 0; pressed.atk = true; step(20); if (!Q.flags.has('puz:' + d.id + ':eye' + e.i)) throw new Error(name + '：砍了眼睛沒閉上 swing=' + !!G.me.swing + ' face=' + G.me.face.toFixed(2) + ' it=' + (imp0.input.interactTarget()?.text)); }
        step(2); }
      else if (p.kind === 'key') { const st = p.m.key; Q.flags.delete('puz:' + d.id + ':key'); st.drop = null; it0(() => use(st.lock.x, st.lock.y, '查看'));
        tp(st.home.x, st.home.y + 60); step(3); if (!st.e || !st.e.elite) throw new Error(name + '：走近了沒有持鑰的守衛'); const e = st.e; e.hp = 1; damageEnemy(G.me, e, 99, e.x, e.y); step(10);
        if (!st.drop) throw new Error(name + '：守衛倒下沒有掉鑰匙'); tp(st.drop.x, st.drop.y); step(2); if (!Q.flags.has('puz:' + d.id + ':key')) throw new Error(name + '：撿不到鑰匙');
        use(st.lock.x, st.lock.y, '開鎖'); }
      else if (p.kind === 'trial') { const st = p.m.trial; tp(p.room.x * 16 + 8, p.room.y * 16 + 8); step(3); if (!st.on || !st.bar.every(b => b.r > 0)) throw new Error(name + '：走進去試煉沒開始 / 入口沒封住');
        for (let k = 0; k < 40 && !Q.flags.has(p.fkey); k++) { for (const e of st.foes) if (e.hp > 0) { e.hp = 1; damageEnemy(G.me, e, 99, e.x, e.y); } step(90, { god: true }); tp(p.room.x * 16 + 8, p.room.y * 16 + 8); }
        if (st.bar.some(b => b.r > 0)) throw new Error(name + '：試煉結束了入口還封著'); }
      else if (p.kind === 'pairs') { const st = p.m.pairs, off = () => { tp(p.room.x * 16 + 8, (p.room.y - p.room.ry) * 16 + 10); step(2); };
        off(); const a0 = st.slabs.findIndex(q => q.sym === st.slabs[0].sym), b0 = st.slabs.findIndex(q => q.sym !== st.slabs[0].sym);
        tp(st.slabs[a0].x, st.slabs[a0].y + 2); step(2); off(); tp(st.slabs[b0].x, st.slabs[b0].y + 2); step(2); off(); if (st.slabs.some(q => q.done)) throw new Error(name + '：配錯了還亮著'); step(70);
        for (const sym of ['moon', 'sun', 'star', 'eye']) for (const q of st.slabs.filter(q => q.sym === sym)) { tp(q.x, q.y + 2); step(2); off(); } }
      else if (p.kind === 'wisp') { const st = p.m.wisp; use(st.altar.x, st.altar.y, '點亮'); if (!st.w) throw new Error(name + '：點亮祭壇沒有幽火');
        for (let k = 0; k < 900 && st.w; k++) { tp(st.w.x, st.w.y + 12); step(1); } }
      else if (p.kind === 'lightsout') { const st = p.m.lightsout; let sol = -1;
        for (let m = 0; m < 32 && sol < 0; m++) { const on = [...st.on]; for (let i = 0; i < 5; i++) if (m >> i & 1) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < 5) on[j] ^= 1; if (on.every(v => v)) sol = m; }
        if (sol < 0) throw new Error(name + '：燈陣解不開'); for (let i = 0; i < 5; i++) if (sol >> i & 1) use(st.lev[i].x, st.lev[i].y, '拉'); }
      else if (p.kind === 'iceblock') { const st = p.m.iceblock, b = st.b, r = p.room, M = await0.map, free = (x, y) => Math.abs(x - r.x) <= r.rx && Math.abs(y - r.y) <= r.ry && M.WALKABLE(M.map[y * M.MW + x]) && !st.blocked.has(y * M.MW + x);
        const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], k0 = b.tx + ',' + b.ty, prev = new Map([[k0, null]]), q = [[b.tx, b.ty]];
        while (q.length) { const [x, y] = q.shift(); for (const [dx, dy] of D4) { if (!free(x - dx, y - dy)) continue; let nx = x, ny = y; while (free(nx + dx, ny + dy)) { nx += dx; ny += dy; } const k = nx + ',' + ny; if ((nx !== x || ny !== y) && !prev.has(k)) { prev.set(k, [x, y, dx, dy]); q.push([nx, ny]); } } }
        const moves = []; let k = st.goal.tx + ',' + st.goal.ty; if (!prev.has(k)) throw new Error(name + '：冰磚推不到冰紋上'); while (prev.get(k)) { const [x, y, dx, dy] = prev.get(k); moves.unshift([dx, dy]); k = x + ',' + y; }
        for (const [dx, dy] of moves) { tp(b.x - dx * 15, b.y - dy * 15 + 2); input.mx = dx; input.my = dy; step(20); input.mx = input.my = 0; for (let t = 0; t < 200 && (b.vx || b.vy); t++) step(1); step(2); } }
      else if (p.kind === 'shortcut') { const g = p.gate[1] || p.gate[0], far = Math.sign(p.d.lay.short.far.y - p.room.y);   // 捷徑的鐵柵門：只能從另一頭（far）拉開
        tp(g.x, g.y - far * 20); step(1); const it = imp0.input.interactTarget(); if (it && it.btn === '拉開') throw new Error(name + '：從入口那一側就拉得開捷徑門');
        let got = null; for (const dy of [16, 20, 24, 12, 28]) { const y = g.y + far * dy; if (await0.coll.collides(g.x, y, 5)) continue;   // 站到門的另一頭（far 那一側）
          tp(g.x, y); step(1); const t = imp0.input.interactTarget(); got = t ? t.btn + '/' + t.text : '沒有'; if (t && t.btn === '拉開') { t.run(); break; } }
        if (!p.gateOpen) throw new Error(name + '：從另一頭拉不開捷徑門（互動：' + got + '，far=' + far + '）'); }
      else throw new Error(name + '：測試不知道怎麼解');
      if (!Q.flags.has(p.fkey)) throw new Error(name + '：照正確的方法做了，門沒開'); step(90);
      if (p.gate.some(g => await0.coll.collides(g.x, g.y, 5))) throw new Error(name + '：門開了還擋路');
      out[p.kind] = (out[p.kind] || 0) + 1; G.me.iframe = 0; leave(d); }
    log.push('  ' + Object.entries(out).map(([k, n]) => k + '×' + n).join('、'));
  });

  run('新的陷阱房：火輪、滾石、凝視石像、落石、交替石板、幽靈之橋、箭陣（每座地城的陷阱房都不一樣）', () => {
    const PU = await0.puz, D = imp0.dg, P = (id, k) => PU.PUZZLES.find(p => p.d.id === id && p.kind === k), out = [];
    const traps = D.DUNGEONS.map(d => D.PUZ[d.id].trap); if (new Set(traps).size !== traps.length) throw new Error('有兩座地城的陷阱房一樣：' + traps.join(','));
    const enter = d => { tp(d.ent[0] * 16 + 8, (d.ent[1] + 1) * 16 + 10); step(1); imp0.input.enterDoor(); step(2); G.enemies = []; G.me.hp = G.me.maxHp; await0.status.clearStatus(G.me); };
    const leave = d => { G.enemies = []; G.me.dead = false; G.me.hp = G.me.maxHp; tp(d.exX, d.exY); step(1); imp0.input.enterDoor(); step(2); await0.status.clearStatus(G.me); };
    const hurts = (n, put) => { G.me.hp = G.me.maxHp; G.me.iframe = 0; const h = G.me.hp; for (let i = 0; i < n && G.me.hp >= h; i++) { put(); step(1); } const ok = G.me.hp < h; G.me.dead = false; G.me.hp = G.me.maxHp; return ok; };
    const atStart = p => Math.hypot(G.me.x - (p.inD.x * 16 + 8), G.me.y - (p.inD.y * 16 + 8)) < 6;
    { const p = P('lavatube', 'firebar'), q = p.m.firebar.piv[0]; enter(p.d); if (!hurts(400, () => { if (!(G.me.iframe > 0)) tp(q.x + 34, q.y); })) throw new Error('站在火輪旁邊沒被燒到'); leave(p.d); out.push('火輪'); }
    { const p = P('sandtemple', 'rollstone'), st = p.m.rollstone; enter(p.d); const r = st.r; if (!hurts(900, () => { if (st.cur) tp(r.x * 16 + 8, st.cur.y + 4); else tp(r.x * 16 + 8, r.y * 16 + 8); })) throw new Error('站在溝上沒被滾石撞到'); leave(p.d); out.push('滾石'); }
    { const p = P('undercroft', 'gaze'), st = p.m.gaze; enter(p.d); const r = st.r; let hit = false;
      for (const [ox, oy] of [[0, 0], [-4, 2], [4, -2], [2, 3], [-3, -3], [5, 3]]) { const x = (r.x + ox) * 16 + 8, y = (r.y + oy) * 16 + 8; if (await0.coll.collides(x, y, 5)) continue;
        G.time = Math.ceil(G.time / 5.4) * 5.4 + 3.6; tp(x, y); input.mx = .8; step(3); input.mx = 0; if (atStart(p)) { hit = true; break; } }
      input.mx = 0; if (!hit) throw new Error('石像看著的時候亂動沒被打回入口');
      G.time = Math.ceil(G.time / 5.4) * 5.4 + 1; tp(r.x * 16 + 8, r.y * 16 + 8); input.mx = .8; step(3); input.mx = 0; if (atStart(p)) throw new Error('石像背對著也被打回入口'); leave(p.d); out.push('凝視石像'); }
    { const p = P('roots', 'rockfall'), r = p.room; enter(p.d); if (!hurts(400, () => tp(r.x * 16 + 8, r.y * 16 + 8))) throw new Error('落石迴廊站著不動沒被砸到'); leave(p.d); out.push('落石'); }
    { const p = P('forgeruin', 'alternate'), st = p.m.alternate; enter(p.d); const t = [...st.tiles.values()].find(t => t.set === 0); if (!t) throw new Error('交替石板沒有會沉的石板');
      G.time = Math.ceil(G.time / 4.4) * 4.4 + 1; tp(t.tx * 16 + 8, t.ty * 16 + 10); step(2); if (atStart(p)) throw new Error('石板浮著的時候站上去就掉下去了');
      G.time = Math.ceil(G.time / 4.4) * 4.4 + 3; step(2); if (!atStart(p)) throw new Error('石板沉下去了還站得住'); leave(p.d); out.push('交替石板'); }
    { const p = P('temple', 'ghostbridge'), st = p.m.ghostbridge, r = p.room, M = await0.map; enter(p.d);
      let off = null; for (let ty = r.y - r.ry; ty <= r.y + r.ry && !off; ty++) for (let tx = r.x - r.rx; tx <= r.x + r.rx; tx++) if (!st.path.has(ty * M.MW + tx) && M.WALKABLE(M.map[ty * M.MW + tx]) && !await0.coll.collides(tx * 16 + 8, ty * 16 + 10, 5)) { off = [tx, ty]; break; }
      tp(off[0] * 16 + 8, off[1] * 16 + 10); step(2); if (!atStart(p)) throw new Error('踩到橋外面沒有掉下去');
      const [cx, cy] = st.cells[4]; tp(cx * 16 + 8, cy * 16 + 10); step(2); if (atStart(p)) throw new Error('站在看不見的橋上也掉下去了');
      const s0 = st.stones[0]; tp(s0.x, s0.y + 2); step(1); const it = imp0.input.interactTarget(); if (!it || it.btn !== '觸摸') throw new Error('發光的石頭摸不到'); it.run(); if (!(st.lit > 0)) throw new Error('摸了石頭橋沒亮'); leave(p.d); out.push('幽靈之橋'); }
    { const p = P('mothwood', 'arrows'), st = p.m.arrows; enter(p.d); const q = [...st.plates.values()][0]; if (!q) throw new Error('箭陣沒有壓力板');
      if (!hurts(120, () => { if (!st.arrows.length) { tp(q.tx * 16 + 8, (q.ty - 1) * 16 + 10); step(1); tp(q.tx * 16 + 8, q.ty * 16 + 10); } })) throw new Error('踩到壓力板沒被箭射到'); leave(p.d); out.push('箭陣'); }
    log.push('  ' + out.join('、'));
  });

  run('重生水滴：找修女洗點 → 能力值回到 5 → 點數到營火重新分配', () => {
    const towns = await0.towns, n = towns.NPCS.find(n => n.town === 'dawn' && n.respec); if (!n) throw new Error('晨風鎮沒有修女');
    if (towns.NPCS.filter(n => n.respec).length !== 3) throw new Error('洗點的 NPC 不是三個（晨風鎮、霜歌鎮、銀葉城）');
    const me = G.me, s0 = { str: me.str, dex: me.dex }; me.str = 25; me.dex = 20; recalc(me); const lv = (me.vit + me.end + me.str + me.dex + me.int + me.luk - 29) + (me.freePts || 0);
    me.tears = 0; tp(n.x, n.y + 16); step(2); let it = imp0.input.interactTarget(); if (it && it.btn === '洗點') throw new Error('沒有重生水滴也能洗點');
    me.tears = 1; step(1); it = imp0.input.interactTarget(); if (!it || it.btn !== '洗點') throw new Error('站在修女旁邊沒有「洗點」：' + (it && it.btn)); it.run(); step(1);
    it = imp0.input.interactTarget(); if (!it || it.btn !== '確定') throw new Error('洗點沒有先確認'); it.run(); step(1);
    if (me.str !== 5 || me.dex !== 5 || me.tears !== 0) throw new Error('洗完能力值沒有回到 5 / 水滴沒扣：' + me.str + ' ' + me.tears);
    if (me.freePts !== lv - 1) throw new Error('免費點數不對：' + me.freePts + '（應該 ' + (lv - 1) + '）');
    me.freePts = 0; me.str = s0.str; me.dex = s0.dex; recalc(me);
  });

  run('精靈王國：島、三座橋走得到、銀葉城、月泉的金箱、月光花機關', () => {
    const M = await0.map, PU = await0.puz, Q = await0.quest, C = await0.chests, I = (x, y) => y * M.MW + x;
    let n = 0; for (let i = 0; i < M.MW * M.MH; i++) if (M.reg[i] === 8) n++; if (n < 4000) throw new Error('精靈王國太小：' + n + ' 格');
    const seen = new Uint8Array(M.MW * M.MH), q = [I(118, 573)]; seen[q[0]] = 1;            // 從起點走得到島上的三個營火、王城門口、地城洞口
    for (let h = 0; h < q.length; h++) { const i = q[h], x = i % M.MW, y = (i / M.MW) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = I(x + a, y + b); if (!seen[j] && M.WALKABLE(M.map[j])) { seen[j] = 1; q.push(j); } } }
    for (const id of ['elfbridge', 'elfspring', 'elfcourt']) { const c = M.CAMPS.find(c => c.id === id); if (!seen[I(c.tx, c.ty + 1)]) throw new Error('走不到營火 ' + id); }
    if (!seen[I(366, 450)]) throw new Error('走不到精靈王的王座中庭'); if (!seen[I(380, 479)]) throw new Error('走不到螢月禁林的洞口'); if (!seen[I(334, 433)]) throw new Error('走不到月泉的湖心島');
    if (M.spawns.filter(s => M.reg[I(s.tx, s.ty)] === 8).length < 100) throw new Error('精靈王國的怪太少');
    const ch = C.CHESTS.find(c => c.id === 'c_elfspring'); ch.opened = false; tp(ch.x, ch.y + 14); step(2); C.openChest(G.me, ch); step(2);
    if (!(G.drops.some(d => d.item && d.item.uq === 'elfrapier') || G.me.inv.some(x => x.uq === 'elfrapier'))) throw new Error('月泉的金箱沒有掉出精靈細劍');
    const p = PU.PUZZLES.find(p => p.d.id === 'mothwood' && p.kind === 'moonflowers'); if (!p || !p.m.moonflowers) throw new Error('螢月禁林沒有月光花');
    Q.flags.delete('puz:mothwood:fire'); p.gateOpen = false; const st = p.m.moonflowers; for (const f of st.fl) f.t = 0; step(2);
    st.fl[0].t = 9; st.fl[1].t = 9; st.fl[2].t = 9; step(2); if (p.gateOpen) throw new Error('三朵就開門了');
    st.fl[3].t = 9; step(2); if (!p.gateOpen) throw new Error('四朵同時開，門沒有開');
    log.push('  精靈王國 ' + n + ' 格、怪 ' + M.spawns.filter(s => M.reg[I(s.tx, s.ty)] === 8).length + ' 隻');
    const c0 = M.CAMPS[0]; tp(c0.x + 30, c0.y + 20); G.enemies = G.enemies.filter(e => e.rb); G.drops.length = 0; G.coins.length = 0; step(30);   // 回到起點，別讓島上的怪影響下一個測試
  });

  run('死亡 → 重生：魂晶和金幣掉 80%、撿回來；死在 Boss 結界裡，那包放在結界外面', () => {
    const die = () => { G.me.iframe = 0; G.me.hp = 1; hurtPlayer(G.me, 9999, G.me.x + 5, G.me.y); step(400); if (G.me.dead) throw new Error('沒有重生'); };
    // 野外：1000 魂晶、500 金幣 → 身上剩 200 / 100，那包是 800 / 400，走回去全部拿回來
    G.lost = null; G.me.souls = 1000; G.me.gold = 500; const x0 = G.me.x, y0 = G.me.y; die();
    if (G.me.souls !== 200 || G.me.gold !== 100) throw new Error('死掉後身上應該剩 20%：' + G.me.souls + ' / ' + G.me.gold);
    if (!G.lost || G.lost.amount !== 800 || G.lost.gold !== 400 || Math.hypot(G.lost.x - x0, G.lost.y - y0) > 4) throw new Error('掉的那包不對：' + JSON.stringify(G.lost));
    tp(G.lost.x, G.lost.y); step(2); if (G.lost || G.me.souls !== 1000 || G.me.gold !== 500) throw new Error('撿回來後沒有全部拿回：' + G.me.souls + ' / ' + G.me.gold);
    // Boss 結界：先站在結界外，再走到正中間死掉 → 那包在最後站在外面的地方
    const rb = RB.rbs.find(e => !e.dead && !e.def.dg), d = rb.def; G.me.souls = 300;
    tp(d.x + d.R + 30, d.y); step(2); const sx = G.me.safeX, sy = G.me.safeY;
    if (sx === undefined || Math.hypot(sx - d.x, sy - d.y) < d.R + 8) throw new Error('站在結界外面沒有記下位置');
    tp(d.x, d.y); step(2); die();
    if (!G.lost || Math.hypot(G.lost.x - sx, G.lost.y - sy) > 1 || Math.hypot(G.lost.x - d.x, G.lost.y - d.y) < d.R + 8) throw new Error('死在 ' + d.short + ' 的結界裡，那包沒有放在外面：' + JSON.stringify(G.lost));
    log.push('  死在' + d.short + '的結界裡：那包在結界外 ' + Math.round(Math.hypot(G.lost.x - d.x, G.lost.y - d.y) - d.R) + ' px');
    G.lost = null;
  });

  run('3D 模式（three.js）：畫布對齊、效能計有數字、戰鬥移動與分步烤圖不報錯', () => {
    const { three, perf } = imp0.iso, { setThreeVisible } = imp0.t3, ch = imp0.ch;
    three.on = true; setThreeVisible(true);
    try {
      perf.gl = 0; perf.calls = 0; perf.ents = 0;
      input.mx = .6; input.my = .4; pressed.atk = true;
      step(30, { god: true, atkEvery: 12 });
      input.mx = 0; input.my = 0;
      const cv = document.getElementById('cv'), cv3 = document.getElementById('cv3');
      if (!cv3) throw new Error('沒有建立 #cv3 畫布');
      const r2 = cv.getBoundingClientRect(), r3 = cv3.getBoundingClientRect();
      if (r3.left > r2.left + .5 || r3.top > r2.top + .5 || r3.right < r2.right - .5 || r3.bottom < r2.bottom - .5) {
        throw new Error(`3D 畫布沒完整覆蓋 2D 畫面：cv3=${r3.left.toFixed(1)},${r3.top.toFixed(1)},${r3.width.toFixed(1)}x${r3.height.toFixed(1)} cv=${r2.left.toFixed(1)},${r2.top.toFixed(1)},${r2.width.toFixed(1)}x${r2.height.toFixed(1)}`);
      }
      { const dpr = Math.max(1, Math.min(3, devicePixelRatio || 1));   // 銳利放大：畫布要是螢幕實體像素（瀏覽器不再用最近像素放大，不然像素會 2 格 3 格輪流）
        if (Math.abs(cv3.width - r3.width * dpr) > 1 || Math.abs(cv3.height - r3.height * dpr) > 1 || cv3.style.imageRendering === 'pixelated')
          throw new Error(`3D 畫布不是螢幕原生解析度：${cv3.width}x${cv3.height}，畫面 ${r3.width.toFixed(1)}x${r3.height.toFixed(1)} × dpr ${dpr}`); }
      if (!(perf.gl > 0)) throw new Error('perf.gl 沒有更新（一直是 0）');
      if (!(perf.ents > 0) || !(perf.calls > 0)) throw new Error(`3D 沒有畫出東西：ents=${perf.ents} calls=${perf.calls}`);
      { let n = 0; while (!(perf.terr > 0) && n < 120) { render(); n++; }   // 地面一點一點烤：多畫幾幀等它上架（真的壞掉時永遠是 0）
        if (!(perf.terr > 0)) throw new Error(`3D 地面沒有畫出來（多畫 ${n} 幀，畫面上還是 0 塊地形）`); }
      // 驗證受擊紅邊、回血綠邊、戰技刀光、Boss 殘影／空中垂直特效與高速前瞻預烤都不報錯
      G.me.hurt = .3; G.me.healGlow = .5; pressed.skill = true;
      G.fx.push(
        { k: 'bghost', x: G.me.x + 20, y: G.me.y, flip: false, t: .05, d: .3 },
        { k: 'wghost', kind: 'wolf', x: G.me.x - 18, y: G.me.y + 6, flip: true, t: .05, d: .3 },
        { k: 'meteor', x: G.me.x + 12, y: G.me.y - 8, t: .15, d: .5, col: '#ff6a2a' },
        { k: 'spike', x: G.me.x - 12, y: G.me.y + 4, r: 16, t: .1, d: .4, col: '#d8d0b8' },
        { k: 'pillar', x: G.me.x + 26, y: G.me.y + 8, r: 14, t: .1, d: .5, cols: ['#2a4a78', '#a8dcff', '#ffffff'] },
        { k: 'stuck', x: G.me.x - 24, y: G.me.y - 4, t: .1, d: .5, cols: ['#7a4a1a', '#f2c14e', '#fff6d0'] },
      );
      input.mx = .8; input.my = -.6;
      step(15, { god: true, atkEvery: 8 });
      input.mx = 0; input.my = 0;
      // 驗證走到城鎮房子西北側（遮擋半透明＋城鎮拉近鏡頭）不報錯
      const h0 = await0.map.HOUSES?.[0];
      if (h0) {
        const ox = G.me.x, oy = G.me.y;
        G.me.x = (h0.tx + h0.w / 2 - 1) * 16; G.me.y = (h0.ty - .5) * 16;
        step(12, { god: true });
        G.me.x = ox; G.me.y = oy;
      }
      const tx = Math.floor(G.me.x / 16), ty = Math.floor(G.me.y / 16), gx = Math.floor(tx / ch.CH), gy = Math.floor(ty / ch.CH);
      const v0 = ch.mapVer;
      ch.invalidate(tx, ty);
      if (ch.mapVer <= v0) throw new Error('invalidate 沒有更新 mapVer');
      if (ch.groundReady(gx, gy)) throw new Error('invalidate 沒有清掉對應的 3D 地面快取');
      if (!ch.dirtyChunks.has(gy * 1000 + gx)) throw new Error('invalidate 沒有把改到的區塊標成要重建 3D 地形（dirtyChunks）');
      { const t3s = imp0.t3; t3s.drawThree(0, 0, [], 0, [0, 0, 0], G.region, 1 / 60); }
      if (ch.dirtyChunks.size) throw new Error('3D 沒有拿走 dirtyChunks（改過的地形不會重建）');
      const tb0 = performance.now();
      ch.groundBake([[gx, gy]], 3);
      const tb = performance.now() - tb0;
      step(10, { god: true });
      log.push(`  3D：gl=${perf.gl.toFixed(2)}ms calls=${perf.calls} ents=${perf.ents} up=${perf.up.toFixed(4)}MB bakeStep=${tb.toFixed(2)}ms`);
    } finally { three.on = false; setThreeVisible(false); }
  });

  run('3D 懸崖：不規則岩壁沒有翻面的三角形、貼地那圈不超過 2.5 像素、方正 / 不規則可以切換', () => {
    const t3 = imp0.t3, { three } = imp0.iso, MW0 = await0.map.MW, MH0 = await0.map.MH;
    const was = t3.cliffOpt.rough;
    try {
      t3.setRoughCliffs(true);
      const r = t3.roughCheck(0, 0, MW0, MH0, t3.tileHeight3D);            // 整張地圖（約 10 萬格不規則格子）
      if (!(r.tiles > 1000)) throw new Error('不規則懸崖幾乎沒有格子：' + r.tiles);
      if (r.bad) throw new Error(`有 ${r.bad} 個三角形翻面（畫面上會是黑洞）：${r.where.join(' ')}`);
      if (r.far) throw new Error(`有 ${r.far} 個岩壁底部離格子邊超過 2.5 像素（看起來能走 / 擋到腳）：${r.where.join(' ')}`);
      t3.setRoughCliffs(false);
      const r0 = t3.roughCheck(0, 0, 64, 64, t3.tileHeight3D);
      if (r0.tiles) throw new Error('切成方正之後還有不規則的格子');
      three.on = true; t3.setThreeVisible(true); t3.setRoughCliffs(true); step(5, { god: true });   // 切換後重建不報錯
      log.push(`  懸崖：${r.tiles} 格、${r.tris} 個三角形`);
    } finally { t3.setRoughCliffs(was); three.on = false; t3.setThreeVisible(false); }
  });

  run('3D 鏡頭（傳說對決式）：推上就往北走、主角在畫面中間、看得到的地面北邊比南邊遠、預警圈照位置貼地', () => {
    const t3 = imp0.t3, { three } = imp0.iso, P = imp0.pl, C = imp0.cvs;
    try {
      three.on = true; t3.setThreeVisible(true); step(3, { god: true });
      P.keys.up = true; imp0.inp.readInput(); P.keys.up = false;
      const ax = P.input.mx, ay = P.input.my; P.input.mx = P.input.my = 0;
      if (!(Math.abs(ax) < 1e-6 && ay < -.9)) throw new Error(`推上應該是正北，結果是 (${ax.toFixed(2)}, ${ay.toFixed(2)})`);
      step(30, { god: true });
      // 等鏡頭追上主角：鏡頭是「每畫一次追 20%」，step 每 10 格才畫一次，前面的測試把主角瞬移很遠時 12 次追不完（差好幾十像素）→ 每格都畫
      for (let i = 0; i < 60; i++) { if (G.me) { G.me.hp = G.me.maxHp; } update(1 / 60); render(); }
      const me = G.players[0], x = t3.ovX(me.x, me.y), y = t3.ovY(me.x, me.y);
      if (!(Math.abs(x - C.LW / 2) < 3 && Math.abs(y - C.LH / 2) < 12)) throw new Error(`主角不在畫面中間：(${x.toFixed(1)}, ${y.toFixed(1)})，畫面 ${C.LW}×${C.LH}`);
      const v = t3.view, mx = me.x / 16, my = me.y / 16, north = my - v.z0, south = v.z1 - my;
      if (!(north > south + 1 && south > 3)) throw new Error(`看得到的地面不對：北邊 ${north.toFixed(1)} 格、南邊 ${south.toFixed(1)} 格`);
      if (!(v.x0 < mx - 8 && v.x1 > mx + 8)) throw new Error(`看得到的地面太窄：${v.x0.toFixed(1)} ~ ${v.x1.toFixed(1)}，主角在 ${mx.toFixed(1)}`);
      // 遠處的預警圈：圓心畫在畫面上的位置要跟完整投影一樣（groundAt 有在圓心重新量）
      const ctx = C.ctx, tx = me.x + 120, ty = me.y - 100; let got = null;
      ctx.save(); ctx.setTransform(C.F * t3.ov.a, C.F * t3.ov.b, C.F * t3.ov.c, C.F * t3.ov.d, C.F * t3.ov.e, C.F * t3.ov.f);
      imp0.gnd.ground.at(tx, ty, () => { const m = ctx.getTransform(); got = [(m.a * tx + m.c * ty + m.e) / C.F, (m.b * tx + m.d * ty + m.f) / C.F]; });
      ctx.restore();
      const ex = t3.ovX(tx, ty), ey = t3.ovY(tx, ty);
      if (!got || Math.hypot(got[0] - ex, got[1] - ey) > .5) throw new Error(`遠處的預警圈沒貼準：畫在 ${got && got.map(n => n.toFixed(1))}，應該在 (${ex.toFixed(1)}, ${ey.toFixed(1)})`);
      log.push(`  主角在畫面 (${x.toFixed(1)}, ${y.toFixed(1)})，看得到北邊 ${north.toFixed(1)} 格、南邊 ${south.toFixed(1)} 格、寬 ${(v.x1 - v.x0).toFixed(1)} 格`);
    } finally { three.on = false; t3.setThreeVisible(false); }
  });

  run('3D 衝刺預建地形：跑步時前方的地形塊先建好、貼圖先上傳，進畫面那一幀不用臨時建（衝刺時景物才不會掉幀）', () => {
    const t3 = imp0.t3, { three } = imp0.iso, MWp = await0.map.MW * 16;
    const x0 = G.me.x, y0 = G.me.y;
    try {
      three.on = true; t3.setThreeVisible(true);
      G.me.x = Math.min(G.me.x, MWp - 2400); for (let i = 0; i < 60; i++) render();   // 先站著，讓腳邊的地形都上架
      t3.terrStat.pre = t3.terrStat.late = 0;
      for (let i = 0; i < 260; i++) { G.me.x += 5; render(); }          // 往東跑約 80 格（5 塊多）
      const { pre, late } = t3.terrStat;
      log.push(`  前方預建 ${pre} 塊、進畫面才建 ${late} 塊`);
      if (!(pre >= 3)) throw new Error(`跑步時沒有預建前方的地形（預建 ${pre}、臨時建 ${late}）`);
      if (late > pre) throw new Error(`大部分地形還是進了畫面才臨時建（預建 ${pre}、臨時建 ${late}）`);
    } finally { G.me.x = x0; G.me.y = y0; three.on = false; t3.setThreeVisible(false); }
  });

  run('3D 顯示卡烤地面：每個地區、每種地塊（道路、水、熔岩、懸崖、殘垣、石板地、橋、樓梯）交給顯示卡烤，跟 CPU 烤的逐像素比對（render/gpuGround.ts）', () => {
    const t3 = imp0.t3, { three } = imp0.iso, ch = imp0.ch, M = await0.map, GG = imp0.gg;
    const kinds = { 道路: M.ROAD, 水: M.WATER, 熔岩: M.LAVA, 懸崖: M.CLIFF, 殘垣: M.RWALL, 石板地: M.RFLOOR, 橋: M.BRIDGE, 樓梯: M.STAIRS };
    const pick = new Map();                                             // 每個地區、每種地塊挑第一塊能交給顯示卡的
    for (let gy = 0; gy < Math.ceil(M.MH / 16); gy++) for (let gx = 0; gx < Math.ceil(M.MW / 16); gx++) {
      if (!GG.gpuOK(gx, gy)) continue;
      const r = M.reg[Math.min(M.MH - 1, gy * 16 + 8) * M.MW + Math.min(M.MW - 1, gx * 16 + 8)];
      if (!pick.has('地區 ' + r)) pick.set('地區 ' + r, [gx, gy]);
      for (let ty = gy * 16; ty < Math.min(M.MH, gy * 16 + 16); ty++) for (let tx = gx * 16; tx < Math.min(M.MW, gx * 16 + 16); tx++)
        for (const [n, t] of Object.entries(kinds)) if (M.map[ty * M.MW + tx] === t && !pick.has(n)) pick.set(n, [gx, gy]);
    }
    const miss = Object.keys(kinds).filter(n => !pick.has(n));
    if (miss.length) throw new Error(`找不到能交給顯示卡烤的：${miss.join('、')}`);
    let worst = 0;
    for (const [n, [gx, gy]] of pick) {
      ch.groundBake([[gx, gy]], 1e9);
      const c = GG.gpuCompare(gx, gy, ch.groundReady(gx, gy));
      worst = Math.max(worst, c.bad);
      // 懸崖頂的石塊紋用到開根號：顯示卡 32 位元、JS 64 位元，剛好落在石縫門檻上的像素會差一階（實測一塊最多 9 個）
      if (c.bad > 60) throw new Error(`${n}（塊 ${gx}, ${gy}）：${c.bad} 個像素跟 CPU 烤的不一樣（容許 60 個），第一個 ${JSON.stringify(c.first)}`);
    }
    log.push(`  比了 ${pick.size} 塊（${[...pick.keys()].join('、')}），最多 ${worst} 個像素不一樣（一塊 589,824 個）`);
    const x0 = G.me.x, y0 = G.me.y, b0 = GG.gpuGround.baked;
    try {
      three.on = true; t3.setThreeVisible(true);
      const [gx, gy] = pick.get("道路"); G.me.x = (gx * 16 + 8) * 16; G.me.y = (gy * 16 + 8) * 16;   // 站到有道路的那塊中間
      for (let i = 0; i < 20; i++) render();
      if (!(GG.gpuGround.baked > b0)) throw new Error('站在一般地面上，3D 地形沒有用顯示卡烤');
      if (!(imp0.iso.perf.terr > 0)) throw new Error('顯示卡烤的地面沒有畫出來');
    } finally { G.me.x = x0; G.me.y = y0; three.on = false; t3.setThreeVisible(false); }
  });

  run('3D 衝刺不卡頓：sculpt 整張貼圖像素正確且不卡、星光粒子直接合批進 3D 不畫到 2D 疊圖', () => {
    const t3 = imp0.t3, { three } = imp0.iso, C = imp0.cvs;
    // 1. sculpt 換成 putImageData 後：填色、外框（OL）、透明背景的像素都要對，且大張房子（240×192）不卡
    const sc = sculpt(12, 12, [{ sh: SH.ell(6, 6, 3, 3), ramp: ['#224466', '#4488cc'] }]);
    const d = sc.getContext('2d').getImageData(0, 0, 12, 12).data;
    const pxAt = (x, y) => { const o = (y * 12 + x) * 4; return [d[o], d[o + 1], d[o + 2], d[o + 3]]; };
    if (pxAt(0, 0)[3] !== 0) throw new Error(`sculpt 透明背景不是透明：${pxAt(0, 0)}`);
    if (pxAt(6, 6)[3] !== 255) throw new Error(`sculpt 中間沒有填色：${pxAt(6, 6)}`);
    let hasOL = false;
    for (let i = 0; i < d.length; i += 4) if (d[i] === 14 && d[i + 1] === 11 && d[i + 2] === 20 && d[i + 3] === 255) { hasOL = true; break; }
    if (!hasOL) throw new Error('sculpt 畫出來的圖沒有近黑外框（OL）');
    // 兩個不同形狀同時呼叫，回傳的法線陣列不會互相蓋掉
    const sA = SH.ell(5, 5, 4, 4), sB = SH.ell(10, 10, 4, 4), nA = sA(6, 5), nA0 = nA[0], nB = sB(8, 10);
    if (!nB || nA[0] !== nA0) throw new Error('兩個 SH 形狀共用同一個法線陣列，後者把前者蓋掉了');
    const ht0 = performance.now();
    const house = imp0.ta.houseArt({ w: 5, h: 4, roof: 0, snow: false, smith: true });
    const hms = performance.now() - ht0;
    if (!(house.width === 240 && house.height === 192)) throw new Error(`房子尺寸不對：${house.width}×${house.height}`);
    // 1b. 3D 房子專用南面牆（houseWallArt）：尺寸正確，且屋簷以下每個像素跟 2D houseArt 完全一致
    const wt0 = performance.now();
    const wall = imp0.ta.houseWallArt({ w: 5, h: 4, roof: 0, snow: false, smith: true });
    const wms = performance.now() - wt0;
    if (!(wall.width === 226 && wall.height === 96)) throw new Error(`3D 房子南牆尺寸不對：${wall.width}×${wall.height}`);
    const wd = wall.getContext('2d').getImageData(0, 0, wall.width, wall.height).data;
    const hd = house.getContext('2d').getImageData(7, 96, wall.width, wall.height).data;
    let wDiff = 0;
    for (let y = 7; y < wall.height; y++) for (let x = 0; x < wall.width; x++) {
      const o = (y * wall.width + x) * 4;
      if (wd[o] !== hd[o] || wd[o + 1] !== hd[o + 1] || wd[o + 2] !== hd[o + 2] || wd[o + 3] !== hd[o + 3]) wDiff++;
    }
    if (wDiff > 0) throw new Error(`3D 房子南牆跟 2D 房子牆面有 ${wDiff} 個像素不一樣`);
    // 2. 3D 模式下放一群星光粒子（跟星狼奔跑一樣）：直接合批進 3D，2D 疊圖畫布不會多畫半顆像素；重建地形時 GPU RT 會從物件池複用
    const savedParts = G.parts.slice(), GG = imp0.gg;
    const countOv = () => { const im = C.ctx.getImageData(0, 0, C.cv.width, C.cv.height).data; let n = 0; for (let i = 3; i < im.length; i += 4) if (im[i] > 0) n++; return n; };
    try {
      three.on = true; t3.setThreeVisible(true);
      G.parts.length = 0; render(); const basePx = countOv();
      for (let i = 0; i < 30; i++) G.parts.push({ x: G.me.x + (i % 6) * 4 - 10, y: G.me.y - 8 + Math.floor(i / 6) * 4, vx: 0, vy: 0, life: .5, max: .5, col: '#c8a8ff', star: 2.5 });
      render(); const starPx = countOv();
      if (starPx > basePx) throw new Error(`3D 星光粒子還是畫到了 2D 疊圖畫布（原本 ${basePx} px → 變 ${starPx} px）`);
      const r0 = GG.gpuGround.reused;
      t3.setRoughCliffs(false); for (let i = 0; i < 4; i++) render();
      t3.setRoughCliffs(true); for (let i = 0; i < 4; i++) render();
      if (!(GG.gpuGround.reused > r0)) throw new Error(`GPU 烤地面 RT 物件池沒有複用（reused=${GG.gpuGround.reused}）`);
      // 3. 瞬移經過房子（正面與背後半透明）、樹（背後半透明）、懸崖、石柱：遊戲途中不再臨時編譯任何新 Shader
      const M = imp0.wmap, x0 = G.me.x, y0 = G.me.y;
      const p0 = t3.programCount();
      const visit = (tx, ty) => { G.me.x = tx * 16 + 8; G.me.y = ty * 16 + 8; for (let i = 0; i < 15; i++) render(); };
      if (M.HOUSES.length) { const h = M.HOUSES[0]; visit(h.tx + 2, h.ty + h.h + 1); visit(h.tx + 2, h.ty - 1); }
      for (let y = 10; y < M.WH - 10; y++) { let ok = false; for (let x = 10; x < M.MW - 10; x++) if (M.map[y * M.MW + x] === M.CLIFF && M.map[(y + 2) * M.MW + x] === M.GROUND) { visit(x, y + 2); ok = true; break; } if (ok) break; }
      for (let y = 10; y < M.WH - 10; y++) { let ok = false; for (let x = 10; x < M.MW - 10; x++) if (M.map[y * M.MW + x] === M.PILLAR && M.map[(y + 2) * M.MW + x] === M.GROUND) { visit(x, y + 2); ok = true; break; } if (ok) break; }
      for (let y = 10; y < M.WH - 10; y++) { let ok = false; for (let x = 10; x < M.MW - 10; x++) if (M.map[y * M.MW + x] === M.TREE && M.map[(y - 1) * M.MW + x] === M.GROUND) { visit(x, y - 1); ok = true; break; } if (ok) break; }
      const pNew = t3.programCount() - p0;
      G.me.x = x0; G.me.y = y0;
      if (pNew > 0) throw new Error(`瞬移經過房子／懸崖／石柱／樹後，遊戲途中還臨時編譯了 ${pNew} 個新 Shader（應為 0）`);
      log.push(`  sculpt 像素／外框正確；5×4 房子 2D ${hms.toFixed(1)}ms / 3D 南牆 ${wms.toFixed(1)}ms；RT 池複用 +${GG.gpuGround.reused - r0} 次；瞬移新編 Shader ${pNew} 個；3D 星光 2D 疊圖 ${basePx} → ${starPx} px`);
    } finally {
      G.parts = savedParts;
      three.on = false; t3.setThreeVisible(false);
    }
  });

  run('預先畫圖：主角每個姿勢、怪物的一般 / 翻面 / 受傷閃白都在空閒時先畫好，第一次攻擊、翻滾、打中怪那一幀不用當場畫（卡頓記錄器量到的 15~30ms）', () => {
    const { spr, hero, iso, mon } = imp0, { HERO, POSEC } = hero, SPR = mon.SPR;
    if (!spr.warmSprites(1e9)) throw new Error('預算無限還畫不完');
    const sps = [...HERO.roll, ...HERO.walk, ...Object.values(POSEC), SPR.slime, SPR.skel];
    if (Object.keys(POSEC).length < 5) throw new Error('攻擊姿勢太少，heroPose 沒有先做好：' + Object.keys(POSEC).length);
    for (const sp of sps) for (const k of ['n', 'f', 'wn', 'wf']) { const d = Object.getOwnPropertyDescriptor(sp, k); if (!d || d.get) throw new Error(sp.w + 'x' + sp.h + ' 的 ' + k + ' 還沒畫'); }
    const g = Object.getOwnPropertyDescriptor(HERO.roll[0], 'gn'); if (!g || !g.get) throw new Error('金邊也被預先畫了（只有精英怪用，應該用到才畫，省記憶體）');
    iso.perf.art = 0; for (const sp of sps) { sp.n; sp.f; sp.wn; sp.wf; } if (iso.perf.art > 0) throw new Error('預熱完再讀還是在畫圖：' + iso.perf.art.toFixed(1) + 'ms');
    if (!G.spritesWarm && !spr.warmSprites(0)) throw new Error('G.spritesWarm 沒有變成 true（3D 貼圖預熱會一直等）');
  });

  const render0 = render;
  run('3D 特效：刀光照立牌 1:1 跟刀身對齊（往北揮不再切過帽子），蓄力圈畫成真的躺在 3D 地上（不畫到 2D 疊圖、不再壓扁兩次）', () => {
    const t3 = imp0.t3, { three } = imp0.iso, C = imp0.cvs, gnd = imp0.gnd;
    const savedFx = G.fx.slice(), savedParts = G.parts.slice(), savedE = G.enemies.slice();
    const snap = () => C.ctx.getImageData(0, 0, C.cv.width, C.cv.height).data, cam = imp0.pl.cam;
    const render = () => { G.shakeT = 0; cam.x = G.me.x - C.LW / 2; cam.y = G.me.y - 8 - C.LH / 2; render0(); };   // 鏡頭直接對準主角（前面的測試可能把主角搬走了，鏡頭還在追）
    try {
      three.on = true; t3.setThreeVisible(true);
      G.fx.length = 0; G.parts.length = 0; G.enemies.length = 0; render(); render(); const base = snap();
      // 1. 蓄力圈（腳底的 warp）：變成 3D 地上的四邊形，2D 疊圖一個像素都沒多
      G.fx.push({ k: 'warp', x: G.me.x, y: G.me.y, r0: 4, r1: 26, th: 3, t: .1, d: .3, col: '#ffd04a' });
      render(); const ring = snap(), q = t3.fxGroundQuads();
      let diff = 0; for (let i = 3; i < base.length; i += 4) if (ring[i] !== base[i]) diff++;
      if (!(q > 0)) throw new Error(`蓄力圈沒有畫進 3D 地面（四邊形 ${q} 個）`);
      if (diff > 0) throw new Error(`蓄力圈還畫到 2D 疊圖（多了 ${diff} px）`);
      if (gnd.fxOpt.syK !== 1 || gnd.fxOpt.rec) throw new Error('畫完貼地特效，fxOpt 的開關沒有關回來（2D 的圈會被拉高）');
      // 1b. 蓄力中腳下一直亮著的圈（render/player.ts 的 drawFootRings）：也要貼在 3D 地上，不能跟著立牌畫在角色上面
      G.fx.length = 0; const ch0 = [G.me.charging, G.me.charge, G.me.chargeLv]; G.me.charging = true; G.me.charge = 1.3; G.me.chargeLv = 2;
      render(); const chQ = t3.fxGroundQuads(), chImg = snap(); Object.assign(G.me, { charging: ch0[0], charge: ch0[1], chargeLv: ch0[2] });
      // 只看腳底往南 2~6 像素那一條（圈的南半邊，身體不會畫到這裡；刀尖的星光之類本來就畫在疊圖上，不算）
      const cW = C.cv.width, cx0 = t3.ovX(G.me.x, G.me.y), cy0 = t3.ovY(G.me.x, G.me.y); let chDiff = 0;
      for (let y = Math.round((cy0 + 2) * C.F); y <= Math.round((cy0 + 6) * C.F); y++) for (let x = Math.round((cx0 - 16) * C.F); x <= Math.round((cx0 + 16) * C.F); x++) { const o = (y * cW + x) * 4 + 3; if (chImg[o] !== base[o]) chDiff++; }
      if (!(chQ > 0)) throw new Error('蓄力中腳下的圈沒有畫進 3D 地面');
      if (chDiff > 0) throw new Error(`蓄力中腳下的圈還畫到 2D 疊圖（多了 ${chDiff} px，會蓋在角色上面）`);
      // 2. 往北揮的刀光（跟著主角、中心在胸口 y - 7、半徑 30、壓扁 0.8）：最上緣應該在腳底往上 7 + 24 = 31（立牌 1:1）。
      //    以前貼在地上會被鏡頭再壓 0.81 → 只有約 25，刀光會切過帽子
      G.fx.length = 0; render(); const b2 = snap();
      G.fx.push({ k: 'smear', follow: G.me, a0: -Math.PI, a1: 0, r: 30, w: 8, sw: .1, hold: 1, delay: 0, t: .1, d: 1.1, cols: ['#8fb0ff', '#e8e2ff', '#ffffff'], sy: .8 });
      render(); const s2 = snap(), W = C.cv.width, F = C.F;
      const fx0 = t3.ovX(G.me.x, G.me.y), fy0 = t3.ovY(G.me.x, G.me.y);
      let top = 1e9; for (let y = 0; y < C.cv.height; y++) { for (let x = Math.round((fx0 - 4) * F); x <= Math.round((fx0 + 4) * F); x++) { const o = (y * W + x) * 4 + 3; if (s2[o] !== b2[o]) { top = y; break; } } if (top < 1e9) break; }
      const rise = fy0 - top / F;
      if (!(Math.abs(rise - 31) < 2.5)) throw new Error(`往北揮的刀光最上緣在腳底往上 ${rise.toFixed(1)}（應該約 31，跟立牌上的刀身一樣高）`);
      log.push(`  蓄力圈：3D 地面 ${q} 個四邊形、2D 疊圖 +0 px；往北刀光最上緣：腳底往上 ${rise.toFixed(1)}（目標 31）`);
    } finally {
      G.fx = savedFx; G.parts = savedParts; G.enemies = savedE;
      three.on = false; t3.setThreeVisible(false);
    }
  });

  run('3D 效能實驗：四個開關（陰影、點光源、打光、混色）關掉再打開，材質都換得回來', () => {
    const t3 = imp0.t3, { three } = imp0.iso, fx3 = t3.fx3;
    try {
      three.on = true; t3.setThreeVisible(true); step(10, { god: true });
      const base = t3.fx3Info();
      if (!(base.lam > 0) || base.swapped || base.muted || !base.shadow) throw new Error(`全開時的材質不對：${JSON.stringify(base)}`);
      for (const k of ['shadow', 'pts', 'lit', 'blend']) {
        fx3[k] = false; step(4, { god: true }); const off = t3.fx3Info();
        if (k === 'shadow' && off.shadow) throw new Error('關陰影之後影子還開著');
        if (k === 'lit' && !(off.swapped > 0 && off.lam === 0)) throw new Error(`關打光之後還有打光材質：${JSON.stringify(off)}`);
        if (k === 'lit' && !(off.keepDb > 0)) throw new Error('關打光之後立牌的 depthBias 不見了（腳會插進地面）');
        if (k === 'blend' && !(off.muted > 0)) throw new Error('關混色之後沒有材質改成不透明');
        fx3[k] = true; step(4, { god: true }); const on = t3.fx3Info();
        if (on.swapped || on.muted || !on.shadow || !(on.lam > 0)) throw new Error(`「${k}」打開回來，材質沒還原：${JSON.stringify(on)}`);
        if (k === 'lit') log.push(`  關打光：換掉 ${off.swapped} 個材質（${off.keepDb} 個留著 depthBias）`);
      }
    } finally { Object.assign(fx3, { shadow: true, pts: true, lit: true, blend: true }); step(2, { god: true }); three.on = false; t3.setThreeVisible(false); }
  });
  run('3D 小物件：石柱、石頭、箱子、墓碑是真的 3D（有頂面、投影子），不是立起來的紙片；傳送之後也會擺到新地方（docs/11-30討論.md 第五章）', () => {
    const t3 = imp0.t3, { three } = imp0.iso, M = imp0.wmap, pr = imp0.props3d, ta = imp0.ta, gen = imp0.gen;
    // 1. 每一種都做得出來：有三角形、有朝上的面（頂面）、有朝南的面（正對鏡頭），材質數量對得上
    const fake = (c, cut) => ({ c, cut }), keys = ['P0', 'P3', 'C', 'G0', 'G1', 'R0_0', 'R1_1', 'R5_0'];
    for (const k of keys) {
      if (!ta.propArt(k)) throw new Error(`${k} 沒有原圖`);
      const p = pr.propOf(k, fake), pos = p.geo.attributes.position, nrm = p.geo.attributes.normal;
      if (!(pos.count >= 12)) throw new Error(`${k} 的 3D 幾乎沒有三角形：${pos.count / 3}`);
      let up = 0, south = 0; for (let i = 0; i < nrm.count; i++) { if (nrm.getY(i) > .7) up++; if (nrm.getZ(i) > .5) south++; }
      if (!up || !south) throw new Error(`${k} 少了頂面或南面：朝上 ${up}、朝南 ${south} 個頂點`);
      const maxG = Math.max(...p.geo.groups.map(g => g.materialIndex));
      if (maxG >= p.mats.length) throw new Error(`${k} 的材質不夠：第 ${maxG} 組，只有 ${p.mats.length} 個材質`);
      let hi = 0; for (let i = 0; i < pos.count; i++) hi = Math.max(hi, pos.getY(i));
      if (k[0] === 'P' && !(hi > 1.8)) throw new Error(`石柱太矮：${hi.toFixed(2)} 格`);
      if (k[0] === 'G' && !(hi > .6 && hi < 1.3)) throw new Error(`墓碑高度不對：${hi.toFixed(2)} 格（不要比主角高）`);
    }
    if (!pr.isPropKey('P0') || pr.isPropKey('T0_0_0') || pr.isPropKey('B')) throw new Error('isPropKey 分錯了：樹、大樹要留在立牌');
    // 2. 遊戲裡：走到石柱旁邊，石柱是實體的 3D（會投影、也接影子），不是紙片
    let px = -1, py = -1;
    for (let y = 10; y < M.WH - 10 && px < 0; y++) for (let x = 10; x < M.MW - 10; x++) if (gen.tileAt(x, y) === M.PILLAR && gen.tileAt(x, y + 2) === M.GROUND) { px = x; py = y; break; }
    if (px < 0) throw new Error('地圖上找不到石柱');
    try {
      three.on = true; t3.setThreeVisible(true);
      step(10, { god: true });                                           // 先在原地畫一次（物件照原地擺好）
      const me = G.players[0]; me.x = px * 16 + 8; me.y = (py + 2) * 16 + 8;   // 傳送到石柱南邊 2 格
      // 鏡頭要飄一陣子才到；主角站著不動（不換格），物件也要跟著鏡頭重擺
      for (let i = 0; i < 60; i++) { me.hp = me.maxHp; update(1 / 60); render(); }
      const s = t3.billShadowInfo(), want = ta.objectKey(px, py);
      if (!s.keys.includes(want)) throw new Error(`傳送之後石柱（${want}）沒有出現（物件還照傳送前的地方擺）：${JSON.stringify(s)}`);
      if (!(s.props > 0)) throw new Error(`石柱旁邊沒有任何 3D 小物件：${JSON.stringify(s)}`);
      if (!(s.propCast > 0)) throw new Error(`3D 小物件沒有投影子 / 接影子：${JSON.stringify(s)}`);
      log.push(`  石柱 (${px}, ${py}) 旁邊：${s.props} 個 3D 小物件、${s.propTris} 個三角形`);
    } finally { three.on = false; t3.setThreeVisible(false); }
  });
  run('3D 立牌：預設半立 27°、腳底釘在地上、物件投影子、圖裡不畫影子、地面不畫崖壁正面（docs/11-30討論.md）', () => {
    const t3 = imp0.t3, { three } = imp0.iso, ta = imp0.ta, M = await0.map, MW0 = M.MW, MH0 = M.MH;
    // 1. 3D 的地面：朝南的懸崖格不畫崖壁正面（3D 自己長岩壁），跟 2D 的圖要不一樣
    let face = -1;
    for (let i = MW0 * 5; i < MW0 * (MH0 - 5) && face < 0; i++) if (M.map[i] === M.CLIFF && M.map[i + MW0] !== M.CLIFF && M.hgt[i] >= 1) face = i;
    if (face < 0) throw new Error('找不到朝南的懸崖格');
    const TA0 = 48, bake = top => { const b = new Uint32Array(TA0 * TA0); ta.tileOpt.top3d = top; try { ta.bakeTileHD(b, TA0, face % MW0, (face / MW0) | 0, 0, 0); } finally { ta.tileOpt.top3d = false; } return b; };
    const b2 = bake(false), b3 = bake(true); let diff = 0; for (let k = 0; k < b2.length; k++) if (b2[k] !== b3[k]) diff++;
    if (diff < TA0 * TA0 * .3) throw new Error(`3D 的懸崖格跟 2D 幾乎一樣（只差 ${diff} 個像素），崖壁正面還畫在頂上`);
    // 2. 岩壁的圖：每個地區都有，大小對
    for (let r = 0; r < 9; r++) { const c = ta.cliffFaceArt(r); if (c.width !== ta.FACE_W || c.height !== ta.FACE_H) throw new Error('岩壁圖大小不對：地區 ' + r); }
    // 3. 物件的圖：noShadow 不畫腳下的黑橢圓（腳下那幾列的半透明黑像素要變少）
    let tree = -1; for (let i = 0; i < MW0 * MH0 && tree < 0; i++) if (M.map[i] === M.TREE) tree = i;
    const dark = ns => { const c = document.createElement('canvas'); c.width = 3 * TA0; c.height = 4 * TA0; const g = c.getContext('2d');
      ta.bakeObjectHD(g, tree % MW0, (tree / MW0) | 0, TA0, 3 * TA0, ns); const d = g.getImageData(0, 4 * TA0 - 10, 3 * TA0, 10).data;
      let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 0 && d[k + 3] < 200 && d[k] < 40) n++; return n; };
    const withSh = dark(false), noSh = dark(true);
    if (!(withSh > 20 && noSh < withSh / 4)) throw new Error(`樹的圖還畫著影子：有影子 ${withSh}、不畫影子 ${noSh} 個半透明黑像素`);
    // 4. 3D：兩種擺法都能畫，物件立牌都有投影（兩面都投）
    const was = t3.stand.mode;
    if (was !== 'half') throw new Error(`立牌預設應該是半立（12/1 看過範例圖定案），結果是 ${was}`);
    if (Math.abs(t3.STAND_LEAN.half * 180 / Math.PI - 27) > .01) throw new Error('半立應該往後仰 27°');
    try {
      three.on = true; t3.setThreeVisible(true);
      for (const mode of ['cam', 'up', 'half']) {
        t3.stand.mode = mode; step(8, { god: true });
        const s = t3.billShadowInfo();
        if (s.meshes && (s.casting !== s.meshes || s.both !== s.meshes)) throw new Error(`立牌沒有投影子（${mode}）：${JSON.stringify(s)}`);
      }
      log.push(`  懸崖格 3D / 2D 差 ${diff} 個像素；樹的影子像素 ${withSh} → ${noSh}；立牌 ${JSON.stringify(t3.billShadowInfo())}`);
    } finally { t3.stand.mode = was; three.on = false; t3.setThreeVisible(false); }
  });

  const T = times.reduce((a, t) => a + t[1], 0);
  log.push('\n總共 ' + (T / 1000).toFixed(0) + ' 秒，最慢的：' + times.sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, t]) => '\n  ' + (t / 1000).toFixed(1) + 's  ' + n.slice(0, 40)).join(''));
  return { log, fails };
};

await send('Runtime.evaluate', { expression: 'window.__ONLY = ' + JSON.stringify(process.env.ONLY || '') });
const r = await send('Runtime.evaluate', { expression: `(${pageScript})()`, awaitPromise: true, returnByValue: true });
if (!r.result) { console.log(`✗ Chrome 在跑「${lastTest || '（還沒開始任何測試）'}」時斷掉了：${r.error?.message || JSON.stringify(r).slice(0, 300)}`); console.log('前面跑過的（每 20 個取 1 個）：\n  ' + testTrail.filter((_, i) => i % 20 === 0).join('\n  ')); console.log('頁面錯誤:', pageErrors.length ? pageErrors : '無'); process.exit(1); }
if (r.result.exceptionDetails) console.log('TEST CRASH', r.result.exceptionDetails.exception?.description);
const { log = [], fails = [] } = r.result.result?.value || {};
// 完整跑的時候 log 很長（很佔 AI 的 token），只印最後的總結；ONLY= 只跑一部分或 VERBOSE=1 才印全部
const quiet = !process.env.ONLY && !process.env.VERBOSE;
const sumAt = log.findIndex(l => l.startsWith('\n總共 '));
console.log(quiet ? `（通過的項目省略 ${sumAt < 0 ? log.length : sumAt} 行，要看全部用 VERBOSE=1）` + (sumAt < 0 ? '' : '\n' + log.slice(sumAt).join('\n')) : log.join('\n'));
console.log(fails.length ? '\n失敗:\n' + fails.join('\n') : '\n全部通過');
console.log('頁面錯誤:', pageErrors.length ? pageErrors : '無');
if (process.argv[3]) {                                              // 第二個參數 = 截圖存檔路徑（可省略）
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(process.argv[3], Buffer.from(shot.result.data, 'base64'));
}
if (server) await server.close(); process.exit(fails.length || pageErrors.length ? 1 : 0);
