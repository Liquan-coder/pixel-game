/* ================= 新制飾品：4 個固定部位 × 4 套套裝 × 藍紫金緋紅（見 ~/Documents/pixel game/飾品設計與視覺總覽.md） =================
   · 部位固定：星戒 / 星墜 / 星印 / 星燈，同部位只能戴一件（G.me.trinkets[0..3] 就是這四格）
   · 飾品只給「能力值點數」（藍字），不給趴數。點數也算進武器需求（data/attrs.ts 的 attrOf）
   · 套裝：4 件同套才啟動（1 階）。之後每件紫以上讓 2 階更強、每件金以上讓 3 階更強，第 4 件才是完全體
     （照使用者 12-03 定的：第一件金就要有感，不要等湊滿 4 金才有變化）
   · 探索獨特飾品：自帶套裝標籤，算金階；虹光神物：不算任何套裝（戴了就少一件套裝）
   · 套裝效果現在只顯示在角色面板，戰鬥裡還沒做 */
import { G } from '../core/state';
import type { Item } from '../types';
import type { AttrKey } from './attrs';
import { TRINKET_ART } from '../art/trinketArt';

export type Part = 'ring' | 'pendant' | 'crest' | 'relic';
export const PARTS: { k: Part; n: string }[] = [{ k: 'ring', n: '星戒' }, { k: 'pendant', n: '星墜' }, { k: 'crest', n: '星印' }, { k: 'relic', n: '星燈' }];
export const PART_I: Record<Part, number> = { ring: 0, pendant: 1, crest: 2, relic: 3 };

/* 品質：顏色只給飾品用（武器防具不用藍紫金） */
export const SQ: Record<number, { n: string; c: string; hi: string; dk: string }> = {
  1: { n: '藍', c: '#4fa3ff', hi: '#d6ebff', dk: '#1e3550' },
  2: { n: '紫', c: '#b46cff', hi: '#f0dcff', dk: '#3a2456' },
  3: { n: '金', c: '#ffcf4a', hi: '#fff6c8', dk: '#4a3a14' },
  4: { n: '緋紅', c: '#ff3d55', hi: '#ffd0d6', dk: '#4a1420' },
};
export const RB_C = '#c9a6ff';                                          // 虹光（框另外用流動漸層）

/* 套裝。t = 每一階在做什麼；lv2 / lv3 = 紫（金）有 1～4 件時的樣子（第 4 件才有完全體的額外效果）
   at = 這套給的兩種能力值（主、副）；icon = 套裝圖騰：跟頭上的異常累積圖示同一套畫法（從下往上亮，亮滿 = 全開） */
