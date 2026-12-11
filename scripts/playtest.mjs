// 自動試玩測試：開 headless Chrome 進試驗場（?lab：3D、新地圖、主角打不死、不會存檔），在裡面走走打打
// 新地圖現在沒有地城、Boss、野怪，能打的只有試驗場面板叫出來的怪（一群小怪 / 精英 / 沙包 / 會打人的沙包）
// 舊世界（?big=0）的地城、Boss、機關測試在 12-06 以前的 git 歷史裡（git log -- scripts/playtest.mjs），等劇情定案再搬回來
//
// 用法：npm run playtest
//   會自己開一個全新的 Vite 伺服器（隨機 port），測完就關掉。
//   為什麼不用你開著的 npm run dev？跑很久的伺服器在檔案改過後，會在網址加 ?t=時間戳，
//   測試 import 的模組就跟遊戲用的不是同一份，會出現假失敗。
//   也可以指定網址：npm run playtest -- http://localhost:5173/   （會自己補上 ?lab）
//   只跑幾個：ONLY='武器|選單' npm run playtest
//   第二個參數 = 結束時的截圖：npm run playtest -- - shot.png
import { writeFileSync } from 'node:fs';

import { createServer } from 'vite';
import { openChrome } from './cdp.mjs';

let server = null, url = process.argv[2];
if (!url || url === '-') {                                          // 沒指定網址 → 自己開一個乾淨的伺服器
  server = await createServer({ logLevel: 'error', server: { port: 0, strictPort: false } });
  await server.listen(); url = server.resolvedUrls.local[0];
}
if (!/[?&]lab\b/.test(url)) url += (url.includes('?') ? '&' : '?') + 'lab';   // 一律在試驗場跑（預設 3D、新地圖）
const wait = ms => new Promise(r => setTimeout(r, ms));
const pageErrors = [];
const { send, onEvent } = await openChrome();                       // scripts/cdp.mjs：自動挑 port、時限、結束時一定關掉 Chrome
let lastTest = ''; const testTrail = [];                            // 頁面每個測試開始前 console.debug('▶ 名字')：Chrome 當掉時才知道死在哪個測試
onEvent(m => { if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'debug' && String(m.params.args[0]?.value).startsWith('▶ ')) { lastTest = m.params.args[0].value.slice(2); testTrail.push(lastTest); } });
onEvent(m => { if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await wait(1500);

const pageScript = async () => {
  const log = [], fails = [], times = [];
  const imp = p => import(`/src/${p}.ts`);
  for (let i = 0; i < 300 && !document.getElementById('labBar'); i++) await new Promise(r => setTimeout(r, 100));   // 等試驗場開好（新地圖要先生世界）
  const { G } = await imp('core/state');
  const ITEMS = await imp('data/items');
  const { recalc, pressed, held, input } = await imp('game/player');
  const { update, pickUp } = await imp('game/worldUpdate');
  const { render } = await imp('render/render');
  const { renderBigMap } = await imp('render/map');
  const { updateHUD, setMenu } = await imp('ui/hud');
  const M = await imp('world/map');
  const menus = await imp('ui/menus');
  const { fxOf } = await imp('game/weaponFx');
  const { collides } = await imp('game/collision');
  const imp0 = { hud: await imp('ui/hud'), inp: await imp('ui/input'), iso: await imp('render/isoState'), t3: await imp('render/three3d'), ch: await imp('world/chunks'),
    pl: await imp('game/player'), cvs: await imp('core/canvas'), gnd: await imp('render/groundAt'), pause: await imp('ui/pause'), save: await imp('game/save') };

  const step = (n, opts = {}) => {
    for (let i = 0; i < n; i++) {
      if (opts.god && G.me) { G.me.hp = G.me.maxHp; G.me.st = G.me.maxSt; }
      if (opts.atkEvery && i % opts.atkEvery === 0) pressed.atk = true;
      update(1 / 60); if (i % 10 === 9 || i === n - 1) { render(); updateHUD(); }   // 畫面每 10 格畫一次（測試看不到畫面，畫太勤只是拖慢）；最後一格一定畫
      if (opts.god && G.me && G.me.dead) { G.me.dead = false; G.me.hp = G.me.maxHp; }
      for (const k in pressed) pressed[k] = false;
    }
  };
  const frames = n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); setTimeout(r, 50 * n + 200); });   // 等真的畫面跑幾幀（試驗場的「打不死」、負重檔位是每幀套一次）
  const only = window.__ONLY;                                         // ONLY=關鍵字|關鍵字 npm run playtest：只跑名字有這些字的測試（「試驗場開起來」一定跑）
  const run = async (name, fn) => {
    if (only && !name.startsWith('試驗場開起來') && !only.split('|').some(k => name.includes(k))) return;
    if (G.me) { if (G.me.dead) G.me.dead = false; G.me.hp = G.me.maxHp; }
    for (const k in pressed) pressed[k] = false; for (const k in held) held[k] = false; input.mx = input.my = 0;
    console.debug('▶ ' + name + '（JS 記憶體 ' + Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) + ' MB）'); const t0 = performance.now();
    try { await fn(); log.push('✓ ' + name); } catch (e) { fails.push(`✗ ${name}: ${(e.stack || String(e)).split('\n').slice(0, 4).join(' | ')}`); }
    times.push([name, performance.now() - t0]);
  };

  /* ---- 試驗場的工具 ---- */
  const bar = () => document.getElementById('labBar');
  const btn = a => { const b = bar().querySelector(`[data-a="${a}"]`); if (!b) throw new Error('試驗場面板沒有「' + a + '」按鈕'); return b; };
  const spawn = a => { const n0 = G.enemies.length; btn(a).click(); return G.enemies.slice(n0); };   // 按面板的叫怪按鈕，回傳新叫出來的怪
  const pick = (cls, v) => { const s = bar().querySelector('select.' + cls); s.value = v; s.dispatchEvent(new Event('change')); };
  const gone = e => e.dead || e.hp <= 0 || !G.enemies.includes(e);
  const tp = (x, y) => { G.me.x = x; G.me.y = y; G.me.kx = G.me.ky = 0; };
  const faceTo = e => { G.me.face = Math.atan2(e.y - G.me.y, e.x - G.me.x); G.me.flip = e.x < G.me.x; };
  const home = { x: G.me.x, y: G.me.y };                              // 試驗場的起點（營火西邊一點，四周空曠）
  const goHome = () => tp(home.x, home.y);
  /* 打到全部倒下：每次瞬移到最近那隻旁邊砍（怪會亂跑，用走的太慢）；回傳花了幾格 */
  const fight = (list, max = 1800) => {
    let f = 0;
    while (list.some(e => !gone(e)) && f < max) {
      const e = list.filter(e => !gone(e)).sort((a, b) => Math.hypot(a.x - G.me.x, a.y - G.me.y) - Math.hypot(b.x - G.me.x, b.y - G.me.y))[0];
      tp(e.x - 14, e.y); faceTo(e); pressed.atk = true; step(8, { god: true }); f += 8;
    }
    if (list.some(e => !gone(e))) throw new Error(`打了 ${f} 格（${(f / 60).toFixed(0)} 秒）還有 ${list.filter(e => !gone(e)).length} 隻沒倒`);
    return f;
  };
  const bag = () => { const old = G.enemies.find(e => !gone(e) && e.kind === 'golem' && e.maxHp === 300); return old || spawn('bag')[0]; };

  /* 存檔格放一個記號，最後檢查試驗場有沒有動到它（試驗場不能存檔） */
  const SAVE_KEY = 'pixel-wilds-save-v3', mark = '{"playtest":"試驗場不能動到這格"}', prevSave = localStorage.getItem(SAVE_KEY);
  localStorage.setItem(SAVE_KEY, mark);

  await run('試驗場開起來：新地圖、3D、面板按鈕都在、沒有自動叫怪', async () => {
    if (!bar()) throw new Error('等了 30 秒，試驗場面板還沒出現');
    if (!G.lab || !G.me || !G.started) throw new Error('試驗場沒開好：lab=' + G.lab + ' started=' + G.started);
    if (!M.BIG) throw new Error('應該是新地圖（BIG），結果是舊世界');
    if (!imp0.iso.three.on) throw new Error('試驗場預設應該是 3D');
    for (const a of ['pack', 'elite', 'bag', 'brute', 'clear', 'smith']) btn(a);
    if (bar().querySelector('[data-a=iso]')) throw new Error('試驗場只留 3D，不應該有切換視角的按鈕');
    for (const c of ['w', 'b', 'ld']) if (!bar().querySelector('select.' + c)) throw new Error('試驗場面板少了選單 select.' + c);
    if (G.enemies.length) throw new Error('新地圖的試驗場不應該自動叫怪：' + G.enemies.map(e => e.kind).join(','));
    for (const [dx, dy] of [[0, -40], [0, 40], [-40, 0], [40, 0]]) if (collides(home.x + dx, home.y + dy, 7)) throw new Error('起點旁邊有東西擋著（' + dx + ',' + dy + '），走路測試會不準');
    step(30, { god: true });
  });

  await run('走路：上下左右都走得動，翻滾比走路遠', async () => {
    goHome(); step(2, { god: true });
    for (const [n, mx, my] of [['上', 0, -1], ['下', 0, 1], ['左', -1, 0], ['右', 1, 0]]) {
      goHome(); const x0 = G.me.x, y0 = G.me.y; input.mx = mx; input.my = my; step(30, { god: true }); input.mx = input.my = 0;
      const d = (G.me.x - x0) * mx + (G.me.y - y0) * my;
      if (!(d > 15)) throw new Error(`往${n}走 0.5 秒只走了 ${d.toFixed(1)} 像素`);
    }
    goHome(); step(30, { god: true });
    let x0 = G.me.x; input.mx = 1; step(18, { god: true }); input.mx = 0; const walk = G.me.x - x0; step(30, { god: true });
    goHome(); step(2, { god: true }); x0 = G.me.x; input.mx = 1; pressed.dodge = true; step(1, { god: true });
    if (!(G.me.dodge > 0)) throw new Error('按翻滾沒有開始翻滾');
    step(17, { god: true }); input.mx = 0; const roll = G.me.x - x0; step(40, { god: true });
    if (!(roll > walk + 5)) throw new Error(`翻滾 0.3 秒（${roll.toFixed(1)}）沒有比走路（${walk.toFixed(1)}）遠`);
    log.push(`  0.3 秒：走路 ${walk.toFixed(1)} 像素、翻滾 ${roll.toFixed(1)} 像素`);
  });

  await run('3D 畫面：3D 畫布蓋滿、畫得出角色和地面、推上就往北走、主角在畫面中間', async () => {
    const { perf } = imp0.iso, t3 = imp0.t3, P = imp0.pl, C = imp0.cvs;
    goHome(); perf.gl = 0; perf.calls = 0; perf.ents = 0;
    input.mx = .6; input.my = .4; step(30, { god: true, atkEvery: 12 }); input.mx = input.my = 0;
    const cv = document.getElementById('cv'), cv3 = document.getElementById('cv3');
    if (!cv3) throw new Error('沒有建立 #cv3 畫布');
    const r2 = cv.getBoundingClientRect(), r3 = cv3.getBoundingClientRect();
    if (r3.left > r2.left + .5 || r3.top > r2.top + .5 || r3.right < r2.right - .5 || r3.bottom < r2.bottom - .5) throw new Error('3D 畫布沒完整蓋住 2D 畫面');
    if (!(perf.gl > 0) || !(perf.ents > 0) || !(perf.calls > 0)) throw new Error(`3D 沒有畫出東西：gl=${perf.gl} ents=${perf.ents} calls=${perf.calls}`);
    { let n = 0; while (!(perf.terr > 0) && n < 120) { render(); n++; }   // 地面一點一點烤：多畫幾幀等它上架
      if (!(perf.terr > 0)) throw new Error(`3D 地面沒有畫出來（多畫 ${n} 幀還是 0 塊地形）`); }
    goHome(); P.keys.up = true; imp0.inp.readInput(); P.keys.up = false;
    const ax = input.mx, ay = input.my; input.mx = input.my = 0;
    if (!(Math.abs(ax) < 1e-6 && ay < -.9)) throw new Error(`推上應該是正北，結果是 (${ax.toFixed(2)}, ${ay.toFixed(2)})`);
    for (let i = 0; i < 60; i++) { G.me.hp = G.me.maxHp; update(1 / 60); render(); }   // 每格都畫，等鏡頭追上主角
    const x = t3.ovX(G.me.x, G.me.y), y = t3.ovY(G.me.x, G.me.y);
    if (!(Math.abs(x - C.LW / 2) < 3 && Math.abs(y - C.LH / 2) < 12)) throw new Error(`主角不在畫面中間：(${x.toFixed(1)}, ${y.toFixed(1)})，畫面 ${C.LW}×${C.LH}`);
    const v = t3.view, my = G.me.y / 16, north = my - v.z0, south = v.z1 - my;
    if (!(north > south + 1 && south > 3)) throw new Error(`看得到的地面不對：北邊 ${north.toFixed(1)} 格、南邊 ${south.toFixed(1)} 格`);
    log.push(`  3D：繪圖 ${perf.calls} 次、${perf.ents} 個角色、地形 ${perf.terr} 塊；看得到北邊 ${north.toFixed(1)} 格、南邊 ${south.toFixed(1)} 格`);
  });

  await run('一群小怪（面板）：叫出 5 隻 → 全部打倒 → 有掉東西', async () => {
    goHome(); G.drops = []; const s0 = JSON.stringify([G.me.souls, G.me.gold, G.me.mats]);
    const foes = spawn('pack');
    if (foes.length !== 5) throw new Error('「一群小怪」應該叫出 5 隻，結果 ' + foes.length);
    const f = fight(foes); step(90, { god: true });
    if (JSON.stringify([G.me.souls, G.me.gold, G.me.mats]) === s0 && !G.drops.length) throw new Error('打倒 5 隻什麼都沒掉（魂晶、金幣、素材、地上都沒有）');
    log.push(`  5 隻花了 ${(f / 60).toFixed(1)} 秒打倒`);
  });

  await run('精英（面板）：紅色、打倒一定掉一件裝備', async () => {
    goHome(); G.drops = []; const inv0 = G.me.inv.length;
    const [e] = spawn('elite');
    if (!e || !e.elite) throw new Error('「精英」叫出來的怪不是精英');
    fight([e]); step(60, { god: true });
    if (!G.drops.some(d => d.item) && G.me.inv.length <= inv0) throw new Error('精英打倒後沒有掉裝備');
  });

  await run('沙包（面板）：打得痛、打不死', async () => {
    goHome(); const b = bag(); if (!b) throw new Error('「沙包」沒有叫出怪');
    b.hp = b.maxHp; tp(b.x - 14, b.y); faceTo(b); step(120, { god: true, atkEvery: 10 });
    if (!(b.hp < b.maxHp)) throw new Error('砍了 2 秒，沙包一滴血都沒掉');
    await frames(3);                                                   // 試驗場每幀把沙包補滿
    if (gone(b) || b.hp !== b.maxHp) throw new Error('沙包被打倒了 / 沒有補滿：' + b.hp + ' / ' + b.maxHp);
  });

  await run('會打人的沙包（面板）：站著不動會被打；清掉怪（面板）', async () => {
    goHome(); const [e] = spawn('brute'); if (!e) throw new Error('「會打人的沙包」沒有叫出怪');
    tp(e.x - 18, e.y); let min = G.me.maxHp;
    for (let i = 0; i < 300 && min === G.me.maxHp; i++) { step(1); min = Math.min(min, G.me.hp); if (G.me.dead) break; }
    G.me.dead = false; G.me.hp = G.me.maxHp;
    if (!(min < G.me.maxHp)) throw new Error('站在會打人的沙包旁邊 5 秒都沒被打');
    btn('clear').click(); if (G.enemies.length) throw new Error('按「清掉怪」還剩 ' + G.enemies.length + ' 隻');
  });

  /* 每把武器（面板的武器選單，含獨特武器）：普攻 → 蓄力 → 技能 → 翻滾，砍得到沙包 */
  for (const o of [...bar().querySelector('select.w').options]) await run(`武器 ${o.textContent}：普攻 / 蓄力 / 技能 / 翻滾打得到沙包`, async () => {
    pick('w', o.value);
    if (o.value.startsWith('uq:') ? G.me.weapon.uq !== o.value.slice(3) : G.me.weapon.type !== o.value || G.me.weapon.uq) throw new Error('面板選了 ' + o.value + '，手上還是 ' + (G.me.weapon.uq || G.me.weapon.type));
    goHome(); const b = bag(); b.hp = b.maxHp; tp(b.x - 16, b.y); faceTo(b);
    pressed.atk = true; step(25, { god: true });
    held.atk = true; step(70, { god: true }); held.atk = false; step(15, { god: true });
    G.me.skillCd = 0; faceTo(b); pressed.skill = true; step(60, { god: true });
    input.mx = 1; pressed.dodge = true; step(45, { god: true }); input.mx = 0;
    if (!(b.hp < b.maxHp) && !gone(b)) throw new Error('普攻、蓄力、技能都沒打到沙包');
  });
  if (bar()) pick('w', 'sword');

  await run('刻印（面板）：11 種都裝得上，裝著打沙包不報錯；選「無」拿掉', async () => {
    pick('w', 'sword'); goHome(); const b = bag();
    for (const el of bar().querySelectorAll('[data-fx]')) {
      const k = el.dataset.fx; el.click();
      if ((fxOf(G.me.weapon) || '') !== k) throw new Error('按了刻印「' + el.textContent + '」，武器上是 ' + fxOf(G.me.weapon));
      if (!k) continue;
      b.hp = b.maxHp; tp(b.x - 14, b.y); faceTo(b); step(60, { god: true, atkEvery: 10 });
    }
    bar().querySelector('[data-fx="frost"]').click();
  });

  await run('流派飾品（面板）：每件都戴得上，戴著打會打人的沙包、翻滾不報錯', async () => {
    goHome(); const [e] = spawn('brute');
    for (const o of [...bar().querySelector('select.b').options]) {
      pick('b', o.value);
      if ((G.me.trinkets[0]?.ug || '') !== o.value) throw new Error('面板選了 ' + o.textContent + '，第一格飾品是 ' + (G.me.trinkets[0]?.ug || '空的'));
      tp(e.x - 16, e.y); faceTo(e); step(40, { god: true, atkEvery: 10 }); input.mx = -1; pressed.dodge = true; step(30, { god: true }); input.mx = 0;
    }
    pick('b', ''); btn('clear').click();
  });

  await run('負重（面板）：四段都切得過去，越重翻滾越近', async () => {
    const dist = [];
    for (let v = 0; v < 4; v++) {
      pick('ld', String(v)); await frames(2);
      if (G.me.loadTier !== v) throw new Error('面板選了第 ' + v + ' 段，負重還是 ' + G.me.loadTier);
      goHome(); step(30, { god: true }); const x0 = G.me.x; input.mx = 1; pressed.dodge = true; step(40, { god: true }); input.mx = 0; dist.push(G.me.x - x0); step(30, { god: true });
    }
    pick('ld', '-1'); await frames(2);
    if (!(dist[0] > dist[3])) throw new Error('輕盈翻滾（' + dist[0].toFixed(1) + '）沒有比超重（' + dist[3].toFixed(1) + '）遠');
    log.push('  翻滾 + 走路 40 格：' + dist.map(d => d.toFixed(0)).join(' / ') + '（輕盈 → 超重）');
  });

  await run('鐵匠・刻印（面板）：背包補上每種刻印、打開鐵匠的刻印分頁，裡面的按鈕都點得動', async () => {
    setMenu(null); btn('smith').click();
    const seals = new Set(G.me.inv.filter(it => it.slot === 'seal').map(it => it.fx));
    if (seals.size < 11) throw new Error('背包只補了 ' + seals.size + ' 種刻印');
    if (!imp0.hud.openMenu) throw new Error('按「鐵匠・刻印」沒有打開選單');
    for (const b of document.querySelectorAll('#shopMenu [data-stab], #shopMenu button')) if (!b.hasAttribute('data-close')) { b.click(); step(1, { god: true }); }
    setMenu(null); step(2, { god: true });
  });

  await run('攻擊鍵互動：靠近裝備 = 撿起、靠近營火 = 休息、被怪追 = 照樣攻擊', async () => {
    const { readInput } = imp0.inp, HUD = imp0.hud; setMenu(null);
    const c = M.CAMPS.slice().sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y))[0];
    tp(c.x, c.y + 16); G.enemies = []; G.drops = []; step(2);
    const it = ITEMS.makeItem('sword', 1); const n0 = G.me.inv.length;
    G.drops.push({ x: G.me.x + 4, y: G.me.y, z: 0, vz: 0, vx: 0, vy: 0, item: it, t: 0, warned: false }); step(1);
    if (document.getElementById('bAtkTxt').textContent !== '撿起') throw new Error('靠近裝備時攻擊鍵沒變「撿起」：' + document.getElementById('bAtkTxt').textContent);
    pressed.atk = true; readInput(); const sw = pressed.atk; step(1);
    if (sw) throw new Error('撿東西那一下還是揮刀了');
    if (G.me.inv.length !== n0 + 1) throw new Error('按攻擊鍵沒撿起裝備');
    if (document.getElementById('bAtkTxt').textContent !== '休息') throw new Error('靠近營火時攻擊鍵沒變「休息」：' + document.getElementById('bAtkTxt').textContent);
    pressed.atk = true; readInput(); step(1);
    if (HUD.openMenu !== 'camp') throw new Error('按攻擊鍵沒在營火休息，openMenu=' + HUD.openMenu);
    setMenu(null); step(1);
    const e = { state: 'chase', x: G.me.x + 30, y: G.me.y }; G.enemies.push(e);
    pressed.atk = true; readInput();
    if (!pressed.atk) throw new Error('被怪追的時候攻擊鍵被拿去互動了');
    for (const k in pressed) pressed[k] = false; G.enemies = []; step(1);
    goHome(); step(2, { god: true });
  });

  await run('蝕星篡奪者（面板）：走近開打；晶雨、晶彈、光環飛刃、星光旋掃都放得出來；光環與星光旋掃有破綻；星光旋掃四道覆蓋全區、貼近繞圈走躲得掉', async () => {
    const { rbs } = await imp('world/regionBoss'), { SPR } = await imp('art/monsters'); let e = null;
    for (let i = 0; i < 100 && !(e = rbs.find(b => b.id === 'usurper')); i++) await frames(6);   // 圖要先解壓縮，晚一點才放上場
    if (!e) throw new Error('重生點附近沒有蝕星篡奪者');
    if (SPR.usurper.h > 52 || SPR.usurper2.h > 46) throw new Error(`蝕星篡奪者頭頂高度過高（${SPR.usurper.h} / ${SPR.usurper2.h}），異常狀態圖示會飛到空中`);
    if (Math.hypot(home.x - e.x, home.y - e.y) < e.def.R) throw new Error('起點在結界裡面，一進試驗場就會開打');
    btn('usurper').click(); e = rbs.find(b => b.id === 'usurper'); tp(e.x + 60, e.y); step(150, { god: true });
    if (e.state === 'sleep' || e.state === 'intro') throw new Error('走進結界沒有開打：' + e.state);
    for (const [m, st, n, hasOpen] of [['rain', 'rain', '晶雨', false], ['bolt', 'bolt', '晶彈', false], ['halo', 'halo', '光環飛刃', true], ['beam', 'ray', '星光旋掃', true]]) {
      pick('um', m); await frames(4); let seen = false, hurt = false, open = false;
      for (let f = 0; f < 900 && !(seen && hurt && e.state === 'idle'); f++) {
        tp(e.x + 45, e.y + 4); G.me.hp = G.me.maxHp; G.me.iframe = 0; update(1 / 60); if (f % 6 === 0) render();
        if (e.state === st) { seen = true; if (e.mStun > 0) open = true; } if (seen && G.me.hp < G.me.maxHp) hurt = true; }
      if (!seen) throw new Error(n + '：15 秒內沒有放出來（' + e.state + '）'); if (!hurt) throw new Error(n + '：站在旁邊不動卻沒被打到');
      if (open !== hasOpen) throw new Error(n + '：破綻不對'); }
    pick('um', 'halo'); await frames(4);                                 // 光環飛刃：貼身、中間、靠邊，散開和收回都要各打到一下
    for (const r of [24, 45, 70]) { for (let f = 0; f < 600 && e.state !== 'idle'; f++) { tp(e.x + r, e.y); update(1 / 60); }
      let out = 0, back = 0; for (let f = 0; f < 900 && !(e.state === 'idle' && out + back); f++) {
        tp(e.x + r, e.y); G.me.hp = G.me.maxHp; update(1 / 60); if (f > 300 && e.state === 'idle') break;
        if (e.state === 'halo' && G.me.hp < G.me.maxHp) { if (e.at < 2.2) out++; else back++; } }
      if (out !== 1 || back !== 1) throw new Error(`光環飛刃站在 ${r} 的距離：散開打到 ${out} 下、收回打到 ${back} 下（應該各 1 下）`); }
    pick('um', 'beam'); await frames(4);                                 // 星光旋掃（四道全區域）：站遠處不動也會吃到至少 3 道；貼近順著光束繞著走 0 下被打到
    for (let f = 0; f < 600 && e.state !== 'idle'; f++) { tp(e.x + 135, e.y); update(1 / 60); }
    { let hits = 0; e.t = 0; for (let f = 0; f < 600 && !(e.state === 'idle' && f > 30); f++) {
        tp(e.x + 135, e.y); G.me.hp = G.me.maxHp; update(1 / 60); if (e.state === 'ray' && G.me.hp < G.me.maxHp) hits++; }
      if (hits < 3) throw new Error(`星光旋掃站在遠處(135)不動只被打到 ${hits} 下（四道全區域應該至少 3 下）`); }
    { let hits = 0, a = 0; e.t = 0; for (let f = 0; f < 600 && !(e.state === 'idle' && f > 30); f++) {
        if (e.state === 'rayWind' && f < 5) a = e.aim + (e.bdir || 1) * (Math.PI / 4);
        if (e.state === 'ray') a += (e.bdir || 1) * (63 / 42) / 60;       // 63 px/s < 玩家走速 84：跟著光束節奏繞圈走，不搶超前面那道
        tp(e.x + Math.cos(a) * 42, e.y + Math.sin(a) * 42); G.me.hp = G.me.maxHp; update(1 / 60); if (f % 8 === 0) render();
        if (e.state === 'ray' && G.me.hp < G.me.maxHp) hits++; }
      if (hits > 0) throw new Error(`星光旋掃貼近順著繞圈走還是被打到 ${hits} 下`); }
    pick('um', ''); btn('usurper').click(); goHome(); step(30, { god: true });
  });

  await run('蝕星篡奪者・二階段（面板）：半血變身（變身時打不進去）；六招各段都打得到（含連爪三段、迴身翼掃抓背後）；用走的躲不掉、看白光翻滾躲得掉；血少會接招且有破綻；星雨一直跑就打不到；倒下演完才掉東西', async () => {
    const { rbs } = await imp('world/regionBoss'), { damageEnemy } = await imp('game/combat'); let e = rbs.find(b => b.id === 'usurper');
    const tick = f => { update(1 / 60); if (f % 8 === 0) render(); }, full = () => { G.me.hp = G.me.maxHp; };
    btn('usurper').click(); e = rbs.find(b => b.id === 'usurper'); tp(e.x + 60, e.y); step(150, { god: true });
    if (e.phase !== 1) throw new Error('一開始就是二階段');
    damageEnemy(G.me, e, 999, G.me.x, G.me.y);                           // 一刀超過一整條血：也要先變身，不能直接打死
    if (e.dead || e.state !== 'morph') throw new Error('血剩一半沒有變身：' + e.state);
    const hp = e.hp; let out = 0; for (let f = 0; f < 400 && e.state === 'morph'; f++) { tp(e.x + 40, e.y); full(); if (f === 60) damageEnemy(G.me, e, 1, G.me.x, G.me.y); tick(f); if (G.me.hp < G.me.maxHp) out++; }
    if (e.state !== 'idle' || e.phase !== 2 || e.immune) throw new Error('變身完沒有開始打：' + e.state); if (e.hp !== hp) throw new Error('變身時還打得進去'); if (out !== 1) throw new Error('變身炸開：站在圈裡被打到 ' + out + ' 下（應該 1 下）');
    for (const [m, n, parts, lo, d] of [['dash', '晶翼突進', [1.5], 2, 46], ['throw', '斷杖飛擲', [1.3], 2, 46], ['cleave', '六翼連劈', [1.1], 2, 40], ['claw', '連爪三段', [.9, 1.6], 3, 40], ['spin', '迴身翼掃', [], 1, -40], ['storm', '星雨突襲', [], 2, 60]]) {
      pick('um', m); await frames(4); for (let f = 0; f < 600 && e.state !== 'idle'; f++) { G.me.iframe = 1; tick(f); } e.t = 0; full(); tp(e.x + d, e.y); G.me.iframe = 0;
      const at = []; let open = false; for (let f = 0; f < 600 && !(e.state === 'idle' && e.last === m && f > 20); f++) { G.me.kx = G.me.ky = 0; full(); tick(f); if (G.me.hp < G.me.maxHp) at.push(e.at); if (e.mStun > 0) open = true; }
      if (e.last !== m) throw new Error(n + '：沒有放出來（' + e.last + '）'); if (at.length < lo) throw new Error(`${n}：站著不動只被打到 ${at.length} 下（${at.map(v => v.toFixed(2))}）`);
      if (parts.length === 1 && !(at.some(t => t < parts[0]) && at.some(t => t > parts[0]))) throw new Error(`${n}：前後兩下應該都打得到（${at.map(v => v.toFixed(2))}）`);
      if (parts.length === 2 && !(at.some(t => t < parts[0]) && at.some(t => t >= parts[0] && t < parts[1]) && at.some(t => t >= parts[1]))) throw new Error(`${n}：三下應該都打得到（${at.map(v => v.toFixed(2))}）`);
      if (!open) throw new Error(n + '：打完沒有破綻'); }
    let maxHover = 0, sawGlideTrail = false, airHit = '';
    for (const [m, n, d] of [['dash', '晶翼突進', 46], ['throw', '斷杖飛擲', 60], ['cleave', '六翼連劈', 36], ['claw', '連爪三段', 38], ['spin', '迴身翼掃', 38]]) for (const roll of [false, true]) {   // 往 8 個方向、左右繞圈躲：一直用走的 → 幾乎都會中；紅色變白後 0.12 秒翻滾 → 都躲得掉
      pick('um', m); await frames(4); let safe = 0;
      for (let h = 0; h < 10; h++) { for (let f = 0; f < 900 && e.state !== 'idle'; f++) { G.me.iframe = 1; tick(f); } e.x = e.def.x; e.y = e.def.y; e.want = undefined;
        for (let f = 0; f < 60 && e.state === 'idle'; f++) { tp(e.x + d, e.y); G.me.iframe = 1; e.t = 0; tick(f); }
        let hurt = 0, t = 0, wait = -1, left = 0, cool = 0, a = h * Math.PI / 4; G.me.iframe = 0;
        for (let f = 0; f < 400 && e.state !== 'idle'; f++) { t += 1 / 60; cool -= 1 / 60; if (roll && cool <= 0 && e.tele?.some(q => q.hot)) { wait = .12; cool = .5; }
          if (wait > 0 && (wait -= 1 / 60) <= 0) { left = .3; G.me.iframe = .26; } const v = left > 0 ? 185 : t > .2 ? 84 : 0; left -= 1 / 60; if (h > 7) a = Math.atan2(G.me.y - e.y, G.me.x - e.x) + (h === 8 ? 1 : -1) * Math.PI / 2; const x = G.me.x, y = G.me.y; full(); G.me.kx = G.me.ky = 0; tick(f); if (G.me.hp < G.me.maxHp) hurt++;
          if (e.hover > maxHover) maxHover = e.hover; if (e.trail?.some(p => p.glide)) sawGlideTrail = true; if ((e.state === 'stab' || e.state === 'cleave' || e.state === 'claw' || e.state === 'spin') && e.hover > 1) airHit = `${n}(${e.state} hover=${e.hover.toFixed(1)})`;
          let X = x + Math.cos(a) * v / 60 - e.def.x, Y = y + Math.sin(a) * v / 60 - e.def.y; const q = Math.max(1, Math.hypot(X, Y) / (e.def.R - 12)); tp(e.def.x + X / q, e.def.y + Y / q); }
        if (!hurt) { safe++; if (h > 7 && !roll) throw new Error(n + '：貼身繞圈走就躲得掉'); } }
      if (roll ? safe < 10 : safe > 3) throw new Error(`${n}：${roll ? '看到白光再滾' : '一直用走的'}，10 種走法有 ${safe} 種躲掉`); }
    if (maxHover < 4 || !sawGlideTrail) throw new Error(`振翼滑行沒浮起或沒殘影（hover=${maxHover.toFixed(1)}, trail=${sawGlideTrail}）`);
    if (airHit) throw new Error('出手打下來時還沒落回地面：' + airHit);
    pick('um', 'storm'); await frames(4);
    { for (let f = 0; f < 600 && !(e.state === 'stormWind'); f++) { G.me.iframe = 1; e.t = Math.min(e.t, 0); tick(f); } tp(e.x + 60, e.y); G.me.iframe = 0; let n = 0, a = 0;   // 星雨：繞著他跑（走路的速度）就打不到
      for (let f = 0; f < 400 && e.state !== 'idle'; f++) { a += 72 / 60 / 70; tp(e.x + Math.cos(a) * 70, e.y + Math.sin(a) * 70); full(); tick(f); if (G.me.hp < G.me.maxHp) n++; } if (n > 1) throw new Error('星雨突襲：一直跑還是被打到 ' + n + ' 下'); }
    pick('um', ''); await frames(4); let seenDir = 0, sawChain = false, chainOpen = false;   // 血降到 20% 繞著他打：有方向的紅線一定在面對側，且會觸發殘血接招並於第二招後給破綻
    e.hp = Math.round(e.maxHp * .2);
    for (let f = 0, a = 0, r = 46; f < 3600; f++) { if (f % 25 === 0) { a += (Math.random() - .5) * 3; r = 24 + Math.random() * 52; } G.me.iframe = 1; full(); G.me.x += (e.x + Math.cos(a) * r - G.me.x) * .12; G.me.y += (e.y + Math.sin(a) * r - G.me.y) * .12; tick(f);
      if (e.chained) { sawChain = true; if (e.mStun > 0) chainOpen = true; }
      for (const t of e.tele || []) if (t.k === 'lane' || t.k === 'sector') { seenDir++; if (Math.cos(t.a) * (e.flip ? -1 : 1) < .8) throw new Error(`他面向${e.flip ? '左' : '右'}，紅色範圍卻在 ${Math.round(t.a * 57.3)} 度（${e.state}）`); } }
    if (seenDir < 60) throw new Error('一分鐘內幾乎沒放有方向的招：' + seenDir);
    if (!sawChain || !chainOpen) throw new Error(`血少接招未觸發或接完沒破綻（chain=${sawChain}, open=${chainOpen}）`);
    for (let f = 0; f < 600 && e.state !== 'idle'; f++) { G.me.iframe = 1; tick(f); }
    const d0 = G.drops.length; e.hp = 1; tp(e.x - 14, e.y); for (let f = 0; f < 600 && e.state !== 'die'; f += 8) { tp(e.x - 14, e.y); faceTo(e); pressed.atk = true; step(8, { god: true }); }
    if (e.state !== 'die' || e.dead) throw new Error('剩 1 滴血砍不倒：' + e.state); if (G.drops.length !== d0) throw new Error('還沒倒完就掉東西了');
    step(260, { god: true }); if (!e.dead) throw new Error('倒下的動畫演完了還沒算打倒'); btn('clear').click(); G.drops.length = 0; setMenu(null); goHome(); step(30, { god: true });
  });

  await run('選單：營火升級、世界地圖、暫停選單（設定）、切出去自動暫停', async () => {
    const AT = ['vit', 'end', 'str', 'dex', 'int', 'luk'], c = M.CAMPS[0], keep = { souls: G.me.souls }; setMenu(null);
    for (const k of AT) { keep[k] = G.me[k]; G.me[k] = 10; } recalc(G.me);   // 試驗場全開是 99（「＋」全灰、升一級的價錢也天價）→ 先降到 10 才能測升級
    const lv0 = G.me.vit + G.me.str, s0 = G.me.souls = 100000;          // 先給魂晶再打開：營火選單打開時就照魂晶決定「＋」能不能按
    menus.restAt(c); step(2);
    document.querySelector('#campMenu [data-stat=vit]').click(); document.querySelector('#campMenu [data-stat=str]').click(); document.querySelector('#campMenu [data-stat=str]').click();
    document.querySelector('#campMenu [data-dec=str]').click();
    if (G.me.souls !== s0 || G.me.vit + G.me.str !== lv0) throw new Error('還沒按確定就扣了魂晶 / 加了點');
    document.querySelector('#campMenu [data-confirm]').click();
    if (G.me.vit + G.me.str !== lv0 + 2 || G.me.souls >= s0) throw new Error('按確定後沒有升 2 級：' + (G.me.vit + G.me.str - lv0));
    for (const b of document.querySelectorAll('#campMenu [data-tab], #campMenu button')) { b.click(); step(1); }
    setMenu(null); Object.assign(G.me, keep); recalc(G.me); goHome(); step(2, { god: true });
    menus.toggleMap(); renderBigMap(); step(2); if (imp0.hud.openMenu !== 'map') throw new Error('世界地圖打不開'); menus.toggleMap();
    const PZ = imp0.pause; PZ.openPause(); if (!G.paused || document.getElementById('pauseMenu').hidden) throw new Error('暫停沒有打開 / 遊戲沒停');
    document.querySelector('#pauseMenu [data-ptab=set]').click(); document.querySelector('#pauseMenu [data-tog=shake]').click();
    if (PZ.SET.shake) throw new Error('畫面震動關不掉'); document.querySelector('#pauseMenu [data-tog=shake]').click();
    setMenu(null); step(2); if (G.paused) throw new Error('暫停沒關掉');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden; const ok = G.paused && !document.getElementById('pauseMenu').hidden; setMenu(null); step(2);
    if (!ok) throw new Error('切出去沒有自動暫停');
  });

  await run('角色面板：四分頁、滿版星霧舞台、新制星飾套裝（2/4、2+2、虹光限1件）與按鈕都點得動', async () => {
    const ST = await imp('data/stars'), keepT = G.me.trinkets.slice(), keepInv = G.me.inv.slice();
    setMenu(null); menus.toggleInv(); step(1);
    if (imp0.hud.openMenu !== 'inv') throw new Error('角色面板打不開');
    if (getComputedStyle(bar()).visibility !== 'hidden') throw new Error('打開選單時，試驗場的工具列還蓋在上面');
    const ci = document.getElementById('cInfo');
    if (ci.querySelectorAll('.big3 .b3-item').length !== 3 || /Lv|魔力/.test(ci.textContent)) throw new Error('屬性頁應該只有生命/攻擊/防禦三個大數值，且不出現 Lv');
    if ([...ci.querySelectorAll('.ltier > i')].map(x => x.textContent).join(',') !== '輕盈,普通,沉重,超重') throw new Error('負重刻規沒有四段閾值');
    if (!/金幣/.test(document.getElementById('invGold')?.textContent || '') || !/魂晶/.test(document.getElementById('invSouls')?.textContent || '')) throw new Error('左下沒有顯示金幣與魂晶');
    for (const k of ['attr', 'gear', 'trinket', 'bag']) { document.querySelector(`#invTabs [data-nav="${k}"]`).click(); step(1); }
    // 新制星飾：3 金/緋紅 + 1 藍全開 Ⅱ/Ⅳ、2+2 雙星共鳴、虹光百搭但限戴 1 件
    const st4 = ST.setStates([ST.makeStar('star', 'ring', 4), ST.makeStar('star', 'pendant', 3), ST.makeStar('star', 'crest', 3), ST.makeStar('star', 'relic', 1)]);
    if (st4.length !== 1 || !st4[0].on2 || !st4[0].on4) throw new Error('混品質 4 件同套應該全開 Ⅱ/Ⅳ');
    const st22 = ST.setStates([ST.makeStar('star', 'ring', 1), ST.makeStar('star', 'pendant', 1), ST.makeStar('shadow', 'crest', 3), ST.makeStar('shadow', 'relic', 3)]);
    if (st22.length !== 2 || !st22.every(s => s.on2 && !s.on4)) throw new Error('2+2 應該同時啟動兩套 Ⅱ 階');
    const wolf = ST.makeStarRain('twinwolf'), inf = ST.makeStarRain('infinitering');
    G.me.trinkets = [ST.makeStar('star', 'ring', 3), wolf, ST.makeStar('star', 'crest', 3), ST.makeStar('star', 'relic', 1)];
    G.me.inv = [inf]; recalc(G.me);
    document.querySelector('#invTabs [data-nav="trinket"]').click();
    document.querySelector('#ringWrap [data-tslot="0"]').click();
    document.querySelector('#bagGrid .slot[data-i="0"]').click();
    const rbPut = document.querySelector('#cInfo [data-act="equip"]');
    if (!rbPut || !rbPut.disabled) throw new Error('身上已有虹光時，第二件虹光應該被鎖住');
    G.me.trinkets = keepT; G.me.inv = keepInv; recalc(G.me);
    setMenu(null); step(1);
    if (getComputedStyle(bar()).visibility === 'hidden') throw new Error('關掉選單後，試驗場的工具列沒回來');
  });

  await run('飾品詞條：只用 13 條核心詞條；防禦力、體力回復、異常傷害有作用；舊存檔副詞條會換新；戰鬥詳情 13 條全列、旁邊寫飾品加多少；技能冷卻 +100% = 減半', async () => {
    const ST = await imp('data/stars'), GR = await imp('data/gear'), FX = await imp('game/weaponFx'), keepT = G.me.trinkets.slice();
    const want = '攻擊力,攻擊速度,暴擊率,技能傷害,技能冷卻,蓄力速度,異常累積,異常傷害,防禦力,最大生命,吸血,體力回復速度,反傷';
    if (ST.STAT_KEYS.map(k => ST.STAT_META[k].n).join(',') !== want) throw new Error('詞條池不是那 13 條：' + ST.STAT_KEYS.map(k => ST.STAT_META[k].n).join(','));
    const bad = new Set();
    for (let n = 0; n < 30; n++) for (const s of ST.SSET_KEYS) for (const p of ST.PARTS) for (let q = 1; q <= 4; q++) for (const l of ST.starLines(ST.makeStar(s, p.k, q))) if (!ST.STAT_META[l.k]) bad.add(l.k);
    if (/專屬效果|虹光效果/.test((await imp('ui/menus/card')).itemCard(ST.makeStarRain('twinwolf')))) throw new Error('虹光星飾不該再有專屬效果');   // 使用者 12-06：拔掉專屬效果、拿掉獨特星飾
    if (ST.SUNIQ || ST.makeStarUnique) throw new Error('獨特星飾應該已經拿掉');
    for (const k of Object.keys(ST.SRAIN)) for (const l of ST.starLines(ST.makeStarRain(k))) if (!ST.STAT_META[l.k]) bad.add(k + ':' + l.k);
    for (const [k, t] of Object.entries(GR.TRINKETS)) for (const e of Object.keys(t.eff)) if (!ST.STAT_META[e]) bad.add(k + ':' + e);
    if (bad.size) throw new Error('有飾品用了 13 條以外的詞條：' + [...bad].join(', '));
    const old = ST.makeStar('star', 'ring', 4); old.st.sub = ['bossPct', 18]; ST.fixStarSub(old);
    if (!ST.STAT_META[old.st.sub[0]]) throw new Error('舊存檔的副詞條（對首領傷）讀檔後沒有換成新詞條');
    G.me.trinkets = [null, null, null, null]; recalc(G.me); const def0 = G.me.def, am0 = FX.ailMul(G.me);
    G.me.trinkets = [null, ST.makeStar('bone', 'pendant', 2), null, ST.makeStar('blight', 'relic', 2)]; recalc(G.me);   // 紫色：只有主詞條（金以上會多抽一條，數字不固定）
    if (G.me.def !== def0 + 8) throw new Error('紫色巨骸星墜應該 +8 防禦力：' + def0 + ' → ' + G.me.def);
    if (!(FX.ailMul(G.me) > am0)) throw new Error('戴了異常傷害，刻印傷害倍率沒變高');
    G.me.trinkets = [null, ST.makeStar('shadow', 'pendant', 2), null, null]; recalc(G.me);
    if (G.me.tfx.stRegen !== 16) throw new Error('紫色疾影星墜應該 +16% 體力回復速度：' + G.me.tfx.stRegen);
    setMenu(null); menus.toggleInv(); step(1); document.querySelector('[data-det-open]').click();   // 戰鬥詳情：13 條沒戴飾品也全部列出來
    const dt = [...document.querySelectorAll('#invDetBody .drow > span:first-child')].map(x => x.textContent);
    const miss = want.split(',').filter(n => !dt.includes(n)); if (miss.length) throw new Error('戰鬥詳情少了：' + miss.join('、'));
    if (!/異常/.test(document.getElementById('invDetBody').textContent)) throw new Error('戰鬥詳情沒有「異常」分組');
    const stRow = [...document.querySelectorAll('#invDetBody .drow')].find(r => r.firstElementChild.textContent === '體力回復速度');
    if (!stRow || stRow.querySelector('.det-bonus')?.textContent !== '+16%') throw new Error('戴著 +16% 體力回復速度的星墜，戰鬥詳情沒有用綠字寫 +16%：' + (stRow && stRow.textContent));
    if (/星飾詞條/.test(document.getElementById('invDetBody').textContent)) throw new Error('戰鬥詳情不該再有「星飾詞條」那區');
    const PL = await imp('game/player'), cs = PL.calcStats(G.me, PL.curEq(G.me));
    if (Math.abs(cs.cdr - (1 - 1 / (1 + cs.haste))) > 1e-9 || cs.haste > 1) throw new Error('技能冷卻應該是「冷卻 ÷ (1 + 趴數)」、最多 +100%：' + cs.haste + ' → ' + cs.cdr);
    setMenu(null); step(1);
    G.me.trinkets = keepT; recalc(G.me);
  });

  await run('背包 100 格：第 100 件撿得到，滿了撿不到', async () => {
    const I = ITEMS, keep = G.me.inv; setMenu(null);
    if (I.INV_MAX !== 100) throw new Error('背包上限應該是 100：' + I.INV_MAX);
    G.me.inv = Array.from({ length: 99 }, () => I.makeWeapon('sword')); G.drops = [];
    const drop = () => { const d = { x: G.me.x, y: G.me.y, z: 0, vz: 0, vx: 0, vy: 0, item: I.makeWeapon('axe'), t: 0, warned: false }; G.drops.push(d); return d; };
    if (!pickUp(G.me, drop()) || G.me.inv.length !== 100) throw new Error('第 100 件撿不起來');
    if (pickUp(G.me, drop()) || G.me.inv.length !== 100) throw new Error('背包滿 100 件了還撿得起來');
    G.me.inv = keep; G.drops = [];
  });

  await run('分解：行囊點一件 → 分解（魂晶 + 金幣）；按住 0.6 秒 → 批量分解；武裝換裝頁選身上防具 → 脫下', async () => {
    const I = ITEMS, keep = { inv: G.me.inv, w: G.me.weapon, a: G.me.armor }, sb = () => document.querySelector('#salvAll'), act = k => document.querySelector('#cInfo [data-act="' + k + '"]'); setMenu(null);
    G.me.inv = [I.makeWeapon('axe'), I.makeWeapon('sword', 2), I.makeArmor('chain'), I.makeSeal('bleed')]; G.me.souls = 0; G.me.gold = 0;
    menus.toggleInv();
    document.querySelector('#invTabs [data-nav="bag"]').click(); document.querySelector('#bagTabs [data-f="all"]').click();
    if (sb()) throw new Error('沒選東西時，不應該有分解按鈕');
    document.querySelector('#bagGrid .slot[data-i="0"]').click();
    if (!sb() || !sb().textContent.includes('分解') || !act('equip')) throw new Error('選了背包的武器，右邊沒有「分解」和「裝備」');
    sb().click(); if (G.me.inv.length !== 3 || !(G.me.souls > 0) || !(G.me.gold > 0)) throw new Error('一般武器按一下沒有分解成魂晶 + 金幣');
    G.selItem = G.me.inv[0].id; menus.renderInv(); sb().click(); if (G.me.inv.length !== 3) throw new Error('強化過的武器按一下就分解了（要再確認一次）');
    sb().click(); if (G.me.inv.length !== 2) throw new Error('強化過的武器確認後沒有分解');
    menus.startBatch(G.me.inv[0].id); document.querySelector('#bagGrid .slot[data-i="1"]').click();   // 按滿 0.6 秒 = startBatch；再點一件勾起來
    if (document.querySelectorAll('#bagGrid .slot.pick').length !== 2) throw new Error('批量模式沒有勾起 2 件');
    sb().click(); sb().click(); if (G.me.inv.length) throw new Error('批量分解沒有生效：剩 ' + G.me.inv.length + ' 件');
    const arm = I.makeArmor('chain'); G.me.armor = arm; recalc(G.me);
    document.querySelector('#invTabs [data-nav="gear"]').click(); document.querySelector('#invMenu [data-gear-swap="armor"]').click();
    if (!act('off') || act('off').textContent !== '脫下') throw new Error('換裝頁選著身上的防具，沒有「脫下」');
    act('off').click(); if (G.me.armor || !G.me.inv.includes(arm)) throw new Error('按「脫下」沒有把防具放回背包');
    document.querySelector('#swapTabs [data-gear-swap="weapon"]').click(); if (act('off')) throw new Error('選著武器不應該有「脫下」（不能空手）');
    setMenu(null); Object.assign(G.me, { inv: keep.inv, weapon: keep.w, armor: keep.a }); recalc(G.me);
  });

  await run('最後：試驗場沒有動到存檔格', async () => {
    await frames(3);
    if (localStorage.getItem(SAVE_KEY) !== mark) throw new Error('試驗場改到了存檔格：' + String(localStorage.getItem(SAVE_KEY)).slice(0, 80));
  });
  if (prevSave === null) localStorage.removeItem(SAVE_KEY); else localStorage.setItem(SAVE_KEY, prevSave);

  const T = times.reduce((a, t) => a + t[1], 0);
  log.push('\n總共 ' + (T / 1000).toFixed(0) + ' 秒，最慢的：' + times.sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, t]) => '\n  ' + (t / 1000).toFixed(1) + 's  ' + n.slice(0, 40)).join(''));
  return { log, fails };
};

