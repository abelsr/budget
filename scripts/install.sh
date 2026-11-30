#!/usr/bin/env bash
#
# Interactive installer for budget. It asks a few questions, writes .env,
# runs scripts/preflight.sh and starts the stack.
#
#   scripts/install.sh                     # from a clone of the repository
#   curl -fsSL https://raw.githubusercontent.com/abelsr/budget/main/scripts/install.sh | bash
#
# Run without a clone, it clones the repository into /opt/services/budget
# (override with BUDGET_INSTALL_DIR), creating the directory with sudo and
# handing it to the current user when needed. It never installs
# Docker, never touches the firewall and only edits the crontab if you say yes.
# An existing .env is backed up and its secrets are kept, so re-running it on a
# live install does not lock you out of the database.
#
# Everything lives in main(), called on the last line, so `curl | bash` parses
# the whole script before reading answers from the terminal.

set -euo pipefail

# Overridable for forks: BUDGET_REPO_URL, BUDGET_REPO_BRANCH.
REPO_URL="${BUDGET_REPO_URL:-https://github.com/abelsr/budget.git}"
REPO_BRANCH="${BUDGET_REPO_BRANCH:-main}"
INSTALL_DIR="${BUDGET_INSTALL_DIR:-/opt/services/budget}"
MIN_COMPOSE="2.24.4"

# ---------------------------------------------------------------- output ----
if [[ -t 1 ]]; then
  B=$'\e[1m'; D=$'\e[2m'; R=$'\e[31m'; G=$'\e[32m'; Y=$'\e[33m'; C=$'\e[36m'; N=$'\e[0m'
else
  B=""; D=""; R=""; G=""; Y=""; C=""; N=""
fi
say()   { printf '%s\n' "$*"; }
info()  { printf '%s\n' "${C}›${N} $*"; }
ok()    { printf '%s\n' "${G}✓${N} $*"; }
warn()  { printf '%s\n' "${Y}!${N} $*"; }
die()   { printf '%s\n' "${R}✗${N} $*" >&2; exit 1; }
title() { printf '\n%s\n' "${B}$*${N}"; }

# ----------------------------------------------------------------- input ----
# Answers come from the terminal even when the script itself arrives on stdin
# (curl | bash). BUDGET_INSTALL_STDIN=1 forces stdin (used by tests).
IN=/dev/stdin
pick_input() {
  if [[ "${BUDGET_INSTALL_STDIN:-}" == 1 || -t 0 ]]; then
    IN=/dev/stdin
  elif { : </dev/tty; } 2>/dev/null; then
    IN=/dev/tty
  else
    die "No terminal to ask questions on. Run the script directly: bash scripts/install.sh"
  fi
}

# ask VAR "Question" [default]. Internal names start with __ so they never
# shadow the caller's variable (printf -v would write to our local instead).
ask() {
  local __var=$1 __prompt=$2 __default=${3:-} __reply
  if [[ -n "$__default" ]]; then
    printf '%s %s ' "${B}?${N} $__prompt" "${D}[$__default]${N}"
  else
    printf '%s ' "${B}?${N} $__prompt"
  fi
  # EOF (Ctrl+D or a closed pipe) aborts instead of looping on validation.
  IFS= read -r __reply <"$IN" || { printf '\n'; die "Input closed before finishing; nothing was changed."; }
  [[ -t 0 || "$IN" == /dev/tty ]] || printf '\n'
  printf -v "$__var" '%s' "${__reply:-$__default}"
}

# ask_secret VAR "Question" (not echoed)
ask_secret() {
  local __var=$1 __prompt=$2 __reply
  printf '%s ' "${B}?${N} $__prompt"
  if [[ "$IN" == /dev/tty || -t 0 ]]; then
    IFS= read -rs __reply <"$IN" || { printf '\n'; die "Input closed before finishing; nothing was changed."; }
  else
    IFS= read -r __reply <"$IN" || die "Input closed before finishing; nothing was changed."
  fi
  printf '\n'
  printf -v "$__var" '%s' "$__reply"
}

