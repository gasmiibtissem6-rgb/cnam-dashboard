#!/bin/sh
# Generates /env.js from environment variables at container start
# (ConfigMap + Secret in Kubernetes, .env in Docker Compose).
set -eu

: "${SUPABASE_URL:?SUPABASE_URL is required}"
: "${SUPABASE_PUBLISHABLE_KEY:?SUPABASE_PUBLISHABLE_KEY is required}"

cat > /usr/share/nginx/html/env.js <<JS
window.__ENV__ = {
  SUPABASE_URL: "${SUPABASE_URL}",
  SUPABASE_PUBLISHABLE_KEY: "${SUPABASE_PUBLISHABLE_KEY}",
  ENABLE_2FA: "${ENABLE_2FA:-true}"
};
JS

echo "runtime-env: env.js generated"
