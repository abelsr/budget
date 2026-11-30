#!/usr/bin/env bash
#
# Pre-deploy check of the production .env. Run it on the server before
# `docker compose up -d --build`:
#
#   scripts/preflight.sh            # checks <project>/.env
#   scripts/preflight.sh path/.env  # checks another file
#
# It only reads the file and prints findings; it never changes anything.
# Exit code: 0 = ready, 1 = at least one blocking problem.
#
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${1:-$PROJECT_ROOT/.env}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "✗ $ENV_FILE does not exist. Copy .env.example to .env and fill it in." >&2
  exit 1
fi

# Read KEY=VALUE lines without executing the file (values may contain $ or spaces).
value() {
  local line
  line="$(grep -E "^[[:space:]]*$1=" "$ENV_FILE" | tail -n 1 || true)"
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  line="${line%\'}"; line="${line#\'}"
  printf '%s' "$line"
}

errors=0
warnings=0
fail() { echo "✗ $1"; errors=$((errors + 1)); }
warn() { echo "! $1"; warnings=$((warnings + 1)); }
pass() { echo "✓ $1"; }

jwt="$(value JWT_SECRET)"
if [[ ${#jwt} -lt 32 ]]; then
  fail "JWT_SECRET is missing or shorter than 32 characters (openssl rand -hex 32)."
else
  pass "JWT_SECRET is set (${#jwt} characters)."
fi

minio_user="$(value MINIO_ROOT_USER)"
minio_pass="$(value MINIO_ROOT_PASSWORD)"
if [[ -z "$minio_user" || -z "$minio_pass" ]]; then
  fail "MINIO_ROOT_USER and MINIO_ROOT_PASSWORD are required."
elif [[ "$minio_user" == "minioadmin" || "$minio_pass" == "minioadmin" || "$minio_pass" == "minioadmin123" ]]; then
  fail "MinIO uses factory credentials; set your own."
elif [[ ${#minio_pass} -lt 16 ]]; then
  warn "MINIO_ROOT_PASSWORD is shorter than 16 characters."
else
  pass "MinIO credentials are set."
fi

pg_pass="$(value POSTGRES_PASSWORD)"
if [[ -z "$pg_pass" ]]; then
  fail "POSTGRES_PASSWORD is required (openssl rand -hex 16)."
elif [[ "$pg_pass" == "budget" ]]; then
  warn "POSTGRES_PASSWORD is the pre-v1 default 'budget'. Fine for an upgraded install whose volume uses it, but rotate it (docs/deploy.md)."
else
  pass "POSTGRES_PASSWORD is set."
fi

compose_file="$(value COMPOSE_FILE)"
lan=false
[[ "$compose_file" == *docker-compose.lan.yml* ]] && lan=true
if $lan && [[ "$compose_file" == *docker-compose.traefik.yml* ]]; then
  fail "COMPOSE_FILE includes both docker-compose.lan.yml and docker-compose.traefik.yml; pick one."
fi

secure="$(value SESSION_COOKIE_SECURE)"
cors="$(value CORS_ORIGINS)"
if $lan; then
  # LAN mode (docker-compose.lan.yml): plain HTTP, the overlay forces
  # SESSION_COOKIE_SECURE=false and the browser only talks to its own origin.
  warn "Local-network mode: plain HTTP without encryption. Use it only on a network you trust; the live camera preview and PWA install need HTTPS."
else
  if [[ "$secure" != "true" ]]; then
    fail "SESSION_COOKIE_SECURE must be true in production (the session cookie must only travel over HTTPS)."
  else
    pass "SESSION_COOKIE_SECURE=true."
  fi

  if [[ -z "$cors" ]]; then
    warn "CORS_ORIGINS is not set; the default only allows the local Vite dev server. Same-origin use through nginx works, but set it to your HTTPS origin, e.g. [\"https://budget.example.com\"]."
  elif [[ "$cors" == *"*"* ]]; then
    fail "CORS_ORIGINS must not contain *."
  elif [[ "$cors" == *"http://"* ]]; then
    fail "CORS_ORIGINS contains an http:// origin; use only your https:// origin."
  else
    pass "CORS_ORIGINS=$cors"
  fi
fi

domain="$(value DOMAIN)"
frontend_publish="$(value FRONTEND_PUBLISH)"
if $lan; then
  lan_publish="$(value LAN_PUBLISH)"
  pass "Local-network overlay: only ${lan_publish:-80} is published (Traefik, HTTP)."
elif [[ -n "$domain" ]]; then
  # Traefik mode (docker-compose.traefik.yml): only Traefik publishes a port.
  traefik_publish="$(value TRAEFIK_PUBLISH)"
  pass "DOMAIN=$domain (Traefik overlay; only ${traefik_publish:-443} is published)."
  if [[ -z "$(value ACME_EMAIL)" ]]; then
    fail "ACME_EMAIL is required with the Traefik overlay (Let's Encrypt account)."
  else
    pass "ACME_EMAIL is set."
  fi
  if [[ -n "$cors" && "$cors" != *"https://$domain"* ]]; then
    fail "CORS_ORIGINS does not include https://$domain."
  fi
  if [[ "$compose_file" != *docker-compose.traefik.yml* ]]; then
    warn "COMPOSE_FILE does not include docker-compose.traefik.yml; remember to pass -f docker-compose.yml -f docker-compose.traefik.yml on every command."
  fi
elif [[ -z "$frontend_publish" || "$frontend_publish" != 127.0.0.1:* ]]; then
  warn "FRONTEND_PUBLISH is '${frontend_publish:-8081}' (all interfaces). Behind a reverse proxy on the same host, use 127.0.0.1:8081 so plain HTTP is not exposed. Ignore this if your proxy reaches the container over the Docker network."
else
  pass "Frontend is only published on localhost ($frontend_publish)."
fi

profiles="$(value COMPOSE_PROFILES)"
updater_token="$(value UPDATER_TOKEN)"
if [[ ",$profiles," == *",updater,"* ]]; then
  if [[ ${#updater_token} -lt 32 ]]; then
    fail "The updater profile is on but UPDATER_TOKEN is missing or shorter than 32 characters (openssl rand -hex 32)."
  else
    pass "In-app updates enabled (UPDATER_TOKEN set)."
  fi
  budget_dir="$(value BUDGET_DIR)"
  if [[ -z "$budget_dir" ]]; then
    warn "BUDGET_DIR is not set; compose falls back to the directory you run it from. Set it to $PROJECT_ROOT."
  elif [[ "$budget_dir" != /* || ! -f "$budget_dir/docker-compose.yml" ]]; then
    fail "BUDGET_DIR must be the absolute path of this checkout ($PROJECT_ROOT)."
  fi
  warn "The updater container has the Docker socket (root-equivalent). Only the owner of the first household can trigger it."
elif [[ -n "$updater_token" ]]; then
  warn "UPDATER_TOKEN is set but the updater profile is off; add updater to COMPOSE_PROFILES to enable in-app updates."
fi

if [[ -z "$(value OPENROUTER_API_KEY)" ]]; then
  warn "OPENROUTER_API_KEY is empty: the receipt scanner will answer 501 (everything else works)."
else
  pass "OPENROUTER_API_KEY is set."
fi

echo
if [[ $errors -gt 0 ]]; then
  echo "$errors blocking problem(s), $warnings warning(s). Fix the ✗ items before deploying."
  exit 1
fi
echo "Ready to deploy ($warnings warning(s))."
