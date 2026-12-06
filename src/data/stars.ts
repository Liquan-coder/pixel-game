/* ================= 新制飾品（修補版方向 1：套裝與品質徹底脫鉤） =================
   · 部位固定：星戒 / 星墜 / 星印 / 星燈（G.me.trinkets[0..3]）
   · 與六維能力值徹底分家：升級點數專管武器門檻與底盤；飾品改給實戰大趴數詞條（不吃軟上限稀釋）
   · 詞條結構：藍／紫 = 1 條固定主詞條；金／緋紅 = 固定主詞條 ＋ 精選池 1 條隨機大詞條（含改節奏機能詞條）
   · 套裝規則：2 件啟動 Ⅱ 階、4 件啟動 Ⅳ 階大招（不看品質，支援 2+2 混搭）
   · 探索獨特：固定主詞條 ＋ 專屬機制（無隨機第 2 條，自帶套裝標籤）
   · 虹光神物：全部自帶百搭（計入身上最多件數的套裝），但限戴 1 件；帶 2 條頂規詞條 ＋ 王牌專屬機制 */
import { G } from '../core/state';
import type { Item } from '../types';
import type { AttrKey } from './attrs';
import { TRINKET_ART } from '../art/trinketArt';

export type Part = 'ring' | 'pendant' | 'crest' | 'relic';
export const PARTS: { k: Part; n: string }[] = [{ k: 'ring', n: '星戒' }, { k: 'pendant', n: '星墜' }, { k: 'crest', n: '星印' }, { k: 'relic', n: '星燈' }];
export const PART_I: Record<Part, number> = { ring: 0, pendant: 1, crest: 2, relic: 3 };

/* 品質顏色（飾品專用） */
export const SQ: Record<number, { n: string; c: string; hi: string; dk: string }> = {
  1: { n: '藍', c: '#52a8ff', hi: '#d6ebff', dk: '#1e3550' },
  2: { n: '紫', c: '#b66eff', hi: '#f0dcff', dk: '#3a2456' },
  3: { n: '金', c: '#ffd04d', hi: '#fff6c8', dk: '#4a3a14' },
  4: { n: '緋紅', c: '#ff3b56', hi: '#ffd0d6', dk: '#4a1420' },
};
export const UQ_C = '#ff9a4a';                                          // 獨特（琥珀橙，跟金品分開；格子／名字另加流光）
export const RB_C = '#dcbcff';                                          // 虹光（框另加流彩漸層）

