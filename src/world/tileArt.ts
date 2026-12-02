import { mulberry32 } from '../core/util';
import { SH, hash2, sculpt } from '../art/monsters';
import { SLATE, chiselRock } from '../art/stoneArt';
import { STAIRS, ARENA, BIGT, BRIDGE, CLIFF, CRATE, DOOR, FOG, GRAVE, GROUND, HOUSE, HOUSES, LAVA, MH, MW, PILLAR, RFLOOR, ROAD, ROCK, RWALL, TREE, WALKABLE, WATER, hgt, map, reg } from './map';
import { AR, CARPU, CRUSTU, ICEW, LAVU, MUDW, NZ0, NZ1, NZ2, RUIN, RUINU, SCU, TA, UL, WATU, WOODU, hexU, isLavaish, isRoadish, isWallT, isWaterish, tileAt } from './gen';

/* 岩壁的「高度層」：0（山腳那一圈）～ 3（山頂）；不是岩壁 = -1 */
const lvAt = (x: number, y: number) => (x < 0 || y < 0 || x >= MW || y >= MH || map[y * MW + x] !== CLIFF) ? -1 : Math.max(0, hgt[y * MW + x] - 1);
const STAIR_U = UL(['#0a080e', '#16121c', '#241e2c', '#342c3e', '#463c52']);
/* 烘焙快路徑用的雜訊陣列參考與整數常數（ax/ay 恆為非負整數，且 960、192 皆為 TA=48 的整數倍，免去內層取模與閉包） */
const N0O = NZ0.out, N1O = NZ1.out, N2O = NZ2.out;
const X1B = new Int32Array(TA), X2D = new Int32Array(TA);
const H_012 = 51539608, H_045 = 193273529, H_500 = 2147483648, H_985 = 4230542786, H_990 = 4252017623, H_992 = 4260607557;
/** 非負座標用的快速雜訊查表（對應 NZ0/NZ1/NZ2，省去 Math.floor 與負數修正） */
const nz0 = (x: number, y: number) => N0O[((y | 0) % 960) * 960 + ((x | 0) % 960)];
const nz1 = (x: number, y: number) => N1O[((y | 0) % 192) * 192 + ((x | 0) % 192)];
const nz2 = (x: number, y: number) => N2O[((y | 0) % 160) * 160 + ((x | 0) % 160)];
/** 與 hash2(x, y) 相同的無號 32-bit 雜湊值（0..4294967295），比較整數閾值免浮點除法 */
function hashU(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
/** 單點地面色階（與 gen.ts 的 groundK 完全一致，改走非負快速查表） */
function groundKFast(r: number, ax: number, ay: number): number {
  const big = N0O[(ay % 960) * 960 + (ax % 960)];
  const mid = .5 * N1O[(ay % 192) * 192 + (ax % 192)] + .5 * N1O[(((ay * .83 + 41) | 0) % 192) * 192 + (((ax * .83 + 97) | 0) % 192)];
  let k = big > .6 ? 3 : big < .4 ? 1 : 2;
  if (Math.abs(big - .6) < .018 || Math.abs(big - .4) < .018) k = (big > .5 ? 2 : 1) + ((ax + ay) & 1);
  if (mid > .69) k++; else if (mid < .31) k--;
  if (r < 2) { const h = hashU(ax, (ay / 3) | 0); if (h < H_045) k++; else if (h > H_985) k--; }
  else if (r === 2) { if (Math.abs(nz2(ax * .5, ay * 2.2) - .5) < .025) k++; else if (hashU(ax, ay) > H_992) k -= 2; }
  else { const h = hashU(ax, ay); if (h < H_012) k++; else if (h > H_990) k -= 2; }
  return k < 0 ? 0 : k > 5 ? 5 : k;
}
/** 純地面（無地區混色、無相鄰牆影）高速填滿整格 48×48，結果與 groundK 逐像素一致 */
function fillGroundPure(buf: Uint32Array, CA: number, r: number, sg: number[], AX: number, AY: number, ox: number, oy: number) {
  const ax0 = AX % 960, ax1 = AX % 192, ay0 = AY % 960, ay1 = AY % 192;
  for (let lx = 0; lx < TA; lx++) X1B[lx] = (((AX + lx) * .83 + 97) | 0) % 192;
  if (r === 2) for (let lx = 0; lx < TA; lx++) X2D[lx] = (((AX + lx) * .5) | 0) % 160;
  for (let ly = 0; ly < TA; ly++) {
    const ay = AY + ly, row = (oy + ly) * CA + ox;
    const y0 = (ay0 + ly) * 960 + ax0, y1 = (ay1 + ly) * 192 + ax1;
    const y1b = (((ay * .83 + 41) | 0) % 192) * 192;
    if (r < 2) {
      const hy = Math.imul((ay / 3) | 0, 668265263);
      for (let lx = 0; lx < TA; lx++) {
        const big = N0O[y0 + lx];
        const mid = .5 * (N1O[y1 + lx] + N1O[y1b + X1B[lx]]);
        let k = big > .6 ? 3 : big < .4 ? 1 : 2;
        if (Math.abs(big - .6) < .018 || Math.abs(big - .4) < .018) k = (big > .5 ? 2 : 1) + ((AX + lx + ay) & 1);
        if (mid > .69) k++; else if (mid < .31) k--;
        let h = (Math.imul(AX + lx, 374761393) + hy) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        const hu = (h ^ (h >>> 16)) >>> 0;
        if (hu < H_045) k++; else if (hu > H_985) k--;
        buf[row + lx] = sg[k < 0 ? 0 : k > 5 ? 5 : k];
      }
    } else if (r === 2) {
      const y2 = (((ay * 2.2) | 0) % 160) * 160, hy = Math.imul(ay, 668265263);
      for (let lx = 0; lx < TA; lx++) {
        const big = N0O[y0 + lx];
        const mid = .5 * (N1O[y1 + lx] + N1O[y1b + X1B[lx]]);
        let k = big > .6 ? 3 : big < .4 ? 1 : 2;
        if (Math.abs(big - .6) < .018 || Math.abs(big - .4) < .018) k = (big > .5 ? 2 : 1) + ((AX + lx + ay) & 1);
        if (mid > .69) k++; else if (mid < .31) k--;
        if (Math.abs(N2O[y2 + X2D[lx]] - .5) < .025) k++;
        else {
          let h = (Math.imul(AX + lx, 374761393) + hy) | 0;
          h = Math.imul(h ^ (h >>> 13), 1274126177);
          if (((h ^ (h >>> 16)) >>> 0) > H_992) k -= 2;
        }
        buf[row + lx] = sg[k < 0 ? 0 : k > 5 ? 5 : k];
      }
    } else {
      const hy = Math.imul(ay, 668265263);
      for (let lx = 0; lx < TA; lx++) {
        const big = N0O[y0 + lx];
        const mid = .5 * (N1O[y1 + lx] + N1O[y1b + X1B[lx]]);
        let k = big > .6 ? 3 : big < .4 ? 1 : 2;
        if (Math.abs(big - .6) < .018 || Math.abs(big - .4) < .018) k = (big > .5 ? 2 : 1) + ((AX + lx + ay) & 1);
        if (mid > .69) k++; else if (mid < .31) k--;
        let h = (Math.imul(AX + lx, 374761393) + hy) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        const hu = (h ^ (h >>> 16)) >>> 0;
        if (hu < H_012) k++; else if (hu > H_990) k -= 2;
        buf[row + lx] = sg[k < 0 ? 0 : k > 5 ? 5 : k];
      }
    }
  }
}
/* 3D 模式的地面（chunks.ts 的 groundBake 烤的時候打開）：地面只畫「從正上方看」的樣子（docs/11-30討論.md 第一、二章）
   · 懸崖格不畫「崖壁正面」：3D 會把這格墊高、自己長出岩壁，圖裡再畫一次就變成斜兩次。岩壁的圖在 cliffFaceArt
   · 不畫牆腳、上一層懸崖落下來的影子：影子由 3D 的太陽投 */
export const tileOpt = { top3d: false };
export function bakeTileHD(buf, CA, tx, ty, ox, oy) {
  const i = ty * MW + tx, t = map[i], r = reg[i], S = SCU[r], U = RUINU[r];
  const up = tileAt(tx, ty - 1), dn = tileAt(tx, ty + 1), lf = tileAt(tx - 1, ty), rt = tileAt(tx + 1, ty);
  const top3d = tileOpt.top3d;
  const AX = tx * TA, AY = ty * TA, wallUp = !top3d && isWallT(up), wallL = !top3d && isWallT(lf), wallR = !top3d && isWallT(rt);
  /* 地區交界：靠近邊的地面像素，有機會改用隔壁地區的顏色（越靠邊機會越大）→ 顏色是漸漸混過去的，不是一條直線 */
  const rU = reg[(ty > 0 ? ty - 1 : 0) * MW + tx], rD = reg[(ty + 1 < MH ? ty + 1 : MH - 1) * MW + tx];
  const rL = reg[ty * MW + (tx > 0 ? tx - 1 : 0)], rR = reg[ty * MW + (tx + 1 < MW ? tx + 1 : MW - 1)];
  const mix = rU !== r || rD !== r || rL !== r || rR !== r;
  const ground = (lx: number, ly: number) => {
    const ax = AX + lx, ay = AY + ly;
    if (mix) {
      let d = 99, o = r;
      if (rL !== r && lx < d) { d = lx; o = rL; }
      if (rR !== r && 47 - lx < d) { d = 47 - lx; o = rR; }
      if (rU !== r && ly < d) { d = ly; o = rU; }
      if (rD !== r && 47 - ly < d) { d = 47 - ly; o = rD; }
      if (o !== r && o !== 4 && hashU(ax, ay * 3 + 1) < ((24 - d) / 48) * 4294967296) return SCU[o].g[groundKFast(o, ax, ay)];
    }
    let k = groundKFast(r, ax, ay);
    if (wallUp && ly < 15) k -= ly < 5 ? 2 : ly < 10 ? 1 : (hashU(ax, ay) < H_500 ? 1 : 0);
    if (wallL && lx < 7) k -= lx < 3 ? 2 : 1;
    if (wallR && lx > 40) k -= lx > 44 ? 2 : 1;                           // 牆腳的影子：一看就知道牆比地面高
    return S.g[k < 0 ? 0 : k];
  };
  if (t === CLIFF) {
    const L = lvAt(tx, ty), Ld = lvAt(tx, ty + 1), Ll = lvAt(tx - 1, ty), Lr = lvAt(tx + 1, ty), Lu = lvAt(tx, ty - 1);
    const lowL = !isWallT(lf) || (Ll >= 0 && Ll < L), lowR = !isWallT(rt) || (Lr >= 0 && Lr < L);
    if (!top3d && (!isWallT(dn) || (Ld >= 0 && Ld < L))) {               // 崖壁正面：直條岩紋 + 橫向岩層 + 上緣草皮/岩唇（山裡面每升一層也是一道崖壁）
      const ax1 = AX % 192;
      const lipH = X1B;
      const ay2 = (AY % 160) * 160;
      for (let lx = 0; lx < TA; lx++) {
        const ax = AX + lx;
        lipH[lx] = 3 + ((N2O[ay2 + ((((ax * 2.5) | 0) % 160))] * 6) | 0);
        X2D[lx] = (N2O[3 * 160 + ((((ax * .25) | 0) % 160))] * 7) | 0;
      }
      const sFace = S.face, sLip = S.lip;
      for (let ly = 0; ly < TA; ly++) {
        const ay = AY + ly, row = (oy + ly) * CA + ox, y1 = (((ay * .22) | 0) % 192) * 192 + ax1;
        const hy7 = Math.imul((ay / 7) | 0, 668265263);
        for (let lx = 0; lx < TA; lx++) {
          const ax = AX + lx, v = N1O[y1 + lx];
          let k = 2 + (v > .58 ? 1 : 0) + (v > .7 ? 1 : 0) - (v < .4 ? 1 : 0);
          if ((ay + X2D[lx]) % 15 === 0) k = 1;
          let h = (Math.imul(ax >> 1, 374761393) + hy7) | 0;
          h = Math.imul(h ^ (h >>> 13), 1274126177);
          if (((h ^ (h >>> 16)) >>> 0) < H_012) k = 0;
          if (ly >= 40) k -= 1; if (ly >= 45) k -= 1;
          if ((lowL && lx < 2) || (lowR && lx > 45)) k = 0;
          if (L >= 2 && ly < 40) k++;                                      // 高的地方亮一點
          let c = sFace[k < 0 ? 0 : k > 4 ? 4 : k];
          const lh = lipH[lx];
          if (ly < lh) c = ly === lh - 1 ? sLip[0] : (ly === 0 ? sLip[3] : sLip[(ax + ly) % 3 === 0 ? 1 : 2]);
          buf[row + lx] = c;
        }
      }
    } else {                                                             // 崖頂：一整片大石塊（跟崖壁同色系），外圈亮邊 + 黑框 → 一看就是走不上去的岩石高地
      /* 山的層次（v10）：離山腳越遠 = 越高。每一層的邊緣有亮邊 + 黑框，往上一層的崖壁在上面那格畫；越高越亮，最高一層是山頂（雪原 = 積雪） */
      const eL = lowL, eR = lowR, eU = !isWallT(up) || (Lu >= 0 && Lu < L), shUp = !top3d && Lu > L; boulderCells(AX, AY);
      const eD = top3d && (!isWallT(dn) || (Ld >= 0 && Ld < L));         // 3D：南邊比較低的那一側也描邊（2D 是在這裡畫崖壁正面）
      const sFace = S.face, sLip = S.lip, mossR = r <= 1 || r === 6;
      const invBC = 1 / BC;
      for (let lx = 0; lx < TA; lx++) X1B[lx] = (((AX + lx) / BC) | 0) - bgx0;
      if (mossR) for (let lx = 0; lx < TA; lx++) X2D[lx] = (((AX + lx) * .7) | 0) % 192;
      for (let ly = 0; ly < TA; ly++) {
        const ay = AY + ly, row = (oy + ly) * CA + ox, cj = ((ay / BC) | 0) - bgy0;
        const hy = Math.imul(ay, 668265263), y1m = mossR ? (((ay * .7) | 0) % 192) * 192 : 0;
        const eUp = eU ? ly : 99, shK = shUp && ly < 9 ? (ly < 4 ? 2 : 1) : 0;
        for (let lx = 0; lx < TA; lx++) {
          const ax = AX + lx, ci = X1B[lx];
          let d1 = 1e9, d2 = 1e9, bx = 0, by = 0, id = 0;
          for (let j = cj - 1; j <= cj + 1; j++) {
            const jOff = j * BN, jId = bgy0 + j;
            for (let ii = ci - 1; ii <= ci + 1; ii++) {
              const idx = jOff + ii, dx = ax - BPX[idx], dy = (ay - BPY[idx]) * 1.2, d = dx * dx + dy * dy;
              if (d < d1) { d2 = d1; d1 = d; bx = dx; by = dy; id = (bgx0 + ii) * 7919 + jId; }
              else if (d < d2) d2 = d;
            }
          }
          const gap = Math.sqrt(d2) - Math.sqrt(d1), s2 = -(bx + by) * invBC;
          let k = 2 + (s2 > .2 ? 1 : 0) + (s2 > .55 ? 1 : 0) - (s2 < -.3 ? 1 : 0) + (L - 1) - shK;
          let h = (Math.imul(ax, 374761393) + hy) | 0;
          h = Math.imul(h ^ (h >>> 13), 1274126177);
          if (((h ^ (h >>> 16)) >>> 0) < 257698038) k--;
          let c = sFace[k < 0 ? 0 : k > 4 ? 4 : k];
          if (L === 3 && r !== 3 && s2 > -.35) c = r === 5 || r === 2 ? sLip[s2 > .3 ? 3 : 2] : sFace[s2 > .3 ? 4 : 3];   // 山頂：雪原積雪、其他地方是亮色的岩頂
          else if (r === 5 && s2 > -.05 && hashU(id, 5) < 3650722202) c = sLip[s2 > .45 ? 3 : 2];                    // 雪原：石頭上積雪
          else if (mossR && s2 > .1 && N1O[y1m + X2D[lx]] > .6) c = sLip[s2 > .5 ? 3 : 2];                           // 平原 / 森林 / 沼澤：石頭上長青苔
          else if (r === 3 && gap < 3.2 && gap >= 1.6 && hashU(id, 3) < 1503238554) c = LAVU[3];                     // 熔岩：石縫透出紅光
          if (gap < 1.6) c = sFace[0]; else if (gap < 2.8 && bx + by > 0) c = sFace[1];
          let e = eUp;
          if (eL && lx < e) e = lx;
          if (eR && 47 - lx < e) e = 47 - lx;
          if (eD && 47 - ly < e) e = 47 - ly;
          if (e < 2) c = DK; else if (e < 4) c = sFace[4];
          buf[row + lx] = c;
        }
      }
    }
    return;
  }
  if (t === RWALL) {
    if (!isWallT(dn)) {                                                  // 磚牆：交錯磚塊 + 灰縫 + 頂石 + 青苔垂落
      const noL = !isWallT(lf), noR = !isWallT(rt);
      for (let ly = 0; ly < TA; ly++) {
        const ay = AY + ly, row = (oy + ly) * CA + ox, brRow = ly >> 3, off = ((brRow + tx) & 1) * 8, by = ly & 7;
        const hy = Math.imul(ay, 668265263);
        for (let lx = 0; lx < TA; lx++) {
          const ax = AX + lx, bx = (lx + off) & 15, brick = (tx * 4 + ((lx + off) >> 4)) * 31 + ty * 8 + brRow;
          let c;
          if (by === 7 || bx === 15) c = U.mo;
          else {
            const h = hash2(brick, 3);
            c = h < .3 ? U.wf2 : h < .85 ? U.wf : U.hi;
            if (by === 0 || bx === 0) c = h < .3 ? U.wf : U.hi;
            if (by === 6) c = U.wf2;
            let hh = (Math.imul(ax, 374761393) + hy) | 0; hh = Math.imul(hh ^ (hh >>> 13), 1274126177);
            if (((hh ^ (hh >>> 16)) >>> 0) < 171798692) c = U.mo;
          }
          if (ly < 4) c = ly === 3 ? U.mo : ly === 0 ? U.hi : U.cap;
          if (U.moss && hash2(ax, AY) < .3 && ly >= 3 && ly < 4 + Math.floor(hash2(ax + 7, AY) * 10)) c = (ly + ax) % 3 ? U.moss : RUINU[1].moss;
          if (ly >= 45) c = U.mo;
          if ((noL && lx < 1) || (noR && lx > 46)) c = U.mo;
          buf[row + lx] = c;
        }
      }
    } else {                                                             // 牆頂：深色大石磚 + 外圈亮邊 + 黑框（以前是一片黑，看起來像洞）
      const eL = !isWallT(lf), eR = !isWallT(rt), eU = !isWallT(up);
      for (let ly = 0; ly < TA; ly++) {
        const ay = AY + ly, row = (oy + ly) * CA + ox, brRow = (ay / 12) | 0, off = (brRow & 1) * 8, v = ay % 12;
        const hy = Math.imul(ay, 668265263), eUp = eU ? ly : 99;
        for (let lx = 0; lx < TA; lx++) {
          const ax = AX + lx, u = (ax + off) & 15, h = hashU((ax + off) >> 4, brRow);
          let c = u === 0 || v === 0 ? U.top : (u === 1 || v === 1) ? U.wf2 : h < 1503238554 ? U.mo : U.edge;
          let hh = (Math.imul(ax, 374761393) + hy) | 0; hh = Math.imul(hh ^ (hh >>> 13), 1274126177);
          if (((hh ^ (hh >>> 16)) >>> 0) < 171798692) c = U.top;
          let e = eUp;
          if (eL && lx < e) e = lx;
          if (eR && 47 - lx < e) e = 47 - lx;
          if (e < 2) c = DK; else if (e < 4) c = U.cap;
          buf[row + lx] = c;
        }
      }
    }
    return;
  }
  if (t === WATER || (t === BRIDGE && r !== 3)) {                       // 水：橫向波紋、深淺、白色浪花、北岸土坡
    const wU = isWaterish(up), wD = isWaterish(dn), wL = isWaterish(lf), wR = isWaterish(rt);
    const deep = wU && wD && wL && wR, WP = r === 5 ? ICEU : r === 6 ? MUDU : WATU, ax1 = AX % 192;
    for (let lx = 0; lx < TA; lx++) X2D[lx] = (((AX + lx) * .5) | 0) % 160;
    for (let ly = 0; ly < TA; ly++) {
      const ay = AY + ly, row = (oy + ly) * CA + ox, y1 = ((ay * 3) % 192) * 192 + ax1, y2 = ((ay * 2) % 160) * 160;
      const dDn = !wD ? 47 - ly : 99;
      for (let lx = 0; lx < TA; lx++) {
        const ax = AX + lx, n = N1O[y1 + lx];
        let k = 3 + (n > .62 ? 1 : 0) - (n < .36 ? 1 : 0) - (deep ? 1 : 0);
        if (Math.abs(N2O[y2 + X2D[lx]] - .5) < .025) k = 5;
        let d = dDn; if (!wL && lx < d) d = lx; if (!wR && 47 - lx < d) d = 47 - lx;
        if (d < 2) k = 6; else if (d < 5) k = Math.max(k, 5); else if (d < 10) k = Math.max(k, 4);
        if (d < 1) { buf[row + lx] = S.bank[0]; continue; }             // 岸邊一圈深色描邊：水和陸地的界線一眼就看得出來
        if (r === 5 && k < 5 && hashU(ax >> 3, ay >> 3) < 214748365 && Math.abs(((ax + ay * 2) % 13) - 6) < 1) k = 6;   // 冰面裂紋
        let c = WP[k];
        if (!wU) { if (ly < 7) c = S.bank[ly < 2 ? 2 : (hashU(ax, ay >> 2) < 1288490189 ? 0 : 1)]; else if (ly < 9) c = WP[6]; else if (ly < 14) c = WP[Math.max(k, 5)]; }
        buf[row + lx] = c;
      }
    }
    if (t === WATER && (r === 6 || r === 1 || r === 8) && hash2(tx, ty) < (r === 6 ? .45 : .2)) lily(buf, CA, ox + 8 + ((hash2(ty, tx) * 26) | 0), oy + 14 + ((hash2(tx + 5, ty) * 22) | 0), hash2(tx, ty + 9));
  } else if (t === LAVA || (t === BRIDGE && r === 3)) {                 // 熔岩：流動紋 + 黑色結痂 + 發光邊
    const lU = isLavaish(up), lD = isLavaish(dn), lL = isLavaish(lf), lR = isLavaish(rt);
    for (let ly = 0; ly < TA; ly++) {
      const ay = AY + ly, row = (oy + ly) * CA + ox, dDn = !lD ? 47 - ly : 99;
      for (let lx = 0; lx < TA; lx++) {
        const ax = AX + lx;
        const n = .65 * nz1(ax * .45, ay * 1.1) + .35 * nz0(ax * 2, ay * 2), m = nz1(ax * .3 + 70, ay * .3 + 20);
        let k = 3 + (n > .55 ? 1 : 0) + (n > .64 ? 1 : 0) + (n > .74 ? 1 : 0) - (n < .36 ? 1 : 0);
        if (Math.abs(n - .64) < .012) k = 4 + ((ax + ay) & 1);
        let c = LAVU[k];
        if (m > .72) c = m > .745 ? CRUSTU[m > .8 ? 0 : m > .77 ? 1 : 2] : LAVU[6];
        let d = dDn; if (!lL && lx < d) d = lx; if (!lR && 47 - lx < d) d = 47 - lx;
        if (d < 2) c = CRUSTU[1]; else if (d < 4) c = LAVU[6];
        if (!lU) { if (ly < 7) c = S.bank[ly < 2 ? 2 : (hashU(ax, ay >> 2) < 1288490189 ? 0 : 1)]; else if (ly < 9) c = LAVU[7]; else if (ly < 12) c = LAVU[6]; }
        buf[row + lx] = c;
      }
    }
  }
  if (t === BRIDGE) {
    const horiz = WALKABLE(lf) && WALKABLE(rt) && lf !== FOG;
    const e0 = horiz ? up !== BRIDGE : lf !== BRIDGE, e1 = horiz ? dn !== BRIDGE : rt !== BRIDGE;
    for (let ly = 0; ly < TA; ly++) {
      const ay = AY + ly, row = (oy + ly) * CA + ox;
      for (let lx = 0; lx < TA; lx++) {
        const ax = AX + lx;
        if (r === 3) { const u = ax & 15, v = ay % 12, s = hash2((ax >> 4) + (((ay / 12) | 0) & 1) * 7, (ay / 12) | 0);
          buf[row + lx] = (u === 0 || v === 0) ? S.road[0] : v === 1 || u === 1 ? S.road[4] : S.road[s < .4 ? 2 : 3]; continue; }
        const a = horiz ? lx : ly, b = horiz ? ly : lx, pa = horiz ? ax : ay, pb = horiz ? ay : ax;
        const board = (a / 12) | 0, u = a % 12;
        let k = 3 + (nz2(pa * 3 + board * 40, pb * .25) > .55 ? 1 : 0) - (hash2(board, horiz ? tx : ty) < .3 ? 1 : 0);
        if (u === 11) k = 0; else if (u === 0) k = 4; else if (u === 10) k = 2;
        if ((u === 3 || u === 8) && (b === 6 || b === 41)) k = 5;
        if ((e0 && b < 4) || (e1 && b > 43)) k = (b === 0 || b === 47) ? 0 : (b === 1 || b === 46) ? 2 : 1;
        buf[row + lx] = WOODU[k < 0 ? 0 : k];
      }
    }
    return;
  }
  if (t === WATER || t === LAVA) return;
  if (t === STAIRS) {                                                    // 地底遺跡的入口：石框 + 一階一階往下、越下面越暗（最上面一階最亮）
    const D = STAIR_U;
    for (let ly = 0; ly < TA; ly++) {
      const row = (oy + ly) * CA + ox;
      for (let lx = 0; lx < TA; lx++) { let c;
        if (lx < 5 || lx > 42 || ly < 4) c = (lx < 2 || lx > 45 || ly < 2) ? U.gr : U.cap;      // 石框
        else { const step = ((ly - 4) / 9) | 0, v = (ly - 4) % 9; c = v < 2 ? D[Math.max(0, 4 - step)] : D[Math.max(0, 3 - step)]; if (v === 8) c = D[0];
          if (lx < 8 || lx > 39) c = D[Math.max(0, 2 - step)]; }
        buf[row + lx] = c; }
    }
    return;
  }
  if (t === RFLOOR || t === PILLAR || t === CRATE || t === FOG) {        // 石板地：交錯石板 + 斜面光影 + 裂痕 + 青苔
    const door = r === 4 && tx >= DOOR[0] && tx <= DOOR[2] && ty > ARENA.y0;
    const ax1 = AX % 192, ay1 = AY % 192;
    for (let ly = 0; ly < TA; ly++) {
      const ay = AY + ly, row = (oy + ly) * CA + ox, sr = (ay / 24) | 0, off = (sr & 1) * 12, v = ay % 24;
      const y1 = (ay1 + ly) * 192 + ax1, hy = Math.imul(ay, 668265263);
      for (let lx = 0; lx < TA; lx++) {
        const ax = AX + lx;
        if (door) { const ex = (tx === DOOR[0] && lx < 4) || (tx === DOOR[2] && lx > 43);
          buf[row + lx] = ex ? CARPU[lx === 2 || lx === 45 ? 5 : 4] : CARPU[((ax + ay) % 12 === 0 || (ax - ay) % 12 === 0) ? 3 : (tx === DOOR[1] ? 2 : 1)]; continue; }
        const sc = ((ax + off) / 24) | 0, u = (ax + off) % 24, h = hash2(sc, sr);
        let c = h < .4 ? U.fl2 : U.fl;
        let hh = (Math.imul(ax, 374761393) + hy) | 0; hh = Math.imul(hh ^ (hh >>> 13), 1274126177);
        const hu = (hh ^ (hh >>> 16)) >>> 0;
        if (u === 0 || v === 0) c = U.gr; else if (u === 1 || v === 1) c = U.hi; else if (u === 23 || v === 23) c = U.mo || U.gr;
        else { if (hu < 107374183) c = U.hi; else if (hu > 4187593113) c = U.gr;
          if (h > .82 && Math.abs((u - v) - ((h * 40) % 8)) < .8 && u > 4 && u < 20) c = U.gr; }
        if (U.moss && N1O[y1 + lx] > .74 && (u === 0 || v === 0 || hu < 1288490189)) c = U.moss;
        if (wallUp && ly < 12) c = ly < 5 ? U.gr : (hu < H_500 ? U.gr : c);
        buf[row + lx] = c;
      }
    }
    if (r === 4 && !door && hash2(tx, ty) < .06) decoBones(buf, CA, ox + 14 + ((hash2(ty, tx) * 16) | 0), oy + 22);
    return;
  }
  if (t === ROAD) {                                                    // 道路：泥土路，邊緣不規則地吃進草地（以前荒地用鵝卵石，看起來像磚牆，已拿掉）
    const nr0 = !isRoadish(up), nr1 = !isRoadish(dn), nr2 = !isRoadish(lf), nr3 = !isRoadish(rt);
    const anyEdge = nr0 || nr1 || nr2 || nr3, sRoad = S.road;
    const ax0 = (AX + 300) % 960, ax1 = (AX + 50) % 192, ay0 = AY % 960, ay1 = AY % 192;
    if (anyEdge) for (let lx = 0; lx < TA; lx++) X2D[lx] = (((AX + lx) * 1.7) | 0) % 160;
    for (let ly = 0; ly < TA; ly++) {
      const ay = AY + ly, row = (oy + ly) * CA + ox;
      const y0 = (ay0 + ly) * 960, y1 = (ay1 + ly) * 192, y2 = anyEdge ? (((ay * 1.7) | 0) % 160) * 160 : 0;
      const hy = Math.imul(ay, 668265263), hy1 = Math.imul(ay - 1, 668265263);
      let dY = 99; if (nr0 && ly < dY) dY = ly; if (nr1 && 47 - ly < dY) dY = 47 - ly;
      for (let lx = 0; lx < TA; lx++) {
        const ax = AX + lx;
        let d = dY; if (nr2 && lx < d) d = lx; if (nr3 && 47 - lx < d) d = 47 - lx;
        const th = anyEdge ? 2 + ((N2O[y2 + X2D[lx]] * 9) | 0) : 0;
        if (d < th) { buf[row + lx] = ground(lx, ly); continue; }
        let x0 = ax0 + lx; if (x0 >= 960) x0 -= 960;
        let x1 = ax1 + lx; if (x1 >= 192) x1 -= 192;
        const big = N0O[y0 + x0], mid = N1O[y1 + x1];
        let h = (Math.imul(ax, 374761393) + hy) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177);
        const hu = (h ^ (h >>> 16)) >>> 0;
        let k = big > .58 ? 3 : 2;
        if (Math.abs(big - .58) < .02) k = 2 + ((ax + ay) & 1);
        if (mid > .74) k++; else if (mid < .25) k--;
        if (hu < H_012) k = 4; else if (hu > H_990) k = 0;
        else {
          let h1 = (Math.imul(ax, 374761393) + hy1) | 0; h1 = Math.imul(h1 ^ (h1 >>> 13), 1274126177);
          if (((h1 ^ (h1 >>> 16)) >>> 0) < H_012) k = 1;
        }
        let c = sRoad[k < 0 ? 0 : k > 4 ? 4 : k];
        if (d < th + 2) c = sRoad[0];
        if (wallUp && ly < 10) c = sRoad[0];
        buf[row + lx] = c;
      }
    }
    return;
  }
  if (!mix && !wallUp && !wallL && !wallR) fillGroundPure(buf, CA, r, S.g, AX, AY, ox, oy);
  else {
    for (let ly = 0; ly < TA; ly++) {
      const row = (oy + ly) * CA + ox;
      for (let lx = 0; lx < TA; lx++) buf[row + lx] = ground(lx, ly);
    }
  }
  if (t === GROUND) decoGround(buf, CA, r, tx, ty, ox, oy);
}
/** 一格地面（3D 模式的畫法）的平均顏色（0~1）：顯示卡烤的塊沒有畫布可以讀，懸崖的小石頭（render/cliff3d.ts rockGeo）用這個取色 */
const AVG_BUF = new Uint32Array(TA * TA);
export function tileAvgColor(tx: number, ty: number): number[] | null {
  AVG_BUF.fill(0); tileOpt.top3d = true;
  try { bakeTileHD(AVG_BUF, TA, tx, ty, 0, 0); } finally { tileOpt.top3d = false; }
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < AVG_BUF.length; i++) { const v = AVG_BUF[i]; if ((v >>> 24) > 200) { r += v & 255; g += (v >>> 8) & 255; b += (v >>> 16) & 255; n++; } }
  return n ? [r / n / 255, g / n / 255, b / n / 255] : null;
}
/* 崖頂的石塊：Worley 雜訊（每個格點一顆石頭）。gap = 離兩顆石頭交界多近（越小越接近石縫），bx/by = 離石頭中心的偏移（拿來打光） */
const BC = 14, BN = 7, BPX = new Float32Array(BN * BN), BPY = new Float32Array(BN * BN);   // 這一格會用到的石頭中心（7×7 個格點），每格只算一次
let bgx0 = 0, bgy0 = 0;
function boulderCells(AX, AY) {
  bgx0 = Math.floor(AX / BC) - 1; bgy0 = Math.floor(AY / BC) - 1;
  for (let j = 0; j < BN; j++) for (let i = 0; i < BN; i++) { const gx = bgx0 + i, gy = bgy0 + j;
    BPX[j * BN + i] = (gx + .15 + hash2(gx, gy) * .7) * BC; BPY[j * BN + i] = (gy + .15 + hash2(gy + 911, gx) * .7) * BC; }
}
const LILY = UL(['#1e3a18', '#3e6a2e', '#5a8a3a', '#8ab858', '#f0c8e0']);
function lily(buf, CA, cx, cy, h) {                                    // 睡蓮葉：橢圓 + 一道缺口，偶爾開一朵粉紅小花
  const R = 5 + Math.floor(h * 3);
  for (let y = -R; y <= R; y++) for (let x = -R - 1; x <= R + 1; x++) { const d = (x * x) / ((R + 1) * (R + 1)) + (y * y) / (R * R); if (d > 1) continue;
    if (x > 0 && Math.abs(y) <= Math.max(0, x / 3)) continue;
    buf[(cy + y) * CA + cx + x] = d > .78 ? LILY[0] : (x + y < -R * .4 ? LILY[3] : d < .35 && h > .5 ? LILY[2] : LILY[1]); }
  if (h > .7) { buf[(cy - 1) * CA + cx - 1] = LILY[4]; buf[(cy - 1) * CA + cx - 2] = LILY[4]; buf[(cy - 2) * CA + cx - 1] = LILY[4]; }
}
/* 小裝飾：直接寫進像素緩衝 */
function stamp(buf, CA, rows, pal, x0, y0) { for (let y = 0; y < rows.length; y++) { const row = rows[y]; for (let x = 0; x < row.length; x++) { const c = pal[row[x]]; if (c) buf[(y0 + y) * CA + x0 + x] = c; } } }
const DK = hexU('#0e0b14'), ICEU = UL(ICEW), MUDU = UL(MUDW);
const DECO = {
  tuft: ["a...a...a", ".a..a..a.", ".ba.ab.a.", "..bab.ab.", "..bbbbb.."],
  tuft2: [".a...a.", "..a.a..", "a.bab.a", ".bbabb.", "..bbb.."],
  flower: [".p.", "pcp", ".p.", ".s.", ".s."],
  pebble: [".kkk.", "kwrrk", "krrRk", ".kkk."],
  bone: ["wk.....kw", "kwwwwwwwk", "wk.....kw"],
  mush: [".kkk.", "krwrk", "krrrk", ".kSk.", "..k.."],
  fern: ["a.......a", ".a..a..a.", "..a.a.a..", ".aabbbaa.", "...bbb..."],
  twig: ["n......", ".nn....", "...nnnn", "..n...."],
  shard: ["..k..", ".kpk.", ".kPk.", "kpPPk", "kkkkk"],
  ember: ["e.....", "eE....", ".EyE..", "...Ee.", ".....e"],
};
const DP = {
  p0: { a:0, b:0 }, flowers: ['#f4e27a', '#ffffff', '#f29bb8', '#9ac8ff', '#c8a0ff'].map(hexU),
  stone: [UL(['#1a1820','#b0adbb','#8d8a99','#6b6878']), UL(['#0f1712','#8a9a8a','#6a7a6a','#4a5a4a']), UL(['#2a2014','#d8c8a8','#b0a080','#8a7a5a']), UL(['#100a0a','#6a5a5c','#4a3a3c','#2e2224']), UL(['#0e0b14','#6a6478','#4a4558','#34303f']),
    UL(['#2a3448','#e8f0fa','#b0bed0','#8494ac']), UL(['#0e120a','#5e6a52','#46503c','#2e3626']), UL(['#0e0b14','#6a6478','#4a4558','#34303f']), UL(['#2a3240','#e4ecf4','#b4c0cc','#8a96a6'])],
};
export { DECO as GDECO, DP as GDP, STAIR_U, LILY, ICEU, MUDU };                                  // 顯示卡烤地面（render/gpuGround.ts）要照抄同一批小裝飾
function decoBones(buf, CA, x, y) { stamp(buf, CA, DECO.bone, { w:hexU('#e8e0cc'), k:hexU('#8a8270') }, x, y); }
function decoGround(buf, CA, r, tx, ty, ox, oy) {
  const R = mulberry32((ty * MW + tx) * 977 + 31), G = SCU[r].g, P = (rows, pal) => { const w = rows[0].length, h = rows.length; stamp(buf, CA, rows, pal, ox + 2 + Math.floor(R() * (44 - w)), oy + 2 + Math.floor(R() * (44 - h))); };
  const st = DP.stone[r], stoneP = { k:st[0], w:st[1], r:st[2], R:st[3] };
  if (r === 0) {
    const n = R() < .55 ? 1 + (R() < .3 ? 1 : 0) : 0; for (let k = 0; k < n; k++) P(R() < .5 ? DECO.tuft : DECO.tuft2, { a:G[5], b:G[2] });
    if (R() < .14) { const col = DP.flowers[(R() * 5) | 0]; for (let k = 0; k < 1 + ((R() * 3) | 0); k++) P(DECO.flower, { p:col, c:hexU('#e8a33a'), s:G[1] }); }
    if (R() < .05) P(DECO.pebble, stoneP);
  } else if (r === 1) {
    if (R() < .45) P(DECO.tuft2, { a:G[5], b:G[2] });
    if (R() < .14) P(DECO.fern, { a:hexU('#4f9a5e'), b:hexU('#2f6a3e') });
    if (R() < .06) P(DECO.mush, { k:DK, r:hexU('#c4483e'), w:hexU('#f4e4e0'), S:hexU('#efe3c8') });
    if (R() < .08) P(DECO.twig, { n:hexU('#5a3c27') });
  } else if (r === 2) {
    if (R() < .14) P(DECO.pebble, stoneP);
    if (R() < .12) P(DECO.tuft2, { a:hexU('#c8b080'), b:hexU('#8a7650') });
    if (R() < .035) P(DECO.bone, { w:hexU('#e8e0cc'), k:hexU('#8a8270') });
  } else if (r === 3) {
    if (R() < .14) P(DECO.ember, { e:hexU('#5a1a0c'), E:hexU('#e8743b'), y:hexU('#ffd27a') });
    if (R() < .08) P(DECO.shard, { k:DK, p:hexU('#4a3a4e'), P:hexU('#2a2030') });
    if (R() < .06) P(DECO.pebble, stoneP);
  } else if (r === 5) {                                               // 雪原：冰晶、雪堆裡露出來的枯草
    if (R() < .1) P(DECO.shard, { k:DK, p:hexU('#c8ecff'), P:hexU('#7ab8e8') });
    if (R() < .12) P(DECO.tuft2, { a:hexU('#b8a880'), b:hexU('#7a6a50') });
    if (R() < .05) P(DECO.pebble, stoneP);
  } else if (r === 6) {                                               // 沼澤：紫色毒菇、蘆葦、斷枝
    if (R() < .3) P(DECO.tuft, { a:hexU('#5a7040'), b:hexU('#2e3a20') });
    if (R() < .08) P(DECO.mush, { k:DK, r:hexU('#8a4ab0'), w:hexU('#e0c8f0'), S:hexU('#c8b8a0') });
    if (R() < .1) P(DECO.twig, { n:hexU('#3a2c1c') });
    if (R() < .05) P(DECO.fern, { a:hexU('#3e5a30'), b:hexU('#22301a') });
  } else if (r === 8) {                                               // 精靈王國：白色和淡藍的月光花、蕨類、小草
    if (R() < .35) P(DECO.tuft2, { a:G[5], b:G[2] });
    if (R() < .16) { const col = hexU(R() < .5 ? '#e8f4ff' : R() < .5 ? '#9ad8ff' : '#c8b0ff'); for (let k = 0; k < 1 + ((R() * 3) | 0); k++) P(DECO.flower, { p:col, c:hexU('#fff4b0'), s:G[1] }); }
    if (R() < .1) P(DECO.fern, { a:hexU('#4a9a86'), b:hexU('#26604e') });
    if (R() < .04) P(DECO.pebble, stoneP);
  } else {
    if (R() < .07) P(DECO.bone, { w:hexU('#d8d0bc'), k:hexU('#6a6270') });
    if (R() < .08) P(DECO.pebble, stoneP);
  }
}

