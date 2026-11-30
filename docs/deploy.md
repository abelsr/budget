# Deploying budget (v1)

This guide takes a fresh Linux server to a running, backed-up instance. It
assumes Docker Engine with the compose plugin (2.24.4+) and one of:

- **A domain** pointing at the server (an `A`/`AAAA` record such as
  `budget.example.com`) and port 443 open: HTTPS with Let's Encrypt
  (section 3, option A).
- **A local network only**, no domain: plain HTTP on one port for the devices
  at home (section 3, option B).

Architecture in production:

```
browser ──HTTPS :443──▶ reverse proxy (bundled Traefik / Caddy / Dokploy)
                     │  terminates TLS, adds X-Forwarded-For / -Proto
                     ▼
                   frontend (nginx, :8080 in the container)
                     │  /api/* ──▶ backend (FastAPI, :8000, compose network only)
                     ▼                 ├─▶ db (Postgres, compose network only)
                  static SPA           └─▶ minio (attachments, compose network only)
```

Only the reverse proxy is reachable from the internet. The backend, Postgres
and MinIO never are.

## Quick install

`scripts/install.sh` walks through the steps below interactively. It checks
Docker and Compose, asks for the mode (domain with HTTPS, local network, or
your own proxy), generates the secrets, writes `.env` (mode 600), runs the
preflight, starts the stack and offers to schedule the nightly backups.

```bash
curl -fsSL https://raw.githubusercontent.com/abelsr/budget/main/scripts/install.sh | bash
# or, from a clone:
scripts/install.sh
```

Without a clone it asks where to clone the repository. The default is
`/opt/services/budget`; when your user cannot write there, it offers to create
the directory with `sudo` and hands it to you, so the project, `.env` and
backups are not owned by root. Set `BUDGET_INSTALL_DIR` to change the default.
Running it again on a live install backs up `.env` (`.env.bak.<date>`) and
keeps the existing passwords, so the database stays reachable. It never
installs Docker, touches the firewall, or edits the crontab without asking.
Forks can set `BUDGET_REPO_URL` and `BUDGET_REPO_BRANCH`.

The rest of this guide is the manual path and the reference for what the
installer does.

## 1. Configure `.env`

```bash
sudo mkdir -p /opt/services/budget && sudo chown "$USER": /opt/services/budget
git clone https://github.com/abelsr/budget.git /opt/services/budget
cd /opt/services/budget
cp .env.example .env
```

Fill in at least:

| Variable | Value |
|---|---|
| `JWT_SECRET` | `openssl rand -hex 32` |
| `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` | your own; password ≥ 16 chars (`openssl rand -hex 16`) |
| `POSTGRES_PASSWORD` | `openssl rand -hex 16` (required; only applied when the volume is first created) |
| `SESSION_COOKIE_SECURE` | `true` (not needed on a local network, option B) |
| `CORS_ORIGINS` | `["https://budget.example.com"]` |
| `FRONTEND_PUBLISH` | `127.0.0.1:8081` with Caddy on the same host (ignored with the Traefik overlay) |
| `DOMAIN` / `ACME_EMAIL` | only with the bundled Traefik over HTTPS (section 3, option A) |
| `LAN_PUBLISH` | only on a local network without a domain (section 3, option B) |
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

With the bundled Traefik (section 3, options A and B), configure its variables
first and check `https://<DOMAIN>/api/health` (or `http://<server-ip>/api/health`
on a local network) instead; port 8081 is not published.

The backend applies Alembic migrations on every start (`backend/entrypoint.sh`).

## 3. Put a proxy in front

### Option A: bundled Traefik (recommended, one public port)

`docker-compose.traefik.yml` adds Traefik and removes every other published
port. The only port the host publishes is 443. Let's Encrypt issues the
certificate through the TLS-ALPN-01 challenge, which also runs on 443, so port
80 can stay closed.

Add to `.env`:

```bash
COMPOSE_FILE=docker-compose.yml:docker-compose.traefik.yml
DOMAIN=budget.example.com
ACME_EMAIL=you@example.com
CORS_ORIGINS=["https://budget.example.com"]
SESSION_COOKIE_SECURE=true
```

`COMPOSE_FILE` makes every plain `docker compose ...` command (including the
backup scripts) use both files. Then:

```bash
scripts/preflight.sh
docker compose up -d --build --wait
docker compose ps        # only traefik shows a host port: 0.0.0.0:443->443/tcp
curl -fsS https://budget.example.com/api/health
```

Notes:

- The DNS record must point at the server before the first start; otherwise
  the challenge fails and Traefik serves its self-signed default certificate.
  It retries on its own; `docker compose logs traefik` shows the ACME errors.
- To test without consuming Let's Encrypt rate limits, set
  `ACME_CA_SERVER=https://acme-staging-v02.api.letsencrypt.org/directory`,
  then remove it and run `docker compose rm -sf traefik && docker volume rm <project>_letsencrypt`
  before the real start.
- `http://` is not served. HSTS (one year) makes browsers go straight to
  `https://` after the first visit. If you want an `http://` → `https://`
  redirect, publish port 80 as well and add a `web` entrypoint with
  `--entrypoints.web.http.redirections.entrypoint.to=websecure`.