# confirm "Question" y|n  → exit status
confirm() {
  local prompt=$1 default=${2:-y} reply hint="[Y/n]"
  [[ "$default" == n ]] && hint="[y/N]"
  while true; do
    ask reply "$prompt $hint"
    reply="$(printf '%s' "${reply:-$default}" | tr '[:upper:]' '[:lower:]')"
    case "$reply" in
      y|yes|s|si|sí) return 0 ;;
      n|no) return 1 ;;
      *) warn "Answer y or n." ;;
    esac
  done
}

# choose VAR "Question" default "option 1" "option 2" ...  → VAR = 1..n
choose() {
  local __var=$1 __prompt=$2 __default=$3; shift 3
  local __i=1 __pick
  say "${B}?${N} $__prompt"
  for option in "$@"; do say "  ${C}$__i)${N} $option"; __i=$((__i + 1)); done
  while true; do
    ask __pick "Choose an option" "$__default"
    if [[ "$__pick" =~ ^[0-9]+$ ]] && (( __pick >= 1 && __pick <= $# )); then
      printf -v "$__var" '%s' "$__pick"; return
    fi
    warn "Type a number from 1 to $#."
  done
}

# --------------------------------------------------------------- helpers ----
random_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'
  fi
}

version_ge() { # version_ge 2.29.1 2.24.4
  local -a a b
  IFS=. read -r -a a <<<"$1"
  IFS=. read -r -a b <<<"$2"
  for i in 0 1 2; do
    local x=${a[i]:-0} y=${b[i]:-0}
    x=${x%%[!0-9]*}; y=${y%%[!0-9]*}
    (( ${x:-0} > ${y:-0} )) && return 0
    (( ${x:-0} < ${y:-0} )) && return 1
  done
  return 0
}

port_in_use() {
  local port=$1
  if command -v ss >/dev/null 2>&1; then
    ss -Hltn "sport = :$port" 2>/dev/null | grep -q .
  elif command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
  else
    return 1
  fi
}

# True when another process (not this project's containers) holds the port.
port_taken() {
  port_in_use "$1" || return 1
  ! docker compose ps --format '{{.Publishers}}' 2>/dev/null | grep -q ":$1->"
}

lan_ip() {
  local ip=""
  if command -v ip >/dev/null 2>&1; then
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<NF;i++) if ($i=="src") print $(i+1)}' | head -n1)"
  fi
  if [[ -z "$ip" ]] && command -v ipconfig >/dev/null 2>&1; then
    ip="$(ipconfig getifaddr en0 2>/dev/null || true)"
  fi
  if [[ -z "$ip" ]] && command -v hostname >/dev/null 2>&1; then
    ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  fi
  printf '%s' "${ip:-<server-ip>}"
}

# env_get FILE KEY → last uncommented value, quotes stripped
env_get() {
  local line
  line="$(grep -E "^[[:space:]]*$2=" "$1" 2>/dev/null | tail -n 1 || true)"
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  printf '%s' "$line"
}

# ------------------------------------------------------------------ steps ----
check_prerequisites() {
  title "1. Requirements"
  command -v docker >/dev/null 2>&1 \
    || die "Docker is not installed. Install it from https://docs.docker.com/engine/install/ and run this script again."
  if ! docker info >/dev/null 2>&1; then
    die "Docker is not responding. Is it running? If it is a permissions problem, add your user to the docker group (sudo usermod -aG docker \$USER) and open a new session."
  fi
  ok "Docker is responding."

  local compose_version
  compose_version="$(docker compose version --short 2>/dev/null || true)"
  [[ -n "$compose_version" ]] || die "The docker compose plugin is missing (https://docs.docker.com/compose/install/)."
  version_ge "${compose_version#v}" "$MIN_COMPOSE" \
    || die "Docker Compose $compose_version is too old; $MIN_COMPOSE or newer is required."
  ok "Docker Compose $compose_version."
}