/* ---------- 場景物件：用怪物的雕塑器做，打光和外框都一樣 ---------- */
export const SRAMP = {
  leaf: ['#1e4a1e','#2c6428','#3e7e32','#559a42','#74b456','#9ad070'], leafD: ['#163a1a','#225026','#2e6430','#3c7a3c','#52944c'],
  pine: ['#0e2a1e','#163a2a','#1f4c36','#2a6044','#387656'], bark: ['#2a1a0e','#432c1a','#5e3e24','#7a5432','#946a42'],
  dead: ['#2a2018','#3e3226','#54463a','#6c5c4c','#857462'], obs: ['#120c14','#20162a','#30223c','#46344e','#625068'],
  rock: [['#2a2834','#4a4858','#6b6878','#8d8a99','#b0adbb'], ['#1a261e','#33433a','#4a5a4a','#6a7a6a','#8a9a8a'], ['#4a3c28','#6e5e44','#8a7a5a','#b0a080','#d8c8a8'], ['#140c0c','#241a1a','#3a2c2e','#4a3a3c','#6a5a5c'], ['#1a1822','#2e2a38','#46425a','#5e5a72','#7a7690'],
    ['#3a4458','#5e6a82','#8494ac','#b0bed0','#e8f0fa'], ['#141810','#262c20','#3a4230','#525c44','#6a765a'], ['#1c1a18','#2c2824','#3f3931','#4a4339','#5a5044'], ['#3a4250','#5a6474','#7e8a9a','#a6b2c0','#d0dae4']],
  pineS: ['#14283a','#1c3648','#26465a','#32586c','#426e80'], leafS: ['#141a10','#1e2616','#2a341e','#384428','#4a5634'], deadS: ['#121008','#22200e','#363218','#4a4422','#5e582e'],
  crate: ['#3a2414','#5a3c26','#7a5434','#9a7048','#b48a5a'], metal: ['#2a2834','#4a4858','#7a788a','#aaa8ba'],
  grave: ['#3a3846','#5e5a6a','#7a7688','#9a96a8','#bab6c6'], dirt: ['#2e2216','#46341f','#5a4a3a','#6e5c48'],
  leafE: ['#12303a','#1c4a50','#266462','#348074','#4ea08a','#7ccab0'], leafE2: ['#16244a','#203a6a','#2c528a','#3e6ea8','#5a90c8','#8ab8e8'], birch: ['#4a4e5c','#7a808e','#a8aebb','#d0d4dc','#f0f2f6'],   // 精靈王國：藍綠 / 月藍的葉子、白樺樹皮
};
/** 圓樹冠的樹。sz = 大小（1 = 原本 54×66）：形狀照比例放大縮小，像素一樣大（不是把圖拉伸） */
function hdTreeRound(seed, L, B, sz = 1) { const R = mulberry32(seed), j = () => (R() * 3 - 1.5) * sz;
  const W = Math.round(54 * sz), H = Math.round(66 * sz), X = x => W / 2 + (x - 27) * sz, Y = y => H - (66 - y) * sz;   // 原本的座標 → 這個大小的座標（腳底對齊）
  return sculpt(W, H, [
    { sh: SH.cap(X(27), Y(64), X(27), Y(42), 4.4 * sz, 3.4 * sz), ramp: B, tex: .3, grp: 1 },
    { sh: SH.cap(X(27), Y(62), X(19), Y(65), 2.8 * sz, 1.4 * sz), ramp: B, grp: 1 }, { sh: SH.cap(X(27), Y(62), X(35), Y(65), 2.8 * sz, 1.4 * sz), ramp: B, grp: 1 },
    { sh: SH.ell(X(27), Y(34), 23 * sz, 12 * sz), ramp: L, tex: .55, bias: -.2, grp: 2 },
    { sh: SH.ell(X(15) + j(), Y(25), 13 * sz, 11.5 * sz), ramp: L, tex: .55, grp: 3, line: L[1] },
    { sh: SH.ell(X(39) + j(), Y(24), 13 * sz, 11.5 * sz), ramp: L, tex: .55, grp: 4, line: L[1] },
    { sh: SH.ell(X(27) + j(), Y(14), 15 * sz, 12 * sz), ramp: L, tex: .55, grp: 5, line: L[1] },
  ], a => { for (let k = 0; k < Math.round(9 * sz); k++) { const x = X(8 + R() * 38), y = Y(6 + R() * 30); a.ell(x, y, 2.4, 1.3, L[L.length - 1], true); a.set(x - 1, y - 1, L[L.length - 1]); }
    if (L === SRAMP.leaf) for (let k = 0; k < 4; k++) { const x = X(10 + R() * 34), y = Y(10 + R() * 24); if (a.get(x, y)) { a.set(x, y, '#f2a4c8'); a.set(x + 1, y, '#ffd8ea'); } } }); }
