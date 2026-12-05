#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

for cmd in node npm clang++; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Missing required command: $cmd" >&2
    exit 1
  fi
done

if [[ ! -x .venv/bin/python ]]; then
  if command -v python3.11 >/dev/null 2>&1; then
    PYTHON=python3.11
  elif command -v python3 >/dev/null 2>&1; then
    PYTHON=python3
  else
    echo "Python 3 is required. On macOS: brew install python@3.11" >&2
    exit 1
  fi
  echo "Creating virtual environment using $PYTHON..."
  "$PYTHON" -m venv .venv
fi

if ! .venv/bin/python -c 'import unicorn, capstone' >/dev/null 2>&1; then
  echo "Installing Python emulator dependencies..."
  .venv/bin/python -m pip install -r backend/requirements-macos.txt
fi

if [[ ! -x node_modules/.bin/vite ]]; then
  echo "Installing frontend dependencies..."
  if [[ -f package-lock.json ]]; then npm ci; else npm install; fi
fi

BACKEND_PORT="${OSLAB_PORT:-8765}"
if ! [[ "$BACKEND_PORT" =~ ^[0-9]+$ ]] || (( BACKEND_PORT < 1 || BACKEND_PORT > 65535 )); then
  echo "OSLAB_PORT must be a valid TCP port" >&2
  exit 1
fi

if ! .venv/bin/python - "$BACKEND_PORT" <<'PY'
import socket, sys
sock = socket.socket()
try:
    sock.bind(('127.0.0.1', int(sys.argv[1])))
except OSError as exc:
    print(f'Backend port unavailable: {exc}', file=sys.stderr)
    sys.exit(1)
finally:
    sock.close()
PY
then exit 1; fi

BACKEND_PID=""
FRONTEND_PID=""
cleanup() {
  trap - EXIT INT TERM
  echo
  echo "Stopping OS Lab servers..."
  for pid in "$FRONTEND_PID" "$BACKEND_PID"; do
    if [[ -n "$pid" ]]; then
      # Stop the process and any direct children (npm may spawn Vite).
      pkill -P "$pid" 2>/dev/null || true
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

LOG_DIR="$ROOT/.run"
mkdir -p "$LOG_DIR"
export OSLAB_PORT="$BACKEND_PORT"
.venv/bin/python backend/server.py >"$LOG_DIR/backend.log" 2>&1 &
BACKEND_PID=$!

for _ in 1 2 3 4 5 6 7 8 9 10; do
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "Backend failed to start:" >&2
    cat "$LOG_DIR/backend.log" >&2
    exit 1
  fi
  if .venv/bin/python - "$BACKEND_PORT" <<'PY' >/dev/null 2>&1
import socket, sys
with socket.socket() as s:
    s.settimeout(.2)
    s.connect(('127.0.0.1', int(sys.argv[1])))
PY
  then break; fi
  sleep 0.3
done

# Vite selects the next free port automatically if 5173 is occupied.
# The backend accepts localhost origins on varying frontend ports.
VITE_OSLAB_BACKEND="http://127.0.0.1:$BACKEND_PORT" npm run dev -- --host 127.0.0.1 >"$LOG_DIR/frontend.log" 2>&1 &
FRONTEND_PID=$!
sleep 2
if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then
  echo "Frontend failed to start:" >&2
  cat "$LOG_DIR/frontend.log" >&2
  exit 1
fi

echo
echo "OS Lab running"
echo "Backend: http://127.0.0.1:$BACKEND_PORT"
echo "Frontend address (from Vite):"
grep -E 'Local:|localhost:[0-9]+|127\.0\.0\.1:[0-9]+' "$LOG_DIR/frontend.log" | tail -3 || true
echo "Logs: .run/backend.log and .run/frontend.log"
echo "Press Ctrl+C to stop both servers."

while kill -0 "$BACKEND_PID" 2>/dev/null && kill -0 "$FRONTEND_PID" 2>/dev/null; do
  sleep 1
done
echo "One of the servers stopped unexpectedly. Check .run logs." >&2
exit 1
