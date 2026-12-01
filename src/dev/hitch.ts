/* 卡頓記錄器：每一幀如果比平常久（兩幀之間超過 25ms）就記下來，連同「那一幀發生了什麼事」。
   一直開著（只是幾個 performance.now，幾乎不花時間）；網址加 ?hitch 才會：
   1. 左下角顯示「卡頓 N 次 · 最卡 XXms」
   2. 每 2 秒把新的紀錄送到 Mac 上的小程式（port 5199），寫成檔案給 Claude 讀
   console 也拿得到：window.__hitch.list */
import { G } from '../core/state';
import { perf } from '../render/isoState';
import { glInfo } from '../render/three3d';

const ON = /[?&]hitch\b/.test(location.search);
const LIMIT = 25;                                                       // 60Hz 正常一幀 16.7ms，超過 25ms 就是看得出來的頓一下
const list: any[] = [];
let unsent: any[] = [];
let lastTs = 0, n = 0, worst = 0;
let prev = { prog: 0, tex: 0, geo: 0 };
let hiddenAt = -1;                                                      // 切到別的分頁 / 視窗：瀏覽器停止畫，回來那一下的空檔不算遊戲卡
document.addEventListener('visibilitychange', () => { hiddenAt = performance.now(); });
window.addEventListener('blur', () => { hiddenAt = performance.now(); });
let box: HTMLDivElement | null = null;

/* 時間戳是在一幀「開始」時打的，所以「這一幀跟上一幀隔多久」量到的是「上一幀」有多慢：
   每一幀先把自己的數字存在 last（重複用同一個物件，不產生垃圾），下一幀發現間隔太長，才把 last 記下來 */
const last = { who: '', names: '', art: 0, upd: 0, rnd: 0, hud: 0, mini: 0, gl3d: 0, cap: 0, upMB: 0, bake: 0, terr: 0, shadow: 0, prog: 0, tex: 0, geo: 0 };

/** main.ts 的 frame() 最後呼叫：ts = 這一幀的時間戳，t = 這一幀各段花幾毫秒 */
export function hitchFrame(ts: number, t: { upd: number; rnd: number; hud: number; mini: number }) {
  const gap = lastTs ? ts - lastTs : 0; lastTs = ts;
  const away = hiddenAt >= 0 && ts - hiddenAt < 1500;                     // 剛切回來的 1.5 秒內不算
  if (gap >= LIMIT && G.started && !away && !document.hidden) log(gap);                              // 上一幀（存在 last 裡）太慢了
  const gl = glInfo(), f = perf.f;
  last.art = perf.art; perf.art = 0; last.who = perf.artWho.length ? perf.artWho.join(' ｜ ') : ''; if (perf.artWho.length) perf.artWho.length = 0;
  last.upd = t.upd; last.rnd = t.rnd; last.hud = t.hud; last.mini = t.mini;
  last.gl3d = f.gl; last.cap = f.cap; last.upMB = f.up; last.bake = f.bake || 0; last.terr = f.tb || 0; last.shadow = f.sh ? 1 : 0;
  if (gl) {
    last.prog = gl.prog - prev.prog; last.tex = gl.tex - prev.tex; last.geo = gl.geo - prev.geo;
    last.names = last.prog > 0 ? gl.progs.slice(-last.prog).map(p => (p.type || "?").replace("Material", "") + (p.name ? "(" + p.name + ")" : "")).join(',') : '';   // 新編譯的是哪種材質的 shader
    prev = { prog: gl.prog, tex: gl.tex, geo: gl.geo };
  }
}

function log(gap: number) {
  const L = last, js = L.upd + L.rnd + L.hud + L.mini, me = G.me;
  let near = 0;
  if (me) for (const e of G.enemies) if (!e.dead && Math.abs(e.x - me.x) < 320 && Math.abs(e.y - me.y) < 240) near++;
  const r = {
    at: +(G.time).toFixed(1), gap: +gap.toFixed(1),
    js: +js.toFixed(1),                                                 // 那一幀的程式總共花多久
    outside: +Math.max(0, gap - 16.7 - js).toFixed(1),                  // 程式以外多出來的時間：記憶體回收、顯示卡還在忙、瀏覽器自己的事
    upd: +L.upd.toFixed(1), rnd: +L.rnd.toFixed(1), hud: +L.hud.toFixed(1), mini: +L.mini.toFixed(1),
    gl3d: +L.gl3d.toFixed(1), cap: +L.cap.toFixed(1), upMB: +L.upMB.toFixed(2), bake: +L.bake.toFixed(1), terr: +L.terr.toFixed(1), shadow: L.shadow,
    art: +L.art.toFixed(1),                                            // 那一幀第一次畫圖（怪物、新姿勢）花幾毫秒
    shaders: L.names, artWho: L.who,
    newShader: L.prog, newTex: L.tex, newGeo: L.geo,                    // 那一幀新編譯的 shader、新建的貼圖、新建的幾何
    region: G.region, near, boss: !!G.B && !G.B.dead,
    act: me ? [me.dodge > 0 && '翻滾', me.atkCd > 0 && '攻擊', me.skillCd > 0 && '技能冷卻中', me.hurt > 0 && '受傷', me.moving && '移動'].filter(Boolean).join(',') : '',
  };
  list.push(r); if (list.length > 300) list.shift();
  n++; if (gap > worst) worst = gap;
  if (ON) { unsent.push(r); show(); }
}

function show() {
  if (!box) { box = document.createElement('div'); box.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99999;font:12px monospace;color:#fff;background:#000a;padding:3px 6px;border-radius:4px;pointer-events:none'; document.body.appendChild(box); }
  box.textContent = '卡頓 ' + n + ' 次 · 最卡 ' + worst.toFixed(0) + 'ms';
}

if (ON) {
  show();
  setInterval(() => {
    if (!unsent.length) return;
    const body = unsent.map(r => JSON.stringify(r)).join('\n'); unsent = [];
    fetch('http://' + location.hostname + ':5199/hitch', { method: 'POST', mode: 'no-cors', body }).catch(() => {});   // 收不到也沒關係，console 的 __hitch.list 還在
  }, 2000);
}
(window as any).__hitch = { list };
