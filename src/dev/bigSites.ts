/* ================= 開發用：?big 原型的「地點」（先做起始原野 + 南方邊陲岬角） =================
   小景點是「看一眼」的風景；地點是「真的一個地方」：有邊界、有建築、有守著它的怪（各有角色）、有寶箱、有故事。
   · 晨風鎮：房子 + 原本的鎮民（村長、鐵匠、修女……）搬過來
   · 廢棄的磨坊村：風車還在轉；死去的村民在睡、在巡邏、在守門；磨坊旁有守墓人和寶箱；麥田裡躲著一個女孩
   · 王都斥候的廢哨站：瞭望塔（可以爬上去看遠方）、王城亡衛
   · 古哨堡：石牆、四角塔樓、中間的主堡；石衛守著黃金寶箱
   · 狼窩：林子圍起來的空地，狼群在睡，頭狼守著冒險者留下的東西
   · 廢棄的禮拜堂：墓地裡的食屍鬼，禮拜堂裡的寶箱
   · 史萊姆泉：泉水邊的史萊姆和大史萊姆
   · 巡邏的馬車：被詛咒的石像魔拉著，王城亡衛跟在兩邊，車後有黃金寶箱；打起來馬車會停，石像魔倒下馬車就不走了
   · 野外的怪照「邏輯」出生：水邊有史萊姆、林子邊有狼群、小景點旁邊有跟它有關的怪；路上、營火旁、空曠的草原沒有怪
   格局用文字格子畫（下面的 SITES），一格一個字：
     地形  ' ' 空地   '.' 不動   '#' 石牆   '%' 樹籬   'P' 石柱   'H' 房子（長方形一塊）   ':' 路   '_' 石地板   '~' 水   'o' 石頭   '=' 木板（船）
     怪物  'm' 閒晃   'z' 睡覺   'g' 站崗   '1'~'4' 巡邏路線（從 1 出發，依序走）   'E' 精英   'M' 第二種怪（minion2）
     東西  'C' 寶箱   'X' 寶箱怪   'f' 火盆   'a' 熄掉的營火 + 煙   'w' 井   'b' 木桶   'k' 木箱   's' 麻袋   'h' 稻草堆   'c' 菜田   'y' 稻草人
           'F' 木柵欄   't' 帳篷   'r' 墓碑   'x' 十字墓   'u' 翻倒的馬車   'B' 白骨   'K' 頭骨堆   'G' 螢光   'n' NPC   'L' 留下的信   'Q' 大東西（風車 / 瞭望塔，一塊）
           'J' 王都的旗子   'S' 插在地上的劍   'R' 符文   'V' 籠子   'Y' 羊（不會打人的動物，在附近吃草）
   「低調」：地圖上不能一眼看出「這塊方方正正的是一個地點」→ 外圈的空地、樹籬會被雜訊吃掉（留下原本的地形）、石牆會塌出缺口和碎石；
     雜樹只避開真的蓋到的格子（不是整個長方形），所以邊緣是參差的。地名不寫在地圖上，只在走進去時跳一下。
   這個檔案分兩段：buildSites / populateWild 在生成地圖時跑（只碰地圖資料）；startSites 在遊戲開始後跑（寶箱、NPC、掛勾）。 */
import { G } from '../core/state';
import { BRIDGE, CAMPS, CLIFF, GROUND, HOUSE, HOUSES, MW, PILLAR, PROPS, RFLOOR, ROAD, ROCK, RWALL, TREE, TS, WALKABLE, WATER, WH, braziers, discovered, glows, map, spawns } from '../world/map';
import { DECO } from '../world/deco';
import { PLAIN, SITE, SMOKE, VIGS, h32, putDec, vnoise } from './bigDeco';

const OL = '#07060b';
const I = (x: number, y: number) => y * MW + x;
const inF = (x: number, y: number) => x >= 0 && y >= 0 && x < MW && y < WH;
function rng(a: number) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

type Site = { id: string; name: string; sub: string; at: [number, number]; minion: string; minion2?: string; elite?: { kind: string; name: string }; chest?: number; big?: 'windmill' | 'tower';
  npc?: { look: string; name: string; lines: string[] }; letter?: { title: string; text: string }; rows: string[]; box?: { x0: number; y0: number; x1: number; y1: number }; lv?: number };