/* 套裝（2 件 = Ⅱ 階、4 件 = Ⅳ 階大招，不看品質） */
export const SSETS: Record<string, {
  n: string; src: string; t2: [string, string]; t4: [string, string];
  icon: string[]; hx: number; hy: number; names: Record<Part, string>; flav: Record<Part, string>;
}> = {
  star: { n: '星詠', src: '真星殘響場',
    t2: ['星技省力', '星技與武器技能耗體減半'],
    t4: ['真星爆裂', '星技冷卻縮短，每 2 次施放引爆真星爆裂'],
    icon: ['....x....', '....x....', '...xxx...', '..xxxxx..', 'xxxxxxxxx', '..xxxxx..', '...xxx...', '....x....', '....x....'], hx: 4, hy: 3,
    names: { ring: '觀星銀戒', pendant: '星盤吊墜', crest: '四角星芒印', relic: '微縮星象儀' },
    flav: { ring: '舊星台觀測者的入門信物。', pendant: '指針總是指著雲層之上。', crest: '深靛琺瑯裡嵌著四顆不暗的星。', relic: '軌道還在轉，無人記得它在算什麼。' } },
  shadow: { n: '疾影', src: '潮星試煉場',
    t2: ['翻滾省力', '翻滾消耗的體力大幅減少'],
    t4: ['星弧星爆', '完美閃避留下殘影，下一擊揮出星弧星爆'],
    icon: ['...xxxx..', '.xxxxx...', '.xxxx....', 'xxxx.....', 'xxxx.....', 'xxxx.....', '.xxxx....', '.xxxxx...', '...xxxx..'], hx: 4, hy: 1,
    names: { ring: '逐風爪戒', pendant: '海潮月牙墜', crest: '雙翼輕印', relic: '潮音霧瓶' },
    flav: { ring: '爪尖總朝著風來的方向。', pendant: '貼在耳邊，能聽見遠方的潮聲。', crest: '縫上它的披風，總比主人先動。', relic: '瓶裡的霧，從沒停止翻湧。' } },
  bone: { n: '巨骸', src: '碎骨角鬥場',
    t2: ['重擊不斷', '蓄力與重擊時不會被打斷'],
    t4: ['星裂震波', '霸體大幅減傷，受擊蓄怒引爆星裂震波'],
    icon: ['.xxxxxx.', 'xxxxxxxx', 'x..xx..x', 'x..xx..x', 'xxxxxxxx', '.xxx.xx.', '.xxxxxx.', '.x.xx.x.'], hx: 1, hy: 1,
    names: { ring: '巨獸指節戒', pendant: '熔銅骨牙墜', crest: '裂顱紋章', relic: '脈動石心殘片' },
    flav: { ring: '戴上去，拳頭會自己握緊。', pendant: '裂縫裡的火，三百年沒熄過。', crest: '眼窩裡燃著暗紅的餘燼。', relic: '握在手裡，能感覺到它還在跳。' } },
  blight: { n: '蝕星', src: '迷霧狩獵場',
    t2: ['刻印加速', '出血、凍傷等刻印累積速度加快'],
    t4: ['星蝕連鎖', '刻印發作傳染周圍敵人並引爆星蝕紫爆'],
    icon: ['..xxxxx..', '.xxx.xxx.', 'xxxx.xxxx', 'xxxx.xxxx', '.xxx.xxx.', '..xxxxx..'], hx: 2, hy: 1,
    names: { ring: '荊棘蝕戒', pendant: '紫晶淚墜', crest: '裂眼毒印', relic: '星蝕小藥壺' },
    flav: { ring: '戴久了，指尖會微微發紫。', pendant: '尖端的那一滴，從沒掉下來過。', crest: '中間那隻眼睛，偶爾會眨。', relic: '瓶口一直在冒煙，卻從沒變少。' } },
};
export const SSET_KEYS = Object.keys(SSETS);
export const SET_C: Record<string, string> = { star: '#8eb2ff', shadow: '#56e0c4', bone: '#e8a76b', blight: '#a8e05c' };

