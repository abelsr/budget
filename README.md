<p align="center">
  <img src="docs/brand/isologo-isotipo-no-bg.png" alt="budget isotipo" height="100">
</p>

# budget

[![CI](https://github.com/abelsr/budget/actions/workflows/ci.yml/badge.svg)](https://github.com/abelsr/budget/actions/workflows/ci.yml)
[![Python 3.14](https://img.shields.io/badge/Python-3.14-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)

> **Your household's money, in one place.**

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="budget dashboard on desktop: household balance card, spending of the month by category, income vs. expenses for the last six months, and account balances" width="100%">
</p>

Self-hosted web app (PWA) for a family to track and understand their expenses
and income. Individual accounts per person that join a **household** via an
invitation link; the whole household shares accounts, categories, and
transactions.

- **Quick entry:** amount, category, account, and date in under 10 seconds.
- **AI receipt scanner:** photo → extraction → editable review → expense.
- **Recurring transactions:** rent, salary, or subscriptions are captured once
  (weekly or monthly) and generate themselves when the app is opened.
- **Attachments** per transaction (MinIO).
- **Monthly budgets:** a limit per expense category with traffic-light
  progress bars.
- **Dashboard:** household balance, spending of the month by category,
  income vs. expenses for the last six months, and balance per account.
- **Accounts:** debit and credit cards (statement and due dates), cash and
  savings, shared with the household or personal.
- **Reports:** any date range, by month and by category, exportable to CSV,
  XLSX, DOCX and PDF. **Savings goals** with progress.
- **MCP server with OAuth:** connect Claude or any MCP client and ask about
  your spending, budgets and goals, or log expenses by chat
  ([docs/mcp.md](docs/mcp.md)).
- **Guided onboarding** when creating the household, plus light/dark mode.

## Screenshots

Every screenshot uses a fictional demo household.

<p align="center">
  <img src="docs/screenshots/mobile.png" alt="Four phone screens: the dashboard, the transaction list grouped by day, the sheet to record an expense, and the dashboard in light mode" width="100%">
</p>
<p align="center"><sub>Mobile (installable PWA): dashboard, transactions, quick entry, and light mode.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/reports.png" alt="Reports page: net balance for the period, income and expenses per month, and spending per category"></td>
    <td width="50%"><img src="docs/screenshots/accounts.png" alt="Accounts page: household balance, debit and credit cards, cash and savings accounts"></td>
  </tr>
  <tr>
    <td align="center"><sub>Reports with CSV, XLSX, DOCX and PDF export</sub></td>
    <td align="center"><sub>Accounts and cards</sub></td>
  </tr>
</table>

<details>
<summary>Landing page</summary>
<p align="center">
  <img src="docs/screenshots/landing.png" alt="Public landing page with the one-line install command" width="100%">
</p>
</details>

## Brand

| Asset | File |
|---|---|
| Isotipo (mark) | [`docs/brand/isotipo.png`](docs/brand/isotipo.png) |
| Isólogo (mark + wordmark) | [`docs/brand/isologo.png`](docs/brand/isologo.png) |
| Brand sheet | [`docs/brand/imagen-de-marca.png`](docs/brand/imagen-de-marca.png) |
| Reference screens | [`docs/brand/pantallas-referencia.png`](docs/brand/pantallas-referencia.png) |

Design tokens and usage rules live in
[`docs/design-guidelines.md`](docs/design-guidelines.md).

## Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.14 + uv, FastAPI, SQLAlchemy, Alembic, JWT (Argon2) |
| Database | PostgreSQL (multi-tenant via `household_id`) |
| Storage | MinIO (S3) for attachments |
| AI | OpenRouter (async OpenAI SDK) for the receipt scanner |
| Frontend | React + Vite (TypeScript), Tailwind, TanStack Query, Recharts, Motion |
| Deployment | Docker Compose: nginx + FastAPI + PostgreSQL + MinIO |

## Starting the stack

```bash
cp .env.example .env        # define JWT_SECRET, MinIO, POSTGRES_PASSWORD (and OPENROUTER_API_KEY)
docker compose up -d --build
```

- Frontend: http://localhost:8081
- API (docs at `/docs`): http://localhost:8000
- MinIO console: http://localhost:9001

The backend applies Alembic migrations on startup (`backend/entrypoint.sh`), so an
empty database is ready to go on its own.

**Deploying to a server?** Run the interactive installer, `curl -fsSL https://raw.githubusercontent.com/abelsr/budget/main/scripts/install.sh | bash` (or `scripts/install.sh` from a clone; it installs into `/opt/services/budget` by default), or follow **[docs/deploy.md](docs/deploy.md)**. The bundled
Traefik publishes a single port, either HTTPS with your domain
(`docker-compose.traefik.yml`) or plain HTTP on a local network without a domain
(`docker-compose.lan.yml`). The guide also covers secrets, backups, monitoring
and upgrades. Run `scripts/preflight.sh` before the first `docker compose up`.

## Security configuration

This compose file is for a single-process self-host. Keep the backend and
database off the public network and terminate HTTPS at a reverse proxy before
exposing the frontend. Do not publish registration on plain HTTP.

- `JWT_SECRET` is **required**: `docker compose up` refuses to start without
  it, and the backend (`APP_ENV=production`) refuses to start with a value
  shorter than 32 bytes or the old development default. Generate one with
  `openssl rand -hex 32`. Changing it signs out every user.
- `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` are **required** in `.env`; the
  factory `minioadmin` credentials are rejected in production.
- Set `CORS_ORIGINS` to a JSON list containing only the exact HTTPS frontend
  origins, such as `["https://budget.example.com"]`. Do not use `*`: requests
  include credentials.
- Auth and ticket scanning are protected by process-local rate limits. Tune
  `AUTH_*_LIMIT`, `AUTH_*_WINDOW_SECONDS`, `TICKET_SCAN_LIMIT`, and
  `TICKET_SCAN_WINDOW_SECONDS` in `.env` if needed. They are not shared among
  multiple backend replicas; add a shared limiter before scaling horizontally.
- `MAX_MEMBERS_PER_HOUSEHOLD` and
  `MAX_ACTIVE_INVITATIONS_PER_HOUSEHOLD` default to 10 and 5. Checks are
  serialized with the household row, so concurrent invitations or joins cannot
  exceed them.
- User email addresses are stored with `email_verified=false`. There is no mail
  provider or verification flow in this self-host scope.

## Local development

```bash
cd backend  && uv sync && uv run alembic upgrade head && uv run fastapi dev
cd frontend && npm install && npm run dev
```

PostgreSQL is mandatory for local backend runtime and Alembic migrations. Set
`DATABASE_URL` in `backend/.env` from `backend/.env.example`; Vite proxies
`/api` to :8000. SQLite is used only by fast `create_all` unit tests.

## Tests and CI

```bash
cd backend  && uv run pytest      # 330+ tests (in-memory SQLite)
cd frontend && npm run build      # tsc -b + vite build
```

Migration tests need Postgres and are skipped without it:

```bash
docker run --rm -d --name pg-migtest -p 55432:5432 \
  -e POSTGRES_USER=budget -e POSTGRES_PASSWORD=budget -e POSTGRES_DB=budget postgres:17-alpine
cd backend && MIGRATIONS_TEST_DATABASE_URL=postgresql+psycopg://budget:budget@localhost:55432/postgres \
  uv run pytest tests/test_migrations.py
```

Every push to `main` and every pull request runs everything in GitHub Actions,
across 4 jobs: backend tests, frontend typecheck + build, `docker compose
build`, and migrations against real Postgres (schema == models, reversibility,
and that data survives the upgrade). See
[.github/workflows/ci.yml](.github/workflows/ci.yml).

## Backups

All household data lives in two Docker volumes. Losing them means losing
everything, with no third-party recourse:

| Volume | Contents | Backup artifact |
|---|---|---|
| `pgdata` | users, households, accounts, transactions, budgets | `backups/pg-<timestamp>.sql.gz` |
| `minio_data` | attachment files (receipt photos) | `backups/minio-<timestamp>.tar.gz` |

```bash
./scripts/backup.sh          # requires the `db` service to be running
```

The script dumps Postgres with `pg_dump --clean --if-exists`, archives the
MinIO volume with `tar`, and then deletes `*.gz` files older than 30 days.
Artifacts are written as `*.part` and renamed only on success, so an
interrupted run never leaves a truncated file that looks usable. After both
artifacts are written they are integrity-checked (`gzip -t` on the dump,
`tar -tzf` on the archive) so a corrupt file is reported, not counted as a
backup. Override `BACKUP_DIR`, `RETENTION_DAYS`, or `MINIO_VOLUME` via the
environment.

**Off-site copy.** Set `OFFSITE_DIR` to a directory on another machine (an
NFS mount, a second disk, a rsync-able path) and the script `rsync`s each
verified artifact there automatically after every successful backup. This is
the "off-site" step the previous manual `rsync` replaced; without it, the
backups are only as safe as the disk they sit on.

**Restore verification.** `scripts/verify-restore.sh` proves the latest dump
is actually restorable: it restores it into a throwaway `postgres:17-alpine`
container (built, used, destroyed) and compares per-table row counts against
the live database. Run it on a weekly cron; a green run means the backup
would survive a real restore.

`backups/` is in `.gitignore`. Keep a copy of `.env` somewhere safe too — it
holds `JWT_SECRET` and the MinIO credentials, and neither is in any backup
artifact.

### Automating it

The script runs **on the host** (it drives `docker compose exec` and
`docker run` itself), so it is scheduled with the host's `cron`. Nothing new
to install, the backups are owned by your user, and you get a real wall-clock
schedule:

```bash
crontab -e
# every day at 03:00 — take the backups
0 3 * * * /path/to/budget/scripts/backup.sh >> /path/to/budget/backups/backup.log 2>&1
# weekly, Monday 04:00 — prove the latest dump actually restores
0 4 * * 1 /path/to/budget/scripts/verify-restore.sh >> /path/to/budget/backups/verify-restore.log 2>&1
```

There is intentionally no compose service for this: a container that drives
the Docker CLI would need the host Docker socket mounted, which would give any
process in it control over the whole host. Host cron does the same job without
that trade-off.

### Restoring a backup

Verified end to end on 2026-07-26 against a throwaway stack with empty volumes.
Steps 1–2 assume you are starting from a fresh deployment; skip them to restore
over an existing one.

```bash
# 1. Bring up the stack. The backend applies Alembic migrations on startup, so
#    a "clean" stack already has the schema — this is why the dump is taken
#    with --clean --if-exists.
docker compose up -d --build

# 2. Pick the pair of artifacts to restore (both must share a timestamp).
TS=20260726-161247

# 3. Stop the services holding the data open.
docker compose stop backend minio

# 4. Restore Postgres.
gunzip -c "backups/pg-$TS.sql.gz" \
  | docker compose exec -T db psql -U budget -d budget -v ON_ERROR_STOP=1

# 5. Replace the MinIO volume contents. `budget_` is the compose project name;
#    it defaults to the directory name.
docker run --rm -i -v budget_minio_data:/data alpine \
  sh -c 'find /data -mindepth 1 -delete && tar xz -C /data' \
  < "backups/minio-$TS.tar.gz"

# 6. Start everything back up.
docker compose start minio backend
```

Then log in and confirm the dashboard shows the expected balances, the
transaction list is populated, and a receipt attachment opens.

### MinIO image

`minio/minio` stopped publishing images to Docker Hub (every tag now answers
`401`/`denied`, upstream issue
[minio/minio#21647](https://github.com/minio/minio/issues/21647)). The compose
file uses `chainguard/minio`, a signed rebuild of the upstream release
(`RELEASE.2026-09-22T19-25-18Z` at the time of writing), pinned by `sha256`
digest so a `docker compose up` always starts the same bytes. The image runs as
**non-root** (`65532:65532`) and ships `mc`, which is also its healthcheck
(`mc ready local`); `curl` is not installed there.

Because of the non-root switch, the compose file runs a `minio-init` one-shot
container (`chown -R 65532:65532 /data`) before MinIO starts, so a **fresh**
volume works with a plain `docker compose up -d`. On a volume written by the old
image, `minio-init` also fixes ownership, no manual step needed; if MinIO still
aborts with
`FATAL Unable to initialize backend: file access denied` (e.g. a volume mounted
with SELinux labels or read-only), re-own it by hand:

```bash
docker compose stop minio
docker run --rm -v budget_minio_data:/data alpine sh -c 'chown -R 65532:65532 /data'
docker compose up -d minio
```

Dependabot cannot track `image:` entries in `docker-compose.yml` (its `docker`
ecosystem only reads Dockerfiles), so this digest is bumped by hand: check what
`chainguard/minio:latest` points to, and if it is a newer release, update the
`@sha256:` and the comment above the `image:` line.

## Monitoring

The backend emits JSON logs to stdout. Every completed request includes a UUID
in both the log's `request_id` field and the response's `X-Request-ID` header;
use it to correlate a reported failure without logging request bodies. Keep
`LOG_LEVEL=INFO` in production. Set `LOG_LEVEL=DEBUG` only while diagnosing an
issue.

`/health` checks both the API and its PostgreSQL connection. Start the optional
local Uptime Kuma dashboard with:

```bash
docker compose --profile monitoring up -d uptime-kuma
```

Open `http://localhost:3001`, complete Kuma's initial setup, then create an
HTTP(s) monitor for `http://backend:8000/health` with a 60-second interval and
configure a notification provider (Telegram, Discord, or email). The port is
bound to localhost deliberately; access it through the host LAN, a reverse
proxy with authentication, or Tailscale. Verify it alerts after:

```bash
docker compose stop backend
```

Kuma cannot detect a full host or disk failure. Run the disk check from host
cron, pointing `DISK_PATH` at the mount that holds the Docker volumes when it
is not `/`. `DISK_ALERT_WEBHOOK` must accept a JSON POST, such as a Discord
webhook:

```bash
crontab -e
# every 15 minutes; alert when the filesystem is at least 85% full
*/15 * * * * DISK_ALERT_WEBHOOK=https://example.invalid/webhook /path/to/budget/scripts/check-disk.sh >> /path/to/budget/backups/disk-check.log 2>&1
```

Test the notification safely by lowering the threshold temporarily:

```bash
DISK_THRESHOLD_PERCENT=1 DISK_ALERT_WEBHOOK=https://example.invalid/webhook \
  ./scripts/check-disk.sh
```

For alerts when the entire host is unavailable, also configure an external
monitor such as Better Stack against the public HTTPS `/health` endpoint.

## Documentation

- **[docs/deploy.md](docs/deploy.md)** — production deployment, operations and pre-launch checklist.
- **[docs/mcp.md](docs/mcp.md)** — connect Claude and other assistants through the MCP server.
- **[docs/plan.md](docs/plan.md)** — product and architecture decisions, current status.
- **[docs/roadmap/](docs/roadmap/README.md)** — one file per pending item with scope, design, and acceptance criteria.
- **[backend/README.md](backend/README.md)** — endpoints, migration workflow, and structure.

## Contributing

All commits, pull requests, issues, and other repository communication
(titles, descriptions, comments, code comments) must be written in **English**,
using an **LLM-friendly format**:

- Clear, literal, unambiguous language — avoid idioms, sarcasm, or slang that
  don't translate well for automated tooling or code-review agents.
- Commit messages: imperative mood, concise summary line, optional body
  explaining the *why* rather than the *what*.
- PRs and issues: structured with explicit sections (e.g. `Summary`,
  `Changes`, `Test plan`) instead of free-form prose, so both humans and
  agents can parse them quickly.