export const SSETS: Record<string, { n: string; h1: string; src: string; at: [AttrKey, AttrKey]; t: string[]; lv2: string[]; lv3: string[]; icon: string[]; hx: number; hy: number; names: Record<Part, string>; flav: Record<Part, string> }> = {
  star: { n: '星詠', h1: '星技省力', src: '真星殘響場', at: ['int', 'end'],
    t: ['星技與武器技能花的體力減半', '星技冷卻變短', '技能觸發「真星爆裂」'],
    lv2: ['冷卻短一點', '冷卻再短一點', '冷卻短很多', '冷卻最短・回體力'],
    lv3: ['每 5 次爆一次', '每 4 次爆一次', '每 3 次爆一次', '每 2 次爆・範圍加倍'],
    icon: ['....x....', '....x....', '...xxx...', '..xxxxx..', 'xxxxxxxxx', '..xxxxx..', '...xxx...', '....x....', '....x....'], hx: 4, hy: 3,
    names: { ring: '觀星銀戒', pendant: '星盤吊墜', crest: '四角星芒印', relic: '微縮星象儀' },
    flav: { ring: '舊星台觀測者的入門信物。', pendant: '指針總是指著雲層之上。', crest: '深靛的琺瑯裡，嵌著四顆不會暗的星。', relic: '軌道還在轉，只是沒有人記得它在算什麼。' } },
  shadow: { n: '疾影', h1: '翻滾省力', src: '潮星試煉場', at: ['dex', 'luk'],
    t: ['翻滾花的體力變少', '完美閃避後，原地留下殘影吸引敵人', '完美閃避後的下一擊揮出「星弧星爆」'],
    lv2: ['殘影 1 秒', '殘影 2 秒', '殘影 3 秒', '殘影 4 秒・會引怪'],
    lv3: ['小星弧', '中星弧', '大星弧', '星弧全開・殘影爆炸'],
    icon: ['...xxxx..', '.xxxxx...', '.xxxx....', 'xxxx.....', 'xxxx.....', 'xxxx.....', '.xxxx....', '.xxxxx...', '...xxxx..'], hx: 4, hy: 1,
    names: { ring: '逐風爪戒', pendant: '海潮月牙墜', crest: '雙翼輕印', relic: '潮音霧瓶' },
    flav: { ring: '爪尖總朝著風來的方向。', pendant: '貼在耳邊，能聽見很遠的潮聲。', crest: '縫上它的披風，總比主人先動。', relic: '瓶裡的霧，從沒停止翻湧。' } },
  bone: { n: '巨骸', h1: '重擊不斷', src: '碎骨角鬥場', at: ['str', 'vit'],
    t: ['蓄力與重擊時不會被打斷', '霸體時受到的傷害變少', '受擊存怒氣，引爆星裂震波'],
    lv2: ['受傷少一點', '受傷再少一點', '受傷少很多', '受傷最少・推不動'],
    lv3: ['小震波', '中震波', '大震波', '巨型星裂震波'],
    icon: ['.xxxxxx.', 'xxxxxxxx', 'x..xx..x', 'x..xx..x', 'xxxxxxxx', '.xxx.xx.', '.xxxxxx.', '.x.xx.x.'], hx: 1, hy: 1,
    names: { ring: '巨獸指節戒', pendant: '熔銅骨牙墜', crest: '裂顱紋章', relic: '脈動石心殘片' },
    flav: { ring: '戴上去，拳頭會自己握緊。', pendant: '裂縫裡的火，三百年沒熄過。', crest: '眼窩裡燃著暗紅的餘燼。', relic: '握在手裡，能感覺到它還在跳。' } },
  blight: { n: '蝕星', h1: '刻印加速', src: '迷霧狩獵場', at: ['int', 'luk'],
    t: ['刻印累積更快', '刻印發作會傳染給旁邊的敵人', '引爆星蝕紫爆'],
    lv2: ['傳染 1 隻', '傳染 2 隻', '傳染 3 隻', '傳染 4 隻・會再傳'],
    lv3: ['小紫爆', '中紫爆', '大紫爆', '全場連鎖星蝕紫爆'],
    icon: ['..xxxxx..', '.xxx.xxx.', 'xxxx.xxxx', 'xxxx.xxxx', '.xxx.xxx.', '..xxxxx..'], hx: 2, hy: 1,
    names: { ring: '荊棘蝕戒', pendant: '紫晶淚墜', crest: '裂眼毒印', relic: '星蝕小藥壺' },
    flav: { ring: '戴久了，指尖會微微發紫。', pendant: '尖端的那一滴，從來沒有掉下來過。', crest: '中間那隻眼睛，偶爾會眨。', relic: '瓶口一直在冒煙，卻從沒變少。' } },
};
export const SSET_KEYS = Object.keys(SSETS);
/** 套裝自己的顏色（只用在套裝圖騰、格子底部那一點點底色；框的顏色還是品質） */
export const SET_C: Record<string, string> = { star: '#8fb0ff', shadow: '#56e0c4', bone: '#e2a46a', blight: '#a6e05a' };
/** 小的套裝圖騰（格子左上角、分組標題）：一格 1 像素，套裝色 */
export function setEmb(set: string, px = 1.4) {
  const R = SSETS[set].icon, H = R.length, W = R[0].length; let r = '';
  R.forEach((row, y) => { for (let x = 0; x < W; x++) if (row[x] === 'x') r += '<rect x="' + x + '" y="' + y + '" width="1.02" height="1.02"/>'; });
  return '<svg class="semb" width="' + (W * px).toFixed(1) + '" height="' + (H * px).toFixed(1) + '" viewBox="0 0 ' + W + ' ' + H + '" fill="' + SET_C[set] + '" shape-rendering="crispEdges">' + r + '</svg>';
}

/* 點數：主 / 副能力值，照品質（部位不同，主副對調一點點，免得四件長得一樣） */
const PTS: Record<number, [number, number]> = { 1: [3, 2], 2: [5, 3], 3: [7, 4], 4: [9, 5] };
function setPts(set: string, part: Part, q: number): Partial<Record<AttrKey, number>> {
  const [a, b] = SSETS[set].at, [m, s] = PTS[q], swap = part === 'pendant' || part === 'relic';
  return swap ? { [a]: s, [b]: m } : { [a]: m, [b]: s };
}

