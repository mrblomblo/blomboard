#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

REBUILD=0
for arg in "$@"; do
  case "$arg" in
    --rebuild)
      REBUILD=1
      ;;
    -h|--help)
      echo "Usage: ./run.sh [--rebuild]"
      echo "  --rebuild   Force a clean npm run build before starting Blomboard"
      exit 0
      ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 24+ is required but was not found on PATH." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo "Error: Blomboard requires Node.js 24 or newer (found $(node -v))." >&2
  exit 1
fi

if [ ! -f "$ROOT_DIR/.env" ] && [ -f "$ROOT_DIR/example.env" ]; then
  cp "$ROOT_DIR/example.env" "$ROOT_DIR/.env"
  echo "Created .env from example.env."
fi

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  echo "Installing dependencies..."
  npm ci
fi

if [ "$REBUILD" -eq 1 ] || [ ! -f "$ROOT_DIR/backend/dist/index.js" ] || [ ! -f "$ROOT_DIR/frontend/dist/index.html" ]; then
  echo "Building Blomboard workspaces..."
  npm run build
fi

echo "Starting Blomboard..."
exec node "$ROOT_DIR/backend/dist/index.js"
