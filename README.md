# 🏠 看房追蹤

家人一起記錄看過的房子、標記喜歡的物件、比較價格的簡易手機網頁。

## 功能
- 新增物件：總價、坪數、格局、樓層、屋齡、車位、管理費、看房日期、優缺點、連結
- 狀態：待看 / 已看 / 不考慮，❤️ 喜歡繼續追蹤，1–5 星評分
- 自動算單價（萬/坪），可依總價、單價、坪數、評分排序
- 📊 比較頁：長條圖 + 總表，標出每項最好的物件
- 家人共用：資料存在私人 repo `ctselin/house-tracker-data` 的 `houses.json`，
  全家打開網頁就看到同一份清單，每張卡片顯示誰最後修改
- 📷 照片：每張卡片可上傳多張，手機上自動縮圖後存進私人資料庫，點縮圖可放大、左右滑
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
