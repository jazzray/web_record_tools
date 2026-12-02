# RecNote Studio

本機優先（Local-First）的**線上課程／會議錄影、同步回放與 Coding Agent / LLM 摘要網頁工具**。

針對 **macOS Chrome / Edge 瀏覽器分頁上課與開會** 情境設計，零後端依賴、開網頁即可使用，將錄影轉化為人類好回放、Coding Agent（Claude Code / Cursor / Codex / Antigravity）也看得懂的結構化資料夾。

## 核心功能

- **穩定長時錄製引擎**：
  - 透過 `getDisplayMedia()` 擷取課程分頁畫面與分頁音訊，並可透過 Web Audio API 混入麥克風收音。
  - 同時錄製輕量音軌，搭配 **OPFS（Origin Private File System）每 5 秒串流寫盤**，支援異常關閉分頁後的錄影復原與 WebM 時間軸拖拉修補。
  - 內建 **Document Picture-in-Picture 懸浮控制條**，切換至課程分頁時仍可一鍵截圖、打重點書籤與結束儲存。
- **投影片／畫面切換自動截圖**：
  - 背景離屏 Canvas 像素差異比對，自動擷取投影片翻頁或 IDE 程式碼切換畫面存進 `frames/`，亦支援匯入本機既有影片檔後自動掃描截圖。
- **三軌彈性語音轉文字（Transcription）**：
  - **BYOK 雲端 API**：Groq Whisper（極速推薦）、OpenAI Whisper（含相容端點）、Google Gemini（自動切片突破 25MB 限制）。
  - **純瀏覽器離線 Whisper**：透過 `@huggingface/transformers` 在 Web Worker 執行本地推論（macOS Apple Silicon 支援 WebGPU 加速，免 API Key）。
  - **手動匯入 SRT / VTT / TXT 字幕檔**。
- **同步回放工作台（Replay Studio）**：
  - 倍速播放（`0.75x ~ 2x`）、WebVTT 字幕疊加、鍵盤快捷鍵（空白鍵播放／暫停、方向鍵 ±5 秒）、投影片時間軸縮圖點擊跳轉、逐字稿雙向同步高亮與全文搜尋。
- **Coding Agent Bundle 匯出 + 內建 AI 摘要**：
  - **一鍵匯出本機資料夾（File System Access API）或下載 ZIP**：輸出 `session.md`（含 YAML frontmatter、書籤、時間軸逐字稿與 `./frames/*.jpg` 參照）、`PROMPT_TEMPLATE.md`、`subtitles.vtt`、`metadata.json`、`frames/`、`audio.webm`、`recording.webm`。
  - **內建一鍵 AI 摘要**：內建「技術課程筆記」、「會議紀要 & Action Items」、「Coding Agent 開發規格」、「30 秒精煉」與自訂模板；支援 Gemini（可附帶投影片截圖多模態理解）、OpenAI、Anthropic Claude、本機 Ollama，亦可一鍵複製「Prompt + 逐字稿」貼至任何 LLM 網頁版。

## 快速啟動

### 一鍵啟動／關閉（推薦，macOS 可直接雙擊）

- **啟動**：雙擊 `start.command`（或在終端機執行 `./start.command`）
- **關閉**：雙擊 `stop.command`（或在終端機執行 `./stop.command`）
- **完整操作與排解說明**：請見 [`USAGE.md`](./USAGE.md)

### Docker 啟動（免安裝本機 Node.js）

```bash
docker compose up -d --build   # 啟動（預設 http://localhost:5173）
docker compose down            # 關閉
```

### 手動啟動

```bash
npm install
npm run dev
```

使用 Chrome 或 Edge 開啟本機網址即可開始使用（螢幕錄製 API 僅於 `localhost` 或 `HTTPS` 環境開放）。

## 日常操作提醒

1. **瀏覽器與網址**：請務必使用 **Chrome 或 Edge** 開啟 `http://localhost:5173`（不可使用區網 HTTP IP，否則瀏覽器會停用螢幕錄製與本機資料夾匯出 API）。
2. **macOS 錄製分頁聲音**：點擊「選擇分頁並開始錄製」後，在瀏覽器彈窗中選擇 **「Chrome 分頁」** 頁籤，並**務必勾選左下角的「同時分享分頁音訊（Also share tab audio）」**。
3. **首次雙擊 `.command` 被系統擋住**：對 `start.command` 或 `stop.command` 按**右鍵 → 打開**一次，之後即可直接雙擊使用。
4. **錄影結束記得匯出**：完成轉錄與整理後，點擊「匯出本機資料夾」存到 `~/course-notes`，本機 MCP Server 才能自動掃描給 AI 讀取。
5. **使用完畢記得關閉**：
   - 使用腳本啟動：雙擊 `stop.command`（或執行 `./stop.command`）。
   - 使用 Docker 啟動：執行 `docker compose down`。
6. **更新至最新版本**：
   ```bash
   git pull
   # 若使用 Docker 版，更新後請重新建置啟動：
   docker compose up -d --build
   # 若使用本機腳本版，若套件有變動可先執行 npm install，再雙擊 start.command
   ```

## Coding Agent 本機 MCP Server 串接（Antigravity / Claude Code / Codex / Cursor）

本專案內建本地 MCP Server（`mcp/server.mjs`），讓 Coding Agent 無須手動貼檔案路徑，就能自動掃描你的課程資料夾、讀取最新一堂課、檢視投影片截圖、跨堂課全文搜尋並直接寫回 `notes.md`：

- **內建 5 個 MCP 工具**：`list_sessions`、`get_session`（支援 `"latest"`）、`search_sessions`、`get_session_frames`（直接回傳多模態圖片）、`save_session_notes`

### 一鍵註冊 MCP（Antigravity / Claude Code / Codex 全自動設定）

直接雙擊專案內的 `setup-mcp.command`（或在終端機執行 `./setup-mcp.command`），會自動：
1. 驗證本機 `mcp/server.mjs` 可正常啟動。
2. 安全合併寫入 **Antigravity (`agy`)** 的 `~/.gemini/antigravity/mcp_config.json`（不覆蓋既有設定）。
3. 若本機有安裝 **Claude Code (`claude`)** 或 **OpenAI Codex (`codex`)**，自動一併註冊 `recnote` MCP Server。

### 手動註冊範例（將 `/path/to/web_record_tools` 與 `~/course-notes` 換成你本機實際路徑）

```bash
# Claude Code
claude mcp add recnote -- node /path/to/web_record_tools/mcp/server.mjs --dir ~/course-notes

# OpenAI Codex CLI
codex mcp add recnote -- node /path/to/web_record_tools/mcp/server.mjs --dir ~/course-notes
```

Antigravity (`mcp_config.json`) 或 Cursor (`.cursor/mcp.json`)：

```json
{
  "mcpServers": {
    "recnote": {
      "command": "node",
      "args": ["/path/to/web_record_tools/mcp/server.mjs", "--dir", "~/course-notes"]
    }
  }
}
```

## 開發指令

```bash
npm run dev      # 啟動本機開發伺服器
npm run mcp      # 啟動本機 MCP Server（stdio）
npm run test     # 執行 Vitest 單元測試
npm run lint     # 執行 Oxlint 程式碼檢查
npm run build    # TypeScript 型別檢查與正式打包
```
