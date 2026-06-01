#!/bin/bash
# ─────────────────────────────────────────────
#  Jarvis — Single launcher
#  Starts all three services, one terminal.
# ─────────────────────────────────────────────

set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
LOGS="$ROOT/logs"
mkdir -p "$LOGS"

GREEN='\033[0;32m'
GOLD='\033[0;33m'
DIM='\033[2m'
RESET='\033[0m'

cleanup() {
  echo -e "\n${DIM}Shutting down...${RESET}"
  [ -n "$FREELLM_PID" ] && kill "$FREELLM_PID" 2>/dev/null
  [ -n "$UI_PID"      ] && kill "$UI_PID"      2>/dev/null
  [ -n "$API_PID"     ] && kill "$API_PID"     2>/dev/null
  echo -e "${DIM}All stopped. Goodbye, sir.${RESET}"
}
trap cleanup EXIT INT TERM

# ── 1. FreeLLMAPI (with auto-restart watchdog) ────────────────
echo -e "${DIM}Starting FreeLLMAPI proxy...${RESET}"

freellm_watchdog() {
  while true; do
    cd "$ROOT/freellmapi"
    npm run dev >> "$LOGS/freellmapi.log" 2>&1
    echo "[watchdog] FreeLLMAPI exited — restarting in 3s..." >> "$LOGS/freellmapi.log"
    sleep 3
  done
}
freellm_watchdog &
FREELLM_PID=$!

for i in {1..25}; do
  sleep 1
  if curl -s -o /dev/null http://localhost:3001/v1/models 2>/dev/null; then
    echo -e "${GREEN}✓ FreeLLMAPI  →  port 3001${RESET}"
    break
  fi
  [ "$i" -eq 25 ] && echo "FreeLLMAPI timed out. Check logs/freellmapi.log" && exit 1
done

# ── 2. Jarvis API server ──────────────────────
echo -e "${DIM}Starting Jarvis API server...${RESET}"
cd "$ROOT"
source venv/bin/activate
uvicorn server:app --host 0.0.0.0 --port 8000 > "$LOGS/api.log" 2>&1 &
API_PID=$!

for i in {1..120}; do
  sleep 1
  if curl -s http://localhost:8000/api/status 2>/dev/null | grep -q "online"; then
    echo -e "${GREEN}✓ Jarvis API  →  port 8000${RESET}"
    break
  fi
  [ "$i" -eq 120 ] && echo "Jarvis API timed out. Check logs/api.log" && exit 1
done

# ── 3. Frontend UI ────────────────────────────
echo -e "${DIM}Starting Jarvis UI...${RESET}"
cd "$ROOT/jarvis-ui"
npm run dev -- --port 5200 > "$LOGS/ui.log" 2>&1 &
UI_PID=$!
sleep 2
echo -e "${GREEN}✓ Jarvis UI   →  http://localhost:5200${RESET}"

# ── Ready ─────────────────────────────────────
echo ""
echo -e "${GOLD}  ╔══════════════════════════════════════╗"
echo -e "  ║   J . A . R . V . I . S .  ready   ║"
echo -e "  ╚══════════════════════════════════════╝${RESET}"
echo ""
echo -e "  Open ${GREEN}http://localhost:5200${RESET} and tap the orb to speak."
echo -e "  ${DIM}Logs → logs/  |  Ctrl+C to stop all${RESET}"
echo ""

# Keep running until Ctrl+C
wait $API_PID