/* 松樹（新）：五層往下垂的枝葉。每層的下緣是一根根針葉尖、兩端往下勾、左右不完全對稱；
   從最下面那層畫到最上面，上一層的裙擺蓋住下一層的頂，被蓋住的地方再壓暗一點。sz = 大小（1 ≈ 52×74） */
function hdPine2(seed, sz = 1, P = SRAMP.pine) {
  const R = mulberry32(seed), W = Math.round(48 * sz) + 4, H = Math.round(72 * sz) + 2, cx = W / 2, TIERS = 5;
  const parts: any[] = [{ sh: SH.cap(cx, H - 1.5, cx, H - 15 * sz, 3.4 * sz, 2.8 * sz), ramp: SRAMP.bark, tex: .3, grp: 1 }];
  for (let k = TIERS - 1; k >= 0; k--) {
    const top = (k * 11 - (k ? 4 : 0)) * sz + 1, bot = (16 + k * 11.5) * sz + 1, hw = (7 + k * 4.2) * sz * (.9 + R() * .2), lean = (R() - .5) * 2.5 * sz;
    const per = 4 + Math.floor(R() * 2), ph = R() * per, sk = seed * 31 + k, out = [0, 0, 0];
    const sh: any = (x: number, y: number) => {
      const t = (y - top) / (bot - top); if (t < 0) return null;
      const tt = t > 1 ? 1 : t, dx = x - (cx + lean * tt), ax = dx < 0 ? -dx : dx;
      const half = hw * (.12 + .88 * tt ** .75) + (hash2(y | 0, sk) - .5) * 1.6;
      const tooth = 2.6 * sz * Math.abs(((x + ph) % per) / per * 2 - 1);   // 下緣的針葉尖
      if (ax > half + (t > .7 ? 2 * sz * ax / hw : 0) || y > bot + 3 * sz * (ax / hw) ** 2 - tooth) return null;   // 兩端往下垂
      out[0] = dx / (hw + 1) * .85; out[1] = -.35 + tt * .45; out[2] = .5; return out;
    };
    sh.bb = [cx - hw - 4 * sz, top - 1, cx + hw + 4 * sz, bot + 4 * sz];
    parts.push({ sh, ramp: P, tex: .35, grp: 2 + k, line: P[0] });
  }
  return sculpt(W, H, parts, a => {
    const d = Math.max(2, Math.round(3 * sz));
    for (let y = H - 1; y >= 0; y--) for (let x = 0; x < W; x++) { const p = a.pid(x, y); if (p < 1) continue;   // 上一層蓋住的地方：壓暗
      for (let k = 1; k <= d; k++) { const q = a.pid(x, y - k); if (q > p) { a.set(x, y, P[1]); break; } } }
    for (let k = 0; k < Math.round(9 * sz); k++) { const y = (6 + R() * 52) * sz, x = cx - (2 + R() * 9) * sz * (y / (50 * sz) + .3);   // 左邊受光的針葉亮點
      if (a.get(x, y) && a.get(x, y) !== P[1]) { a.set(x, y, P[4]); if (a.get(x + 1, y)) a.set(x + 1, y, P[3]); } }
  });
}
function hdPineSnow(seed) { const R = mulberry32(seed), P = SRAMP.pineS;    // 雪松：每一層樹冠上緣蓋著雪
  return sculpt(44, 72, [
    { sh: SH.cap(22, 71, 22, 58, 3.4, 2.8), ramp: SRAMP.bark, tex: .3, grp: 1 },
    { sh: SH.tri(22, 22, 62, 21, 3), ramp: P, tex: .35, grp: 2 },
    { sh: SH.tri(22, 10, 46, 17, 3), ramp: P, tex: .35, grp: 3, line: P[0] },
    { sh: SH.tri(22, 0, 30, 12, 2.5), ramp: P, tex: .35, grp: 4, line: P[0] },
  ], a => { for (let y = 0; y < 66; y++) for (let x = 0; x < 44; x++) { const p = a.pid(x, y); if (p < 2 || a.pid(x, y - 1) === p) continue;
      a.set(x, y, '#ffffff'); if (R() < .8) a.set(x, y + 1, '#dce8f4'); if (R() < .35) a.set(x, y + 2, '#b0c4d8'); }
    for (let k = 0; k < 6; k++) { const x = 8 + R() * 28, y = 14 + R() * 40; if (a.get(x, y)) a.set(x, y, '#e8f0fa'); } }); }
