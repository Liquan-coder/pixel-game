/* 畫地上的東西（預警圈）用：ground.at(x, y, () => { 畫 })
   平常（2D）直接畫；3D 模式時 three3d 會把它換成「在 (x, y) 這一點量出斜轉 + 壓扁再畫」，透視鏡頭下離主角遠也貼得準。
   獨立成小檔案：enemy.ts、regionBoss.ts 都會用到，不能去 import 整個 three3d

   特效另外兩種畫法（3D 才不一樣，2D 都是直接畫）：
   · ground.up(腳底 x, 腳底 y, 畫)：跟著武器、在身體高度的特效（刀光、槍芒、刀尖星）。3D 照立牌的方式 1:1 畫在腳底投影的位置，
     跟立牌上的刀身對齊（以前貼在地上，被鏡頭再壓扁 0.81 倍，往北揮會切過帽子）
   · ground.flat(x, y, 畫, h)：貼地的圈（蓄力圈、魔法陣、地震波）。3D 畫成真的躺在地上的方塊，跟角色一起比深度（北邊那半圈被角色擋住）；
     圈先拉高 fxOpt.syK 倍抵掉鏡頭的壓扁，畫面上跟 2D 一樣扁。h = 離地多高（世界像素）。回傳 true = 有東西畫到 2D 疊圖 */
export const ground = {
  at: (_x: number, _y: number, fn: () => void) => fn(),
  up: (_x: number, _y: number, fn: () => void) => fn(),
  flat: (_x: number, _y: number, fn: () => void, _h = 0): boolean => { fn(); return true; },
  /** 角色的影子照太陽方向躺在地上（給大隻的 Boss，站在地上才有重量）。參數跟 drawImage 一樣：圖、左、上、寬、高。2D 不畫 */
  shade: (_img: HTMLCanvasElement, _x: number, _y: number, _w: number, _h: number) => {},
};
/** syK = 地上的圈上下要乘幾倍（3D 貼地時 = 1 / 鏡頭壓扁的比例，畫面上的扁度才跟 2D 一樣；平常 = 1）；rec = 用 mkPath() 的地方改記錄方塊（3D 貼地時換成地上的四邊形） */
export const fxOpt = { syK: 1, rec: false };
/** 只記錄 rect 的「路徑」：3D 貼地時代替 Path2D（Path2D 畫進去就讀不出來了） */
export class RectPath { r: number[] = []; rect(x: number, y: number, w: number, h: number) { this.r.push(x, y, w, h); } }
export const mkPath = (): any => fxOpt.rec ? new RectPath() : new Path2D();
