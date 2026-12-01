# 539 DATA LAB v8.0
兩個策略共用 v7.9 Average Count 公式，不改分數：
- T49、Prior50、D0五碼等權
- 39碼排名，同分小號優先
- TOP15後排除D1-D3
- v8.0-A Pick2；v8.0-B Pick4
v7.9原版（D1-D4/Pick2）獨立保留，不覆寫。
兩策略每個目標期各自首次封存，包含完整排名、TOP15、存活候選、排除期別、D0、分數及時間戳。只有開獎前封存可計入前測，不追溯補算。
部署：上傳index.html、assets/、tests/、.nojekyll、README.md至GitHub Pages根目錄。
資料來源使用台灣彩券目前網站的Daily539Result介面；介面/CORS若異動，頁面提示錯誤或明確標示快取。