function hdDead(seed, B) { const R = mulberry32(seed);
  return sculpt(46, 56, [
    { sh: SH.cap(23, 55, 23, 30, 3.6, 2.4), ramp: B, tex: .3, grp: 1 },
    { sh: SH.cap(23, 54, 15, 55.5, 2.4, 1.2), ramp: B, grp: 1 }, { sh: SH.cap(23, 54, 31, 55.5, 2.4, 1.2), ramp: B, grp: 1 },
    { sh: SH.cap(23, 34, 9, 18, 2.2, 1), ramp: B, tex: .3, grp: 1 }, { sh: SH.cap(23, 30, 36, 12, 2.2, 1), ramp: B, tex: .3, grp: 1 },
    { sh: SH.cap(23, 32, 24, 4, 2, 1), ramp: B, tex: .3, grp: 1 }, { sh: SH.cap(13, 21, 5, 19, 1.2, .8), ramp: B, grp: 1 },
    { sh: SH.cap(33, 16, 42, 15, 1.2, .8), ramp: B, grp: 1 }, { sh: SH.cap(24, 14, 30, 6, 1.2, .8), ramp: B, grp: 1 },
  ], a => { for (let k = 0; k < 5; k++) a.set(20 + R() * 6, 34 + R() * 18, B[0]); }); }