/** 星紋套裝幾何徽章 SVG（與星盤、導覽一致的銳利星象線條） */
const SET_SVG: Record<string, string> = {
  // 星詠：四芒觀星徽＋中空菱核＋四角微星
  star: '<path fill-rule="evenodd" d="M12 1.2L14.5 9.5L22.8 12L14.5 14.5L12 22.8L9.5 14.5L1.2 12L9.5 9.5ZM12 8.2L8.2 12L12 15.8L15.8 12Z"/><polygon points="12,10.2 13.8,12 12,13.8 10.2,12"/><circle cx="5.2" cy="5.2" r="1.05" opacity=".75"/><circle cx="18.8" cy="5.2" r="1.05" opacity=".75"/><circle cx="5.2" cy="18.8" r="1.05" opacity=".75"/><circle cx="18.8" cy="18.8" r="1.05" opacity=".75"/>',
  // 疾影：銳利朔月刃弧＋內側疾星閃芒
  shadow: '<path d="M15.8 2.6A9.6 9.6 0 1 0 15.8 21.4A7.3 7.3 0 1 1 15.8 2.6Z"/><polygon points="17.2,7.6 18.2,10.8 21.4,11.8 18.2,12.8 17.2,16 16.2,12.8 13,11.8 16.2,10.8"/>',
  // 巨骸：切面雙角獸骸紋章
  bone: '<path fill-rule="evenodd" d="M3.4 2.4L7.8 7.4L12 5.4L16.2 7.4L20.6 2.4L19.6 13.2L16.4 16.4L15.4 21.2H13.6V18.6H12.7V21.2H11.3V18.6H10.4V21.2H8.6L7.6 16.4L4.4 13.2ZM7.2 10.8L6.8 13.4L9.8 14.5L10.8 12.2ZM16.8 10.8L13.2 12.2L14.2 14.5L17.2 13.4ZM12 14.4L10.8 16.6L12 17.6L13.2 16.6Z"/>',
  // 蝕星：尖稜蝕月魔瞳＋直裂星眸
  blight: '<path fill-rule="evenodd" d="M1.4 12C5 6.4 8.6 4.6 12 4.6C15.4 4.6 19 6.4 22.6 12C19 17.6 15.4 19.4 12 19.4C8.6 19.4 5 17.6 1.4 12ZM12 7.1A4.9 4.9 0 1 0 12 16.9A4.9 4.9 0 1 0 12 7.1Z"/><path d="M12 8C13.3 10 13.3 14 12 16C10.7 14 10.7 10 12 8Z"/><polygon points="12,1.4 13.2,3.5 10.8,3.5" opacity=".8"/><polygon points="12,22.6 13.2,20.5 10.8,20.5" opacity=".8"/>',
};
export function setEmb(set: string, px = 1.4) {
  const d = SET_SVG[set]; if (!d) return '';
  const sz = Math.round(px <= 6 ? px * 11 : px);
  return '<svg class="semb" width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" fill="' + SET_C[set] + '" aria-hidden="true">' + d + '</svg>';
}
/** 虹光百搭四色稜星徽（取代方塊「虹」字） */
export function rbEmb(sz = 13) {
  return '<svg class="semb rb" width="' + sz + '" height="' + sz + '" viewBox="0 0 24 24" aria-hidden="true">' +
    '<polygon points="12,1.5 14.8,9.2 12,12 9.2,9.2" fill="#82e9ff"/>' +
    '<polygon points="22.5,12 14.8,14.8 12,12 14.8,9.2" fill="#ffe17d"/>' +
    '<polygon points="12,22.5 9.2,14.8 12,12 14.8,14.8" fill="#d8a8ff"/>' +
    '<polygon points="1.5,12 9.2,9.2 12,12 9.2,14.8" fill="#8bb8ff"/>' +
    '<polygon points="12,7.2 13.4,10.6 16.8,12 13.4,13.4 12,16.8 10.6,13.4 7.2,12 10.6,10.6" fill="#ffffff"/>' +
    '</svg>';
}

/* 詞條：一般飾品只用這 13 條（使用者 12-06 定的），順序 = 面板上的顯示順序
   輸出：攻擊力、攻擊速度、暴擊率、技能傷害、技能冷卻、蓄力速度
   異常：異常累積、異常傷害
   生存：防禦力、最大生命、吸血、體力回復速度、反傷
   要撐的流派：一般攻擊、技能、蓄力、暴擊、異常、防禦、反傷、吸血 */
export const STAT_META: Record<string, { n: string; c: string; fmt: (v: number) => string; mech?: boolean }> = {
  atkPct:   { n: '攻擊力',       c: '#f2c14e', fmt: v => '+' + v + '%' },
  aspd:     { n: '攻擊速度',     c: '#56e0c4', fmt: v => '+' + v + '%' },
  crit:     { n: '暴擊率',       c: '#ffd04d', fmt: v => '+' + v + '%' },
  skillPct: { n: '技能傷害',     c: '#8eb2ff', fmt: v => '+' + v + '%' },
  cdr:      { n: '技能冷卻',     c: '#8eb2ff', fmt: v => '+' + v + '%' },   // +100% = 冷卻時間減半
  charge:   { n: '蓄力速度',     c: '#e8a76b', fmt: v => '+' + v + '%' },
  fxBuild:  { n: '異常累積',     c: '#a8e05c', fmt: v => '+' + v + '%' },
  ailPct:   { n: '異常傷害',     c: '#a8e05c', fmt: v => '+' + v + '%' },
  def:      { n: '防禦力',       c: '#93c5ff', fmt: v => '+' + v },
  hpPct:    { n: '最大生命',     c: '#ff848b', fmt: v => '+' + v + '%' },
  lifesteal:{ n: '吸血',         c: '#ff7a84', fmt: v => '+' + v + '%' },
  stRegen:  { n: '體力回復速度', c: '#6fd97c', fmt: v => '+' + v + '%' },
  thorns:   { n: '反傷',         c: '#c88aff', fmt: v => v + '%' },
};
export const STAT_KEYS = Object.keys(STAT_META);

