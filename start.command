#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${RECNOTE_PORT:-5173}"
URL="http://localhost:${PORT}"
PID_FILE="$SCRIPT_DIR/.recnote.pid"
LOG_FILE="$SCRIPT_DIR/.recnote.log"

# 載入 macOS 常見的 Node.js 路徑（Finder 雙擊執行時不會讀取 ~/.zshrc）
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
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

open_browser() {
  if [ "$(uname -s)" = "Darwin" ] && command -v open >/dev/null 2>&1; then
    open -a "Google Chrome" "$URL" >/dev/null 2>&1 || open "$URL" >/dev/null 2>&1 || true
  fi
}

echo "========================================"
echo "  RecNote Studio 啟動腳本"
echo "========================================"

# 1. 檢查 Node.js 與 npm
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "❌ 找不到 Node.js 或 npm。"
  echo "   請先到 https://nodejs.org 安裝 Node.js (v20+ LTS)，裝完後再重新雙擊本檔案。"
  exit 1
fi

echo "Node.js 版本：$(node -v)"

# 2. 檢查是否已在執行
if [ -f "$PID_FILE" ]; then
  OLD_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" >/dev/null 2>&1; then
    echo "✅ RecNote Studio 已在執行中（PID: ${OLD_PID}）"
    echo "👉 網址：$URL"
    open_browser
    exit 0
  else
    rm -f "$PID_FILE"
  fi
fi

if command -v lsof >/dev/null 2>&1 && lsof -i "tcp:${PORT}" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "✅ 偵測到 Port ${PORT} 已有服務執行中。"
  echo "👉 網址：$URL"
  open_browser
  exit 0
fi

# 3. 首次啟動自動安裝套件
if [ ! -d "$SCRIPT_DIR/node_modules" ]; then
  echo "📦 首次啟動，正在安裝相依套件（npm install）..."
  if ! npm install; then
    echo "❌ npm install 失敗，請確認網路連線或上方錯誤訊息。"
    exit 1
  fi
fi

# 4. 建立預設課程匯出資料夾
mkdir -p "$HOME/course-notes"

# 5. 背景啟動 Vite 開發伺服器
echo "🚀 正在啟動 RecNote Studio（Port ${PORT}）..."
nohup npm run dev -- --port "$PORT" --strictPort >"$LOG_FILE" 2>&1 </dev/null &
SERVER_PID=$!
echo "$SERVER_PID" > "$PID_FILE"

# 6. 等待伺服器就緒
READY=0
for _ in $(seq 1 30); do
  if ! kill -0 "$SERVER_PID" >/dev/null 2>&1; then
    echo "❌ 啟動失敗，請查看紀錄檔：$LOG_FILE"
    tail -n 20 "$LOG_FILE" 2>/dev/null || true
    rm -f "$PID_FILE"
    exit 1
  fi
  if curl -s -o /dev/null "$URL" 2>/dev/null; then
    READY=1
    break
  fi
  sleep 0.5
done

if [ "$READY" -eq 1 ]; then
  echo ""
  echo "✅ RecNote Studio 已成功啟動！"
  echo "👉 網址：$URL"
  echo "📝 紀錄檔：$LOG_FILE"
  echo "🛑 要關閉時，請雙擊同資料夾內的 stop.command（或執行 ./stop.command）"
  echo ""
  echo "（此視窗現在可以安心關閉，服務會在背景持續執行。）"
  open_browser
else
  echo "⚠️  伺服器啟動較慢，請稍候再開啟 ${URL}，或查看 ${LOG_FILE}"
fi
