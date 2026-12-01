// 會被「多個模組」改寫的遊戲狀態都放在這裡。
// ES module 規定：import 進來的變數不能重新賦值（B = null 會報錯），
// 但物件的屬性可以改（G.B = null 沒問題），所以共用的可變狀態都收進 G。
import type { Player, Enemy } from '../types';

export const G = {
  uid: 1,
  fogLocked: false,
  slowT: 0,                     // 慢動作還剩幾秒（完美閃避，game/builds.ts）：這段時間遊戲用 30% 速度跑
  lab: false,                   // 開發用的刻印測試場（src/dev/lab.ts，網址加 ?lab）：true = 不存檔
  dmgMul: 1,                    // 區域 Boss 的變體：同一套招式，傷害照等級縮放（world/regionBoss.ts 跑 AI 時設定）
  hitCtx: null as null | { lv: number; fx?: import('../game/status').FX; src?: any },   // src = 打人的那隻（反傷要還給牠）   // 現在打人的是誰（等級、異常狀態）：怪 / Boss 更新時設定，game/combat.ts 的 hurtPlayer 用
  bossDead: false,
  RB_L: [],
  frameNo: 0,
  players: [] as Player[],      // 所有玩家（單機時只有 1 個）
  me: null as Player | null,    // 這台裝置操作的玩家：鏡頭、HUD、背包、存檔都看他
  enemies: [] as Enemy[],
  projs: [],
  drops: [],
  fx: [],
  parts: [],
  nums: [],
  motes: [],
  ghosts: [],
  B: null as Enemy | null,      // 狼王
  lost: null,
  lastCamp: 'start',
  paused: true,
  started: false,
  time: 0,
  uiTime: 0,                    // 選單開著也一直走的時鐘（G.time 會停住）：地圖上閃爍的標記用
  shakeT: 0,
  shakeMag: 0,
  kickX: 0,                     // 攻擊／受擊瞬間的方向性鏡頭微推（畫面會往揮刀方向頂一下再彈回）
  kickY: 0,
  hitStop: 0,
  region: '',
  spritesWarm: false,           // art/sprite.ts 的 warmSprites：圖都先畫好了沒（3D 的貼圖預熱等它）
  sub: '',
  potMax: 3,
  muted: false,
  vol: .7,                      // 音量 0~1（ui/pause.ts 的設定）
  coins: [],
  miniT: 0,
  campTab: 'lv',
  curCamp: null,
  selItem: null, pick: null,
  questOpen: true,              // 左上角的主線目標要不要顯示提示文字（點一下切換）
};
