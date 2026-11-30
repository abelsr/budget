# Deploying budget (v1)

This guide takes a fresh Linux server to a running, backed-up instance served
over HTTPS. It assumes Docker Engine with the compose plugin, a domain name
pointing at the server (an `A`/`AAAA` record such as `budget.example.com`), and
ports 80 and 443 open.

Architecture in production:

```
browser ──HTTPS──▶ reverse proxy (Caddy / Traefik / Dokploy)
                     │  terminates TLS, adds X-Forwarded-For / -Proto
                     ▼
                   frontend (nginx, :8080 in the container)
                     │  /api/* ──▶ backend (FastAPI, :8000, compose network only)
                     ▼                 ├─▶ db (Postgres, compose network only)
                  static SPA           └─▶ minio (attachments, compose network only)
```

Only the reverse proxy is reachable from the internet. The backend, Postgres
and MinIO never are.

## 1. Configure `.env`

```bash
git clone https://github.com/abelsr/budget.git && cd budget
cp .env.example .env
```

Fill in at least:

| Variable | Value |
|---|---|
| `JWT_SECRET` | `openssl rand -hex 32` |
| `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` | your own; password ≥ 16 chars (`openssl rand -hex 16`) |
| `POSTGRES_PASSWORD` | `openssl rand -hex 16` (required; only applied when the volume is first created) |
| `SESSION_COOKIE_SECURE` | `true` |
| `CORS_ORIGINS` | `["https://budget.example.com"]` |
| `FRONTEND_PUBLISH` | `127.0.0.1:8081` when the proxy runs on the same host |
| `OPENROUTER_API_KEY` | optional; without it the receipt scanner answers 501 |

Then run the check. It must end with "Ready to deploy":

```bash
scripts/preflight.sh
```

## 2. Start the stack

```bash
docker compose up -d --build
docker compose ps          # db, minio, backend and frontend should be healthy
curl -fsS http://127.0.0.1:8081/api/health
```

The backend applies Alembic migrations on every start (`backend/entrypoint.sh`).

## 3. Put HTTPS in front

### Option A: Caddy on the same host (simplest)

`/etc/caddy/Caddyfile`:

```
budget.example.com {
    encode zstd gzip
    header Strict-Transport-Security "max-age=31536000; includeSubDomains"
    reverse_proxy 127.0.0.1:8081
}
```

Caddy obtains and renews the certificate automatically and sends
`X-Forwarded-For` and `X-Forwarded-Proto`.

### Option B: Traefik / Dokploy

Attach the `frontend` service to the proxy's Docker network, route the domain
to container port `8080`, enable Let's Encrypt, and add an HSTS header
middleware. In this setup you can remove the `ports:` entry of `frontend`
entirely, because the proxy reaches it over the Docker network.

### Why the client IP matters

Login, registration and refresh are rate-limited per client IP. The chain that
preserves the real IP is:

1. The proxy sets `X-Forwarded-For`.
2. nginx (`frontend/nginx.conf`) trusts that header only from private and
   loopback ranges (`set_real_ip_from`) and forwards a single, overwritten
   `X-Forwarded-For` to the backend.
3. uvicorn runs with `--proxy-headers --forwarded-allow-ips` (`FORWARDED_ALLOW_IPS`).

If your proxy reaches nginx from a public IP (not in 10/8, 172.16/12,
192.168/16 or 127.0.0.1), add its address to `set_real_ip_from`. Otherwise
every user shares one rate-limit bucket.

## 4. First account

Open `https://budget.example.com`, choose **Crear cuenta**, and create the
household. Invite the rest of the family from **Ajustes → Miembros del hogar**.

## 5. Backups (do not skip)

```bash
crontab -e
# Nightly backup at 03:00, then verify the latest dump by restoring it into a scratch container.
0 3 * * * /opt/budget/scripts/backup.sh >> /opt/budget/backups/backup.log 2>&1
30 3 * * * /opt/budget/scripts/verify-restore.sh >> /opt/budget/backups/verify.log 2>&1
```

- Copy `backups/` off the server, for example with `rclone sync` or `restic` to
  object storage. A backup on the same disk does not survive a disk failure.
- Before announcing the instance, run `scripts/verify-restore.sh` once by hand
  and read its output.
- The restore procedure is in the root README ("Restoring a backup").

## 6. Monitoring

- Uptime: `docker compose --profile monitoring up -d uptime-kuma`, open it
  through an SSH tunnel (`ssh -L 3001:127.0.0.1:3001 server`), and add an HTTP
  monitor for `https://budget.example.com/api/health` with a notification
  channel. An external monitor (for example Better Stack) also works.
- Disk: schedule `scripts/check-disk.sh` with `DISK_ALERT_WEBHOOK` set.

## 7. Day-two operations

**Update to a new version**

```bash
scripts/backup.sh
git pull
docker compose up -d --build
docker compose ps
```

**Reset a forgotten password** (there is no e-mail flow in v1):

```bash
docker compose exec backend python -m app.cli reset-password someone@example.com
```

It prints a new temporary password once and signs that user out everywhere.
Share it privately; the user can change it from **Ajustes → Mi cuenta**.

**Upgrading an install from before v1**: `POSTGRES_PASSWORD` is now required.
Older volumes were created with the password `budget`, so set
`POSTGRES_PASSWORD=budget` in `.env` before `docker compose up`, then rotate it
as described below.

**Rotate secrets**

- `JWT_SECRET`: change it in `.env` and run `docker compose up -d backend`.
  Everyone is signed out.
- `POSTGRES_PASSWORD` on an existing volume: first run
  `docker compose exec db psql -U budget -c "ALTER USER budget PASSWORD '<new>'"`,
  then update `.env` and restart the backend.

**Logs**: `docker compose logs -f backend` (JSON, one event per line).

## Pre-launch checklist

- [ ] `scripts/preflight.sh` ends with "Ready to deploy".
- [ ] `https://budget.example.com` loads with a valid certificate; `http://` redirects to `https://`.
- [ ] Login works; after logging in, the browser shows the session cookie marked `Secure`.
- [ ] Only ports 80/443 (and SSH) are open: `ss -tlnp`, plus a port scan from outside.
- [ ] A receipt photo can be attached and opened; the camera opens in the scanner (HTTPS only).
- [ ] The nightly backup ran, `verify-restore.sh` passed, and a copy exists off the server.
- [ ] The uptime monitor alerts when `/api/health` fails (stop the backend briefly to test it).
- [ ] `reset-password` was tried once with a throwaway account.