function hdSpike(seed) { const R = mulberry32(seed), O = SRAMP.obs;
  return sculpt(40, 52, [
    { sh: SH.tri(12, 14, 50, 6, 0), ramp: O, grp: 1 }, { sh: SH.tri(29, 18, 50, 6, 0), ramp: O, grp: 2 },
    { sh: SH.tri(20, 0, 51, 9, 0), ramp: O, grp: 3 },
  ], a => { let x = 20, y = 12; for (let k = 0; k < 16; k++) { a.set(x, y, k % 3 ? '#e8743b' : '#ffd27a'); y += 2; x += R() < .5 ? -1 : 1; }
    for (let k = 0; k < 4; k++) a.set(11 + k % 2, 30 + k * 3, '#e8743b'); }); }
function hdPillar(U) { const W = [U.mo, U.wf2, U.wf, U.cap, U.hi];
  return sculpt(42, 96, [
    { sh: SH.box(21, 89, 19, 6, 4), ramp: W, grp: 1 },
    { sh: SH.box(21, 47, 12, 40, 6), ramp: W, grp: 2 },
    { sh: SH.box(21, 7, 19, 6, 4), ramp: W, grp: 3 },
  ], a => { for (const x of [15, 20, 25, 29]) for (let y = 14; y < 82; y++) if (a.get(x, y) && (y + x) % 9) a.set(x, y, W[x < 21 ? 1 : 0]);
    for (let k = 0; k < 6; k++) a.set(12 + (k * 7) % 18, 30 + k * 9, W[0]);
    if (U.moss) for (let x = 3; x < 39; x++) { const n = (x * 7) % 5; for (let y = 1; y < 3 + n; y++) if (a.get(x, y)) a.set(x, y, y % 2 ? U.moss : '#3e7050'); } }); }
function hdCrate() { const C = SRAMP.crate, M = SRAMP.metal;
  return sculpt(44, 42, [{ sh: SH.box(22, 22, 20, 19, 8), ramp: C, grp: 1 }], a => {
    for (let x = 4; x < 40; x++) { a.set(x, 14, C[0]); a.set(x, 28, C[0]); }
    for (let y = 4; y < 40; y++) { a.set(5, y, C[1]); a.set(38, y, C[1]); }
    for (let k = 0; k < 30; k++) a.set(8 + k, 6 + k, C[1]);
    for (const [x, y] of [[3, 3], [37, 3], [3, 36], [37, 36]]) { a.rect(x, y, 4, 4, M[2]); a.set(x, y, M[3]); a.set(x + 3, y + 3, M[0]); }
    for (const [x, y] of [[11, 9], [32, 9], [11, 33], [32, 33]]) a.set(x, y, '#e0c060'); }); }
function hdGrave(seed) { const G = SRAMP.grave, R = mulberry32(seed);
  return sculpt(34, 46, [
    { sh: SH.ell(17, 42, 16, 4.5), ramp: SRAMP.dirt, grp: 1 },
    { sh: SH.box(17, 25, 11, 16, 5), ramp: G, grp: 2 }, { sh: SH.ell(17, 11, 11, 9, (x, y) => y < 14), ramp: G, grp: 2 },
  ], a => { a.rect(16, 13, 2, 16, G[0]); a.rect(11, 18, 12, 2, G[0]); a.line(16, 14, 16, 28, G[1]);
    for (let k = 0; k < 10; k++) { const x = 7 + R() * 20, y = 30 + R() * 10; if (a.get(x, y)) a.set(x, y, R() < .5 ? '#4a6a3a' : '#5a8a46'); } }); }
function hdBigTree(L = SRAMP.leaf, B = SRAMP.bark, petal = ['#f2a4c8', '#ffd8ea', '#d880a8']) { const R = mulberry32(77);
  const parts: Record<string, any>[] = [{ sh: SH.cap(78, 196, 78, 110, 18, 13), ramp: B, tex: .35, grp: 1 },
    { sh: SH.cap(78, 188, 46, 197, 9, 3), ramp: B, tex: .3, grp: 1 }, { sh: SH.cap(78, 188, 110, 197, 9, 3), ramp: B, tex: .3, grp: 1 },
    { sh: SH.cap(70, 120, 36, 92, 7, 4), ramp: B, tex: .3, grp: 1 }, { sh: SH.cap(86, 118, 122, 88, 7, 4), ramp: B, tex: .3, grp: 1 },
    { sh: SH.ell(78, 92, 74, 30), ramp: L, tex: .5, bias: -.25, grp: 2 }];
  for (const [x, y, rx, ry] of [[36, 74, 34, 30], [120, 72, 34, 30], [78, 64, 44, 34], [52, 40, 34, 28], [106, 38, 34, 28], [78, 24, 36, 24]]) parts.push({ sh: SH.ell(x, y, rx, ry), ramp: L, tex: .5, grp: parts.length, line: L[1] });
  return sculpt(156, 200, parts, a => {
    for (let k = 0; k < 40; k++) { const x = 10 + R() * 136, y = 4 + R() * 100; a.ell(x, y, 3.5, 1.8, L[5], true); a.set(x - 2, y - 1, L[5]); }
    for (let k = 0; k < 24; k++) { const x = 14 + R() * 128, y = 10 + R() * 90; if (a.get(x, y)) { a.set(x, y, petal[0]); a.set(x + 1, y, petal[1]); a.set(x, y + 1, petal[2]); } }
    for (const [x, y0] of [[72, 130], [84, 150], [76, 168]]) for (let y = y0; y < y0 + 16; y++) a.set(x + Math.round(Math.sin(y * .5) * 1.5), y, B[0]);
    a.ell(80, 150, 5, 7, '#1a0e06'); });
}
/* 房子：整棟畫成一張圖，剛好蓋住它佔的格子。上半是屋頂（一排一排的瓦片），下半是正面的牆。
   晨風鎮：米色灰泥牆 + 木頭框架；霜歌鎮：原木小屋 + 屋頂積雪 + 冰柱。大一點的房子門上有一個小山牆（三角形的屋頂）。
   全部在 post 裡一格一格畫：pid 0 = 牆、1 = 屋頂、2 = 山牆、3 = 煙囪 */
const ROOFS = [['#3e1412', '#62201c', '#86302a', '#a84638', '#c8664c'], ['#16203a', '#22345a', '#30487a', '#425e98', '#5c7cb4'],
  ['#162c1c', '#22422a', '#30583a', '#43704a', '#5c8c5c'], ['#2a1a10', '#44301e', '#5e442a', '#7a5c3a', '#96784e'],
  ['#0e3036', '#16484c', '#226464', '#32807a', '#4ea090'], ['#1e2a4a', '#2c3e6a', '#3e568a', '#5472a8', '#7496c8']];   // 4、5 = 精靈的城鎮：藍綠、銀藍
