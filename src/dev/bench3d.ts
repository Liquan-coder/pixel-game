/* ================= ?lab：3D 效能實驗 =================
   目的：在真手機上確認 3D 版跑不跑得動，跑不動的話是哪一樣在拖慢。
   · 四個開關（一次關一樣）：陰影、點光源、打光、混色。按鈕亮著 = 開著
   · 「自動測 90 秒」：自動走路 + 叫一群小怪，依序測 7 種設定（全開、各關一樣、立牌改面向鏡頭、全關），每種先暖身 3 秒（換設定會重編 shader）再量 10 秒，最後跳出一張表
   · 全開 = 正式的樣子：傳說對決式鏡頭 + 立牌半立（會投影子）+ 石柱等真的 3D。「立牌改面向鏡頭」那列看立起來多花多少
   量的是「兩次畫面更新之間隔多久」（requestAnimationFrame），CPU 和顯示卡的時間都算在裡面，不是只量 CPU 的 perf.gl */
import { fx3, setThreeVisible, stand } from '../render/three3d';
import { iso, perf, three } from '../render/isoState';
import { keys } from '../game/player';
import { toast } from '../ui/hud';

type Fx = typeof fx3;
const SW: [keyof Fx, string][] = [['shadow', '陰影'], ['pts', '點光源'], ['lit', '打光'], ['blend', '混色']];
const ALL_ON: Fx = { shadow: true, pts: true, lit: true, blend: true };
// 第三格 = 立牌的擺法（沒寫 = 半立，正式的樣子）
const CFG: [string, Partial<Fx>, ('half' | 'up' | 'cam')?][] = [['全開（現在的樣子）', {}], ['關陰影', { shadow: false }], ['關點光源', { pts: false }], ['關打光', { lit: false }], ['關混色', { blend: false }],
  ['立牌改面向鏡頭', {}, 'cam'], ['四樣全關', { shadow: false, pts: false, lit: false, blend: false }]];
const WARM = 3000, MEAS = 10000;
type Row = { name: string; fps: number; slow: number; p95: number; cpu: number };

export function mountBench(bar: HTMLElement, before: Element | null, spawn: () => void) {
  const wrap = document.createElement('span'); wrap.style.display = 'contents';
  wrap.innerHTML = '<span class="sep"></span><b style="color:#c8a8ff">3D 實驗</b>'
    + SW.map(([k, n]) => `<button type="button" tabindex="-1" data-b3="${k}" class="on">${n}</button>`).join('')
    + '<button type="button" tabindex="-1" data-b3="run">自動測 90 秒</button>';
  bar.insertBefore(wrap, before);
  const sync = () => { for (const [k] of SW) wrap.querySelector(`[data-b3="${k}"]`).classList.toggle('on', fx3[k]); };
  wrap.addEventListener('click', ev => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-b3]'); if (!b) return; b.blur();
    const k = b.dataset.b3;
    if (k === 'run') { run(sync, spawn); return; }
    if (running) return;
    to3D(); fx3[k] = !fx3[k]; sync();
    toast(SW.find(s => s[0] === k)[1] + '：' + (fx3[k] ? '開' : '關'), '#c8a8ff');
  });
}

