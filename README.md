# 🏠 看房追蹤

家人一起記錄看過的房子、標記喜歡的物件、比較價格的簡易手機網頁。

## 功能
- 卡片：總價、權狀＝車位＋室內＋附屬＋公設（自動檢查加總）、權狀扣車位、公設比、格局、樓層、屋齡、車位、管理費（建物／汽車／機車分項＋每月總額）、單價（扣車位）、室內單價、最近捷運站
- 狀態：待看／已看，❤️ 喜歡；「不考慮」會移到 🗄️ 封存，不出現在清單和地圖
- 🗺️ 地圖：所有物件與老家位置，可在地圖上改已看／待看、跳到卡片
- 📊 比較頁：長條圖＋總表，標出每項最好的物件
- 💬 家人留言、📷 照片（手機上自動縮圖）、📖 了解更多（行情細節與資料來源）、🏗️ 建案背景
- 家人共用：資料存在私人 repo `ctselin/house-tracker-data`，全家打開網頁就看到同一份清單
- 自動同步：每次修改立即上傳；回到網頁或每 45 秒自動抓最新資料；同時修改會自動合併

## 用 AI 新增物件
在這個資料夾開 AI（Claude Code、Codex、Cursor…），貼售屋網址說「幫我加這間」。
AI 會照 [AGENTS.md](AGENTS.md) 讀物件頁、找捷運站、查建商／營造廠／建築師與社區行情，
再用 `tools/upsert.mjs` 寫進家庭資料庫（需要 Node 18+ 與已登入的 `gh`）。

## 設定（每支手機一次）
1. 到 https://github.com/settings/personal-access-tokens/new 建立 fine-grained token
   - Repository access：Only select repositories → `house-tracker-data`
   - Permissions → Contents：Read and write
2. 打開網站 → ⚙️ → 填「你是誰」與家庭金鑰 → 儲存並同步

金鑰只存在該手機瀏覽器，不在程式碼裡。網站程式碼公開，但沒有金鑰看不到資料。

純 HTML/CSS/JS，無需建置，GitHub Pages 直接部署。