await send('Runtime.evaluate', { expression: 'window.__ONLY = ' + JSON.stringify(process.env.ONLY || '') });
const r = await send('Runtime.evaluate', { expression: `(${pageScript})()`, awaitPromise: true, returnByValue: true });
if (!r.result) { console.log(`✗ Chrome 在跑「${lastTest || '（還沒開始任何測試）'}」時斷掉了：${r.error?.message || JSON.stringify(r).slice(0, 300)}`); console.log('前面跑過的：\n  ' + testTrail.join('\n  ')); console.log('頁面錯誤:', pageErrors.length ? pageErrors : '無'); process.exit(1); }
if (r.result.exceptionDetails) console.log('TEST CRASH', r.result.exceptionDetails.exception?.description);
const { log = [], fails = [] } = r.result.result?.value || {};
// 完整跑的時候 log 很長（很佔 AI 的 token），只印最後的總結；ONLY= 只跑一部分或 VERBOSE=1 才印全部
const quiet = !process.env.ONLY && !process.env.VERBOSE;
const sumAt = log.findIndex(l => l.startsWith('\n總共 '));
console.log(quiet ? `（通過 ${log.filter(l => l.startsWith('✓')).length} 項，要看全部用 VERBOSE=1）` + (sumAt < 0 ? '' : '\n' + log.slice(sumAt).join('\n')) : log.join('\n'));
console.log(fails.length ? '\n失敗:\n' + fails.join('\n') : '\n全部通過');
console.log('頁面錯誤:', pageErrors.length ? pageErrors : '無');
if (process.argv[3]) {                                              // 第二個參數 = 截圖存檔路徑（可省略）
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(process.argv[3], Buffer.from(shot.result.data, 'base64'));
}
if (server) await server.close(); process.exit(fails.length || pageErrors.length ? 1 : 0);
