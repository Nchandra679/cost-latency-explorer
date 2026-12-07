#!/usr/bin/env bash
# Start a throwaway local Redis on :6380 (no persistence to disk) and the cache service on :8099.
set -e
here="$(cd "$(dirname "$0")/../.." && pwd)"
if ! redis-cli -p 6380 ping >/dev/null 2>&1; then
  redis-server --port 6380 --save "" --appendonly no --daemonize yes >/dev/null
fi
cd "$here"
exec "$here/.venv/bin/python" -m uvicorn --factory benchmarker.cache_service.app:app_factory --host 127.0.0.1 --port 8099