const PLASTER0 = ['#6e5e4a', '#988670', '#bcab90', '#d6c8aa', '#e8dcc2'], PLASTER_E = ['#7a8290', '#a2aab6', '#c4ccd6', '#dee4ec', '#f0f4f8'], STONE_W = ['#2e2a38', '#48445a', '#686480', '#8a86a0', '#aaa6be'];
const BEAMS0 = ['#2a1a0e', '#45301a', '#634628', '#80603a'], BEAMS_E = ['#2e3240', '#4a5060', '#6c7486', '#9098aa'];
let PLASTER = PLASTER0, BEAMS = BEAMS0;                                  // 精靈的房子（屋頂 4、5）換成白牆 + 銀色木框
/* 房子南面牆（牆面、木框、窗戶、花台／積雪窗台、門、石階、門燈）：2D 整棟（hdHouse）與 3D 南牆（hdHouseWall）共用同一套畫法 */
const WALL_U32 = new Map<string, number>();
const wallU32 = (c: string) => { let v = WALL_U32.get(c); if (v === undefined) WALL_U32.set(c, v = hexU(c)); return v; };
function paintHouseWall(a, wT, hT, roof, snow, smith, rng, checkPid: boolean) {
  const W = wT * TA, H = hT * TA, R = ROOFS[roof], eave = Math.round(H * .5), wl = 7, wr = W - 7, foot = H - 9, LOG = SRAMP.bark;
  const dcx = wT >= 5 ? Math.round(W * .6) : Math.round(W / 2), big = wT >= 4;
  const N = (x, y) => hash2(x * 3 + roof, y * 5);
  const shade = (P, k) => P[Math.max(0, Math.min(P.length - 1, Math.round(k)))];
  /* ---- 牆 ---- */
  for (let y = eave; y < H; y++) for (let x = wl; x < wr; x++) { if (checkPid && a.pid(x, y) !== 0) continue;
    let c;
    if (y >= foot) { const row = (y - foot) >> 2, yy = (y - foot) & 3, off = row & 1 ? 5 : 0;           // 石頭地基
      const bx = (x + off) % 10; c = yy === 3 || bx === 0 ? STONE_W[0] : shade(STONE_W, 2.6 - yy * .5 + (N(Math.floor((x + off) / 10), row) - .5) * 1.4); }
    else if (snow) { const yy = (y - eave) % 7;                                                          // 原木：每根一條亮邊、一條暗邊、中間有木紋
      c = yy === 0 ? LOG[3] : yy === 6 ? LOG[0] : yy === 5 ? LOG[1] : shade(LOG, 2.2 + (N(x >> 2, y) - .5) * .9); if (yy > 0 && yy < 5 && N(x, y) > .93) c = LOG[1]; }
    else c = shade(PLASTER, 3.1 + (N(x, y) - .5) * .7 - (x < wl + 3 ? 1 : 0) - (x > wr - 3 ? .7 : 0));     // 灰泥：有一點斑駁
    const sh = y - eave - 5; if (y < foot && sh < 5) c = snow ? shade(LOG, sh < 2 ? 0 : 1) : shade(PLASTER, sh < 2 ? 0 : sh < 4 ? 1 : 2);   // 屋簷下的陰影
    a.set(x, y, c); }
  if (!snow) {                                                                                          // 木頭框架：兩邊的柱子、地基上的橫樑、斜撐
    for (const px of [wl, wr - 4]) for (let y = eave + 5; y < foot; y++) { a.set(px, y, BEAMS[0]); a.set(px + 1, y, BEAMS[2]); a.set(px + 2, y, BEAMS[1]); a.set(px + 3, y, BEAMS[0]); }
    for (let x = wl; x < wr; x++) { a.set(x, foot - 4, BEAMS[0]); a.set(x, foot - 3, BEAMS[2]); a.set(x, foot - 2, BEAMS[1]); a.set(x, foot - 1, BEAMS[0]); }
    for (let k = 0; k < 14; k++) for (let t = 0; t < 3; t++) { a.set(wl + 4 + k + t, foot - 5 - k, t === 1 ? BEAMS[2] : BEAMS[1]); a.set(wr - 5 - k - t, foot - 5 - k, t === 1 ? BEAMS[2] : BEAMS[1]); }
  } else for (let y = eave + 6; y < foot; y += 7) for (const ox of [wl + 3, wr - 4]) {                // 原木小屋：轉角露出圓圓的木頭截面
    a.ell(ox, y + 3, 3.5, 3.2, LOG[0]); a.ell(ox, y + 3, 2.5, 2.3, '#b08a5a'); a.set(ox, y + 3, '#7a5a38'); }
  /* ---- 窗戶 ---- */
  const wins = big ? [dcx - 46, dcx + 46].concat(wT >= 5 ? [dcx - 92] : []) : [dcx - 40, dcx + 40];
  const winY = eave + 16;
  for (const cx of wins) { if (smith && cx > dcx) continue; const x0 = cx - 8; if (x0 < wl + 10 || x0 + 16 > wr - 10) continue;
    for (const sx of [x0 - 7, x0 + 18]) { a.rect(sx, winY - 1, 6, 18, BEAMS[0]); a.rect(sx + 1, winY, 4, 16, R[2]);         // 百葉窗
      for (let y = winY + 2; y < winY + 15; y += 3) a.rect(sx + 1, y, 4, 1, R[1]); a.rect(sx + 1, winY, 1, 16, R[3]); }
    a.rect(x0 - 1, winY - 2, 18, 19, BEAMS[0]); a.rect(x0 + 1, winY, 14, 15, '#f0b850');
    a.rect(x0 + 1, winY, 14, 5, '#ffd88a'); a.rect(x0 + 1, winY, 6, 2, '#fff4c4');
    a.rect(x0 + 7, winY, 2, 15, BEAMS[1]); a.rect(x0 + 1, winY + 7, 14, 2, BEAMS[1]);
    a.rect(x0 - 3, winY + 16, 22, 3, BEAMS[2]); a.rect(x0 - 3, winY + 18, 22, 1, BEAMS[0]);                   // 窗台
    if (snow) { a.rect(x0 - 3, winY + 15, 22, 2, '#eef4ff'); a.rect(x0 - 2, winY + 15, 20, 1, '#ffffff'); }
    else { a.rect(x0 - 2, winY + 19, 20, 4, '#5a3a20'); a.rect(x0 - 2, winY + 19, 20, 1, '#7a5430');            // 花台
      for (let x = x0 - 1; x < x0 + 17; x++) { const g = rng(); a.set(x, winY + 15, g < .5 ? '#3f7a34' : '#5a9a44'); if (x % 3 === 0) { a.set(x, winY + 14, rng() < .5 ? '#f29bb8' : '#f4e27a'); a.set(x, winY + 13, '#ffffff'); } } } }
  /* ---- 門 ---- */
  const dw = 20, dh = Math.min(40, foot - eave - 14), dx = dcx - dw / 2, dy = foot - dh;
  a.rect(dx - 3, dy - 3, dw + 6, dh + 3, BEAMS[0]); a.rect(dx - 2, dy - 2, dw + 4, 2, BEAMS[2]);
  for (let y = dy; y < foot; y++) for (let x = dx; x < dx + dw; x++) { const cut = y - dy < 4 && (Math.abs(x - dcx + .5) > dw / 2 - (4 - (y - dy))); if (cut) continue;   // 上緣稍微圓角
    const px = (x - dx) % 5; a.set(x, y, px === 0 ? '#3a2414' : px === 1 ? '#8a5a34' : shade(['#4a2e18', '#5e3c22', '#704a2a'], 1.4 + (N(x, y) - .5))); }
  for (const by of [dy + 8, foot - 9]) a.rect(dx, by, dw, 2, '#2e2a38');                                  // 鐵條
  a.rect(dx + dw - 5, dy + dh / 2, 2, 3, '#f2c14e'); a.set(dx + dw - 5, dy + dh / 2, '#fff2a8');
  for (let y = foot; y < H; y++) for (let x = dx - 5; x < dx + dw + 5; x++) a.set(x, y, y === foot ? STONE_W[4] : y === H - 1 ? STONE_W[0] : STONE_W[3]);   // 門前的石階
  if (big) { const ly = dy - 9; a.rect(dcx - 2, ly - 4, 4, 2, BEAMS[0]); a.rect(dcx - 3, ly - 2, 6, 6, '#2e2a38'); a.rect(dcx - 2, ly - 1, 4, 4, '#ffe08a'); a.set(dcx - 1, ly - 1, '#fffbe0'); }   // 門燈
  if (!checkPid && smith) paintSmithSign(a, dcx, eave, dw);
}
function paintSmithSign(a, dcx, eave, dw) {
  const sx = dcx + dw / 2 + 12, sy = eave + 14;                                              // 鐵匠鋪：門邊掛鐵砧招牌
  a.rect(sx + 9, sy - 6, 2, 6, BEAMS[0]); a.rect(sx, sy, 28, 20, BEAMS[0]); a.rect(sx + 1, sy + 1, 26, 18, '#7a5434'); a.rect(sx + 1, sy + 1, 26, 1, '#9a7048');
  a.rect(sx + 6, sy + 6, 16, 4, '#4a4858'); a.rect(sx + 10, sy + 10, 8, 3, '#4a4858'); a.rect(sx + 7, sy + 13, 14, 3, '#4a4858'); a.rect(sx + 6, sy + 6, 16, 1, '#aaa8c0');
  a.rect(sx + 18, sy + 3, 3, 4, '#8a6038');
}
/* 3D 房子只用南面牆（屋頂、山牆、煙囪在 3D 另外建幾何）：直接算牆面像素一次 putImageData，不跑 sculpt 與屋頂，1~2ms 內完成 */
function hdHouseWall(wT, hT, roof, snow, smith) {
  PLASTER = roof >= 4 ? PLASTER_E : PLASTER0; BEAMS = roof >= 4 ? BEAMS_E : BEAMS0;
  const W = wT * TA, H = hT * TA, eave = Math.round(H * .5), wl = 7, ww = W - 14, wh = H - eave;
  const rng = mulberry32(wT * 31 + hT * 7 + roof * 3 + (snow ? 11 : 0));
  const c = document.createElement('canvas'); c.width = ww; c.height = wh;
  const g = c.getContext('2d'), img = g.createImageData(ww, wh), buf = new Uint32Array(img.data.buffer);
  const set = (x, y, col) => { const ix = Math.round(x) - wl, iy = Math.round(y) - eave; if (ix >= 0 && iy >= 0 && ix < ww && iy < wh) buf[iy * ww + ix] = wallU32(col); };
  const api = {
    set,
    rect(x, y, rw, rh, col) { const u = wallU32(col), x0 = Math.max(0, Math.round(x) - wl), y0 = Math.max(0, Math.round(y) - eave), x1 = Math.min(ww, x0 + rw), y1 = Math.min(wh, y0 + rh);
      for (let yy = y0; yy < y1; yy++) buf.fill(u, yy * ww + x0, yy * ww + x1); },
    ell(cx, cy, rx, ry, col) { const u = wallU32(col);
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++) { const iy = Math.round(y) - eave; if (iy < 0 || iy >= wh) continue; const dy = (y + .5 - cy) / ry, dy2 = dy * dy;
        for (let x = Math.floor(cx - rx); x <= cx + rx; x++) { const ix = Math.round(x) - wl; if (ix < 0 || ix >= ww) continue; const dx = (x + .5 - cx) / rx; if (dx * dx + dy2 <= 1) buf[iy * ww + ix] = u; } } },
  };
  paintHouseWall(api, wT, hT, roof, snow, smith, rng, false);
  g.putImageData(img, 0, 0);
  return c;
}
function hdHouse(wT, hT, roof, snow, smith) {
  PLASTER = roof >= 4 ? PLASTER_E : PLASTER0; BEAMS = roof >= 4 ? BEAMS_E : BEAMS0;
  const W = wT * TA, H = hT * TA, R = ROOFS[roof], rng = mulberry32(wT * 31 + hT * 7 + roof * 3 + (snow ? 11 : 0));
  const top = 8, eave = Math.round(H * .5), wl = 7, wr = W - 7, LOG = SRAMP.bark;
  const dcx = wT >= 5 ? Math.round(W * .6) : Math.round(W / 2), big = wT >= 4, gw = 30;              // 門的中心；大房子門上有山牆
  const chx = big ? Math.round(dcx < W / 2 ? W * .78 : W * .2) : Math.round(W * .74);                  // 煙囪避開山牆
  const ex = y => 4 - 3 * (y - top) / (eave + 4 - top);                                                 // 屋頂左右邊緣（往下稍微變寬 = 屋簷）
  const parts: any[] = [
    { sh: SH.poly([[wl, eave], [wr, eave], [wr, H], [wl, H]]), ramp: ['#000'], noline: true, rim: false },
    { sh: SH.poly([[4, top], [W - 4, top], [W - 1, eave + 5], [1, eave + 5]]), ramp: ['#000'], noline: true, rim: false },
    { sh: SH.poly(big ? [[dcx, top + 2], [dcx + gw + 4, eave + 6], [dcx - gw - 4, eave + 6]] : [[0, 0], [0, 0], [0, 0]]), ramp: ['#000'], noline: true, rim: false },
    { sh: SH.poly([[chx - 7, 0], [chx + 7, 0], [chx + 7, top + 16], [chx - 7, top + 16]]), ramp: ['#000'], noline: true, rim: false },
  ];
  return sculpt(W, H, parts, a => {
    const N = (x, y) => a.hash(x * 3 + roof, y * 5);
    const shade = (P, k) => P[Math.max(0, Math.min(P.length - 1, Math.round(k)))];
    paintHouseWall(a, wT, hT, roof, snow, smith, rng, true);
    /* ---- 屋頂 ---- */
    const RH = 7, SW = 10;
    for (let y = top; y <= eave + 5; y++) for (let x = 0; x < W; x++) { if (a.pid(x, y) !== 1) continue;
      const t = (y - top) / (eave - top), r = Math.floor((y - top) / RH), yy = (y - top) % RH, xx = (x + (r & 1) * (SW >> 1) + (N(r, 0) * 4 | 0)) % SW;
      let k = 3.1 - t * 1.4 + (N(Math.floor((x + (r & 1) * 5) / SW), r) - .5) * .7;
      if (yy === 0) k += .8; else if (yy >= RH - 2) k -= yy === RH - 1 ? 3 : 1; else if (xx === 0) k -= 1.6;
      const el = x - ex(y), er = (W - 1 - ex(y)) - x;
      if (el < 3 || er < 3) k = el < 1 || er < 1 ? 1 : 1.6 - (er < 3 ? .6 : 0);                             // 左右的封簷板
      if (y < top + 4) k = y === top ? 3.6 : y === top + 3 ? 0 : 1.8 + ((x >> 3) & 1) * .5;                   // 屋脊
      let c = shade(R, k);
      if (y >= eave + 2) c = y === eave + 2 ? BEAMS[3] : y >= eave + 5 ? BEAMS[0] : BEAMS[1];                 // 屋簷的木板
      a.set(x, y, c); }
    if (big) {                                                                                             // 山牆：三角形的牆面 + 兩條屋簷板 + 圓窗
      const gy0 = top + 6, gy1 = eave + 1;
      for (let y = gy0; y <= eave + 6; y++) for (let x = dcx - gw - 6; x <= dcx + gw + 6; x++) { if (a.pid(x, y) !== 2) continue;
        const half = (y - top - 2) / (eave + 6 - top - 2) * (gw + 4), d = half - Math.abs(x - dcx);
        let c;
        if (d < 6) c = d < 1 ? R[0] : d < 2.2 ? R[3] : d < 5 ? shade(R, x < dcx ? 2 : 1.5) : R[0];                // 斜斜的屋簷板（用屋頂的顏色）
        else if (y > gy1) c = BEAMS[y === gy1 + 1 ? 2 : y >= eave + 5 ? 0 : 1];
        else if (snow) { const yy = (y - gy0) % 6; c = yy === 0 ? LOG[3] : yy === 5 ? LOG[0] : LOG[2]; }
        else c = shade(PLASTER, 3 + (N(x, y) - .5) * .6 - (y > gy1 - 3 ? 1.5 : 0));
        a.set(x, y, c); }
      const oy = Math.round((top + eave) / 2) + 6;                                                          // 閣樓的小圓窗
      a.ell(dcx, oy, 6.5, 6.5, BEAMS[0]); a.ell(dcx, oy, 5, 5, '#f0b850'); a.ell(dcx - 1, oy - 1, 3, 3, '#ffd88a');
      a.rect(dcx - 5, oy, 10, 1, BEAMS[1]); a.rect(dcx, oy - 5, 1, 10, BEAMS[1]); }
    /* ---- 煙囪 ---- */
    for (let y = 0; y < top + 16; y++) for (let x = chx - 7; x <= chx + 7; x++) { if (a.pid(x, y) !== 3) continue;
      const yy = y % 4, bx = (x + ((y >> 2) & 1) * 3) % 6; let c = yy === 3 || bx === 0 ? '#3a1e1a' : shade(['#5a2a22', '#7a3a2e', '#94503c', '#ae6a50'], 2 - (x - chx) * .12 + (N(x >> 1, y >> 2) - .5));
      if (y < 3) c = y === 0 ? '#2a2834' : '#5a5868'; if (y === 3) c = '#1a1416';
      if (x === chx - 7) c = '#2a1a16'; if (y === top + 15) c = R[0];
      a.set(x, y, c); }
    a.rect(chx - 4, 1, 8, 2, '#1a1416');                                                                    // 煙囪口
    /* ---- 雪 ---- */
    if (snow) {
      for (let x = 0; x < W; x++) { let t0 = -1; for (let y = 0; y < eave + 5; y++) { const p = a.pid(x, y); if (p === 1 || p === 2 || p === 3) { t0 = y; break; } }
        if (t0 < 0) continue; const ch = a.pid(x, t0) === 3, d = ch ? 4 : 8 + Math.round(Math.sin(x * .27) * 2.5 + rng() * 2);
        for (let y = t0; y < t0 + d; y++) a.set(x, y, y - t0 < 2 ? '#ffffff' : y - t0 >= d - 2 ? '#b0c4dc' : '#e6eef8'); }
      for (let x = 2; x < W - 2; x++) { if (a.pid(x, eave + 1) !== 1 && a.pid(x, eave + 1) !== 2) continue;    // 屋簷上的一條積雪
        const d = 2 + (Math.sin(x * .5) > .6 ? 1 : 0); for (let k = 0; k < d; k++) a.set(x, eave + k, k === 0 ? '#ffffff' : '#dce8f6'); }
      for (let x = 6; x < W - 6; x += 5 + Math.floor(rng() * 5)) { if (Math.abs(x - dcx) < 14) continue; const L = 3 + Math.floor(rng() * 8);   // 冰柱
        for (let k = 0; k < L; k++) { a.set(x, eave + 6 + k, k < L - 2 ? '#dcecff' : '#a8c8f0'); if (k < L / 2) a.set(x + 1, eave + 6 + k, '#a8c8f0'); } } }
    if (smith) paintSmithSign(a, dcx, eave, 20);
  });
}
const HOUSE_ART = new Map(), HOUSE_WALL = new Map();
export const HOUSE_ROOFS = ROOFS;
export function houseArt(h) { const k = h.w + ',' + h.h + ',' + h.roof + ',' + h.snow + ',' + !!h.smith; if (!HOUSE_ART.has(k)) HOUSE_ART.set(k, hdHouse(h.w, h.h, h.roof, h.snow, h.smith)); return HOUSE_ART.get(k); }
/** 3D 房子專用：只畫南面牆（(w·48 − 14) × (h·48 / 2)），不畫看不到的屋頂與山牆 */
export function houseWallArt(h) { const k = h.w + ',' + h.h + ',' + h.roof + ',' + h.snow + ',' + !!h.smith; if (!HOUSE_WALL.has(k)) HOUSE_WALL.set(k, hdHouseWall(h.w, h.h, h.roof, h.snow, h.smith)); return HOUSE_WALL.get(k); }
/* 森林（平原 0、迷霧森林 1）（12/3 使用者：樹都一樣、排成一排一排很怪；參考圖是一整片同一種樹、前後錯開）
   · 一片林子只有一種樹（12/3 使用者：顏色不同可以，樹種不同放在一起很怪）：連在一起的樹（斜角相鄰也算）整片是「松樹林」或「闊葉林」，不混別種；同一片裡用深淺不同的顏色變化
   · e = 森林邊上：小一點；d = 森林深處（上下左右都是樹）：大一點、多用深綠 → 中間比較暗、有份量
   · 樹不站在格子正中央：前後左右偏一點（objOffX / objOffY，3D 擺立牌的時候用），就不會排成整齊的橫排
   · 大小用 sz 畫（形狀放大、像素一樣大），不是把圖拉伸 */
