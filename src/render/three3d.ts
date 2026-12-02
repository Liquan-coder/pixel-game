// three3d.ts 拆成 3d/ 底下好幾個檔案；這裡只把它們全部轉出去，舊的 import 不用改
// 要改什麼看哪個檔：consts 單位、鏡頭角度、立牌模式｜scene 初始化、燈光、貼圖預熱｜materials 深度偏移、特效開關、像素取樣｜terrain 地形、懸崖｜houses 房子｜landmarks 地標｜bills 樹和物件立牌｜entCapture 攔截畫圖指令（角色貼圖只上傳一次）｜project 世界 ↔ 螢幕座標、貼地特效｜draw 每幀主迴圈、鏡頭跟隨、影子
/* three.js 模式（網址加 ?three，或 ?lab 的「3D」按鈕）：遊戲邏輯完全不動，只換掉畫面。
   - 地形：每 16×16 格一塊網格，懸崖 / 牆往上長、水往下凹，頂面貼原本的地形圖（world/chunks.ts 的 groundChunk）
   - 房子：實心 3D 牆面＋斜屋頂＋煙囪＋發光窗戶（延用 tileArt.ts 的 houseArt 貼圖，不是扁紙片）
   - 樹、石頭、大樹：原本的圖做成面向鏡頭的紙片（InstancedMesh 合批）；草地加上會隨風和踩踏晃動的 3D 小草
   - 遠景地標：在關鍵地點放高聳 3D 結構（巨劍碑、古橋拱門、風車塔、斷塔、方尖碑、巨獸肋骨），打破審美疲勞
   - 角色、怪、營火、火把、殘影：攔截原本的 drawImage / fillRect，每張原圖只上傳一次，每幀只送頂點
   - 鏡頭：傳說對決式，在主角正南方往北看、往下 54°、輕微透視（近大遠小）；主角附近固定 1:1 像素縮放＋小數像素平滑移動
     鏡頭朝北 → 畫面的上下左右就是世界的北南西東；越南邊（y 越大）離鏡頭越近
   - 光影：依 9 個地區做強烈冷暖分區與霧氣，營火與火把在暗區會跳動發光
   單位：1 格 = 1 單位（= 16 世界像素）。世界 (x, y) → 3D (x/16, 高度, y/16)，y 往南 = +Z */
export * from './3d/consts';
export * from './3d/scene';
export * from './3d/materials';
export * from './3d/terrain';
export * from './3d/houses';
export * from './3d/landmarks';
export * from './3d/bills';
export * from './3d/entCapture';
export * from './3d/project';
export * from './3d/draw';
export { three } from './isoState';
export { hOf as tileHeight3D } from './3d/terrain';
export { cliffOpt, roughCheck } from './cliff3d';
