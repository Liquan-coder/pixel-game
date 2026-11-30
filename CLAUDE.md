# 像素荒野（pixel-wilds）

俯視角的像素動作 RPG（無縫開放世界 + 地城 + Boss，魂系風格）。Vite + TypeScript，畫在 canvas 上，**沒有框架、沒有圖檔**：角色、怪物、地形全部用程式畫。
以後要用 Capacitor 上架 App Store；現在先部署在 GitHub Pages。

## 指令
| 指令 | 用途 |
|---|---|
| `npm run dev` | 開發伺服器 http://localhost:5173/（`--host`，手機可以用區網 IP 連） |
| `npm run typecheck` | 只檢查型別 |
| `npm run build` | 型別檢查 + 打包（CI 跑的就是這個） |
| `npm run playtest` | headless Chrome 自動試玩，幾乎所有程式路徑都會跑過（約 2 分鐘，只印失敗和總結；`VERBOSE=1` 印全部）。只跑一部分：`ONLY='地城\|機關' npm run playtest` |
| `npm run balance` | 每個地區的生存 / 擊殺數字，超出目標範圍會標 ✗ |
| `npm run shots -- <資料夾>` | 用幾種手機尺寸截 UI 畫面 |
| `node scripts/look.mjs a.png "<JS>"` | 開遊戲 → 執行一段 JS → 截圖（JS 裡可以用 `await imp('core/state')`） |
| `node scripts/tour.mjs <資料夾> <場景.json>` | 同上，一次截很多張 |
| `node scripts/dungeonmap.mjs out.png` | 把地城格局畫成一張圖 |
| `node scripts/worldhash.mjs` | 野外的指紋。改地城前後各跑一次，確認野外沒有被動到 |
| `scripts/session.sh <名字> [基底分支]` | **開工第一步**：開 `.worktrees/<名字>`（自己的分支、自己的 port）。`list` 列出、`end <名字>` 收掉 |
| `scripts/land.sh ['<測試>']` | 在自己的資料夾裡跑：rebase 到最新的 main → 型別檢查 + build（+ `ONLY=` 的 playtest）→ 併進 main（不會 push） |
| `scripts/cdp.mjs` | 所有腳本共用的 headless Chrome（自動挑 port、逾時自動關）。新腳本要開 Chrome 就用它 |

## 程式怎麼跑
`src/main.ts`：`boot()` → `genWorld()` 生成世界 → 寶箱、石碑、地城入口、機關、神像 → 標題畫面。
每一格 `frame()`：`readInput()` → `update(dt)`（game/worldUpdate.ts）→ `render()` → `updateHUD()`。

- **共用的可變狀態都放在 `G`（src/core/state.ts）**。ES module 匯入的變數不能重新賦值，所以要寫 `G.B = null`，不能寫 `B = null`。
- 資料的型別在 `src/types.ts`；`tsconfig` 是 `strict: false`（舊程式碼還在慢慢補型別）。
- 很多模組是「被 import 就會自己登記」（例如 `import './world/puz2'`），所以 main.ts 的 import 順序有意義。
- 除錯用：瀏覽器 console 的 `window.__pw` 可以拿到玩家、敵人、地圖、`makeItem` 等。

## 資料夾地圖
| 資料夾 | 放什麼 | 重要檔案 |
|---|---|---|
| `core/` | 底層 | `state.ts`（G）、`canvas.ts`（畫布、`HK` 美術像素）、`audio.ts`、`util.ts`（`mulberry32` 種子亂數） |
| `data/` | 數值表（平衡都改這裡） | `items.ts`（武器、`BEH` 怪物行為、`KIND` 怪物種類）、`gear.ts`（防具 / 飾品 / 刻印 / 負重）、`attrs.ts`、`forge.ts`、`uniques.ts`（獨特武器、Boss 招牌裝備 `UG`）、`story.ts`、`levels.ts` |
| `game/` | 遊戲規則 | `player.ts`（`calcStats` / `recalc`）、`playerUpdate.ts`（移動、翻滾）、`combat.ts`、`builds.ts`（翻滾 / 看破常數）、`enemies.ts`、`boss.ts`、`status.ts`、`weaponFx.ts`、`quest.ts`、`save.ts` |
| `world/` | 地圖和地點 | `map.ts`（`REGIONS`）、`gen.ts` + `terrain.ts`（野外）、`chunks.ts`、`dungeons.ts` + `dungeonLayout.ts`、`puzzles.ts` + `puz2~5.ts`、`regionBoss.ts` + `bossAI*.ts` + `bossMech.ts`、`towns.ts`、`chests.ts`、`statues.ts`、`elfland.ts`（地區 8） |
| `art/` | 用程式畫的圖 | `hero.ts` + `heroRoll.ts`、`monsters.ts`（`SPR`、`sculpt()`）、`dungeonMonsters.ts`、`skeleton.ts`、`bossArt.ts`（**自動產生，不要手改、不要讀**） |
| `render/` | 每一格怎麼畫 | `render.ts`、`player.ts`、`enemy.ts`、`fx.ts`、`bossFx.ts`、`map.ts` |
| `ui/` | DOM 介面 | `hud.ts`、`menus.ts`、`shop.ts`、`pause.ts`、`title.ts`、`input.ts` |
| `dev/` | 試驗場 `?lab` | `lab.ts` |
| `vendor/pixelfx/` | 外部的 MIT 特效函式庫 | 不要改，接到遊戲裡的部分在 `render/pfx.ts` |