/* 花樹（粉紅樹冠）：12/3 使用者：要一群一起出現、放在有點特別的地方，不要零星撒在一般森林裡 → 先不放，等有那種地點再用
   畫法：hdTreeRound(seed, BLOSSOM, SRAMP.bark, sz) */
export const BLOSSOM = ['#6a2448', '#8e3462', '#b44c80', '#d878a4', '#f2a4c8', '#ffd8ea'];
type Pool = { e: HTMLCanvasElement[]; d: HTMLCanvasElement[] };
const BROAD: Pool = { e: [hdTreeRound(1, SRAMP.leaf, SRAMP.bark, .9), hdTreeRound(2, SRAMP.leaf, SRAMP.bark, .95), hdTreeRound(3, SRAMP.leaf, SRAMP.bark), hdTreeRound(12, SRAMP.leafD, SRAMP.bark, .95)],
  d: [hdTreeRound(1, SRAMP.leaf, SRAMP.bark, 1.1), hdTreeRound(3, SRAMP.leaf, SRAMP.bark, 1.1), hdTreeRound(12, SRAMP.leafD, SRAMP.bark, 1.05), hdTreeRound(19, SRAMP.leafD, SRAMP.bark, 1.15)] };
const PINES: Pool = { e: [hdPine2(4, .9), hdPine2(7, .95), hdPine2(9)], d: [hdPine2(5, 1.1), hdPine2(6, 1.15), hdPine2(8, 1.05)] };
/* pine = 一片林子是松樹林的機會。樹種跟著地區走（12/3 使用者：草原不需要針葉樹，不同樹種要放在它該去的地方）：平原全是闊葉林、迷霧森林全是松樹林 */
const FOREST: Record<number, { pine: number }> = { 0: { pine: 0 }, 1: { pine: 1 } };
/* 每格樹屬於哪一片林子：0 = 還沒算，1 = 闊葉林，2 = 松樹林。第一次問到某格時，把跟它連在一起的整片樹（8 方向、只算森林地區）一次填好 */
const forestKind = new Uint8Array(MW * MH);
function forestPine(tx: number, ty: number): boolean {
  const i0 = ty * MW + tx; if (forestKind[i0]) return forestKind[i0] === 2;
  const isF = (i: number) => map[i] === TREE && !!FOREST[reg[i]];
  const seen: number[] = [i0], cnt: Record<number, number> = {}; let anchor = i0; forestKind[i0] = 3;   // 3 = 這次正在填
  for (let q = 0; q < seen.length; q++) { const i = seen[q], x = i % MW, y = (i - x) / MW; cnt[reg[i]] = (cnt[reg[i]] || 0) + 1; if (i < anchor) anchor = i;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue;
      const j = ny * MW + nx; if (!forestKind[j] && isF(j)) { forestKind[j] = 3; seen.push(j); } } }
  let r = reg[i0], best = 0; for (const k in cnt) if (cnt[k] > best) { best = cnt[k]; r = +k; }   // 跨兩個地區的林子：照樹比較多的那邊決定
  const ax = anchor % MW, kind = hash2(ax * 7 + 101, (anchor - ax) / MW * 13 + 7) < FOREST[r].pine ? 2 : 1;   // 用整片最左上那棵決定 → 每次算都一樣
  for (const i of seen) forestKind[i] = kind;
  return kind === 2;
}
const SCN = {
  trees: [BROAD.e,
    PINES.e, [hdDead(7, SRAMP.dead), hdDead(8, SRAMP.dead)], [hdSpike(9), hdSpike(10)], [hdDead(11, SRAMP.obs), hdTreeRound(12, SRAMP.leafD, SRAMP.bark)],
    [hdPineSnow(13), hdPineSnow(14), hdPineSnow(15)], [hdDead(16, SRAMP.deadS), hdTreeRound(17, SRAMP.leafS, SRAMP.deadS), hdDead(18, SRAMP.deadS)],
    [], [hdTreeRound(41, SRAMP.leafE, SRAMP.birch), hdTreeRound(42, SRAMP.leafE, SRAMP.birch), hdTreeRound(43, SRAMP.leafE2, SRAMP.birch)]],   // 7 = 地城（沒有樹）、8 = 精靈王國的白樺
  rocks: SRAMP.rock.map((Rm, r) => { const moss = r === 1 ? ['#2e5a36', '#4a8a4e'] : r === 5 ? ['#dce8f4', '#ffffff'] : r === 6 ? ['#2e3a1e', '#4a6a2e'] : r === 8 ? ['#2e6a5a', '#4a9a7a'] : null; const Rk = r === 0 ? SLATE : Rm; return [chiselRock(20 + r, Rk, moss, r === 3), chiselRock(30 + r, Rk, moss, false)]; }),   // 有切面的石頭（art/stoneArt.ts）；平原用冷色的板岩灰
  pillars: RUIN.map(u => hdPillar(u)), crate: hdCrate(), graves: [hdGrave(1), hdGrave(2)], big: hdBigTree(),
  bigE: hdBigTree(['#3a5868', '#5a8094', '#86aabc', '#b4d0dc', '#dceef4', '#ffffff'], SRAMP.birch, ['#9ad8ff', '#e8f8ff', '#6ab0e8']),   // 精靈王國的白樹：白色樹皮、銀藍色的葉子
};
function shadowEllR(g, cx, cy, rx, ry, a = .28) { g.fillStyle = 'rgba(0,0,0,' + a + ')'; g.beginPath();
  for (let y = -ry; y <= ry; y++) { const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y / ry) ** 2))); if (w > 0) g.rect(Math.round(cx - w), Math.round(cy + y), w * 2, 1); } g.fill(); }
