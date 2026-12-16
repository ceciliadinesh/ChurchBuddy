#!/bin/bash
set -u

ROOT="$(cd "$(dirname "$0")" && pwd)"
RUN_DIR="/tmp/churchbuddy-run"
mkdir -p "$RUN_DIR"

port_running() {
    lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

start_service() {
    name="$1"
    port="$2"
    folder="$3"
    shift 3

    if port_running "$port"; then
        echo "Already running: $name (port $port)"
        return
    fi

    echo "Starting: $name ..."
    (cd "$folder" && nohup "$@" > "$RUN_DIR/$name.log" 2>&1 & echo $! > "$RUN_DIR/$name.pid")
    sleep 2

    if port_running "$port"; then
        echo "Started: $name"
    else
        echo "Still starting or failed: $name — see $RUN_DIR/$name.log"
    fi
}

echo "=================================="
echo "       CHURCHBUDDY STARTUP"
echo "=================================="

if ! pg_isready -h 127.0.0.1 -p 5432 -d church_lector_db >/dev/null 2>&1; then
    echo "ERROR: Original database church_lector_db is not reachable."
    echo "Start PostgreSQL first, then run ./start.sh again."
    exit 1
fi
echo "Database: church_lector_db is reachable."

start_service "fastapi" 8000 "$ROOT/backend" \
    "$ROOT/backend/.venv/bin/python" -m uvicorn app.main:app --host 127.0.0.1 --port 8000

start_service "python-ai" 8001 "$ROOT/python-ai-service" \
    "$ROOT/python-ai-service/.venv/bin/python" -m uvicorn main:app --host 127.0.0.1 --port 8001

start_service "ai-backend" 3002 "$ROOT/ai-backend" \
    node index.js

start_service "frontend" 5173 "$ROOT/frontend" \
    "$ROOT/frontend/node_modules/.bin/vite" --host 127.0.0.1

start_service "caddy" 8080 "$ROOT" \
    caddy run --config "$ROOT/Caddyfile"

if pgrep -f '[n]grok http --domain=abdomen-delicate-coexist.ngrok-free.dev' >/dev/null; then
    echo "Already running: ngrok"
else
    echo "Starting: ngrok ..."
    nohup ngrok http --domain=abdomen-delicate-coexist.ngrok-free.dev 8080 \
        > "$RUN_DIR/ngrok.log" 2>&1 &
    echo $! > "$RUN_DIR/ngrok.pid"
    sleep 2
fi

echo
echo "=================================="
echo "       CHURCHBUDDY STATUS"
echo "=================================="
for item in "8000:FastAPI" "8001:Python AI" "3002:AI Backend" "5173:Frontend" "8080:Caddy"; do
    port="${item%%:*}"
    name="${item#*:}"
    if port_running "$port"; then
        echo "OK: $name"
    else
        echo "CHECK: $name (port $port)"
    fi
done

echo
echo "Local:  http://127.0.0.1:8080"
echo "Public: https://abdomen-delicate-coexist.ngrok-free.dev"
echo "Logs:   $RUN_DIR"
echo "=================================="