/* 4 套 × 4 部位固定主詞條：[詞條 key, [藍, 紫, 金, 緋紅]]
   星詠 = 技能流、疾影 = 暴擊／攻速、巨骸 = 蓄力／防禦／反傷、蝕星 = 異常／吸血 */
const MAIN_STAT: Record<string, Record<Part, [string, [number, number, number, number]]>> = {
  star:   { ring: ['atkPct', [5, 9, 13, 18]],  pendant: ['hpPct', [6, 10, 15, 20]],      crest: ['cdr', [5, 8, 12, 16]],      relic: ['skillPct', [8, 14, 20, 28]] },
  shadow: { ring: ['crit', [4, 7, 10, 14]],    pendant: ['stRegen', [10, 16, 24, 32]],   crest: ['aspd', [4, 7, 10, 14]],     relic: ['atkPct', [5, 9, 13, 18]] },
  bone:   { ring: ['atkPct', [5, 9, 13, 18]],  pendant: ['def', [5, 8, 12, 16]],         crest: ['charge', [12, 20, 30, 40]], relic: ['thorns', [15, 25, 35, 50]] },
  blight: { ring: ['atkPct', [5, 9, 13, 18]],  pendant: ['lifesteal', [1, 2, 3, 4]],     crest: ['fxBuild', [15, 25, 38, 50]], relic: ['ailPct', [10, 16, 24, 34]] },
};

/* 金／緋紅隨機第 2 條詞條池（通用 6 條＋套裝專屬 2 條，數值固定不浮動：[金, 緋紅]） */
const SUB_COMMON: [string, [number, number]][] = [
  ['atkPct', [8, 12]], ['crit', [6, 9]], ['hpPct', [10, 15]], ['def', [8, 12]], ['lifesteal', [2, 3]], ['stRegen', [15, 22]],
];
const SUB_SET: Record<string, [string, [number, number]][]> = {
  star:   [['skillPct', [12, 18]], ['cdr', [7, 10]]],
  shadow: [['aspd', [8, 12]],      ['crit', [6, 9]]],
  bone:   [['charge', [18, 26]],   ['thorns', [25, 40]]],
  blight: [['ailPct', [14, 20]],   ['fxBuild', [20, 30]]],
};
function rollSub(set: string, q: number): [string, number] | undefined {
  if (q < 3) return undefined;
  const pool = [...SUB_COMMON, ...(SUB_SET[set] || [])];
  const [k, vals] = pool[Math.floor(Math.random() * pool.length)];
  return [k, vals[q >= 4 ? 1 : 0]];
}

/* 探索獨特飾品（一次性地牢固定取得）：固定主詞條 ＋ 專屬流派機制（無隨機第 2 條） */
export const SUNIQ: Record<string, { n: string; part: Part; set: string; main: [string, number]; d: string; flav: string }> = {
  shadowbell: { n: '月影之鈴',   part: 'relic',   set: 'shadow', main: ['aspd', 10],     d: '翻滾穿過敵人時，順手劃出一道月牙斬擊', flav: '聽見鈴聲的人，已經被穿過去了。' },
  barrowlamp: { n: '守墓人的燈', part: 'relic',   set: 'star',   main: ['skillPct', 20], d: '打倒敵人回血並縮短星技冷卻', flav: '燈油是什麼做的，守墓人從來不說。' },
  giantheart: { n: '巨人的心臟', part: 'crest',   set: 'bone',   main: ['charge', 30],   d: '蓄滿的重擊放出震波，讓周圍敵人暈眩', flav: '它比你的頭還大，而且還熱著。' },
  plaguevial: { n: '瘟疫之瓶',   part: 'relic',   set: 'blight', main: ['ailPct', 24],   d: '刻印發作時，傳染給附近最多 4 個敵人', flav: '瓶塞上刻著一行字：「別打開」。' },
  lastcrown:  { n: '最後的王冠', part: 'pendant', set: 'star',   main: ['hpPct', 15],    d: '生命越少，技能與星技越痛', flav: '王國只剩這頂冠，冠也只剩一半。' },
  queenheart: { n: '翠凝之心',   part: 'pendant', set: 'shadow', main: ['stRegen', 24], d: '戰鬥中慢慢回復生命與體力', flav: '凝住的不是寶石，是一整座森林的春天。' },
};

