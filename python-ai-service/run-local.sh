#!/bin/sh
set -eu

cd "$(dirname "$0")"

if [ ! -x ".venv/bin/python" ]; then
    echo "Python virtual environment not found: python-ai-service/.venv"
    exit 1
fi

exec .venv/bin/python -m uvicorn main:app \
    --host 127.0.0.1 \
    --port 8001
