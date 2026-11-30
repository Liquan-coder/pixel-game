/* 畫地上的東西（預警圈）用：ground.at(x, y, () => { 畫 })
   平常（2D）直接畫；3D 模式時 three3d 會把它換成「在 (x, y) 這一點量出斜轉 + 壓扁再畫」，透視鏡頭下離主角遠也貼得準。
   獨立成小檔案：enemy.ts、regionBoss.ts 都會用到，不能去 import 整個 three3d */
export const ground = { at: (_x: number, _y: number, fn: () => void) => fn() };
