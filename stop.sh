#!/bin/bash

ROOT="$(cd "$(dirname "$0")" && pwd)"

stop_service() {
    name="$1"
    port="$2"
    expected_dir="$3"

    pid=$(lsof -tiTCP:"$port" -sTCP:LISTEN | head -1)

    if [ -z "$pid" ]; then
        echo "Not running: $name"
        return
    fi

    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)

    if [ "$cwd" != "$expected_dir" ]; then
        echo "Skipped $name: process ownership could not be verified."
        return
    fi

    echo "Stopping: $name"
    kill -TERM "$pid"
}

echo "Stopping ChurchBuddy services..."

stop_service "FastAPI" 8000 "$ROOT/backend"
stop_service "Python AI" 8001 "$ROOT/python-ai-service"
stop_service "AI Backend" 3002 "$ROOT/ai-backend"
stop_service "Frontend" 5173 "$ROOT/frontend"
stop_service "Caddy" 8080 "$ROOT"

pid=$(pgrep -f '^ngrok http --domain=abdomen-delicate-coexist\.ngrok-free\.dev 8080$' | head -1)

if [ -n "$pid" ]; then
    echo "Stopping: ChurchBuddy ngrok"
    kill -TERM "$pid"
else
    echo "Not running: ChurchBuddy ngrok"
fi

echo
echo "ChurchBuddy stop commands sent."
echo "PostgreSQL was left running."