/* 虹光神物（秘境 1%）：全部自帶百搭（計入身上最多套裝），但限戴 1 件；固定雙頂規詞條 ＋ 王牌機制 */
export const SRAIN: Record<string, { n: string; part: Part; eff: [string, number][]; d: string; flav: string }> = {
  starcore:     { n: '萬能星核',   part: 'crest',   eff: [['atkPct', 15], ['crit', 9]],  d: '百搭任意套裝，並讓套裝所有效果大幅強化', flav: '不屬於任何偽星的真星碎片，星紋都會向它靠攏。' },
  twinwolf:     { n: '雙狼星印',   part: 'pendant', eff: [['hpPct', 20], ['crit', 9]],       d: '進戰召喚冰炎雙星狼協戰，重擊時雙狼同步撲咬', flav: '兩匹狼，一匹記得冬天，一匹記得火。' },
  infinitering: { n: '無盡星環',   part: 'ring',    eff: [['atkPct', 18], ['cdr', 12]],      d: '星技與武器技能耗體減半，翻滾後重來一輪普攻', flav: '環上的星繞了一圈又回到起點。' },
  echochime:    { n: '真星殘響鈴', part: 'relic',   eff: [['skillPct', 25], ['ailPct', 20]], d: '刻印發作或星技命中後，1 秒後原地再迴響一次', flav: '你聽見的不是鈴聲，是很久以前的回音。' },
};

/* ---- 做一件 ---- */
export function makeStar(set: string, part: Part, q: number): Item {
  const sub = rollSub(set, q);
  return { id: G.uid++, slot: 'trinket', type: 'st_' + set + '_' + part, ilvl: 0, rarity: q >= 3 ? 3 : 2, aff: {}, name: SSETS[set].names[part], st: { set, part, q, ...(sub ? { sub } : {}) } } as Item;
}
export function makeStarUnique(k: string): Item {
  const U = SUNIQ[k]; return { id: G.uid++, slot: 'trinket', type: 'st_uq_' + k, ilvl: 0, rarity: 4, aff: {}, name: U.n, st: { set: U.set, part: U.part, q: 3, uq: k } } as Item;
}
export function makeStarRain(k: string): Item {
  const R = SRAIN[k]; return { id: G.uid++, slot: 'trinket', type: 'st_rb_' + k, ilvl: 0, rarity: 4, aff: {}, name: R.n, st: { part: R.part, q: 3, rb: k } } as Item;
}
/** 讀檔：舊存檔的金／緋紅飾品，第 2 條是已經拿掉的詞條（對首領傷、藥水回血…）→ 從新的池子重抽一條 */
export function fixStarSub(it: Item) {
  const s = it.st; if (s && s.set && s.sub && !STAT_META[s.sub[0]]) s.sub = rollSub(s.set, s.q);
  return it;
}
export const isStar = (it: Item | null) => !!(it && it.st);

/* ---- 查詢 ---- */
/** 這件飾品放哪一格（舊的戒指 → 星戒、項鍊 → 星墜） */
export function partIdx(it: Item): number { if (it.st) return PART_I[it.st.part as Part]; return it.type === 'amulet' ? 1 : 0; }
/** 與六維徹底分家：新制飾品不再加六維點數（保留 export 供相容） */
export const starPts = (_it: Item | null): Partial<Record<AttrKey, number>> => ({});
export const ptsOf = (_ts: (Item | null)[] = []): Partial<Record<AttrKey, number>> => ({});