## 常見的改動要動哪裡
- **新增地城**：`world/dungeons.ts` 的 `DUNGEONS` 加一筆、`PUZ` 加一筆，格局會自動排好。Boss 寫在 `world/dungeonBoss.ts` 的 `DBOSS`（招式從 `bossAI3.ts` 的招式庫挑）。
- **新增機關**：寫在 `puzN.ts`，登記進 `MECHS`（`world/puzzles.ts`）；main.ts 要在 `setupPuzzles()` 之前 import 那個檔案。
- **新增小怪**：`data/items.ts` 的 `KIND`（行為從 `BEH` 挑一種）＋ `art/` 裡的 `SPR` 圖。
- **Boss**：動作照 `docs/Boss製作指南.md`；圖從參考圖描下來，用 `docs/tools/boss-trace/emit.py` 輸出成 `src/art/bossArt.ts`。
- **改數值**：改完跑 `npm run balance`。

## 美術規則
- 女主角是 chibi 紫色魔女（紫色尖帽配金星、長紫髮、深藍紫袍、1px 近黑外框）。新的圖都要跟這個風格一致：3~4 階陰影、寶石點綴。
- 美術密度：1 個世界像素 = 3 個美術像素（`HK = 1/3`）。
- 新的圖是照使用者給的 AI 參考圖描成程式格式（調色盤字母格子 / `sculpt`），不用 PNG。圖都朝右畫，武器另外畫、繞著手旋轉。

## 玩家看得到的文字和 UI
- **不顯示等級，也不給危險提示**（艾爾登法環式的探索）：不能出現「Lv」「建議等級」「危險」「你打不過」，只寫氛圍文字。
- **不要讓玩家自己心算**：選單裡最關鍵的 1~3 個數字（剩多少魂晶、等級 a → b、升級需要多少）要做成最大的格子；物品效果直接寫在卡片上。用「升級需要」這個說法。
- 程式註解和 UI 文字用繁體中文、白話。

## Git 和部署
push 到 `main` → GitHub Actions 自動 build → 部署到 GitHub Pages。
**好幾個視窗同時開發，每個視窗在自己的資料夾裡改，不要直接改主資料夾**（共用一個資料夾，commit 會互相帶走、蓋掉別人的改動）。主資料夾（`localhost:5173`）只用來 land、push、試玩整合後的結果。

1. 開工：`scripts/session.sh <名字>`，之後所有讀寫、指令都在 `.worktrees/<名字>` 裡；開發伺服器照它印的指令背景跑。
2. 改完 → 測試（見下表）→ 在自己的資料夾裡 `git commit -a`。
3. 請使用者在 `localhost:<自己的 port>` 試玩，說 OK 才往下。**叫使用者試玩前**先確認伺服器送的是新程式：`curl -s localhost:<port>/src/<改過的檔案>.ts | grep <新加的字>`；是舊的（或改了 `vite.config.js`）就加 `--force` 重開伺服器。`look.mjs` 自己開新伺服器，它看到新東西不代表使用者那台也是新的。
4. `scripts/land.sh '<相關的測試>'` 併進 main（衝突會停下來，自己解）。
5. 使用者說可以 push → 在**乾淨的 worktree** 檢查 HEAD（主資料夾可能有還沒 land 的東西）：`git worktree add --detach <暫存>/clean HEAD` → 連結 `node_modules` → `npx tsc --noEmit && npx vite build && npm run playtest` → 在主資料夾 `git push`。
6. 做完就 `scripts/session.sh end <名字>`。

**測試節奏**（不用每改一次就測）：
| 什麼時候 | 跑什麼 |
|---|---|
| 調整的過程中（數值、美術改來改去） | 只跑 `npm run typecheck` |
| 一件事做完、commit 前 | `ONLY='<相關的測試>'` 跑**一次**；只改美術、文字、UI 排版就不跑，build + 一張截圖 |
| push 前 | 乾淨的 worktree 裡 build + **完整 playtest 一次** |

**改了功能，playtest 要一起改，放在同一個 commit**：
- 改了行為或數值 → `grep` `scripts/playtest.mjs` 找出測到它的測試，把預期改成新的規則。
- 新功能 → 加一個測試，名字要好用 `ONLY=` 挑出來（例如「長弓」）；刪掉的功能 → 刪掉它的測試。
- 測試失敗先確認是「規則本來就改了」還是「真的壞了」。只有前者才改測試，不能為了通過就放寬條件。

## 文件放哪
- `docs/` 在 .gitignore 裡，**永遠不要 commit**（不要 `git add -f`）。只放工作用的：`Boss製作指南.md`、`tools/`、2.5D 討論（11-28~30）。
- 設計和未來規劃在專案外面的 `~/Documents/pixel game/`：`未來展望.md`（唯一的 roadmap，新想法加進去，不要另開日期檔）、`遊戲設計總覽.md`、`劇情/`（劇情還沒定案，**不要放進專案**）。要用才去讀。

## 省 token
讀進對話的東西之後每一輪都要重送，所以**從源頭讓輸出變小**：
- 只要確認「有沒有出現、位置對不對」就截低解析度：`node scripts/look.mjs a.png "<JS>" 1280 720 0.5`。要看像素細節（美術、小字）才用預設的 `1280 720 1`。
- 讀檔先 `grep -n` 找行號，再用 `offset` / `limit` 只讀那一段。已經讀過、剛改過的檔案不要重讀，要確認就 `git diff`。
- **交給 subagent、只回報結論**：完整 playtest、一次要讀好幾個超過 500 行的檔案、只是要找東西在哪裡。美術截圖不要交出去（要自己看）。
