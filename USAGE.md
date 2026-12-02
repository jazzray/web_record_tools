# RecNote Studio 本機使用與啟停說明

這份說明文件教你如何在 **Mac（或 Linux）** 上一鍵啟動、關閉與使用 **RecNote Studio**，不需要背誦複雜指令。

---

## 一、資料夾內的主要腳本

| 檔案 | 用途 |
| :--- | :--- |
| `start.command` | **一鍵啟動** RecNote Studio（首次會自動安裝套件，啟動後自動用 Chrome 開啟） |
| `stop.command` | **一鍵關閉** 背景執行中的 RecNote Studio 伺服器 |
| `docker-compose.yml` / `Dockerfile` | **Docker 版啟動設定**（免安裝本機 Node.js，用 Nginx 提供正式版靜態網站） |
| `USAGE.md` | 本使用說明文件 |

> **小提示**：`start.command` 啟動後會在背景執行，因此你可以安心關掉終端機視窗；等錄影與整理結束後，再雙擊 `stop.command` 關閉即可。

---

## 二、第一次使用前的準備

1. 確認電腦已安裝 **Node.js（建議 v20 以上 LTS 版本）**。
   - 若尚未安裝，請到 [https://nodejs.org](https://nodejs.org) 下載安裝 LTS 版本。
2. 確認使用 **Google Chrome** 或 **Microsoft Edge** 瀏覽器（螢幕分頁錄音與匯出本機資料夾功能需要 Chromium 瀏覽器）。
3. 若你是剛從 GitHub 下載 ZIP 檔，首次雙擊 `.command` 腳本前，建議在終端機賦予執行權限一次即可（透過 `git clone` 下載的通常已具備權限）：
   ```bash
   chmod +x start.command stop.command
   ```

---

## 三、如何啟動與關閉

### 方法 A：直接滑鼠雙擊（最簡單，macOS 推薦）

- **啟動**：在 Finder 打開專案資料夾，直接**雙擊 `start.command`**。
  - 腳本會自動檢查 Node.js、安裝缺少的套件、建立 `~/course-notes` 資料夾，並自動打開 Chrome 前往 `http://localhost:5173`。
- **關閉**：使用完畢後，直接**雙擊 `stop.command`**，看到「✅ RecNote Studio 已完全關閉」即可。

> **若 macOS 跳出「無法打開，因為無法驗證開發者」**：
> 請對 `start.command` 或 `stop.command` 按**右鍵 → 打開（Open）→ 在彈窗中再按「打開」**，只需操作一次，之後就可以直接雙擊。

### 方法 B：在終端機執行

```bash
# 進入專案資料夾（依你實際存放路徑調整）
cd ~/tools/web_record_tools

# 啟動
./start.command

# 關閉
./stop.command
```

> **更換連接埠（選用）**：若 `5173` 剛好被其他程式佔用，可以指定其他 Port，例如：
> ```bash
> RECNOTE_PORT=5174 ./start.command
> RECNOTE_PORT=5174 ./stop.command
> ```

### 方法 C：使用 Docker（免在本機安裝 Node.js）

若你的電腦已安裝 **Docker Desktop**（Mac / Windows / Linux 皆適用），無須安裝 Node.js，直接執行：

```bash
# 進入專案資料夾
cd ~/tools/web_record_tools

# 建置並於背景啟動（預設開在 http://localhost:5173）
docker compose up -d --build

# 關閉並移除容器
docker compose down
```

- **更換 Port**：例如改用 `8080`
  ```bash
  RECNOTE_PORT=8080 docker compose up -d
  ```
- **注意事項**：
  - 請一樣用 Chrome / Edge 開啟 `http://localhost:5173`（不可用區網 HTTP IP，否則瀏覽器會停用螢幕錄製與本機資料夾匯出 API）。
  - Docker 容器只負責提供網頁前端；若需串接本機 MCP Server（`mcp/server.mjs`）讓 AI 自動讀取 `~/course-notes`，仍需在本機有 Node.js 環境執行 MCP。

---

## 四、上課／開會完整操作流程

### 1. 開始錄製
1. 在 Chrome 打開 `http://localhost:5173`。
2. 點擊 **「選擇分頁並開始錄製」**。
3. 在瀏覽器跳出的分享視窗中：
   - 切換到 **「Chrome 分頁」** 頁籤，點選你要錄的課程或會議分頁。
   - **務必勾選左下角的「同時分享分頁音訊（Also share tab audio）」**，否則只會有畫面沒有聲音。
   - 若需要同時錄進自己的麥克風聲音，可在介面中開啟麥克風混音。

### 2. 錄製中操作
- 可點擊開啟 **懸浮控制條（Picture-in-Picture）**，切換回上課分頁時也能隨時：
  - **一鍵截圖**：手動抓下重要投影片或程式碼畫面。
  - **打重點書籤**：標記老師講重點或待辦事項的時間點。
  - **停止並儲存**：結束錄影。
- 系統也會在背景**自動偵測投影片／畫面切換並截圖**，且每 5 秒自動寫盤防當機遺失。

### 3. 語音轉逐字稿（Transcription）
錄製完成後，可任選三種方式產生逐字稿：
- **雲端 API（速度最快）**：填入自己的 Groq Whisper / OpenAI Whisper / Google Gemini API Key。
- **純本機離線 Whisper**：不需 API Key，直接用瀏覽器本地推論（Apple Silicon Mac 支援 WebGPU 加速）。
- **手動匯入字幕**：直接匯入既有的 `.srt`、`.vtt` 或 `.txt` 檔案。

### 4. 同步回放與 AI 摘要
- 在回放工作台可調倍速（`0.75x ~ 2x`）、用鍵盤快捷鍵（空白鍵播放／暫停、方向鍵 ±5 秒）、點投影片縮圖或逐字稿跳轉。
- 可直接套用內建模板（「技術課程筆記」、「會議紀要 & Action Items」、「Coding Agent 開發規格」等）產生 AI 摘要，或一鍵複製 Prompt 貼到任何 AI 網頁版。

### 5. 匯出到本機資料夾
- 點擊 **「匯出本機資料夾」**（建議存到 `~/course-notes`），會自動產生結構化資料夾，包含：
  - `session.md`（時間軸逐字稿、書籤與截圖參照）
  - `frames/`（投影片／程式碼截圖）
  - `subtitles.vtt`、`metadata.json`、`audio.webm`、`recording.webm`、`PROMPT_TEMPLATE.md`

---

## 五、串接 AI 工具（Antigravity / Claude Code / Codex MCP）

匯出到 `~/course-notes` 後，你可以讓本機的 Coding Agent 自動讀取你的最新課程紀錄並幫你翻譯、寫筆記。

### 最快方式：一鍵自動註冊（推薦）

直接雙擊資料夾內的 **`setup-mcp.command`**（或在終端機執行 `./setup-mcp.command`），腳本會自動驗證 MCP Server 並一次完成 **Antigravity (`agy`)**、**Claude Code (`claude`)**、**OpenAI Codex (`codex`)** 的註冊（會保留你原本的其他 MCP 設定）。

### 手動註冊參考

將下列設定加入本機 MCP 設定檔（請把 `/你的路徑/` 換成實際路徑，例如 `/Users/你的帳號/code/web_record_tools`）：

### Antigravity（`~/.gemini/antigravity/mcp_config.json`）

```json
{
  "mcpServers": {
    "recnote": {
      "command": "/opt/homebrew/bin/node",
      "args": [
        "/Users/你的帳號/tools/web_record_tools/mcp/server.mjs",
        "--dir",
        "/Users/你的帳號/course-notes"
      ]
    }
  }
}
```

> 可在終端機輸入 `which node` 查看你電腦上 `node` 的實際絕對路徑，填入 `"command"` 欄位。

### Claude Code / Codex CLI

```bash
# Claude Code
claude mcp add recnote -- "$(which node)" "$HOME/tools/web_record_tools/mcp/server.mjs" --dir "$HOME/course-notes"

# OpenAI Codex CLI
codex mcp add recnote -- "$(which node)" "$HOME/tools/web_record_tools/mcp/server.mjs" --dir "$HOME/course-notes"
```

---

## 六、常見問題排解

| 問題 | 解決方式 |
| :--- | :--- |
| 雙擊 `start.command` 沒反應或被系統擋住 | 對檔案按右鍵 →「打開」，或在終端機執行 `chmod +x start.command stop.command` |
| 提示找不到 `node` 或 `npm` | 到 [https://nodejs.org](https://nodejs.org) 安裝 Node.js LTS（v20+），裝完重開終端機再執行 |
| 錄完影沒有聲音 | 確認選擇分享目標時是選 **「Chrome 分頁」** 且有勾選左下角 **「同時分享分頁音訊」** |
| 啟動失敗想看原因 | 打開專案資料夾內的隱藏檔 `.recnote.log`（或在終端機執行 `cat .recnote.log`） |
| 關閉後網頁還能連到？ | 可能是之前手動用 `npm run dev` 開在不同 Port；執行 `./stop.command` 會自動檢查並關閉 Port 5173 |
