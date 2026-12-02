#!/usr/bin/env bash
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${RECNOTE_PORT:-5173}"
PID_FILE="$SCRIPT_DIR/.recnote.pid"

echo "========================================"
echo "  RecNote Studio 關閉腳本"
echo "========================================"

STOPPED=0

kill_tree() {
  local target_pid="$1"
  if [ -z "$target_pid" ]; then
    return
  fi
  # 先結束子行程（例如 npm 啟動的 vite）
  if command -v pgrep >/dev/null 2>&1; then
    local children
    children="$(pgrep -P "$target_pid" 2>/dev/null || true)"
    for child in $children; do
      kill_tree "$child"
    done
  fi
  if kill -0 "$target_pid" >/dev/null 2>&1; then
    kill "$target_pid" >/dev/null 2>&1 || true
    STOPPED=1
  fi
}

# 1. 優先從 PID 檔關閉
if [ -f "$PID_FILE" ]; then
  SAVED_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -n "$SAVED_PID" ] && kill -0 "$SAVED_PID" >/dev/null 2>&1; then
    echo "🛑 正在停止 RecNote Studio（PID: ${SAVED_PID}）..."
    kill_tree "$SAVED_PID"
    sleep 1
    if kill -0 "$SAVED_PID" >/dev/null 2>&1; then
      kill -9 "$SAVED_PID" >/dev/null 2>&1 || true
    fi
  fi
  rm -f "$PID_FILE"
fi

# 2. 補充檢查 Port 是否仍被佔用（例如手動用 npm run dev 啟動）
if command -v lsof >/dev/null 2>&1; then
  PORT_PIDS="$(lsof -ti "tcp:${PORT}" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -n "$PORT_PIDS" ]; then
    echo "🛑 偵測到 Port ${PORT} 仍有執行中的程序（PID: ${PORT_PIDS}），正在關閉..."
    for p in $PORT_PIDS; do
      kill "$p" >/dev/null 2>&1 || true
      STOPPED=1
    done
    sleep 1
    PORT_PIDS_LEFT="$(lsof -ti "tcp:${PORT}" -sTCP:LISTEN 2>/dev/null || true)"
    for p in $PORT_PIDS_LEFT; do
      kill -9 "$p" >/dev/null 2>&1 || true
    done
  fi
fi

if [ "$STOPPED" -eq 1 ]; then
  echo "✅ RecNote Studio 已完全關閉。"
else
  echo "ℹ️  RecNote Studio 目前沒有在執行。"
fi