# Makes sure DIR exists and is writable by the current user. System paths such
# as /opt/services usually belong to root: create DIR with sudo and hand it to
# the current user, so the project, .env and backups are not owned by root.
prepare_dir() {
  local dir=$1 parent
  parent="$(dirname "$dir")"
  while [[ ! -d "$parent" ]]; do parent="$(dirname "$parent")"; done
  if [[ -d "$dir" && -w "$dir" ]] || { [[ ! -e "$dir" ]] && [[ -w "$parent" ]]; }; then
    mkdir -p "$dir"
    return
  fi
  command -v sudo >/dev/null 2>&1 \
    || die "No permission to write $dir and sudo is not available. Run as root or choose another directory."
  confirm "$dir needs administrator permissions. Create it with sudo and give it to $(id -un)?" y \
    || die "Choose a directory you can write to, e.g. $HOME/budget."
  sudo mkdir -p "$dir"
  sudo chown "$(id -u):$(id -g)" "$dir"
  ok "Created $dir (owner: $(id -un))."
}

locate_project() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
  if [[ -n "$here" && -f "$here/../docker-compose.yml" && -f "$here/preflight.sh" ]]; then
    PROJECT_ROOT="$(cd "$here/.." && pwd)"
  elif [[ -f docker-compose.yml && -f scripts/preflight.sh ]]; then
    PROJECT_ROOT="$(pwd)"
  else
    title "Download budget"
    command -v git >/dev/null 2>&1 || die "git is required to download the project."
    local target
    ask target "Where should budget be installed?" "$INSTALL_DIR"
    target="${target/#\~/$HOME}"
    [[ "$target" == /* ]] || target="$PWD/$target"
    if [[ -d "$target/.git" ]]; then
      info "There is already a copy in $target; using it."
    else
      if [[ -e "$target" && -n "$(ls -A "$target" 2>/dev/null)" ]]; then
        die "$target already exists and is not a copy of budget. Choose another directory."
      fi
      prepare_dir "$target"
      git clone --depth 1 --branch "$REPO_BRANCH" "$REPO_URL" "$target"
    fi
    PROJECT_ROOT="$(cd "$target" && pwd)"
  fi
  cd "$PROJECT_ROOT"
  ok "Project in $PROJECT_ROOT"
}

# Loads secrets from an existing .env (kept on reconfigure) and decides
# whether to reconfigure at all.
handle_existing_env() {
  RECONFIGURE=1
  OLD_JWT=""; OLD_PG=""; OLD_MINIO_USER=""; OLD_MINIO_PASS=""; OLD_OPENROUTER=""
  OLD_UPDATER_TOKEN=""; OLD_PROFILES=""
  if [[ -f .env ]]; then
    title "Existing configuration"
    local action=""
    choose action "Found a .env file. What should I do?" 1 \
      "Reconfigure (back it up and keep the current passwords)" \
      "Use it as is and just start" \
      "Exit without changing anything"
    case "$action" in
      2) RECONFIGURE=0 ;;
      3) say "Nothing changed."; exit 0 ;;
    esac
    OLD_JWT="$(env_get .env JWT_SECRET)"
    OLD_PG="$(env_get .env POSTGRES_PASSWORD)"
    OLD_MINIO_USER="$(env_get .env MINIO_ROOT_USER)"
    OLD_MINIO_PASS="$(env_get .env MINIO_ROOT_PASSWORD)"
    OLD_OPENROUTER="$(env_get .env OPENROUTER_API_KEY)"
    OLD_UPDATER_TOKEN="$(env_get .env UPDATER_TOKEN)"
    OLD_PROFILES="$(env_get .env COMPOSE_PROFILES)"
  fi
}

ask_mode() {
  title "2. How will you use it?"
  choose MODE "Choose the installation type" 1 \
    "Domain with HTTPS: Traefik + Let's Encrypt, only port 443" \
    "Local network, no domain: HTTP on a single port, for your home only" \
    "Behind my own proxy (Caddy, nginx...): publish on 127.0.0.1"

  case "$MODE" in
    1)
      while true; do
        ask DOMAIN "Domain (it must already point to this server)" "$(env_get .env DOMAIN)"
        DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN%%/*}"
        [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$ ]] && break
        warn "Type only the domain, for example budget.example.com."
      done
      while true; do
        ask ACME_EMAIL "E-mail for Let's Encrypt (certificate notices)" "$(env_get .env ACME_EMAIL)"
        [[ "$ACME_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] && break
        warn "That e-mail does not look valid."
      done
      PORT=443
      if port_taken 443; then
        warn "Port 443 is already in use on this machine. Free it (another proxy?) before starting."
      fi
      URL="https://$DOMAIN"
      ;;
    2)
      while true; do
        ask PORT "Port for the app" "$(env_get .env LAN_PUBLISH | sed 's/.*://' | grep . || echo 80)"
        if [[ ! "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
          warn "Type a port number (1-65535)."
        elif port_taken "$PORT"; then
          warn "Port $PORT is already in use. Choose another one (for example 8080)."
        else
          break
        fi
      done
      local ip
      ip="$(lan_ip)"
      URL="http://$ip"; [[ "$PORT" == 80 ]] || URL="$URL:$PORT"
      warn "No HTTPS: use it only on your network and do not forward this port to the internet on your router."
      ;;
    3)
      while true; do
        ask DOMAIN "Public domain your proxy serves the app on" "$(env_get .env DOMAIN)"
        DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%%/*}"
        [[ -n "$DOMAIN" ]] && break
      done
      ask PORT "Local port your proxy will point to" "8081"
      URL="https://$DOMAIN"
      ;;
  esac
}

ask_options() {
  title "3. Options"
  if [[ -n "$OLD_OPENROUTER" ]]; then
    OPENROUTER="$OLD_OPENROUTER"
    ok "Keeping your OpenRouter API key."
  elif confirm "Enable the AI receipt scanner? It needs an OpenRouter API key (https://openrouter.ai/keys)" n; then
    ask_secret OPENROUTER "OpenRouter API key (hidden):"
  else
    OPENROUTER=""
  fi

  say "In-app updates add an ${B}Actualizar${N} button in Ajustes → Servidor for the owner of the first household."
  say "${D}They run a small container with access to the Docker socket, which is equivalent to root on this server.${N}"
  local updates_default=n
  [[ "$OLD_PROFILES" == *updater* ]] && updates_default=y
  if confirm "Enable one-click updates from the app?" "$updates_default"; then
    UPDATES=1
    UPDATER_TOKEN="${OLD_UPDATER_TOKEN:-$(random_hex 32)}"
  else
    UPDATES=0
  fi

  JWT="${OLD_JWT:-$(random_hex 32)}"
  PG="${OLD_PG:-}"
  if [[ -z "$PG" ]]; then
    local project volume
    project="$(basename "$PROJECT_ROOT" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')"
    volume="${project}_pgdata"
    if docker volume inspect "$volume" >/dev/null 2>&1; then
      warn "A database already exists ($volume). Postgres keeps the password it was created with."
      ask PG "Current Postgres password (versions before v1 used 'budget')" "budget"
    else
      PG="$(random_hex 16)"
    fi
  fi
  MINIO_USER="${OLD_MINIO_USER:-budget}"
  MINIO_PASS="${OLD_MINIO_PASS:-$(random_hex 16)}"
  if [[ -n "$OLD_JWT" ]]; then ok "Keeping the current passwords and keys."; else ok "Generated random keys and passwords."; fi
}

write_env() {
  local tmp
  tmp="$(mktemp)"
  if [[ -f .env ]]; then
    BACKUP=".env.bak.$(date +%Y%m%d-%H%M%S)"
    cp -p .env "$BACKUP"
  fi

  # Start from the documented template, drop any active line we manage and
  # append our values at the end.
  local managed='JWT_SECRET|POSTGRES_PASSWORD|MINIO_ROOT_USER|MINIO_ROOT_PASSWORD|OPENROUTER_API_KEY|COMPOSE_FILE|COMPOSE_PROFILES|DOMAIN|ACME_EMAIL|LAN_PUBLISH|TRAEFIK_PUBLISH|FRONTEND_PUBLISH|SESSION_COOKIE_SECURE|CORS_ORIGINS|UPDATER_TOKEN|BUDGET_DIR'
  grep -Ev "^[[:space:]]*($managed)=" .env.example >"$tmp"
  {
    printf '\n# ---------------------------------------------------------------------------\n'
    printf '# Generated by scripts/install.sh on %s\n' "$(date '+%Y-%m-%d %H:%M')"
    printf '# ---------------------------------------------------------------------------\n'
    printf 'JWT_SECRET=%s\n' "$JWT"
    printf 'POSTGRES_PASSWORD=%s\n' "$PG"
    printf 'MINIO_ROOT_USER=%s\n' "$MINIO_USER"
    printf 'MINIO_ROOT_PASSWORD=%s\n' "$MINIO_PASS"
    printf 'OPENROUTER_API_KEY=%s\n' "$OPENROUTER"
    # Keep other profiles (e.g. monitoring) and toggle only "updater".
    local profiles
    profiles="$(printf '%s' "$OLD_PROFILES" | tr ',' '\n' | grep -v -x -e updater -e '' | paste -sd, - || true)"
    if [[ "$UPDATES" == 1 ]]; then
      profiles="${profiles:+$profiles,}updater"
      printf 'UPDATER_TOKEN=%s\n' "$UPDATER_TOKEN"
      printf 'BUDGET_DIR=%s\n' "$PROJECT_ROOT"
    fi
    [[ -n "$profiles" ]] && printf 'COMPOSE_PROFILES=%s\n' "$profiles"
    case "$MODE" in
      1)
        printf 'COMPOSE_FILE=docker-compose.yml:docker-compose.traefik.yml\n'
        printf 'DOMAIN=%s\n' "$DOMAIN"
        printf 'ACME_EMAIL=%s\n' "$ACME_EMAIL"
        printf 'SESSION_COOKIE_SECURE=true\n'
        printf 'CORS_ORIGINS=["https://%s"]\n' "$DOMAIN"
        ;;
      2)
        printf 'COMPOSE_FILE=docker-compose.yml:docker-compose.lan.yml\n'
        printf 'LAN_PUBLISH=%s\n' "$PORT"
        ;;
      3)
        printf 'FRONTEND_PUBLISH=127.0.0.1:%s\n' "$PORT"
        printf 'SESSION_COOKIE_SECURE=true\n'
        printf 'CORS_ORIGINS=["https://%s"]\n' "$DOMAIN"
        ;;
    esac
  } >>"$tmp"
  mv "$tmp" .env
  chmod 600 .env
  ok "Saved the configuration to .env (readable only by you)${BACKUP:+; the previous one is in $BACKUP}."
}

summary() {
  title "Summary"
  case "$MODE" in
    1) say "  Mode:        domain with HTTPS (Traefik, port 443)"; say "  Address:     ${B}$URL${N}" ;;
    2) say "  Mode:        local network (HTTP, port $PORT)"; say "  Address:     ${B}$URL${N}" ;;
    3) say "  Mode:        behind your proxy → 127.0.0.1:$PORT"; say "  Address:     ${B}$URL${N} (once your proxy points to 127.0.0.1:$PORT)" ;;
  esac
  say "  Directory:   $PROJECT_ROOT"
  say "  AI scanner:  $([[ -n "$OPENROUTER" ]] && echo enabled || echo disabled)"
  say "  App updates: $([[ "$UPDATES" == 1 ]] && echo "enabled (Ajustes → Servidor)" || echo disabled)"
}

# Sets STARTED=1 when the stack is up. Not called from an `if`: bash disables
# errexit inside functions used as a condition, so failures are checked here.
start_stack() {
  STARTED=0
  title "4. Checks"
  scripts/preflight.sh \
    || die "The checks found problems. Fix .env and run the installer again."

  title "5. Start"
  if ! confirm "Build and start budget now? (the first time takes a few minutes)" y; then
    say "Whenever you are ready: cd $PROJECT_ROOT && docker compose up -d --build --wait"
    return 0
  fi
  docker compose up -d --build --wait \
    || die "Could not start budget. Check the error above and docker compose logs, then run the installer again."
  ok "budget is running."
  docker compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
  STARTED=1
}

offer_backups() {
  command -v crontab >/dev/null 2>&1 || return 0
  if crontab -l 2>/dev/null | grep -q "$PROJECT_ROOT/scripts/backup.sh"; then
    ok "Nightly backups were already scheduled."
    return 0
  fi
  title "6. Backups"
  if confirm "Schedule a nightly backup at 03:00 and its verification at 03:30 (crontab)?" y; then
    mkdir -p "$PROJECT_ROOT/backups"
    {
      crontab -l 2>/dev/null || true
      printf '0 3 * * * %s/scripts/backup.sh >> %s/backups/backup.log 2>&1\n' "$PROJECT_ROOT" "$PROJECT_ROOT"
      printf '30 3 * * * %s/scripts/verify-restore.sh >> %s/backups/verify.log 2>&1\n' "$PROJECT_ROOT" "$PROJECT_ROOT"
    } | crontab -
    ok "Backups scheduled in $PROJECT_ROOT/backups. Copy that directory off the server regularly."
  else
    say "You can schedule them later; the commands are in docs/deploy.md."
  fi
}

finish() {
  title "Done"
  say "Open ${B}$URL${N}, choose ${B}Crear cuenta${N} (create account) and set up your household."
  [[ "$MODE" == 1 ]] && say "${D}The first certificate can take a minute. If it does not arrive: docker compose logs traefik${N}"
  [[ "$MODE" == 3 ]] && say "${D}Point your proxy at 127.0.0.1:$PORT with HTTPS (examples in docs/deploy.md).${N}"
  say ""
  say "Useful commands (from $PROJECT_ROOT):"
  say "  docker compose ps                          status"
  say "  docker compose logs -f backend             logs"
  say "  scripts/install.sh                         change the configuration"
  if [[ "${UPDATES:-0}" == 1 ]]; then
    say "  Ajustes → Servidor → Actualizar             update (from the app)"
  fi
  say "  git pull && docker compose up -d --build   update (by hand)"
}

main() {
  pick_input
  say "${B}budget${N} · installer"
  say "${D}I will ask a few questions, write .env and start the app. Ctrl+C to quit.${N}"
  check_prerequisites
  locate_project
  handle_existing_env
  if [[ "$RECONFIGURE" == 1 ]]; then
    ask_mode
    ask_options
    summary
    confirm "Save this configuration?" y || { say "Nothing changed."; exit 0; }
    write_env
  else
    MODE=2; URL="(the address configured in .env)"
    [[ "$(env_get .env COMPOSE_PROFILES)" == *updater* ]] && UPDATES=1
    local origin
    origin="$(env_get .env CORS_ORIGINS | grep -oE 'https://[^"]+' | head -n 1 || true)"
    [[ -n "$origin" ]] && URL="$origin"
    [[ -n "$(env_get .env DOMAIN)" ]] && { MODE=1; URL="https://$(env_get .env DOMAIN)"; }
    if [[ "$(env_get .env COMPOSE_FILE)" == *lan.yml* ]]; then
      local p; p="$(env_get .env LAN_PUBLISH)"; p="${p##*:}"
      URL="http://$(lan_ip)"; [[ "${p:-80}" == 80 ]] || URL="$URL:$p"
    fi
  fi
  start_stack
  if [[ "$STARTED" == 1 ]]; then
    offer_backups
    finish
  fi
}

main "$@"
