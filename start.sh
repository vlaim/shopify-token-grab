#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-8000}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

PHP_PID=""
NGROK_PID=""

cleanup() {
  echo ""
  echo "Shutting down..."
  [[ -n "$PHP_PID"   ]] && kill "$PHP_PID"   2>/dev/null || true
  [[ -n "$NGROK_PID" ]] && kill "$NGROK_PID" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

if [[ ! -f "$DIR/.env" ]]; then
  echo "ERROR: $DIR/.env not found. Copy .env.dist to .env and fill in CLIENT_ID / CLIENT_SECRET."
  exit 1
fi

echo "Starting Node server on :$PORT (docroot: $DIR)..."
PORT="$PORT" node --env-file="$DIR/.env" "$DIR/server.js" >/tmp/shopify-token-node.log 2>&1 &
PHP_PID=$!

echo "Starting ngrok http $PORT..."
ngrok http "$PORT" --log=stdout >/tmp/shopify-token-ngrok.log 2>&1 &
NGROK_PID=$!

echo -n "Waiting for ngrok tunnel"
NGROK_URL=""
for _ in $(seq 1 30); do
  NGROK_URL="$(curl -s http://127.0.0.1:4040/api/tunnels 2>/dev/null \
    | jq -r '.tunnels[] | select(.proto=="https") | .public_url' \
    | head -n1 || true)"
  if [[ -n "$NGROK_URL" && "$NGROK_URL" != "null" ]]; then
    echo ""
    break
  fi
  echo -n "."
  sleep 1
done

if [[ -z "$NGROK_URL" || "$NGROK_URL" == "null" ]]; then
  echo ""
  echo "ERROR: could not get ngrok URL. Check /tmp/shopify-token-ngrok.log"
  exit 1
fi

CALLBACK_URL="$NGROK_URL/callback"
INDEX_URL="$NGROK_URL/"

cat <<EOF

=========================================================================
 ngrok tunnel ready: $NGROK_URL
=========================================================================

 1) Update your Shopify app (Partner Dashboard -> App setup):

    App URL:                $INDEX_URL
    Allowed redirection URL: $CALLBACK_URL

 2) Opening the install page in your browser...

    $INDEX_URL

 3) After approval, the token is written to:

    $DIR/token.txt

 Logs:
   Node:  /tmp/shopify-token-node.log
   ngrok: /tmp/shopify-token-ngrok.log
   Inspector: http://127.0.0.1:4040

 Press Ctrl+C to stop.
=========================================================================

EOF

if command -v open >/dev/null 2>&1; then
  open "$INDEX_URL"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$INDEX_URL" >/dev/null 2>&1 &
fi

wait