export const SITES: Site[] = [
  { id: 'mill', name: '廢棄的磨坊村', sub: '風車還在轉，磨坊裡卻沒有人', at: [172, 182], minion: 'skel', elite: { kind: 'ghoulB', name: '磨坊的守墓人' }, chest: 1, big: 'windmill',
    npc: { look: 'girl', name: '躲在麥田裡的女孩', lines: ['……妳不是他們吧？妳的眼睛是亮的。', '那天晚上大家都睡著了，然後……就再也沒有醒來。他們現在還在村子裡走來走去。', '磨坊旁邊那個大個子，以前是幫大家挖墓的人。他到現在還在挖。', '晨風鎮……鎮上的人會收留我嗎？'] },
    letter: { title: '磨坊主的日記', text: '風車今天又自己轉起來了。明明沒有風。\n\n夜裡聽見有人在麥田裡走路，數了數腳步聲，跟村子的人數一樣多。\n\n守墓人說，北邊的王都送來了一車「星屑」，叫我們磨成粉。我把最後一袋鎖在磨坊旁的箱子裡了。誰也不要打開。' },
    rows: [
      '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
      '% n c  c  c  c     h     QQQ       %',
      '%                y       QQQ   b   %',
      '%   c  c  c  c      h    QQQ  k    %',
      '%                         E    C   %',
      '%   c  c  c  c          z  s       %',
      '#                                  #',
      '#  HHHH    HHHHH   HHHH      w     #',
      '#  HHHH    HHHHH   HHHH            #',
      '#  HHHH    HHHHH   HHHH       L    #',
      ':    1                        2    :',
      '::::::::::::::::::::::::::::::::::::',
      '#      z a z           m           #',
      '#  HHHHH    HHH    k b   HHHHH     #',
      '#  HHHHH    HHH    X     HHHHH     #',
      '#  HHHHH    HHH          HHHHH     #',
      '#    4                        3    #',
      '#  t     B     h      F            #',
      '### ######## ###### ##### ##########',
    ] },
  { id: 'post', name: '王都斥候的廢哨站', sub: '從這裡看得見對岸的王都', at: [138, 151], minion: 'ghoulK', elite: { kind: 'ghoulK', name: '最後的斥候隊長' }, chest: 1, big: 'tower',
    letter: { title: '斥候的報告（沒有送出去）', text: '內海的橋斷了。從這裡回不去王都。\n\n我們照命令守著這座塔，看著對岸。城裡的燈一盞一盞熄掉，只剩觀星塔頂那一點光。\n\n要回去，只能繞路：西邊過荒地的大橋，或東邊走熔岩那裡的下水道。隊長說兩條都是送死。' },
    rows: [
      '########  ##############',
      '#  t    b k     t      #',
      '#   a z      QQ     z  #',
      '#  g         QQ   C    #',
      '#      1    E     2    #',
      '#  F        L    s  k  #',
      '#      4          3  g #',
      '##########  ############',
    ] },
  { id: 'fort', name: '古哨堡', sub: '守著南方海岸的舊堡壘', at: [152, 207], minion: 'skel', elite: { kind: 'golem', name: '哨堡的石衛' }, chest: 2,
    letter: { title: '哨堡的值勤表', text: '第一班：塔樓。第二班：城門。第三班：主堡。\n\n石衛不用換班。它不吃、不睡、也不會老。\n\n我們走了以後，它還會一直守在主堡門口吧。等到下一個有資格的人來。' },
    rows: [
      'PPP#########  #########PPP',
      'PPP   b k          k b PPP',
      'PPP  ________________  PPP',
      '#    _  ##########  _     #',
      '#  z _  #   C    #  _  m  #',
      '#    _  #   E    #  _     #',
      '#  f _  #        #  _  f  #',
      '#    _  ####  ####  _     #',
      '#  1 _              _  2  #',
      '#    ________________     #',
      '#  L        a        r  r #',
      'PPP       z   z      PPP  ',
      'PPP     4      3     PPP  ',
      'PPP##########::#######PPP ',
    ] },
  { id: 'den', name: '狼窩', sub: '林子裡的空地，到處是啃過的骨頭', at: [130, 189], minion: 'wolf', elite: { kind: 'wolf', name: '灰鬃頭狼' }, chest: 0,
    letter: { title: '被撕破的地圖', text: '（地圖的一角，上面用炭筆畫了一個圈）\n\n「磨坊村東邊的田裡埋著東西。別讓守墓人看見。」' },
    rows: [
      '..%%%%%%%%%%%%%%%%%%..',
      '.%%%%%  %%%%%%  %%%%%.',
      '%%%%  B    K     B %%%',
      '%%   z    z    B   z%%',
      '%%       E      C   %%',
      '%%  B     z   L  K  %%',
      '%%%   K       B   %%%%',
      '.%%%%%%%      %%%%%%%.',
      '..%%%%%%%%  %%%%%%%%..',
    ] },
  { id: 'chapel', name: '廢棄的禮拜堂', sub: '墓碑比村子裡的人還多', at: [112, 172], minion: 'ghoulB', chest: 1,
    letter: { title: '守墓人的禱詞', text: '願星光照著回不了家的人。\n願他們躺下，不再起來。\n\n（後面被人用指甲刮掉了。）' },
    rows: [
      ' r  x  r  x       #######  ',
      '                  #__C__#  ',
      ' x  r  r  r   G   #__f__#  ',
      '    m             #_____#  ',
      ' r  x  z  x       ##_ _##  ',
      '            L              ',
      ' x  r  m  r                ',
    ] },
  { id: 'spring', name: '史萊姆泉', sub: '清澈的泉水，冒著一顆一顆的泡泡', at: [166, 170], minion: 'slime', elite: { kind: 'slime', name: '泉中的大史萊姆' }, chest: 0,
    rows: [
      '....  ~~~~~  ....',
      '..   ~~~~~~~   ..',
      '.  m ~~~~~~~ m  .',
      '   ~~~~~~~~~~~   ',
      ' m ~~~~~~~~~~~ m ',
      '   ~~~~~~~~~~~ C ',
      '.  m  ~~~~~~  E  ',
      '..    ~~~~~    ..',
    ] },
  { id: 'camp', name: '王都士兵的野營', sub: '橋斷了以後，他們就一直在這裡等命令', at: [172, 156], minion: 'ghoulK', chest: 1,
    letter: { title: '沒有蓋章的命令書', text: '「守住東邊的路，直到王都派人來接替。」\n\n下面有人用很小的字補了一句：\n「已經第三個冬天了。」' },
    rows: [
      '...F   F   F  ...',
      '.  t     t    J .',
      '  g   z     k b  ',
      '     z  f  z     ',
      ' J   1      2  t ',
      '  t     C  s     ',
      '.  k  L   g    F.',
      '...   F    F  ...',
    ] },
  { id: 'field', name: '古戰場', sub: '插在地上的劍，比活著的人還多', at: [137, 171], minion: 'skel', elite: { kind: 'ghoulK', name: '沒有倒下的旗手' }, chest: 1,
    letter: { title: '寫到一半的家書', text: '媽媽：\n\n明天就要跟王都的軍隊打了。隊長說，打贏了就能回家。\n\n如果妳收到這封信，就代表' },
    rows: [
      '.    S    B     S    .',
      '  B     m    J     S  ',
      ' S   J     S    m   B ',
      '    m    B   E    S   ',
      '  S    K   C    B   J ',
      ' B   S    m   S  L m  ',
      '.   J    B    S   B  .',
    ] },
  { id: 'henge', name: '巨石陣', sub: '石頭上的紋路，跟觀星塔的一樣', at: [118, 183], minion: '', elite: { kind: 'golem', name: '陣心的石像' }, chest: 2,
    rows: [
      '...   P   P   ...',
      '.  P         P  .',
      '  P   o   o    P ',
      ' P      E       P',
      '   o   R C R   o ',
      ' P              P',
      '  P    o   o   P ',
      '.  P         P  .',
      '...   P   P   ...',
    ] },
  { id: 'farm', name: '牧羊人的家', sub: '還有煙從煙囪冒出來', at: [160, 151], minion: '',
    npc: { look: 'elder', name: '牧羊的老人', lines: ['坐吧，旅人。這附近就只剩我這一家了。', '羊比人好，牠們不會半夜起來走路。', '西邊那片插滿劍的地方，有個拿旗子的傢伙，到現在還在等衝鋒的號角。', '路上那個石頭做的大傢伙，從我小時候就在晨風鎮和東口之間來回走。它在等誰，沒人知道。'] },
    rows: [
      '..F  F  F  F ....',
      '.F  Y   Y   F  h.',
      '      Y          ',
      ' F  Y    Y  F HHH',
      '  F  F   F  F HHH',
      '   h    n     HHH',
      '.   w      b  k .',
    ] },
  { id: 'wreck', name: '擱淺的船', sub: '船底朝天，螃蟹在甲板上築了窩', at: [159, 216], minion: 'crabT', minion2: 'skel', chest: 1,
    letter: { title: '航海日誌（最後一頁）', text: '霧太濃了，看不見燈塔。\n\n船底撞上了什麼東西。不是礁石，它在動。\n\n大家都在往岸上游。我把貨單和最後一點錢鎖進船長室的箱子。' },
    rows: [
      '..  ~~~~~~~~~~~~~ ..',
      '.  ~~~~~~~~~~~~~~~~ ',
      '  ~~~~ ==== ~~~~~~~ ',
      '   ~ =======  ~~~   ',
      '    ======C== b     ',
      '   m =z===M== k  m  ',
      '  k   =====  M    B ',
      '.   b    L     s   .',
    ] },
  { id: 'hut', name: '獵人小屋', sub: '門口掛著的不是獸皮，是獵人自己的斗篷', at: [146, 225], minion: 'wolf', chest: 0,
    letter: { title: '獵人的筆記', text: '那頭灰鬃的頭狼又來了。這次牠帶了更多的狼。\n\n陷阱都被咬斷了。牠記得我放陷阱的地方。\n\n如果我回不來，箱子裡的弓留給下一個敢進狼窩的人。' },
    rows: [
      '%%..   %%%  ..%%',
      '%  B    HHH  k  ',
      '   z    HHH  b  ',
      ' V      HHH   %%',
      '%   a   C L    %',
      '%  m     z   B  ',
      '%%%   %%   m  %%',
    ] },
];
const TILE: Record<string, number> = { '#': RWALL, '%': TREE, P: PILLAR, H: HOUSE, ':': ROAD, _: RFLOOR, '~': WATER, o: ROCK, '=': BRIDGE };

