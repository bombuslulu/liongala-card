# 大獅之夜賓客網站（Firebase 版）

- `public/index.html` 賓客頁；`public/admin.html` 服務台後台（Google 登入，Email 需列在 ADMIN_EMAILS）
- `src/fb.js` 資料層（`./build.sh` 打包成 public/fb.js）；`src/config.js` 放 Firebase Web 設定
- `firestore.rules` 權限：claims 第一支通過驗證（手機/末四碼/票券）的手機綁定；cards 只有綁定者能改；secrets 不公開；lookup 只能單筆查
- 匯入名單：`GOOGLE_APPLICATION_CREDENTIALS=key.json node tools/import.mjs 名單.csv`（欄位見 ../import/guest-template.csv）→ 產生 public/guests.json 並寫入驗證資料，之後要重新部署
- 管理員名單（貼到 Firebase 主控台的規則）：lulu@admin.liongala、lulu@bombus.com.tw、happenglobal@gmail.com（Google 登入）
- 部署：`./deploy.sh`；本機測試：`npx firebase emulators:start --project demo-liongala`（config 用 demo- 開頭會自動連模擬器）
- 安裝：`npm i firebase@13.4.0 firebase-admin firebase-tools esbuild tesseract.js tesseract.js-core @tesseract.js-data/{chi_tra,jpn,eng}`，ocr/ 檔案由這些套件複製
