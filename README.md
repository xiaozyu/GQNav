# 巨擎導航 v2（重建版）

第一、二階段：骨架＋地圖＋工單＋座標轉換＋台電圖資。舊版（GQMap）照常使用，這個是並行的新專案。

## 上線
1. GitHub 開新專案（例如 `GQNav2`），把這個資料夾裡的**全部檔案、資料夾**原樣上傳
2. Settings → Pages → Branch 選 `main`、資料夾 `/ (root)` → Save
3. 約 1 分鐘後打開 `https://xiaozyu.github.io/GQNav2/`

### 圖資
把 `115年圖資` 資料夾整個放進專案根目錄（跟 index.html 同一層），裡面維持 `G34XX/G3459.PDF` 這種分區結構，直接 commit。
不放也能用，只是 ⚡ 會顯示「這一區沒有圖資」。

第一次打開會自動把舊版（同一個 github.io 網域）的工單和月紀錄搬進來，舊版資料不會被刪。

## 資料夾
```
index.html            畫面骨架（沒有程式邏輯）
css/app.css           所有樣式、顏色
js/main.js            進入點：只負責把模組接起來
js/core/              核心（不碰畫面）
  geo.js              台電圖號 ↔ TWD67 ↔ TWD97 ↔ WGS84（純計算）
  parse.js            派工單文字解析（純計算）
  db.js               IndexedDB 資料層
  tasks.js            工單資料（一張表，用 date 分天）
  state.js            目前看哪天、選哪張
  bus.js              事件：模組之間不直接互叫
  geocode.js          地址 ↔ 座標（OSM）
  migrate.js          從舊版搬資料
js/features/          功能（一個功能一個檔）
  map.js              地圖、底圖、圖層、工單圖釘
  tasks-ui.js         工單列表、新增、匯入、修改（ND 打勾）、刪除復原、排序、導航
  pin.js              長按／右鍵放圖釘
  calendar.js         月紀錄月曆
  cad/vector.js       PDF 向量引擎：解析、分格、壓縮快取、繪製（v199 原樣搬來）
  cad/layer.js        圖資圖層：找圖幅、讀 PDF、畫布跟著地圖走、校準
js/ui/
  dialog.js           對話框、提示、安卓返回鍵
  controls.js         右側按鈕（設定表產生）
tests/                node tests/geo.test.mjs、node tests/parse.test.mjs
```

## 規則
- 畫面 → 功能 → 核心 → 網路，箭頭只往下走
- 新功能：在 `js/features/` 加一個檔案，在 `ui/controls.js` 的 TRAY 加一行按鈕
- 改 `geo.js`、`parse.js` 後先跑測試

## 接下來的階段
2. ✅ 台電圖資（已完成）；之後：解析搬進 Web Worker、預先轉檔放 GitHub
3. 班同步（統一同步引擎：工單、月紀錄、待辦）
4. 畫圖（筆跡資料庫、個人玻璃、擁有權、回收區）
5. 歷史標點、待辦、街景小人、安裝教學