/* ---------- 生成時：記下來，遊戲開始後才放進 CHESTS / NPCS ---------- */
type Pend = { kind: 'chest'; id: string; tx: number; ty: number; tier: number; lv: number; mimic: boolean } | { kind: 'npc'; site: string; look: string; name: string; lines: string[]; tx: number; ty: number; lv: number };
const PEND: Pend[] = [];
const NOTES: { x: number; y: number; id: string; title: string; text: string }[] = [];
const BIGS: { kind: 'windmill' | 'tower'; x: number; y: number; site: Site }[] = [];
let F = 1, START = { x: 0, y: 0 }, TOWN = { tx: 0, ty: 0 };
const lvAt = (tx: number, ty: number) => Math.max(1, Math.min(12, 1 + Math.round(Math.min(1, Math.hypot(tx - START.x, ty - START.y) / (45 * F)) * 11)));
/** 只有景色和場景（2026-12-01 使用者定的）：怪物、寶箱、NPC、信都先不放，等劇情定案再加。地點的建築、擺設、小動物照放；馬車沒有石像魔拉，停在路邊 */
export const SCENERY_ONLY = true;
const sp = (tx: number, ty: number, kind: string, lv: number, extra: any = {}) => { const s = { tx, ty, x: tx * TS + 8, y: ty * TS + 8, kind, lv, alive: false, timer: 0, ...extra }; if (!SCENERY_ONLY) spawns.push(s); return s; };

/** 生成地圖時：晨風鎮 + 各個地點（要在小景點、雜樹之前） */
export function buildSites(f: number, start: [number, number], town: [number, number]) {
  F = f; START = { x: Math.round(start[0] * F), y: Math.round(start[1] * F) }; TOWN = { tx: Math.round(town[0] * F), ty: Math.round(town[1] * F) };
  buildTown();
  for (const s of SITES) stampSite(s);
  setupCaravan();
  fieldElites();
}
/* 晨風鎮：跟正式版一樣的排法（中間廣場、十字街、一圈房子） */
function buildTown() {
  const { tx: cx, ty: cy } = TOWN, R = 12;
  for (let y = cy - R - 5; y <= cy + R + 5; y++) for (let x = cx - R - 5; x <= cx + R + 5; x++) { if (!inF(x, y)) continue; const d = Math.hypot(x - cx, y - cy), i = I(x, y);
    if (d > R + 2 + (vnoise(x, y, 3.5, 41) - .5) * 7) continue;                           // 鎮的邊緣歪歪扭扭（地圖上不要是一個正圓）
    SITE[i] = 1; if (map[i] !== ROAD) map[i] = GROUND;
    if (d < 4.6 || (Math.abs(y - cy) <= 1 && Math.abs(x - cx) < R - 1) || (Math.abs(x - cx) <= 1 && Math.abs(y - cy) < R - 1)) map[i] = ROAD; }
  const LAY = [[-10, -8, 4, 4], [-5, -11, 4, 4], [3, -10, 5, 4], [-10, 3, 4, 4], [4, 3, 5, 4], [-5, 6, 3, 3], [9, -4, 3, 3]];
  LAY.forEach(([dx, dy, w, h], k) => { const x0 = cx + dx, y0 = cy + dy; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) map[I(x, y)] = HOUSE;
    const door = I(x0 + (w >> 1), y0 + h); if (!WALKABLE(map[door])) map[door] = GROUND; HOUSES.push({ tx: x0, ty: y0, w, h, roof: (k * 3) % 4, snow: false, smith: k === 4 }); });
  if (PLAIN) return;                                                    // PLAIN：鎮上只留房子和路，火盆、木桶、木箱、稻草堆、煙都不放
  braziers.push({ x: cx * TS + 8 - 40, y: cy * TS + 12 }, { x: cx * TS + 8 + 40, y: cy * TS + 12 });
  for (const [dx, dy] of [[-9, -3], [7, 8], [-3, 9]]) putDec(cx + dx, cy + dy, 'barrel');
  putDec(cx + 8, cy - 7, 'crate'); putDec(cx - 7, cy + 7, 'hay'); SMOKE.push({ x: (cx - 3) * TS, y: (cy - 12) * TS }, { x: (cx + 6) * TS, y: (cy - 11) * TS });
}
/* 草圖座標只是大概的位置：在附近 ±24 格找一個「底下沒有水、懸崖、別的地點」的地方（離原本越近越好）。有 '~' 的（擱淺的船）本來就要碰到水，不找 */
function settle(s: Site, cx: number, cy: number, W: number, H: number): [number, number] {
  if (s.rows.some(r => r.includes('~'))) return [cx, cy];
  let best: [number, number] = [cx, cy], bs = 1e9;
  for (let dy = -24; dy <= 24; dy += 2) for (let dx = -24; dx <= 24; dx += 2) { let bad = 0;
    for (let y = -2; y < H + 2; y += 2) for (let x = -2; x < W + 2; x += 2) { const tx = cx + dx - (W >> 1) + x, ty = cy + dy - (H >> 1) + y, i = I(tx, ty);
      if (!inF(tx, ty) || map[i] === WATER || map[i] === CLIFF || map[i] === RWALL) bad += 3; else if (SITE[i]) bad += 2; }
    const sc = bad * 40 + Math.hypot(dx, dy); if (sc < bs) { bs = sc; best = [cx + dx, cy + dy]; } }
  return best;
}
function stampSite(s: Site) {
  const H = s.rows.length, W = Math.max(...s.rows.map(r => r.length)), [cx, cy] = settle(s, Math.round(s.at[0] * F), Math.round(s.at[1] * F), W, H), x0 = cx - (W >> 1), y0 = cy - (H >> 1);
  s.box = { x0, y0, x1: x0 + W, y1: y0 + H }; s.lv = lvAt(cx, cy);
  const ch = (x: number, y: number) => (s.rows[y] || '')[x] || '.';
  const floorNear = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => ch(x + dx, y + dy) === '_');
  /* 低調：外圈 3 格的空地 / 樹籬照雜訊留一部分（其他維持原本的地形）；石牆、石柱塌掉一些（缺口、碎石） */
  const seed = s.id.charCodeAt(0) * 7 + s.id.length;
  const eff = (x: number, y: number) => { const c = ch(x, y), tx = x0 + x, ty = y0 + y;
    if (c === ' ' || c === '%') { const e = Math.min(x, y, W - 1 - x, H - 1 - y); return e >= 3 || vnoise(tx, ty, 3.2, seed) * 3.2 < e + .6 ? c : '.'; }
    if (c === '#' || c === 'P') { const k = vnoise(tx, ty, 2.6, seed + 5); return k < .36 ? (h32(tx, ty, seed) < .45 ? 'o' : ' ') : c; }
    return c; };
  /* 地形 */
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = eff(x, y), tx = x0 + x, ty = y0 + y; if (c === '.' || !inF(tx, ty)) continue;
    map[I(tx, ty)] = TILE[c] ?? (floorNear(x, y) || c === '_' ? RFLOOR : GROUND);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (inF(tx + dx, ty + dy)) SITE[I(tx + dx, ty + dy)] = 1; }   // 只有真的蓋到的格子（+2 格）不長雜樹、不放小景點 → 邊緣是參差的
  /* 房子：一塊一塊的 H */
  const seen = new Set<number>(); let k = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (ch(x, y) !== 'H' || seen.has(y * W + x)) continue;
    let w = 0; while (ch(x + w, y) === 'H') w++; let h = 0; while ([...Array(w)].every((_, i) => ch(x + i, y + h) === 'H')) h++;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) seen.add((y + yy) * W + x + xx);
    const door = I(x0 + x + (w >> 1), y0 + y + h); if (!WALKABLE(map[door])) map[door] = GROUND;
    HOUSES.push({ tx: x0 + x, ty: y0 + y, w, h, roof: (k++ * 3 + 1) % 4, snow: false }); }
  /* 怪、東西 */
  const lv = s.lv, R = rng(s.id.length * 977 + cx), route: number[][] = [];
  for (const d of ['1', '2', '3', '4']) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ch(x, y) === d) route.push([(x0 + x) * TS + 8, (y0 + y) * TS + 8]);
  let qx = -1, qy = -1, qw = 0, qh = 0, nC = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = ch(x, y), tx = x0 + x, ty = y0 + y;
    if (PLAIN) continue;                                                // PLAIN：地點只留地形和房子；木桶、火盆、墓碑、風車、瞭望塔這些舊 2D 擺設都不放
    if (s.minion === '' && 'mzg1'.includes(c)) continue;
    switch (c) {
      case 'm': sp(tx, ty, s.minion, lv, { site: s.id }); break;
      case 'M': if (s.minion2) sp(tx, ty, s.minion2, lv, { site: s.id }); break;
      case 'J': putDec(tx, ty, 'banner', { cloth: ['#4a1820', '#6a2430', '#8a3a40'], sigil: '#f2c14e' }); break;
      case 'S': putDec(tx, ty, 'sword'); break; case 'R': putDec(tx, ty, 'runes'); break;
      case 'V': putDec(tx, ty, 'cage'); PROPS.push({ x: tx * TS + 8, y: ty * TS + 8, r: 8 }); break;
      case 'Y': HERDS.push({ k: 'sheep', tx, ty }); break;
      case 'z': sp(tx, ty, s.minion, lv, { site: s.id, role: 'sleep' }); break;
      case 'g': sp(tx, ty, s.minion, lv, { site: s.id, role: 'guard' }); break;
      case '1': sp(tx, ty, s.minion, lv, { site: s.id, role: 'patrol', patrol: route, pi: 1 }); break;
      case 'E': if (s.elite) sp(tx, ty, s.elite.kind, lv + 2, { site: s.id, role: 'guard', elite: true, ename: s.elite.name, once: 'elite:' + s.elite.name }); break;
      case 'C': PEND.push({ kind: 'chest', id: 'site_' + s.id + '_' + nC++, tx, ty, tier: s.chest ?? 0, lv: lv + 1, mimic: false }); break;
      case 'X': PEND.push({ kind: 'chest', id: 'site_' + s.id + '_' + nC++, tx, ty, tier: 1, lv: lv + 1, mimic: true }); break;
      case 'f': braziers.push({ x: tx * TS + 8, y: ty * TS + 12 }); break;
      case 'a': putDec(tx, ty, 'ashes'); SMOKE.push({ x: tx * TS + 8, y: ty * TS + 8 }); break;
      case 'w': putDec(tx, ty, 'well'); PROPS.push({ x: tx * TS + 8, y: ty * TS + 10, r: 13 }); break;
      case 'b': putDec(tx, ty, 'barrel'); break; case 'k': putDec(tx, ty, 'crate'); break; case 's': putDec(tx, ty, 'sack'); break;
      case 'h': putDec(tx, ty, 'hay'); PROPS.push({ x: tx * TS + 8, y: ty * TS + 8, r: 9 }); break;
      case 'c': putDec(tx, ty, 'crops', { ripe: R() < .5 }); break; case 'y': putDec(tx, ty, 'scarecrow'); break;
      case 'F': putDec(tx, ty, 'fence', { n: 3, broken: true }); break; case 't': putDec(tx, ty, 'tent'); PROPS.push({ x: tx * TS + 8, y: ty * TS + 8, r: 12 }); break;
      case 'r': putDec(tx, ty, 'tomb'); break; case 'x': putDec(tx, ty, 'cross'); break; case 'u': putDec(tx, ty, 'cart'); break;
      case 'B': putDec(tx, ty, 'bones'); break; case 'K': putDec(tx, ty, 'skulls'); break;
      case 'G': glows.push({ tx, ty, x: tx * TS + 8, y: ty * TS + 8, ph: R() * 10 } as any); break;
      case 'n': if (s.npc) PEND.push({ kind: 'npc', site: s.id, ...s.npc, tx, ty, lv }); break;
      case 'L': if (s.letter && !SCENERY_ONLY) { NOTES.push({ x: tx * TS + 8, y: ty * TS + 10, id: 'note_' + s.id, ...s.letter }); putDec(tx, ty, 'letter'); } break;
      case 'Q': if (qx < 0) { qx = x; qy = y; while (ch(x + qw, y) === 'Q') qw++; while (ch(x, y + qh) === 'Q') qh++; } break;
    } }
  if (qx >= 0 && s.big) { const bx = (x0 + qx + qw / 2) * TS, by = (y0 + qy + qh) * TS; BIGS.push({ kind: s.big, x: bx, y: by, site: s }); PROPS.push({ x: bx, y: by - 8, r: s.big === 'windmill' ? 16 : 13 }); }
}

