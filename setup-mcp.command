#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

NOTES_DIR="${RECNOTE_NOTES_DIR:-$HOME/course-notes}"
SERVER_PATH="$SCRIPT_DIR/mcp/server.mjs"

# 載入 macOS 常見 CLI 路徑（Finder 雙擊執行時不會讀取 ~/.zshrc）
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1090
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1 || true
fi
if [ -d "$HOME/.volta/bin" ]; then
  export PATH="$HOME/.volta/bin:$PATH"
fi
if [ -d "$HOME/.fnm" ]; then
  export PATH="$HOME/.fnm:$PATH"
fi

echo "========================================"
echo "  RecNote Studio MCP 一鍵註冊腳本"
echo "  支援：Antigravity (agy) / Claude Code / Codex"
echo "========================================"

# 1. 檢查 Node.js
if ! command -v node >/dev/null 2>&1; then
  echo "❌ 找不到 Node.js，請先到 https://nodejs.org 安裝 v20+ LTS 後再執行。"
  exit 1
fi

NODE_BIN="$(command -v node)"
echo "Node.js 路徑：${NODE_BIN}（$(node -v)）"
echo "MCP Server：$SERVER_PATH"
echo "課程筆記資料夾：$NOTES_DIR"
echo ""

# 2. 確保套件與資料夾已就緒
mkdir -p "$NOTES_DIR"
if [ ! -d "$SCRIPT_DIR/node_modules" ]; then
  echo "📦 偵測到尚未安裝相依套件，正在執行 npm install..."
  if ! npm install; then
    echo "❌ npm install 失敗，請確認網路連線。"
    exit 1
  fi
fi

# 3. 驗證 MCP Server 啟動無報錯
echo "🔍 驗證 MCP Server 啟動狀態..."
MCP_TEST_LOG="$(mktemp)"
"$NODE_BIN" "$SERVER_PATH" --dir "$NOTES_DIR" </dev/null >"$MCP_TEST_LOG" 2>&1 &
MCP_PID=$!
sleep 1.5
kill "$MCP_PID" >/dev/null 2>&1 || true
wait "$MCP_PID" >/dev/null 2>&1 || true

if grep -q "\[recnote-mcp\] Ready" "$MCP_TEST_LOG"; then
  echo "✅ MCP Server 驗證通過：$(cat "$MCP_TEST_LOG")"
else
  echo "❌ MCP Server 啟動失敗，錯誤訊息如下："
  cat "$MCP_TEST_LOG"
  rm -f "$MCP_TEST_LOG"
  exit 1
fi
rm -f "$MCP_TEST_LOG"
echo ""

# 4. 註冊至 Antigravity (agy) — 安全合併 ~/.gemini/antigravity/mcp_config.json
echo "▶ [1/3] 註冊至 Antigravity (agy)..."
AGY_CONFIG="$HOME/.gemini/antigravity/mcp_config.json"
mkdir -p "$(dirname "$AGY_CONFIG")"
[ -f "$AGY_CONFIG" ] && cp "$AGY_CONFIG" "$AGY_CONFIG.bak"

NODE_BIN="$NODE_BIN" SERVER_PATH="$SERVER_PATH" NOTES_DIR="$NOTES_DIR" AGY_CONFIG="$AGY_CONFIG" "$NODE_BIN" -e '
const fs = require("fs");
const p = process.env.AGY_CONFIG;
let cfg = {};
if (fs.existsSync(p)) {
  const raw = fs.readFileSync(p, "utf8").trim();
  if (raw) cfg = JSON.parse(raw);
}
cfg.mcpServers = cfg.mcpServers || {};
cfg.mcpServers.recnote = {
  command: process.env.NODE_BIN,
  args: [process.env.SERVER_PATH, "--dir", process.env.NOTES_DIR]
};
fs.writeFileSync(p, JSON.stringify(cfg, null, 2) + "\n", "utf8");
'
echo "  ✅ 已更新 ${AGY_CONFIG}（既有設定已保留並備份為 .bak）"
echo ""

# 5. 註冊至 Claude Code (claude)
echo "▶ [2/3] 註冊至 Claude Code (claude)..."
if command -v claude >/dev/null 2>&1; then
  claude mcp remove recnote -s user >/dev/null 2>&1 || claude mcp remove recnote >/dev/null 2>&1 || true
  if claude mcp add -s user recnote -- "$NODE_BIN" "$SERVER_PATH" --dir "$NOTES_DIR" >/dev/null 2>&1 \
    || claude mcp add recnote -- "$NODE_BIN" "$SERVER_PATH" --dir "$NOTES_DIR"; then
    echo "  ✅ 已註冊至 Claude Code（user scope）"
  else
    echo "  ⚠️  Claude Code 註冊失敗，可手動執行："
    echo "     claude mcp add recnote -- \"$NODE_BIN\" \"$SERVER_PATH\" --dir \"$NOTES_DIR\""
  fi
else
  echo "  ⏭️  未偵測到 claude CLI，已略過。若之後安裝，可重新執行本腳本。"
fi
echo ""

# 6. 註冊至 OpenAI Codex (codex)
echo "▶ [3/3] 註冊至 OpenAI Codex (codex)..."
if command -v codex >/dev/null 2>&1; then
  codex mcp remove recnote >/dev/null 2>&1 || true
  if codex mcp add recnote -- "$NODE_BIN" "$SERVER_PATH" --dir "$NOTES_DIR"; then
    echo "  ✅ 已註冊至 OpenAI Codex"
  else
    echo "  ⚠️  Codex 註冊失敗，可手動執行："
    echo "     codex mcp add recnote -- \"$NODE_BIN\" \"$SERVER_PATH\" --dir \"$NOTES_DIR\""
  fi
else
  echo "  ⏭️  未偵測到 codex CLI，已略過。若之後安裝，可重新執行本腳本。"
fi
echo ""

echo "========================================"
echo "🎉 完成！請重開 Antigravity / Claude Code / Codex 後，"
echo "   直接輸入：「幫我讀取最新一堂課並翻譯整理重點」即可使用！"
echo "========================================"
