# 🏠 看房追蹤

家人一起記錄看過的房子、標記喜歡的物件、比較價格的簡易手機網頁。

## 功能
- 卡片：總價、權狀＝車位＋室內＋附屬＋公設（自動檢查加總）、權狀扣車位、公設比、格局、樓層、屋齡、車位、管理費（建物／汽車／機車分項＋每月總額）、單價（扣車位）、室內單價、最近捷運站
- 狀態：待看／已看，❤️ 喜歡；「不考慮」會移到 🗄️ 封存，不出現在清單和地圖
- 🗺️ 地圖：所有物件與老家位置，可在地圖上改已看／待看、跳到卡片
- [看房地圖](./?view=map)與卡片依步行路線長度排序，營運中、興建中各顯示最多兩站。連上家庭資料後，另列老家步行到奇岩站的固定參考值。步速每分鐘 60–80 公尺，不含等紅燈、進站或施工改道。
- [圖層管理](./?view=layers)可獨立開關、淡化興建中、已核准待建、規劃中未核准、構想中未核准四個圖層。也可以選「隱藏未核准」。站點時程採路段或個別標案目標，請點選「時程來源」核對。
- 📊 比較頁：長條圖＋總表，標出每項最好的物件
- 💳 月付試算：預估成交（折數或金額）、自備款、利率、年限、寬限期，算每月房貸＋管理費；只是試算不存檔，預設 9 折、自備 20%、貸 80%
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

## 地圖維護

地圖程式和公開圖資在 `atlas/`，使用隨站提供的 Leaflet 和 OpenStreetMap 圖資。資料來源及授權列於地圖內「圖資說明」。看房清單在開啟地圖時才載入同源頁面，物件標記由看房追蹤加入。複製地圖連結會包含目前視角和選點，不包含房屋清單或家庭金鑰。

捷運工期在 `atlas/forecasts.js`，各案進度和站位在 `atlas/data/future-*.json`。地圖圖資與進度為手動更新。

步行路網使用 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) 的道路、巷弄與步道（ODbL 1.0）。出入口使用[臺北捷運](https://data.taipei/dataset/detail?id=cfa4778c-62c1-497b-b704-756231de348b)與[桃園捷運](https://opendata.tycg.gov.tw/datalist/6a201c67-0019-48c3-ad7a-ba78d19fa2c6)的政府開放資料及 OpenStreetMap。興建中與缺少出入口的車站採概略站位。以 Dijkstra 演算法預先算出路網節點到各站的步行距離，資料在 `atlas/data/walk/`、`atlas/walk-index.js`。瀏覽器依起點讀取區塊、接到鄰近街道，最遠查詢 5 公里。距路網超過 70 公尺或查無路線時不顯示步行時間。