/* ---------- 巡邏的馬車：沿著西邊的路（晨風鎮 ↔ 鏡湖）來回走 ---------- */
const CAR = { path: [] as number[][], len: [] as number[], total: 0, s: 0, dir: 1, x: 0, y: 0, hx: 0, hy: 0, ax: 1, ay: 0, dead: false, stop: false, puller: null as any, escorts: [] as any[], chest: null as any, spd: 11 };
function setupCaravan() {
  CAR.path = [[150, 160], [124, 163], [98, 160], [76, 150]].map(([u, v]) => [Math.round(u * F) * TS + 8, Math.round(v * F) * TS + 8]);
  CAR.len = []; CAR.total = 0; for (let i = 0; i < CAR.path.length - 1; i++) { const L = Math.hypot(CAR.path[i + 1][0] - CAR.path[i][0], CAR.path[i + 1][1] - CAR.path[i][1]); CAR.len.push(L); CAR.total += L; }
  CAR.s = 18 * TS; place(); const lv = lvAt(Math.round(CAR.hx / TS), Math.round(CAR.hy / TS)) + 2;
  CAR.puller = sp(Math.round(CAR.hx / TS), Math.round(CAR.hy / TS), 'golem', lv, { role: 'puller' });
  CAR.escorts = [-1, 1].map(side => sp(Math.round(CAR.x / TS), Math.round(CAR.y / TS) + side, 'ghoulK', lv, { role: 'escort', side }));
  PEND.push({ kind: 'chest', id: 'caravan_west', tx: Math.round(CAR.x / TS), ty: Math.round(CAR.y / TS), tier: 2, lv: lv + 2, mimic: false });
}
function at(s: number) { s = Math.max(0, Math.min(CAR.total, s)); let i = 0; while (i < CAR.len.length - 1 && s > CAR.len[i]) { s -= CAR.len[i]; i++; }
  const [ax, ay] = CAR.path[i], [bx, by] = CAR.path[i + 1], k = Math.min(1, s / CAR.len[i]); return [ax + (bx - ax) * k, ay + (by - ay) * k, (bx - ax) / CAR.len[i], (by - ay) / CAR.len[i]]; }