/* 探索獨特飾品（一次性地牢固定取得）：自己的造型、自帶套裝標籤、算金階 */
export const SUNIQ: Record<string, { n: string; part: Part; set: string; pts: Partial<Record<AttrKey, number>>; d: string; flav: string }> = {
  shadowbell: { n: '月影之鈴', part: 'relic', set: 'shadow', pts: { dex: 6, luk: 5 }, d: '翻滾穿過敵人時，順手劃出一道月牙斬擊', flav: '搖起來沒有聲音——聽見的人，已經被穿過去了。' },
  barrowlamp: { n: '守墓人的燈', part: 'relic', set: 'star', pts: { int: 6, vit: 5 }, d: '打倒敵人回一點血，並縮短星技冷卻', flav: '燈油是什麼做的，守墓人從來不說。' },
  giantheart: { n: '巨人的心臟', part: 'crest', set: 'bone', pts: { str: 7, vit: 5 }, d: '蓄滿的重擊放出震波，讓周圍的敵人暈眩', flav: '它比你的頭還大，而且還熱著。' },
  plaguevial: { n: '瘟疫之瓶', part: 'relic', set: 'blight', pts: { int: 7, luk: 4 }, d: '刻印發作時，傳染給附近最多 4 個敵人', flav: '瓶塞上刻著一行字：「別打開」。' },
  lastcrown: { n: '最後的王冠', part: 'pendant', set: 'star', pts: { int: 6, luk: 5 }, d: '生命越少，技能與星技越痛', flav: '王國只剩這頂冠，冠也只剩一半。' },
  queenheart: { n: '翠凝之心', part: 'pendant', set: 'shadow', pts: { vit: 5, dex: 6 }, d: '戰鬥中慢慢回復生命和體力', flav: '凝住的不是寶石，是一整座森林的春天。' },
};
/* 虹光神物（秘境 1%）：不算任何套裝，六種能力值各 +3 */
export const SRAIN: Record<string, { n: string; part: Part; d: string; flav: string }> = {
  starcore: { n: '萬能星核', part: 'crest', d: '算進身上的套裝，而且算金階', flav: '不屬於任何偽星的真星碎片，所有星紋都會向它靠攏。' },
  twinwolf: { n: '雙狼星印', part: 'pendant', d: '進入戰鬥時召喚冰炎雙星狼一起戰鬥，你重擊時雙狼同步撲咬', flav: '兩匹狼，一匹記得冬天，一匹記得火。' },
  infinitering: { n: '無盡星環', part: 'ring', d: '星技和武器技能花的體力減半，翻滾後馬上重來一輪普攻', flav: '環上的星，繞了一圈又回到起點。' },
  echochime: { n: '真星殘響鈴', part: 'relic', d: '刻印發作或星技打中後，1 秒後在原地再響一次（一半威力）', flav: '你聽見的不是鈴聲，是很久以前的回音。' },
};
const ALL6: Partial<Record<AttrKey, number>> = { vit: 3, end: 3, str: 3, dex: 3, int: 3, luk: 3 };

/* ---- 做一件 ---- */
export function makeStar(set: string, part: Part, q: number): Item {
  return { id: G.uid++, slot: 'trinket', type: 'st_' + set + '_' + part, ilvl: 0, rarity: 2, aff: {}, name: SSETS[set].names[part], st: { set, part, q } } as Item;
}
export function makeStarUnique(k: string): Item {
  const U = SUNIQ[k]; return { id: G.uid++, slot: 'trinket', type: 'st_uq_' + k, ilvl: 0, rarity: 4, aff: {}, name: U.n, st: { set: U.set, part: U.part, q: 3, uq: k } } as Item;
}
export function makeStarRain(k: string): Item {
  const R = SRAIN[k]; return { id: G.uid++, slot: 'trinket', type: 'st_rb_' + k, ilvl: 0, rarity: 4, aff: {}, name: R.n, st: { part: R.part, q: 3, rb: k } } as Item;
}
export const isStar = (it: Item | null) => !!(it && it.st);

/* ---- 查詢 ---- */
/** 這件飾品放哪一格（舊的戒指 → 星戒、項鍊 → 星墜） */
export function partIdx(it: Item): number { if (it.st) return PART_I[it.st.part as Part]; return it.type === 'amulet' ? 1 : 0; }
export const starPts = (it: Item | null): Partial<Record<AttrKey, number>> => !it || !it.st ? {} : it.st.rb ? ALL6 : it.st.uq ? SUNIQ[it.st.uq].pts : setPts(it.st.set, it.st.part as Part, it.st.q);
/** 身上飾品給的能力值點數（藍字） */
export function ptsOf(ts: (Item | null)[] = []) {
  const o: Partial<Record<AttrKey, number>> = {};
  for (const t of ts) { const p = starPts(t); for (const k in p) o[k] = (o[k] || 0) + p[k]; }
  return o;
}
/** 飾品的顏色：品質色；虹光 = 淡紫（框另外加流動漸層）；舊飾品回傳 null（照舊的顏色） */
export const starColor = (it: Item | null) => !it || !it.st ? null : it.st.rb ? RB_C : SQ[it.st.q].c;
export const starQName = (it: Item) => it.st.rb ? '虹光' : it.st.uq ? '獨特・金' : SQ[it.st.q].n;
export function starDesc(it: Item) {                                    // 獨特 / 虹光的專屬效果、氛圍文字
  const s = it.st; if (!s) return { d: '', flav: '' };
  if (s.uq) return { d: SUNIQ[s.uq].d, flav: SUNIQ[s.uq].flav };
  if (s.rb) return { d: SRAIN[s.rb].d, flav: SRAIN[s.rb].flav };
  return { d: '', flav: SSETS[s.set].flav[s.part as Part] };
}