/** 飾品的結構化詞條（主詞條＋隨機／固定副詞條） */
export function starLines(it: Item | null): { k: string; v: number; random?: boolean }[] {
  if (!it || !it.st) return [];
  const s = it.st;
  if (s.rb && SRAIN[s.rb]) return SRAIN[s.rb].eff.map(([k, v]) => ({ k, v }));
  if (s.uq && SUNIQ[s.uq]) { const [k, v] = SUNIQ[s.uq].main; return [{ k, v }]; }
  if (s.set && MAIN_STAT[s.set]) {
    const [mk, mv] = MAIN_STAT[s.set][s.part as Part];
    const out: { k: string; v: number; random?: boolean }[] = [{ k: mk, v: mv[Math.max(0, Math.min(3, (s.q || 1) - 1))] }];
    if (s.sub) out.push({ k: s.sub[0], v: s.sub[1], random: true });
    return out;
  }
  return [];
}
/** 飾品實戰效果表（接進 data/items.ts 的 effOf → game/player.ts 的 calcStats） */
export function starEff(it: Item | null): Record<string, number> {
  const o: Record<string, number> = {};
  for (const l of starLines(it)) o[l.k] = (o[l.k] || 0) + l.v;
  return o;
}
/** 飾品品質色 */
export const starColor = (it: Item | null) => !it || !it.st ? null : it.st.rb ? RB_C : it.st.uq ? UQ_C : SQ[it.st.q]?.c || SQ[1].c;
export const starQName = (it: Item) => !it.st ? '' : it.st.rb ? '虹光' : it.st.uq ? '獨特' : SQ[it.st.q]?.n || '藍';
export function starDesc(it: Item) {
  const s = it.st; if (!s) return { d: '', flav: '' };
  if (s.uq && SUNIQ[s.uq]) return { d: SUNIQ[s.uq].d, flav: SUNIQ[s.uq].flav };
  if (s.rb && SRAIN[s.rb]) return { d: SRAIN[s.rb].d, flav: SRAIN[s.rb].flav };
  return { d: '', flav: s.set && SSETS[s.set] ? SSETS[s.set].flav[s.part as Part] : '' };
}
/** 身上是否已有其他部位戴著虹光（虹光限戴 1 件） */
export function otherRainbow(ts: (Item | null)[], skipIdx: number): Item | null {
  for (let i = 0; i < ts.length; i++) if (i !== skipIdx && ts[i]?.st?.rb) return ts[i];
  return null;
}

export interface SetInfo { set: string; n: number; on2: boolean; on4: boolean; rb: boolean; qs: number[]; rbIdx: number }

/** 計算身上所有套裝（2 件啟動 Ⅱ 階、4 件啟動 Ⅳ 階，支援 2+2 混搭；虹光百搭進件數最多的那套） */
export function setStates(ts: (Item | null)[] = []): SetInfo[] {
  const cnt: Record<string, number> = {};
  const rbIdx = ts.findIndex(t => t && t.st && t.st.rb);
  for (const t of ts) if (t && t.st && t.st.set) cnt[t.st.set] = (cnt[t.st.set] || 0) + 1;
  const keys = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  const all: SetInfo[] = keys.map((set, idx) => {
    const useRb = rbIdx >= 0 && idx === 0;
    const n = Math.min(4, cnt[set] + (useRb ? 1 : 0));
    const qs = ts.map((t, i) => t && t.st && t.st.set === set ? t.st.q : useRb && i === rbIdx ? 5 : 0);   // 5 = 虹光百搭佔位
    return { set, n, on2: n >= 2, on4: n >= 4, rb: useRb, qs, rbIdx: useRb ? rbIdx : -1 };
  });
  const active = all.filter(s => s.on2);
  return active.length ? active : all.slice(0, 1);
}

/** 主套裝（或指定看哪一套） */
export function setState(ts: (Item | null)[] = [], force?: string) {
  const list = setStates(ts);
  if (!force) {
    const s = list[0];
    if (!s) return { set: null as string | null, n: 0, on2: false, on4: false, open: false, rb: false, qs: [0, 0, 0, 0] };
    return { ...s, open: s.on2 };
  }
  const rbIdx = ts.findIndex(t => t && t.st && t.st.rb);
  const qs = ts.map((t, i) => t && t.st && t.st.set === force ? t.st.q : i === rbIdx ? 5 : 0);
  const n = Math.min(4, qs.filter(q => q > 0).length);
  return { set: force, n, on2: n >= 2, on4: n >= 4, open: n >= 2, rb: rbIdx >= 0, qs };
}

/* ---- 圖示：第一次用到才畫，掛在 data/items.ts 的 ICON / ICON_URL 上 ---- */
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