function place() { const h = at(CAR.s), c = at(CAR.s - CAR.dir * 26); CAR.hx = h[0]; CAR.hy = h[1]; CAR.x = c[0]; CAR.y = c[1]; CAR.ax = h[2] * CAR.dir; CAR.ay = h[3] * CAR.dir; }
function updateCaravan(dt: number) {
  const crew = [CAR.puller, ...CAR.escorts];
  CAR.dead = !CAR.puller.alive;                                          // 拉車的石像魔倒下 → 馬車停在原地（坐營火後牠會回來，馬車又開始走）
  CAR.stop = crew.some(s => s.ent && !s.ent.dead && s.ent.state !== 'idle' && s.ent.state !== 'return');   // 打起來了 → 停下來
  if (!CAR.dead && !CAR.stop) { CAR.s += CAR.dir * CAR.spd * dt; if (CAR.s > CAR.total - 4 * TS) { CAR.s = CAR.total - 4 * TS; CAR.dir = -1; } if (CAR.s < 18 * TS) { CAR.s = 18 * TS; CAR.dir = 1; } }
  place();
  const nx = -CAR.ay, ny = CAR.ax;
  const pull = CAR.puller; pull.x = CAR.hx; pull.y = CAR.hy; pull.tx = Math.round(CAR.hx / TS); pull.ty = Math.round(CAR.hy / TS);
  if (pull.ent && !pull.ent.dead && pull.ent.state === 'idle') { const e = pull.ent; e.x = CAR.hx; e.y = CAR.hy; e.hx = e.wx = CAR.hx; e.hy = e.wy = CAR.hy; e.t = 99; e.flip = CAR.ax < 0; }
  for (const s of CAR.escorts) { const x = CAR.x + nx * 20 * s.side - CAR.ax * 6, y = CAR.y + ny * 20 * s.side - CAR.ay * 6; s.x = x; s.y = y; s.tx = Math.round(x / TS); s.ty = Math.round(y / TS);
    if (s.ent && !s.ent.dead && s.ent.state === 'idle') { const e = s.ent; e.hx = e.wx = x; e.hy = e.wy = y; e.t = 99; } }
  if (CAR.chest) { const b = at(CAR.s - CAR.dir * 40); CAR.chest.x = b[0]; CAR.chest.y = b[1] - 5; CAR.chest.tx = Math.round(b[0] / TS); CAR.chest.ty = Math.round(b[1] / TS); }
  CAR_PROP.x = CAR.x; CAR_PROP.y = CAR.y - 4;
}
const CAR_PROP = { x: 0, y: 0, r: 13 };

/* ---------- 野外的精英、路上的巡邏（像法環的樹哨兵、夜騎兵：不在地點裡，在路上 / 野外走來走去） ---------- */
function fieldElites() {
  const T = (u: number, v: number) => [Math.round(u * F) * TS + 8, Math.round(v * F) * TS + 8], loop = (pts: number[][]) => pts.concat(pts.slice(1, -1).reverse());   // 來回走
  const go = (pts: number[][], kind: string, lv: number, extra: any = {}) => { const p = loop(pts.map(([u, v]) => T(u, v))), s = sp(Math.round(p[0][0] / TS), Math.round(p[0][1] / TS), kind, lv, { role: 'patrol', patrol: p, pi: 1, ...extra }); return s; };
  const lvT = (u: number, v: number) => lvAt(Math.round(u * F), Math.round(v * F));
  // 晨風鎮 ↔ 原野東口的路上：石頭做的大傢伙（牧羊的老人提過）。新手一出鎮就看得到它 → 知道不是什麼都要打
  go([[156, 161], [166, 163], [176, 165], [183, 166]], 'golem', lvT(170, 164) + 4, { elite: true, ename: '巡路的石像', once: 'elite:巡路的石像' });
  // 岬角的野外：繞一大圈的老狼
  go([[136, 200], [150, 198], [156, 210], [144, 218], [132, 212]], 'wolf', lvT(144, 208) + 3, { elite: true, ename: '獨眼的老狼', once: 'elite:獨眼的老狼' });
  // 往岬角的路：兩個王城亡衛在巡邏（跟野營是同一隊）
  for (const k of [0, 1]) go([[146, 195 + k], [143, 204 + k], [141, 212 + k]], 'ghoulK', lvT(144, 204));
}