- The MinIO console and the backend have no host port. Use
  `docker compose exec` for maintenance, and an SSH tunnel for Uptime Kuma
  (`127.0.0.1:3001`).
- Traefik reads the Docker socket (read-only) to discover the frontend's labels.
- Requires Docker Compose 2.24.4 or newer (`!reset` in the overlay).

### Option B: local network, no domain (one port, plain HTTP)

For a home server that only the devices on your network use (a NAS, a mini PC,
a Raspberry Pi). `docker-compose.lan.yml` adds Traefik on a single HTTP port
and removes every other published port. It needs no domain and no
certificate, and it answers on any host name or IP (`http://192.168.1.50`,
`http://nas.local`).

Add to `.env` (instead of the option A variables):

```bash
COMPOSE_FILE=docker-compose.yml:docker-compose.lan.yml
LAN_PUBLISH=80        # or another port, e.g. 8080
```

`SESSION_COOKIE_SECURE` and `CORS_ORIGINS` are not needed: the overlay forces
`SESSION_COOKIE_SECURE=false` (a Secure cookie is dropped over HTTP), and the
browser only talks to its own origin. Then:

```bash
scripts/preflight.sh
docker compose up -d --build --wait
docker compose ps        # only traefik shows a host port: 0.0.0.0:80->80/tcp
curl -fsS http://127.0.0.1/api/health
```

Give the server a fixed IP (a DHCP reservation in your router) so the address
does not change. What you give up without HTTPS:

- Traffic is not encrypted. Use it only on a network you trust, and **never
  forward the port to the internet from your router**. For access from outside,
  use a VPN (WireGuard, Tailscale) or option A.
- Browsers block the live camera preview. The receipt scanner still works
  through **Elegir una imagen**, which on a phone opens the camera app.
- The app cannot be installed as a PWA and does not cache itself for offline
  use (service workers need HTTPS). It works normally in the browser.

Do not combine this overlay with `docker-compose.traefik.yml`. To move to a
domain later, switch `COMPOSE_FILE` to option A and add its variables; the data
volumes stay the same.

### Option C: Caddy on the same host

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

### Option D: an existing Traefik / Dokploy

Do not use `docker-compose.traefik.yml` here. Attach the `frontend` service to the proxy's Docker network, route the domain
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
0 3 * * * /opt/services/budget/scripts/backup.sh >> /opt/services/budget/backups/backup.log 2>&1
30 3 * * * /opt/services/budget/scripts/verify-restore.sh >> /opt/services/budget/backups/verify.log 2>&1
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

**Updating from the app** (optional)

With the `updater` compose profile on, the owner of the **first household** on
the server sees **Ajustes → Servidor**: the installed version, the pending
changes, and an **Actualizar** button. Nobody else sees the section.

Pressing it runs, in order: `git fetch`, `scripts/backup.sh`,
`git merge --ff-only` and `docker compose up -d --build --wait`. The app is
unavailable for about a minute while the containers restart; the page follows
the progress, shows the log if something fails, and offers to reload into the
new version at the end. The updater also checks for new versions every 6 hours.

Enable it with `scripts/install.sh` (it asks), or by hand in `.env`:

```bash
COMPOSE_PROFILES=updater            # keep other profiles, e.g. monitoring,updater
UPDATER_TOKEN=<openssl rand -hex 32>
BUDGET_DIR=/opt/services/budget     # absolute path of this checkout
```

Then `docker compose up -d --build`.

How it works and what it can do:

- The `updater` container mounts `/var/run/docker.sock`, which is
  **equivalent to root on the host**, and the checkout at the same absolute
  path as on the host, so compose resolves paths, bind mounts and the project
  name exactly as when you run it by hand.
- It publishes no port. It only answers the backend over the compose network,
  and every request needs `UPDATER_TOKEN`. The backend only relays requests
  from the instance admin.
- Git runs as the owner of the checkout, so `.git` never ends up owned by
  root, and the backups it creates are handed back to that user.
- The merge is fast-forward only. If the server's checkout has its own commits
  or edits, the update stops before touching the running app and the page says
  so; resolve it with `git status` and update by hand.
- If the update changes the updater itself, a short-lived sibling container
  recreates it after the update finishes.
- To turn it off, remove `updater` from `COMPOSE_PROFILES` and run
  `docker compose --profile updater rm -sf updater`.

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
- [ ] `https://budget.example.com` loads with a valid certificate; `http://` redirects to `https://` (or is closed, with the bundled Traefik).
- [ ] Login works; after logging in, the browser shows the session cookie marked `Secure`.
- [ ] Only 443 (plus 80 if you added the redirect, and SSH) is open: `ss -tlnp`, plus a port scan from outside.
- [ ] A receipt photo can be attached and opened; the camera opens in the scanner (HTTPS only).
- [ ] The nightly backup ran, `verify-restore.sh` passed, and a copy exists off the server.
- [ ] The uptime monitor alerts when `/api/health` fails (stop the backend briefly to test it).
- [ ] `reset-password` was tried once with a throwaway account.
- [ ] If in-app updates are on: Ajustes → Servidor shows the version for the first household's owner only.
