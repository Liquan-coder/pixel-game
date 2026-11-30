/* 3D 鏡頭的樣式（?lab 可以切換；預設是傳說對決式，網址加 ?cam=iso 一開始就是舊的斜看）
   moba = false：舊的斜 45° 正交鏡頭（沒有近大遠小，地圖斜著擺，像暗黑 2）
   moba = true ：傳說對決那種，鏡頭在主角正南方往北看、有透視（近大遠小、看得到牆的正面），推「上」就是往畫面上方走
   獨立成一個小檔案：input.ts 也要讀它，不能去 import 整個 three3d */
export const camOpt = { moba: new URLSearchParams(location.search).get('cam') !== 'iso' };