/* ---------- 不會打人的動物：兔子、鹿、羊。在吃草、走走停停，人一靠近就跑掉（法環的山羊、綿羊那種：讓野外有「活著」的感覺） ---------- */
type Crit = { k: 'rabbit' | 'deer' | 'sheep'; x: number; y: number; hx: number; hy: number; vx: number; vy: number; t: number; flee: number; fl: number; ph: number };
const HERDS: { k: Crit['k']; tx: number; ty: number }[] = [];
const CRIT: Crit[] = [];
function spawnCritters() {
  const R = rng(7070);
  for (const h of HERDS) { const n = h.k === 'sheep' ? 1 : h.k === 'rabbit' ? 2 + Math.floor(R() * 2) : 2 + Math.floor(R() * 3);
    for (let k = 0; k < n; k++) { const x = (h.tx + (n > 1 ? R() * 4 - 2 : 0)) * TS + 8, y = (h.ty + (n > 1 ? R() * 3 - 1.5 : 0)) * TS + 8;
      if (!WALKABLE(map[I(Math.floor(x / TS), Math.floor(y / TS))])) continue;
      CRIT.push({ k: h.k, x, y, hx: x, hy: y, vx: 0, vy: 0, t: R() * 3, flee: 0, fl: R() < .5 ? 1 : -1, ph: R() * 6 }); } }
}
const CSPD = { rabbit: [34, 150, 70], deer: [22, 135, 105], sheep: [12, 70, 50] };   // 散步速度、逃跑速度、多近會被嚇到（世界像素）
function updateCritters(dt: number) {
  const px = G.me.x, py = G.me.y;
  for (const c of CRIT) { const dx = c.x - px, dy = c.y - py, d = Math.hypot(dx, dy); if (d > 420) continue;   // 遠的不動（省電）
    const [walk, run, scare] = CSPD[c.k];
    if (d < scare && c.flee <= 0) { const a = Math.atan2(dy, dx) + (Math.random() - .5) * .8; c.vx = Math.cos(a) * run; c.vy = Math.sin(a) * run; c.flee = c.k === 'sheep' ? .7 : 1.4; }
    if (c.flee > 0) c.flee -= dt;
    else if ((c.t -= dt) < 0) { const far = Math.hypot(c.x - c.hx, c.y - c.hy) > 9 * TS;              // 跑太遠了 → 慢慢走回去
      if (!far && Math.random() < .55) { c.vx = c.vy = 0; c.t = 1 + Math.random() * 3; }                // 低頭吃草
      else { const a = far ? Math.atan2(c.hy - c.y, c.hx - c.x) : Math.random() * 7; c.vx = Math.cos(a) * walk; c.vy = Math.sin(a) * walk; c.t = .6 + Math.random() * 1.6; } }
    const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
    if (WALKABLE(map[I(Math.floor(nx / TS), Math.floor(ny / TS))])) { c.x = nx; c.y = ny; } else { c.vx = c.vy = 0; c.t = .3; c.flee = 0; }
    if (Math.abs(c.vx) > 1) c.fl = c.vx > 0 ? 1 : -1; }
}
function drawCrit(c: Crit) {
  C = DCTX!; ox = c.x; oy = c.y; const fl = c.fl, b = (x: number, y: number, w: number, h: number, col: string) => o(fl > 0 ? x : -x - w, y, w, h, col), p = (x: number, y: number, w: number, h: number, col: string) => r(fl > 0 ? x : -x - w, y, w, h, col);
  const mv = Math.abs(c.vx) + Math.abs(c.vy) > 1, st = G.time * (c.flee > 0 ? 14 : 7) + c.ph, eat = !mv && Math.sin(G.time * .9 + c.ph) > .3;
  C.fillStyle = 'rgba(0,0,0,.22)'; C.beginPath(); C.ellipse(c.x, c.y, c.k === 'rabbit' ? 3.5 : 6.5, 1.6, 0, 0, 7); C.fill();
  if (c.k === 'rabbit') { const hop = mv ? Math.abs(Math.sin(st)) * 3 : 0; oy = c.y - hop;
    b(-3, -4, 5, 3.4, '#9a7a5a'); p(-3, -2, 5, 1.2, '#7a5a3e'); b(1.4, eat ? -4 : -6, 2.6, 2.6, '#9a7a5a'); b(1.6, eat ? -6.4 : -9, .9, 2.8, '#8a6a4a'); b(2.8, eat ? -6.2 : -8.6, .9, 2.6, '#9a7a5a'); p(3.4, eat ? -3.4 : -5.4, .6, .6, '#1a1030'); b(-4, -3.6, 1.4, 1.4, '#f0ece0'); return; }
  const leg = (x: number, k: number, col: string) => { const s = mv ? Math.sin(st + k) * 1.2 : 0; p(x + s * .5, -4, .9, 4, col); };
  if (c.k === 'deer') { leg(-4, 0, '#4a2e1a'); leg(-2.6, 3, '#5a3a22'); leg(2.4, 1.5, '#4a2e1a'); leg(3.6, 4.5, '#5a3a22');
    b(-5, -8, 10, 4.4, '#a8683a'); p(-4.4, -4.6, 8.6, 1, '#d8b088'); p(-3, -7.4, 1, 1, '#e8d0a8'); p(0, -7.6, 1, 1, '#e8d0a8'); b(-5.6, -8, 1.4, 1.6, '#f0ece0');
    const hy = eat ? -5 : -12; b(3.6, eat ? -8 : -11, 2, 4, '#a8683a'); b(4.4, hy, 3.6, 3, '#a8683a'); p(7.2, hy + 1.4, .9, .9, '#1a1030'); p(5.6, hy + .6, .7, .7, '#1a1030');
    p(4.6, hy - 3, .7, 3, '#d8c8a8'); p(3.6, hy - 3.4, 1.6, .7, '#d8c8a8'); p(6, hy - 2.6, .7, 2.6, '#d8c8a8'); p(6, hy - 2.8, 1.6, .7, '#d8c8a8'); return; }
  leg(-3.4, 0, '#2a2028'); leg(-1.6, 3, '#3a3030'); leg(1.8, 1.5, '#2a2028'); leg(3, 4.5, '#3a3030');                                        // 羊
  b(-5, -9, 10, 6, '#e8e4dc'); for (const [x, y] of [[-4.6, -9.6], [-1.6, -10.2], [1.4, -9.8], [-5.4, -6.4], [3.6, -7]]) p(x, y, 2.4, 1.6, '#f6f4ee'); p(-4, -4, 8, 1, '#c8c0b0');
  const hy = eat ? -5 : -9; b(4, hy, 3.4, 3.4, '#3a3030'); p(3.4, hy, 1.2, 1.4, '#2a2028'); p(6, hy + 1, .8, .8, '#e8dcff');
}

/* ---------- 野外的怪：照地形的邏輯出生（只做起始原野、岬角） ---------- */
export function populateWild(area: Uint8Array, areas: number[]) {
  const R = rng(5151), inA = (i: number) => areas.includes(area[i]);
  const road = new Uint8Array(MW * WH).fill(255); { const q: number[] = []; for (let i = 0; i < MW * WH; i++) if (map[i] === ROAD) { road[i] = 0; q.push(i); }   // 離路幾格
    for (let h = 0; h < q.length; h++) { const i = q[h], x = i % MW, y = (i / MW) | 0, d = road[i]; if (d >= 12) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (!inF(xx, yy)) continue; const j = I(xx, yy); if (road[j] > d + 1) { road[j] = d + 1; q.push(j); } } } }
  const count = (x: number, y: number, r: number, t: number) => { let n = 0; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (inF(x + dx, y + dy) && map[I(x + dx, y + dy)] === t) n++; return n; };
  const groups: number[][] = [], okAt = (x: number, y: number, gap: number) => { const i = I(x, y); return map[i] === GROUND && inA(i) && !SITE[i] && road[i] >= 6 && !CAMPS.some(c => Math.hypot(c.tx - x, c.ty - y) < 14) && !groups.some(([gx, gy]) => Math.hypot(gx - x, gy - y) < gap); };
  const pack = (x: number, y: number, kind: string, n: number, sleep = false) => { const lv = lvAt(x, y); groups.push([x, y]);
    for (let k = 0; k < n; k++) { for (let t = 0; t < 12; t++) { const ax = x + Math.floor(R() * 5) - 2, ay = y + Math.floor(R() * 5) - 2; if (inF(ax, ay) && map[I(ax, ay)] === GROUND) { sp(ax, ay, kind, lv, sleep && k > 0 ? { role: 'sleep' } : {}); break; } } } };
  /* 小景點旁邊：跟那個場景有關的怪 */
  const BY: Record<string, [string, number, boolean]> = { '翻倒的馬車': ['wolf', 2, false], '廢棄營地': ['skel', 1, true], '倒下的騎士': ['skel', 1, false], '小墓園': ['ghoulB', 2, false], '花田小池': ['slime', 2, false] };
  for (const v of VIGS) { const b = BY[v.name]; if (!b || !inA(I(v.x, v.y))) continue; pack(v.x + 3, v.y + 2, b[0], b[1], b[2]); }
  /* 照「這裡為什麼會有怪」放（法環的起始地區：大約每走 10~20 秒就會看到一群）：
     海邊 → 潮音蟹；池塘、小溪邊 → 史萊姆；林子邊 → 狼群（一隻醒著看守）；碎石坡 → 一隻石像魔；
     空曠的草原 → 一半是王都的逃兵（兩三個在晃），一半什麼都沒有、只有兔子（留一些可以喘口氣的地方） */
  let land = 0; for (let i = 0; i < MW * WH; i++) if (inA(i) && map[i] === GROUND) land++;
  const want = Math.round(land / 1500), ocean = (x: number, y: number) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const j = I(x + dx, y + dy); if (inF(x + dx, y + dy) && map[j] === WATER && area[j] === 0) return true; } return false; };
  for (let n = 0, tries = 0; n < want && tries < want * 80; tries++) { const x = 4 + Math.floor(R() * (MW - 8)), y = 4 + Math.floor(R() * (WH - 8)); if (!okAt(x, y, 24)) continue;
    const w = count(x, y, 4, WATER), t = count(x, y, 4, TREE);
    if (w >= 4) { if (ocean(x, y)) pack(x, y, 'crabT', 2); else pack(x, y, 'slime', 2 + (R() < .5 ? 1 : 0)); n++; }
    else if (t >= 10) { pack(x, y, 'wolf', 3, true); n++; }
    else if (count(x, y, 4, ROCK) >= 2) { pack(x, y, 'golem', 1); n++; }
    else if (t < 3 && R() < .5) { pack(x, y, 'ghoulK', 2 + (R() < .3 ? 1 : 0)); n++; } }
  /* 不會打人的動物：草原上的兔子、林子邊的鹿（離怪群遠一點） */
  const herd: number[][] = [];
  for (let n = 0, tries = 0; n < Math.round(land / 1300) && tries < 6000; tries++) { const x = 4 + Math.floor(R() * (MW - 8)), y = 4 + Math.floor(R() * (WH - 8)), i = I(x, y);
    if (map[i] !== GROUND || !inA(i) || SITE[i] || road[i] < 3 || groups.some(([gx, gy]) => Math.hypot(gx - x, gy - y) < 14) || herd.some(([hx, hy]) => Math.hypot(hx - x, hy - y) < 20)) continue;
    const t = count(x, y, 4, TREE); herd.push([x, y]); HERDS.push({ k: t >= 4 && t <= 16 ? 'deer' : 'rabbit', tx: x, ty: y }); n++; }
}

