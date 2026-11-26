/* 外掛的「裝飾」掛勾：一般遊戲裡三個都是 null，什麼都不做。
   開發用的 ?big 原型（src/dev/bigDeco.ts）會登記進來：
   · bake(g, tx0, ty0)：烤地面區塊時，地面畫好、樹和石頭還沒畫之前呼叫（g = 這一塊的畫布，1 世界像素 = 3 美術像素）→ 小景點、地上的花、骨頭、灰燼
   · draw(ctx, vis, L, addLight)：每一格、在世界座標裡、角色之前呼叫 → 會動的草、鳥、蝴蝶、跳出水面的魚、煙
   · screen(ctx, cx, cy)：每一格、在畫面座標裡、光影蓋上去之後呼叫 → 雲的影子、巨鳥的影子、遠方地標在畫面邊緣的光 */
type Light = (L: unknown[], x: number, y: number, r: number, kind: number) => void;
export const DECO: {
  bake: null | ((g: CanvasRenderingContext2D, tx0: number, ty0: number) => void);
  draw: null | ((ctx: CanvasRenderingContext2D, vis: (x: number, y: number, m?: number) => boolean, L: unknown[], addLight: Light) => void);
  screen: null | ((ctx: CanvasRenderingContext2D, cx: number, cy: number) => void);
} = { bake: null, draw: null, screen: null };
