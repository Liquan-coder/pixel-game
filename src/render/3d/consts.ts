// 從 three3d.ts 拆出來的（只搬位置，邏輯沒改）
import { TS } from '../../world/map';

export const U = 1 / TS;                                                      // 世界像素 → 3D 單位
export const PITCH = 54 * Math.PI / 180, FOV = 30;                             // 鏡頭往下看 54°、上下視角 30°（透視比傳說對決弱一點，像素比較不會變形）
/* 立牌（角色、怪、營火、樹、石柱…）怎麼擺（docs/11-30討論.md 第三、四章）
   · 腳底釘在地面上真正的那一點：鏡頭怎麼動，腳都黏在同一塊地上，不會「飄」
   · 「不要插進地面」只在深度上讓一點（depthBias），畫面上的位置完全不動。
     以前是把整張圖往鏡頭推，沒有透視時看不出來；透視鏡頭下推過的圖比地面移動得快，看起來在地上滑
   · stand.mode（立牌往北仰多少，0° = 直立、54° = 正對鏡頭）：
     'half' = 半立，往後仰 27°（預設，12/1 使用者看過範例圖定案）：像站在地上、影子落在東北，只要拉高 1/cos27° ≈ 1.12 倍，
              畫面上下緣幾乎不變形；
     'up'   = 直立：拉高 1/cos54° ≈ 1.7 倍，畫面下緣被壓扁約 40%、上緣被拉長約 32%；
     'cam'  = 正對鏡頭：像素完全不變形，但像貼紙、影子幾乎看不到。
     ?lab 可以輪流切換；網址 ?bill=up / ?bill=cam 一開始就是那一種。
     石柱、石頭、箱子、墓碑不是立牌，是真的 3D（props3d.ts） */
type StandMode = 'half' | 'up' | 'cam';
export const stand = { mode: (({ up: 'up', cam: 'cam' } as Record<string, StandMode>)[new URLSearchParams(location.search).get('bill') ?? ''] ?? 'half') as StandMode };
export const STAND_LEAN: Record<StandMode, number> = { half: 27 * Math.PI / 180, up: 0, cam: PITCH };