/* =====================================================================
   遊戲開始後：寶箱、NPC、掛勾（更新、互動、畫）
   ===================================================================== */
let C: CanvasRenderingContext2D, ox = 0, oy = 0;
const sn = (v: number) => Math.round(v * 3) / 3;
const r = (x: number, y: number, w: number, h: number, c: string) => { C.fillStyle = c; C.fillRect(sn(ox + x), sn(oy + y), Math.max(1 / 3, sn(w)), Math.max(1 / 3, sn(h))); };
const o = (x: number, y: number, w: number, h: number, c: string) => { r(x - 2 / 3, y - 2 / 3, w + 4 / 3, h + 4 / 3, OL); r(x, y, w, h, c); };
const trap = (y0: number, y1: number, w0: number, w1: number, c: string, out = true) => { const n = Math.round((y1 - y0) * 3); for (let i = 0; i < n; i++) { const k = i / n, w = w0 + (w1 - w0) * k; if (out) r(-w / 2 - 2 / 3, y0 + i / 3, w + 4 / 3, 1 / 3, OL); } for (let i = 0; i < n; i++) { const k = i / n, w = w0 + (w1 - w0) * k; r(-w / 2, y0 + i / 3, w, 1 / 3, c); } };
function drawWindmill(x: number, y: number) {
  C = (DCTX as CanvasRenderingContext2D); ox = x; oy = y;
  C.fillStyle = 'rgba(0,0,0,.25)'; C.beginPath(); C.ellipse(x, y, 18, 4, 0, 0, 7); C.fill();
  trap(-34, 0, 14, 24, '#8a7a68'); trap(-34, 0, 5, 8, '#a8967e', false); for (let yy = -30; yy < 0; yy += 5) r(-11, yy, 22, 1 / 3, '#5e5244');
  o(-3, -9, 6, 9, '#3a2416'); r(-3, -9, 6, 1, '#5a3a22'); o(-2, -24, 4, 4, '#1a1030'); r(-1.5, -23.5, 1.5, 1.5, '#f2c14e');
  trap(-44, -34, 0, 20, '#7a2a20'); trap(-42, -36, 0, 8, '#9a3a2a', false);
  C.save(); C.translate(x, y - 36); const a = G.time * .7;
  for (let k = 0; k < 4; k++) { C.save(); C.rotate(a + k * Math.PI / 2); C.fillStyle = OL; C.fillRect(-1.2, -30, 2.4, 30); C.fillStyle = '#5a3a22'; C.fillRect(-.6, -29.5, 1.2, 29);
    C.fillStyle = OL; C.fillRect(.4, -28, 8, 20); C.fillStyle = k % 2 ? '#d8ccb0' : '#e8dcc8'; C.fillRect(1.1, -27.4, 6.6, 18.8); C.fillStyle = '#b8a888'; for (let yy = -25; yy < -9; yy += 4) C.fillRect(1.1, yy, 6.6, .5); C.restore(); }
  C.fillStyle = OL; C.fillRect(-2.5, -2.5, 5, 5); C.fillStyle = '#b08a3a'; C.fillRect(-1.6, -1.6, 3.2, 3.2); C.restore();
}
function drawTower(x: number, y: number) {
  C = (DCTX as CanvasRenderingContext2D); ox = x; oy = y; const W = '#6a4a2a', Wd = '#4a3018', Wl = '#8a6a42';
  C.fillStyle = 'rgba(0,0,0,.25)'; C.beginPath(); C.ellipse(x, y, 15, 4, 0, 0, 7); C.fill();
  for (const lx of [-10, 8]) o(lx, -34, 2.4, 34, W);
  for (let k = 0; k < 3; k++) { const yy = -30 + k * 10; for (let i = 0; i < 18; i++) { r(-9 + i, yy + i * .5, 1, .8, Wd); r(9 - i, yy + i * .5, 1, .8, Wd); } }
  for (let yy = -32; yy < 0; yy += 3) r(-2, yy, 4, .8, Wl); r(-2.4, -33, .8, 33, Wd); r(1.6, -33, .8, 33, Wd);
  o(-14, -38, 28, 4, W); r(-14, -38, 28, 1, Wl); for (let i = -13; i <= 12; i += 4) o(i, -44, 1.2, 6, W); o(-14, -44, 28, 1.2, Wl);
  trap(-56, -44, 0, 34, '#5a3a22'); trap(-54, -46, 0, 14, '#7a5232', false); o(-.6, -60, 1.2, 5, Wd); r(1, -59, 6, 3, '#4a1820');
  C.fillStyle = '#f2c14e'; C.fillRect(sn(x + 9), sn(y - 42), 1.4, 1.4);
}
function drawCart() {
  C = (DCTX as CanvasRenderingContext2D); ox = CAR.x; oy = CAR.y; const fl = CAR.ax < 0 ? -1 : 1, X = (v: number) => v * fl, rr2 = (x: number, y: number, w: number, h: number, c: string) => o(fl > 0 ? x : -x - w, y, w, h, c);
  C.fillStyle = 'rgba(0,0,0,.28)'; C.beginPath(); C.ellipse(CAR.x, CAR.y, 20, 4.5, 0, 0, 7); C.fill();
  C.strokeStyle = '#3a2416'; C.lineWidth = .8; C.beginPath(); C.moveTo(CAR.x + X(14), CAR.y - 8); C.lineTo(CAR.hx - CAR.ax * 6, CAR.hy - 8); C.stroke();   // 韁繩
  rr2(-17, -15, 32, 9, '#5a3a22'); for (const yy of [-12.5, -9.5]) r(-17, yy, 32, 1 / 3, '#3a2416'); r(fl > 0 ? -17 : -15, -15, 32, 1, '#7a5232');
  rr2(-15, -31, 26, 16, '#3e3658'); r(fl > 0 ? -15 : -11, -31, 26, 2, '#584e7a'); for (const xx of [-10, -3, 4]) r(X(xx) - (fl < 0 ? 1 : 0), -29, 1, 14, '#2a2440');
  rr2(-15, -19, 26, 1.4, '#b08a3a'); r(X(-6) - .5, -26, 1.4, 4, '#f2c14e');                                              // 王都的紋章
  for (const wx of [-11, 8]) { const cx = X(wx); C.fillStyle = OL; C.fillRect(sn(CAR.x + cx - 4.6), sn(CAR.y - 9.6), 9.3, 9.3); C.fillStyle = '#3a2416'; C.fillRect(sn(CAR.x + cx - 3.9), sn(CAR.y - 8.9), 7.9, 7.9);
    C.fillStyle = '#7a5232'; const sp2 = (G.time * CAR.spd * (CAR.stop || CAR.dead ? 0 : 1) / 4) % 2 < 1; C.fillRect(sn(CAR.x + cx - .5), sn(CAR.y - 8.9), 1, 7.9); C.fillRect(sn(CAR.x + cx - 3.9), sn(CAR.y - 5.4), 7.9, 1);
    if (sp2) { C.fillRect(sn(CAR.x + cx - 3), sn(CAR.y - 8), 1, 1); C.fillRect(sn(CAR.x + cx + 2), sn(CAR.y - 3), 1, 1); } C.fillStyle = '#b08a5a'; C.fillRect(sn(CAR.x + cx - 1), sn(CAR.y - 6), 2, 2); }
  o(X(15) - (fl < 0 ? 1.4 : 0), -22, 1.4, 6, '#3a2416'); r(X(15) - (fl < 0 ? 2.4 : -0.4) , -24, 2.4, 2.4, '#f2c14e');   // 燈籠
}
let DCTX: CanvasRenderingContext2D | null = null;
const ZZ = (x: number, y: number, t: number) => { const k = (t * .8 + x * .01) % 1; C = DCTX!; C.globalAlpha = 1 - k; C.fillStyle = '#e8dcff'; C.font = 'bold 6px sans-serif'; C.fillText('z', x + 4 + k * 4, y - 18 - k * 8); C.globalAlpha = 1; };