/** 3D 用（render/props3d.ts）：石柱 / 石頭 / 箱子 / 墓碑的原圖，key 跟 objectKey 一樣。3D 從原圖切出各面的貼圖，不另外畫 */
export function propArt(key: string): HTMLCanvasElement | null {
  const c = key[0], r = parseInt(key.slice(1));
  if (c === 'P') return SCN.pillars[r] ?? null;
  if (c === 'C') return SCN.crate;
  if (c === 'G') return SCN.graves[r] ?? null;
  if (c === 'R') { const [rr, v] = key.slice(1).split('_').map(Number); return SCN.rocks[rr]?.[v] ?? null; }
  return null;
}
const isTreeT = (x: number, y: number) => { const t = tileAt(x, y); return t === TREE || t === BIGT; };
/** 這一格的樹用哪一張圖（bakeObjectHD 和 objectKey 一定要挑一樣的）。jx = 圖往左右偏多少（只有舊的地區用，森林改用 objOffX / objOffY） */
function treePick(tx: number, ty: number, r: number, h: number): { c: HTMLCanvasElement; k: string; jx: number } {
  const F = FOREST[r];
  if (!F) { const set = SCN.trees[r], v = Math.floor(h * set.length); return { c: set[v], k: '' + v, jx: Math.round((h - .5) * 8) }; }
  const deep = isTreeT(tx, ty - 1) && isTreeT(tx, ty + 1) && isTreeT(tx - 1, ty) && isTreeT(tx + 1, ty);
  const pine = forestPine(tx, ty);
  const P = pine ? PINES : BROAD, set = deep ? P.d : P.e, v = Math.floor(h * set.length);
  return { c: set[v], k: (pine ? 'p' : 'r') + (deep ? 'd' : 'e') + v, jx: 0 };
}
/** 森林裡的樹離格子中央偏多少（世界像素）。只是畫面，碰撞還是整格；往南最多 4、往北最多 6（往南太多，2D 畫法會被下一塊地面切到） */
export function objOffX(tx: number, ty: number): number { const i = ty * MW + tx; return map[i] === TREE && FOREST[reg[i]] ? (hash2(ty + 17, tx + 5) - .5) * 10 : 0; }
export function objOffY(tx: number, ty: number): number { const i = ty * MW + tx; return map[i] === TREE && FOREST[reg[i]] ? (hash2(tx + 29, ty + 3) - .6) * 10 : 0; }
/** noShadow = 3D 模式用：不畫腳下的黑橢圓（影子由 3D 投出來，往東北落；畫在圖裡會跟著立牌一起站起來） */
export function bakeObjectHD(g, tx, ty, x, y, noShadow = false) {
  const i = ty * MW + tx, t = map[i], r = reg[i], h = hash2(tx, ty), jx = Math.round((h - .5) * 8);
  const shadowEll = noShadow ? (..._a: any[]) => {} : shadowEllR;
  const blit = (c, ox = 0, oy = 0) => g.drawImage(c, Math.round(x + TA / 2 - c.width / 2 + ox), Math.round(y + TA - c.height + oy));
  if (t === TREE) { const p = treePick(tx, ty, r, h), d3 = noShadow;   // noShadow = 3D：森林的偏移在擺立牌時才加（render/3d/draw.ts），圖裡不能再偏一次（同一種樹共用一張貼圖）
    const ox = p.jx + (d3 ? 0 : Math.round(objOffX(tx, ty) * AR)), oy = d3 ? 0 : Math.round(objOffY(tx, ty) * AR); shadowEll(g, x + TA / 2 + ox, y + TA - 4 + oy, 20, 5); blit(p.c, ox, 2 + oy); }
  else if (t === ROCK) { const c = SCN.rocks[r][(tx + ty) & 1]; shadowEll(g, x + TA / 2, y + TA - 6, 18, 4); blit(c, 0, -4); }
  else if (t === PILLAR) { shadowEll(g, x + TA / 2, y + TA - 4, 22, 5, .35); blit(SCN.pillars[r], 0, -1); }
  else if (t === CRATE) { shadowEll(g, x + TA / 2, y + TA - 4, 22, 5, .35); blit(SCN.crate, 0, -2); }
  else if (t === GRAVE) blit(SCN.graves[(tx + ty) & 1], 0, -2);
  else if (t === HOUSE) { const h = HOUSES.find(h => h.tx === tx && h.ty + h.h - 1 === ty);                // 只在房子的左下角那格畫整棟
    if (h) { shadowEll(g, x + h.w * TA / 2, y + TA - 2, h.w * TA / 2 + 4, 8, .3); g.drawImage(houseArt(h), x, y + TA - h.h * TA); } }
  else if (t === BIGT && tileAt(tx - 1, ty) !== BIGT && tileAt(tx, ty + 1) !== BIGT) {
    const B = r === 8 ? SCN.bigE : SCN.big; shadowEll(g, x + TA, y + TA - 2, 70, 10, .3); g.drawImage(B, Math.round(x + TA - B.width / 2), Math.round(y + TA + 4 - B.height)); }
}

/** three.js 模式（render/three3d.ts）用：這一格的物件畫出來是哪一張圖。key 一樣 = 圖一樣，可以共用貼圖；沒有物件（或不是房子 / 大樹的錨點格）回傳 null */
export function objectKey(tx: number, ty: number): string | null {
  const i = ty * MW + tx, t = map[i], r = reg[i], h = hash2(tx, ty), jx = Math.round((h - .5) * 8);
  if (t === TREE) { const p = treePick(tx, ty, r, h); return 'T' + r + '_' + p.k + (p.jx ? '_' + p.jx : ''); }
  if (t === ROCK) return 'R' + r + '_' + ((tx + ty) & 1);
  if (t === PILLAR) return 'P' + r;
  if (t === CRATE) return 'C';
  if (t === GRAVE) return 'G' + ((tx + ty) & 1);
  if (t === HOUSE) { const k = HOUSES.findIndex(h => h.tx === tx && h.ty + h.h - 1 === ty); return k >= 0 ? 'H' + k : null; }
  if (t === BIGT && tileAt(tx - 1, ty) !== BIGT && tileAt(tx, ty + 1) !== BIGT) return 'B' + (r === 8 ? 'e' : '');
  return null;
}

/** 3D 岩壁（朝南那面最常看到）的圖：跟 2D 的「崖壁正面」同一套畫法（直條岩紋 + 橫向岩層 + 上緣草皮 / 岩唇），
    只是畫成一張可以左右接起來的長條，3D 把它貼在懸崖的側面（render/cliff3d.ts）。
    寬 192 美術像素（4 格，雜訊表 192 一循環，左右接得起來）、高 144（3 格，最高的懸崖約 2.5 格）；上緣 = 懸崖頂 */
const FACE_ART = new Map<number, HTMLCanvasElement>();
export const FACE_W = 192, FACE_H = 144;
export function cliffFaceArt(r: number): HTMLCanvasElement {
  let c = FACE_ART.get(r); if (c) return c;
  c = document.createElement('canvas'); c.width = FACE_W; c.height = FACE_H;
  const g = c.getContext('2d'), img = g.createImageData(FACE_W, FACE_H), buf = new Uint32Array(img.data.buffer);
  const S = SCU[r], sFace = S.face, sLip = S.lip, lipH = new Int32Array(FACE_W), x2 = new Int32Array(FACE_W);
  for (let ax = 0; ax < FACE_W; ax++) {
    lipH[ax] = 3 + ((N2O[((((ax * 2.5) | 0) % 160))] * 6) | 0);
    x2[ax] = (N2O[3 * 160 + ((((ax * .25) | 0) % 160))] * 7) | 0;
  }
  for (let ay = 0; ay < FACE_H; ay++) {
    const y1 = (((ay * .22) | 0) % 192) * 192, hy7 = Math.imul((ay / 7) | 0, 668265263);
    for (let ax = 0; ax < FACE_W; ax++) {
      const v = N1O[y1 + ax];
      let k = 2 + (v > .58 ? 1 : 0) + (v > .7 ? 1 : 0) - (v < .4 ? 1 : 0);
      if ((ay + x2[ax]) % 15 === 0) k = 1;
      let h = (Math.imul(ax >> 1, 374761393) + hy7) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      if (((h ^ (h >>> 16)) >>> 0) < H_012) k = 0;
      let col = sFace[k < 0 ? 0 : k > 4 ? 4 : k];
      const lh = lipH[ax];
      if (ay < lh) col = ay === lh - 1 ? sLip[0] : (ay === 0 ? sLip[3] : sLip[(ax + ay) % 3 === 0 ? 1 : 2]);
      buf[ay * FACE_W + ax] = col;
    }
  }
  g.putImageData(img, 0, 0); FACE_ART.set(r, c); return c;
}
