#!/bin/bash
echo "🍯 Starting DecoyDNA..."
echo ""

BASE_DIR="$(dirname "$0")"

# Start PostgreSQL if not running
if ! pg_isready -h localhost >/dev/null 2>&1; then
  echo "Starting PostgreSQL..."
  sudo service postgresql start
  sleep 2
fi

echo "Starting backend..."
cd "$BASE_DIR/backend" && npm run dev &
BACKEND_PID=$!

echo ""
echo "Starting frontend..."
cd "$BASE_DIR/frontend" && npm run dev &
FRONTEND_PID=$!

echo ""
echo "✅ DecoyDNA running:"
echo "   Frontend: http://localhost:3000"
echo "   Backend:  http://localhost:3001"
echo "   Health:   http://localhost:3001/health"
echo ""

trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null" EXIT
wait