export async function startSites() {
  const [{ CHESTS }, { NPCS }, { readTablet }, { showBanner }] = await Promise.all([import('../world/chests'), import('../world/towns'), import('../game/quest'), import('../ui/hud')]);
  for (const p of SCENERY_ONLY ? [] : PEND) {
    if (p.kind === 'chest') { const c: any = { id: p.id, tx: p.tx, ty: p.ty, x: p.tx * TS + 8, y: p.ty * TS + 10, tier: p.tier, lv: p.lv, mimic: p.mimic, opened: false, t: 0, wild: p.tier < 2 }; CHESTS.push(c); if (p.id === 'caravan_west') CAR.chest = c; }
    else NPCS.push({ town: p.site, look: p.look, name: p.name, dx: 0, dy: 0, lines: p.lines, lv: p.lv, x: p.tx * TS + 8, y: p.ty * TS + 10, line: -1, say: '', near: false, flip: false, stock: null } as any);
  }
  for (const n of NPCS as any[]) { if (n.town === 'dawn') { n.x = (TOWN.tx + n.dx) * TS + 8; n.y = (TOWN.ty + n.dy) * TS + 10; } else if (!SITES.some(s => s.id === n.town)) { n.x = n.y = -99999; } if (SCENERY_ONLY) n.x = n.y = -99999; }   // 晨風鎮的鎮民搬到新的鎮上；別的鎮還沒蓋 → 先移出地圖
  if (!PLAIN) PROPS.push(CAR_PROP);                                     // PLAIN：馬車不畫，也不擋路
  if (!PLAIN) spawnCritters();                                          // 羊、兔子（PLAIN：不要動物）
  let inSite: Site | null = null;
  const prevUpdate = DECO.update;
  DECO.update = (dt) => { if (prevUpdate) prevUpdate(dt);
    for (const s of spawns as any[]) { const e = s.ent; if (!s.role || !e || e.dead || e.state !== 'idle') continue;
      if (s.role === 'sleep') { e.t = 99; e.wx = e.hx; e.wy = e.hy; e.see = 24; }
      else if (s.role === 'guard') { e.t = 99; e.wx = e.hx; e.wy = e.hy; }
      else if (s.role === 'patrol' && s.patrol.length) { const p = s.patrol[s.pi % s.patrol.length]; e.hx = e.wx = p[0]; e.hy = e.wy = p[1]; e.t = 99; if (Math.hypot(e.x - p[0], e.y - p[1]) < 10) s.pi++; } }
    updateCaravan(dt); updateCritters(dt);
    const tx = G.me.x / TS, ty = G.me.y / TS, here = SITES.find(s => s.box && tx >= s.box.x0 && tx < s.box.x1 && ty >= s.box.y0 && ty < s.box.y1) || null;   // 走進地點：跳出地名
    if (here && here !== inSite) { showBanner(here.name, here.sub, 2400); discovered.add(here.name); } inSite = here; };
  DECO.interact = (pl) => {
    const n = NOTES.find(n => Math.abs(n.x - pl.x) < 18 && Math.abs(n.y - pl.y) < 16); if (n) return { btn: '閱讀', text: n.title, run: () => readTablet(n) };
    const t = BIGS.find(b => b.kind === 'tower' && Math.abs(b.x - pl.x) < 20 && pl.y > b.y - 6 && pl.y < b.y + 16);
    if (t) return { btn: '爬上去', text: '爬上瞭望塔', run: () => { showBanner('瞭望塔頂', '內海對岸，觀星塔的光還亮著。往南看，海邊有一座舊堡壘。', 3600);
      for (const s of SITES) if (s.box && Math.hypot(s.box.x0 - t.x / TS, s.box.y0 - t.y / TS) < 160) discovered.add(s.name); } };
    return null; };
  DECO.sorted = (vis, list, L, addLight) => {
    for (const b of BIGS) if (vis(b.x, b.y - 30, 90)) list.push({ y: b.y, f: () => b.kind === 'windmill' ? drawWindmill(b.x, b.y) : drawTower(b.x, b.y) });
    if (!PLAIN && vis(CAR.x, CAR.y, 60)) { list.push({ y: CAR.y - 8, f: drawCart }); addLight(L, CAR.x + (CAR.ax < 0 ? -15 : 15), CAR.y - 22, 46, 1); }
    for (const c of CRIT) if (vis(c.x, c.y)) list.push({ y: c.y, f: () => drawCrit(c) });
    for (const s of spawns as any[]) if (s.role === 'sleep' && s.ent && !s.ent.dead && s.ent.state === 'idle' && vis(s.ent.x, s.ent.y)) { const e = s.ent; list.push({ y: e.y + 1, f: () => ZZ(e.x, e.y, G.time) }); }
  };
  const prevDraw = DECO.draw; DECO.draw = (ctx, vis, L, addLight) => { DCTX = ctx; if (prevDraw) prevDraw(ctx, vis, L, addLight); };
}
