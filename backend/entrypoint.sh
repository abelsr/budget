#!/bin/sh
# Migra la base y arranca la API. Compose garantiza que Postgres esté listo
# (`depends_on: db: condition: service_healthy`), así que no hace falta retry.
set -e

/app/.venv/bin/python -m app.db_bootstrap

log_level=$(printf '%s' "${LOG_LEVEL:-info}" | tr '[:upper:]' '[:lower:]')
# --proxy-headers: detrás de nginx, request.client.host sería siempre la IP de
# nginx y todos los usuarios compartirían el mismo contador del rate limit.
# Con esto uvicorn toma la IP de X-Forwarded-For (que nginx fija tras su
# módulo realip) solo cuando la petición viene de FORWARDED_ALLOW_IPS.
exec /app/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --log-level "$log_level" \
    --proxy-headers --forwarded-allow-ips "${FORWARDED_ALLOW_IPS:-127.0.0.1}" "$@"