function to3D() {
  if (three.on) return;
  iso.on = false; iso.init = false; three.on = true; setThreeVisible(true);
  const ib = document.querySelector('#labBar [data-a="iso"]'); if (ib) { ib.textContent = '視角：3D'; ib.classList.remove('on'); }
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
/* 量 ms 毫秒：每一幀記下跟上一幀隔多久 */
function measure(ms: number): Promise<Omit<Row, 'name'>> {
  return new Promise(res => {
    const dts: number[] = []; let last = -1, cpu = 0, end = 0;
    const f = (t: number) => {
      if (last < 0) end = t + ms; else { dts.push(t - last); cpu += perf.render; }
      last = t;
      if (t < end || last === t && dts.length === 0) { requestAnimationFrame(f); return; }
      const sum = dts.reduce((a, b) => a + b, 0), s = [...dts].sort((a, b) => a - b);
      res({ fps: dts.length * 1000 / sum, slow: 100 * dts.filter(d => d > 20).length / dts.length, p95: s[Math.floor(s.length * .95)], cpu: cpu / dts.length });
    };
    requestAnimationFrame(f);
  });
}

let running = false;
async function run(sync: () => void, spawn: () => void) {
  if (running) return; running = true;
  to3D(); spawn();
  const saved = { ...fx3 }, savedMode = stand.mode, dirs = ['right', 'down', 'left', 'up'], t0 = performance.now();
  let walking = true;
  const walk = () => { if (!walking) return; const k = Math.floor((performance.now() - t0) / 1500) % 4; dirs.forEach((d, i) => keys[d] = i === k); requestAnimationFrame(walk); };   // 走正方形：每 1.5 秒轉一次彎，會走回原地
  walk();
  const rows: Row[] = [];
  try {
    for (let i = 0; i < CFG.length; i++) {
      const [name, c, mode = 'half'] = CFG[i];
      Object.assign(fx3, ALL_ON, c); stand.mode = mode; sync();
      toast(`測效能 ${i + 1}/${CFG.length}：${name}`, '#c8a8ff');
      await wait(WARM);
      rows.push({ name, ...await measure(MEAS) });
    }
  } finally {
    walking = false; for (const d of dirs) keys[d] = false;
    Object.assign(fx3, saved); stand.mode = savedMode; sync(); running = false;
  }
  console.table(rows);
  show(rows);
}

/* 結果：一張表 + 一句白話結論 */
function verdict(rows: Row[]) {
  const ok = (r: Row) => r.fps >= 57 && r.slow < 3;
  const base = rows[0], all = rows[rows.length - 1];
  if (ok(base)) return '全開就穩 60 幀：現在的光影手機跑得動，不用拆。接著開著玩 10 分鐘，看手機熱了以後還穩不穩。';
  const best = rows.slice(1, -1).reduce((a, b) => (b.fps - b.slow > a.fps - a.slow ? b : a));
  if (ok(best)) return `只要「${best.name}」就穩 60 幀：瓶頸主要是這一樣，只拆它就好。`;
  if (ok(all)) return '單關一樣都不夠，四樣全關才穩 60 幀：光影整體太重，照中間路線（不打光、烘焙明暗、陰影貼片）做。';
  return '四樣全關還是掉幀：瓶頸不在光影（可能是畫面上的東西太多、或 CPU 端），這時候才值得評估改純 Canvas。';
}
function show(rows: Row[]) {
  document.getElementById('bench3d')?.remove();
  const el = document.createElement('div'); el.id = 'bench3d';
  el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:99999;background:#1a1428f0;color:#e8e0ff;border:1px solid #6a4ad0;border-radius:10px;padding:14px 16px;font:13px/1.5 system-ui,sans-serif;max-width:calc(100vw - 32px);box-sizing:border-box';
  const cell = 'padding:3px 8px;text-align:right;font-variant-numeric:tabular-nums';
  const col = (r: Row) => r.fps >= 57 && r.slow < 3 ? '#9affb0' : r.fps >= 45 ? '#ffd27a' : '#ff8a8a';
  el.innerHTML = `<b style="font-size:15px">3D 效能結果</b>
    <div style="overflow-x:auto;margin:8px 0"><table style="border-collapse:collapse;white-space:nowrap">
    <tr style="opacity:.7"><th style="text-align:left;padding:3px 8px">設定</th><th style="${cell}">每秒幾幀</th><th style="${cell}">掉幀比例</th><th style="${cell}">最慢 5% 的一幀</th><th style="${cell}">畫圖 CPU</th></tr>
    ${rows.map(r => `<tr><td style="padding:3px 8px">${r.name}</td><td style="${cell};color:${col(r)};font-weight:700;font-size:15px">${r.fps.toFixed(0)}</td><td style="${cell}">${r.slow.toFixed(1)}%</td><td style="${cell}">${r.p95.toFixed(1)}ms</td><td style="${cell}">${r.cpu.toFixed(1)}ms</td></tr>`).join('')}
    </table></div>
    <div style="max-width:420px">${verdict(rows)}</div>
    <div style="opacity:.6;font-size:12px;margin-top:6px">掉幀 = 那一幀超過 20ms（沒趕上 60 幀）。手機要關掉「低電量模式」，不然 Safari 會鎖 30 幀。</div>
    <button type="button" style="margin-top:10px;font:inherit;color:inherit;background:#2a2040;border:1px solid #4a3a70;border-radius:5px;padding:5px 12px">關閉</button>`;
  el.querySelector('button').addEventListener('click', () => el.remove());
  for (const t of ['pointerdown', 'touchstart', 'mousedown']) el.addEventListener(t, e => e.stopPropagation());
  document.body.appendChild(el);
}