/** 套裝狀態。k[0] = 幾件同套、k[1] = 幾件紫以上、k[2] = 幾件金以上（湊滿 4 件才開始算）；red = 幾件緋紅
 *  萬能星核：算進件數最多的那套，算金階 */
export function setState(ts: (Item | null)[] = [], force?: string) {     // force = 指定看哪一套（換裝時看「新的那套」湊了幾件）
  const cnt: Record<string, number> = {}, core = ts.some(t => t && t.st && t.st.rb === 'starcore');
  for (const t of ts) if (t && t.st && t.st.set) cnt[t.st.set] = (cnt[t.st.set] || 0) + 1;
  const set = force || Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || null;
  if (!set) return { set: null as string | null, n: 0, open: false, k: [0, 0, 0], red: 0, qs: [0, 0, 0, 0] };
  const qs = ts.map(t => t && t.st && (t.st.set === set || t.st.rb === 'starcore') ? t.st.q : 0);
  const n = (cnt[set] || 0) + (core ? 1 : 0), open = n >= 4;
  return { set, n: Math.min(4, n), open, k: [Math.min(4, n), open ? qs.filter(q => q >= 2).length : 0, open ? qs.filter(q => q >= 3).length : 0], red: open ? qs.filter(q => q >= 4).length : 0, qs };
}

/* ---- 套裝圖騰（像素 SVG）：f = 0～1 累積多少，q = 用哪個品質的顏色。滿了會發光（CSS 的 .full） ---- */
export function setGauge(set: string, f: number, q: number, P = 3) {
  const S = SSETS[set], R = S.icon, H = R.length, W = R[0].length, from = H - Math.round(H * Math.min(1, f)), C = SQ[q];
  let o = '', c = '';
  R.forEach((r, y) => { for (let x = 0; x < W; x++) if (r[x] !== '.') {
    o += '<rect x="' + x * P + '" y="' + y * P + '" width="' + (P + 2) + '" height="' + (P + 2) + '" fill="#0e0b14"/>';
    c += '<rect x="' + (x * P + 1) + '" y="' + (y * P + 1) + '" width="' + P + '" height="' + P + '" fill="' + (y < from ? C.dk : x === S.hx && y === S.hy ? C.hi : C.c) + '"/>'; } });
  return '<svg class="sgauge' + (f >= 1 ? ' full' : '') + '" style="--glow:' + C.c + '" width="' + (W * P + 2) + '" height="' + (H * P + 2) + '" viewBox="0 0 ' + (W * P + 2) + ' ' + (H * P + 2) + '" shape-rendering="crispEdges">' + o + c + '</svg>';
}

/* ---- 圖示：第一次用到才畫（26 張全畫要幾十毫秒，打開背包才需要）
   掛在 data/items.ts 的 ICON / ICON_URL 上（getter），背包、商店、地上的掉落物不用改就畫得出來 ---- */
export function registerStarIcons(ICON: Record<string, HTMLCanvasElement>, ICON_URL: Record<string, string>) {
  const types = [...SSET_KEYS.flatMap(s => PARTS.map(p => 'st_' + s + '_' + p.k)), ...Object.keys(SUNIQ).map(k => 'st_uq_' + k), ...Object.keys(SRAIN).map(k => 'st_rb_' + k)];
  const cv: Record<string, HTMLCanvasElement> = {}, url: Record<string, string> = {};
  const draw = (t: string) => { if (!cv[t]) cv[t] = TRINKET_ART[t.slice(3)](); return cv[t]; };
  for (const t of types) {
    Object.defineProperty(ICON, t, { get: () => draw(t), enumerable: true });
    Object.defineProperty(ICON_URL, t, { enumerable: true, get: () => { if (url[t] !== undefined) return url[t];
      const c = draw(t), n = Math.max(c.width, c.height) + 4, sq = document.createElement('canvas'); sq.width = sq.height = n * 2;
      const g = sq.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(c, (n - c.width) & ~1, (n - c.height) & ~1, c.width * 2, c.height * 2);
      try { url[t] = sq.toDataURL(); } catch (e) { url[t] = ''; } return url[t]; } });
  }
}
