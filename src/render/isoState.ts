/* 斜視角 demo 的開關和鏡頭狀態（單獨一個小檔案：input.ts 很早就被 import，不能連帶載入地形模組，不然 import 順序會亂掉）
   mode：'dia' = 45° 菱形（暗黑、Hades）；'front' = 正面斜俯視（寶可夢、星露谷、CrossCode：格子不轉，看得到牆的正面）
   網址：?iso = 45°，?iso=front = 正面 */
const q = new URLSearchParams(location.search).get('iso');
export const iso = { on: q !== null, mode: (q === 'front' ? 'front' : 'dia') as 'dia' | 'front', ox: 0, oy: 0, px: 0, py: 0, init: false };
/** 卡頓記錄器：第一次畫圖時記下是誰叫的（呼叫堆疊裡第一個不是 art/sprite、art/monsters 的地方）＋大小。只有第一次畫才會跑，很少 */
export function artWho(w: number, h: number, ms: number) { if (ms < 1 || perf.artWho.length > 8) return; const st = (new Error().stack || '').split('\n').slice(2).map(l => l.replace(/^\s*at\s*/, '').replace(/\(?https?:\/\/[^/]+\/src\//, '').replace(/\?[^:]*/, '').replace(/\)$/, '')).filter(l => !/art\/sprite|art\/monsters\.ts.*sculpt/.test(l)).slice(0, 3).join(' ← '); const s = w + 'x' + h + ' ' + ms.toFixed(1) + 'ms ' + st; perf.artWho.push(s); (window as any).__artLog?.push(s); }
export const perf = { artWho: [] as string[], art: 0, render: 0, calls: 0, terr: 0, cap: 0, up: 0, gl: 0, ents: 0, f: { cap: 0, up: 0, gl: 0, bake: 0, tb: 0, sh: 0 }, worst: { ms: 0, cap: 0, up: 0, gl: 0, ents: 0, lights: 0, bake: 0, tb: 0, sh: 0 }, lights: 0 };   // f = 這一幀的原始值；worst = 最近 2 秒最卡的一幀   // cap = 擷取角色、up = 上傳貼圖、gl = 3D 繪圖（毫秒，平均）                                     // 畫一幀平均花幾毫秒（?lab 顯示）
export const three = { on: !new URLSearchParams(location.search).has('2d') && q === null };   // three.js 模式（render/three3d.ts）：3dtest 上預設開，?2d 回到原本的 2D（?iso 舊 demo 也會關掉它）
