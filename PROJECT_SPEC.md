# 《三線骰局 Dice Trio》完整規格與跨電腦交接文件 (V1 ➔ V2)

> 本文件供你在任何第 2 部電腦（或交給 AI 助手如 Antigravity）接手開發時閱讀，包含完整遊戲規則、架構設計與自動部署流程。

---

## 1. 線上網址與雲端倉庫
- **正式公開遊戲網址（GitHub Pages）**：https://nbaone23.github.io/Dice3/
- **GitHub 原始碼倉庫**：https://github.com/nbaone23/Dice3
- **自動發佈機制**：只要將修改 `git push` 上 `main` 分支，`.github/workflows/deploy.yml` 就會自動在雲端執行 `npm install && npm run build` 並更新 `https://nbaone23.github.io/Dice3/`（約 30 秒生效）。

---

## 2. 專案目錄與解耦架構
```text
dice-trio/
├── .github/workflows/deploy.yml  # GitHub Pages 自動編譯與部署流水線
├── public/manifest.webmanifest   # iPad / 手機 PWA 全螢幕桌面圖示設定
├── src/
│   ├── engine/                   # 純 TypeScript 核心規則引擎（零 UI 依賴）
│   │   ├── types.ts              # 牌型、地形、回合狀態機與重擲紀錄型別
│   │   ├── evaluator.ts          # 8 級牌型與精簡無副牌制比點（支援 2-5 粒即時預覽）
│   │   ├── terrains.ts           # 首發 8 款特殊地形與加時賽 6 選 5 最強組合窮舉器
│   │   ├── gameMachine.ts        # 2-2-5 狀態機、R3 重擲、超時左至右補骰、加時破和
│   │   ├── ai.ts                 # 輕鬆 AI 與策略 AI（含 R3 180 種排列窮舉與加時賽最優解）
│   │   └── __tests__/            # Vitest 自動化單元測試套件（15 項測試）
│   ├── network/                  # V2 WebRTC (PeerJS) 異地連線對戰層
│   │   ├── onlineProtocol.ts     # 房主權威狀態同步與防偷看封包過濾器 (sanitizeStateForGuest)
│   │   └── peerSession.ts        # 4 位數房號註冊、邀請連結連線與斷線處理
│   ├── audio/
│   │   └── soundEngine.ts        # 純 Web Audio API 合成音效（零外部音檔依賴）
│   └── components/               # React + Tailwind CSS v3 全兼容視覺互動層
│       ├── StartLobby.tsx        # 一頁式開場大廳 + 30 秒 3 格圖解教學 + 4 模式啟動卡
│       ├── OnlineRoomModal.tsx   # 4 位房號開房、?room=XXXX 一鍵邀請連結與入房視窗
│       ├── ActionGuideBanner.tsx # 戰場正上方「現在要做」動態指揮橫幅與進度圓點
│       ├── RerollModal.tsx       # 畫面正中放大版擲骰滾動動畫與 [原本 ➔ 新點數] 對照視窗
│       ├── DieView.tsx           # 正中超大數字 + 底部迷你骰點高辨識骰面（含重擲與百搭角標）
│       ├── LaneCard.tsx          # 單線戰場卡片與動態地形即時牌型預覽
│       ├── HandTray.tsx          # 緊貼戰場下方的大尺寸排序手牌操作艙
│       ├── RankReferenceDrawer.tsx # 右側精簡版牌型參考表與 8 款特殊地形圖鑑
│       ├── PassCurtain.tsx       # 同機雙人防偷看交機遮罩
│       └── TopBar.tsx            # 頂部狀態列、倒數進度條、無計時／暫停／教學／音效控制
└── App.tsx                       # 整合 Pointer Events 跨裝置拖曳、點擊落子與雙機同步流程
```

---

## 3. 核心規則摘要（供後續擴充 V2.1 / V3 參考）
- **三線奪二（`2-2-5` 單盤制）**：左、中、右 3 個戰場各有 2 粒明牌公共骰；雙方各抽 10 粒暗骰。R1 暗放 2 粒（開牌後鎖定並翻開其中一線的 `?` 特殊地形）、R2 暗放 2 粒、R3 可先重擲 0–3 粒手牌再放 5 粒填滿全場（剩第 10 粒備用）。
- **破和加時賽（`SUDDEN_DEATH`）**：若三線總分平手（1勝1負1和 或 3和），雙方第 10 粒骰強制重擲一次，暗選任一戰場投入變成 6 粒骰，自動取 $\binom{6}{5}=6$ 種組合中在該地形最強的 5 粒重新判定勝負。
- **8 級精簡無副牌制**：`5 條 (8★) > 4 條 (7★) > 葫蘆 (6★, 只比3條不比對子) > 順子 (5★, 2-6 > 1-5) > 3 條 (4★) > 2 對 (3★, 不比第5粒) > 1 對 (2★) > 散牌 (1★, 比總和)`。
- **首發 8 款特殊地形**：顛倒谷、三條為王、重裝堡壘（`≥ 23`）、輕羽祭壇（`≤ 12`）、總和對決、單數特區、雙數特區、一生萬物（`1` 點獨立萬能百搭窮舉）。

---

## 4. 在第 2 部電腦接手開發步驟
1. 安裝 Node.js (LTS) 與 Git。
2. 下載專案並安裝套件：
   ```bash
   git clone https://github.com/nbaone23/Dice3.git
   cd Dice3
   npm install
   npm run dev
   ```
3. 若使用 Antigravity / AI 編輯器繼續開發，只需在對話開頭說：
   > 「請先閱讀專案內的 `PROJECT_SPEC.md` 了解《三線骰局》架構，然後幫我修改...」
4. 修改並測試完成後，執行：
   ```bash
   git add -A
   git commit -m "你的修改說明"
   git push
   ```
   GitHub Actions 會自動將新版本發佈至 https://nbaone23.github.io/Dice3/。
