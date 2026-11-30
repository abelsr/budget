#!/usr/bin/env bash
#
# Interactive installer for budget. It asks a few questions, writes .env,
# runs scripts/preflight.sh and starts the stack.
#
#   scripts/install.sh                     # from a clone of the repository
#   curl -fsSL https://raw.githubusercontent.com/abelsr/budget/main/scripts/install.sh | bash
#
# Run without a clone, it clones the repository first. It never installs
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
    die "No hay una terminal para preguntar. Ejecuta el script directamente: bash scripts/install.sh"
  fi
}

# ask VAR "Pregunta" [default]. Internal names start with __ so they never
# shadow the caller's variable (printf -v would write to our local instead).
ask() {
  local __var=$1 __prompt=$2 __default=${3:-} __reply
  if [[ -n "$__default" ]]; then
    printf '%s %s ' "${B}?${N} $__prompt" "${D}[$__default]${N}"
  else
    printf '%s ' "${B}?${N} $__prompt"
  fi
  # EOF (Ctrl+D or a closed pipe) aborts instead of looping on validation.
  IFS= read -r __reply <"$IN" || { printf '\n'; die "Se cerró la entrada antes de terminar; no cambié nada."; }
  [[ -t 0 || "$IN" == /dev/tty ]] || printf '\n'
  printf -v "$__var" '%s' "${__reply:-$__default}"
}

# ask_secret VAR "Pregunta" (not echoed)
ask_secret() {
  local __var=$1 __prompt=$2 __reply
  printf '%s ' "${B}?${N} $__prompt"
  if [[ "$IN" == /dev/tty || -t 0 ]]; then
    IFS= read -rs __reply <"$IN" || { printf '\n'; die "Se cerró la entrada antes de terminar; no cambié nada."; }
  else
    IFS= read -r __reply <"$IN" || die "Se cerró la entrada antes de terminar; no cambié nada."
  fi
  printf '\n'
  printf -v "$__var" '%s' "$__reply"
}

# confirm "Pregunta" y|n  → exit status
confirm() {
  local prompt=$1 default=${2:-y} reply hint="[S/n]"
  [[ "$default" == n ]] && hint="[s/N]"
  while true; do
    ask reply "$prompt $hint"
    reply="$(printf '%s' "${reply:-$default}" | tr '[:upper:]' '[:lower:]')"
    case "$reply" in
      s|si|sí|y|yes) return 0 ;;
      n|no) return 1 ;;
      *) warn "Responde s o n." ;;
    esac
  done
}

# choose VAR "Pregunta" default "opción 1" "opción 2" ...  → VAR = 1..n
choose() {
  local __var=$1 __prompt=$2 __default=$3; shift 3
  local __i=1 __pick
  say "${B}?${N} $__prompt"
  for option in "$@"; do say "  ${C}$__i)${N} $option"; __i=$((__i + 1)); done
  while true; do
    ask __pick "Elige una opción" "$__default"
    if [[ "$__pick" =~ ^[0-9]+$ ]] && (( __pick >= 1 && __pick <= $# )); then
      printf -v "$__var" '%s' "$__pick"; return
    fi
    warn "Escribe un número del 1 al $#."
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
  printf '%s' "${ip:-<ip-del-servidor>}"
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
  title "1. Requisitos"
  command -v docker >/dev/null 2>&1 \
    || die "Docker no está instalado. Instálalo con https://docs.docker.com/engine/install/ y vuelve a ejecutar este script."
  if ! docker info >/dev/null 2>&1; then
    die "Docker no responde. ¿Está arrancado? Si es un problema de permisos, agrega tu usuario al grupo docker (sudo usermod -aG docker \$USER) y abre una sesión nueva."
  fi
  ok "Docker responde."

  local compose_version
  compose_version="$(docker compose version --short 2>/dev/null || true)"
  [[ -n "$compose_version" ]] || die "Falta el plugin docker compose (https://docs.docker.com/compose/install/)."
  version_ge "${compose_version#v}" "$MIN_COMPOSE" \
    || die "Docker Compose $compose_version es muy antiguo; se necesita $MIN_COMPOSE o superior."
  ok "Docker Compose $compose_version."
}

locate_project() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
  if [[ -n "$here" && -f "$here/../docker-compose.yml" && -f "$here/preflight.sh" ]]; then
    PROJECT_ROOT="$(cd "$here/.." && pwd)"
  elif [[ -f docker-compose.yml && -f scripts/preflight.sh ]]; then
    PROJECT_ROOT="$(pwd)"
  else
    title "Descargar budget"
    command -v git >/dev/null 2>&1 || die "Se necesita git para descargar el proyecto."
    local target
    ask target "¿Dónde lo instalo?" "$HOME/budget"
    target="${target/#\~/$HOME}"
    if [[ -d "$target/.git" ]]; then
      info "Ya existe una copia en $target; la uso."
    else
      [[ ! -e "$target" ]] || die "$target ya existe y no es una copia de budget. Elige otra carpeta."
      git clone --depth 1 --branch "$REPO_BRANCH" "$REPO_URL" "$target"
    fi
    PROJECT_ROOT="$(cd "$target" && pwd)"
  fi
  cd "$PROJECT_ROOT"
  ok "Proyecto en $PROJECT_ROOT"
}

# Loads secrets from an existing .env (kept on reconfigure) and decides
# whether to reconfigure at all.
handle_existing_env() {
  RECONFIGURE=1
  OLD_JWT=""; OLD_PG=""; OLD_MINIO_USER=""; OLD_MINIO_PASS=""; OLD_OPENROUTER=""
  if [[ -f .env ]]; then
    title "Ya hay una configuración"
    local action=""
    choose action "Encontré un archivo .env. ¿Qué hago?" 1 \
      "Reconfigurar (guardo una copia y conservo las contraseñas actuales)" \
      "Usarlo tal cual y solo arrancar" \
      "Salir sin cambiar nada"
    case "$action" in
      2) RECONFIGURE=0 ;;
      3) say "Sin cambios."; exit 0 ;;
    esac
    OLD_JWT="$(env_get .env JWT_SECRET)"
    OLD_PG="$(env_get .env POSTGRES_PASSWORD)"
    OLD_MINIO_USER="$(env_get .env MINIO_ROOT_USER)"
    OLD_MINIO_PASS="$(env_get .env MINIO_ROOT_PASSWORD)"
    OLD_OPENROUTER="$(env_get .env OPENROUTER_API_KEY)"
  fi
}

ask_mode() {
  title "2. ¿Cómo vas a usarlo?"
  choose MODE "Elige el tipo de instalación" 1 \
    "Con dominio y HTTPS: Traefik + Let's Encrypt, solo el puerto 443" \
    "Red local sin dominio: HTTP en un solo puerto, solo para tu casa" \
    "Detrás de mi propio proxy (Caddy, nginx...): publico en 127.0.0.1"

  case "$MODE" in
    1)
      while true; do
        ask DOMAIN "Dominio (ya debe apuntar a este servidor)" "$(env_get .env DOMAIN)"
        DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN%%/*}"
        [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$ ]] && break
        warn "Escribe solo el dominio, por ejemplo budget.midominio.com."
      done
      while true; do
        ask ACME_EMAIL "Correo para Let's Encrypt (avisos del certificado)" "$(env_get .env ACME_EMAIL)"
        [[ "$ACME_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] && break
        warn "Ese correo no parece válido."
      done
      PORT=443
      if port_taken 443; then
        warn "El puerto 443 ya está en uso en este equipo. Libéralo (¿otro proxy?) antes de arrancar."
      fi
      URL="https://$DOMAIN"
      ;;
    2)
      while true; do
        ask PORT "Puerto para la app" "$(env_get .env LAN_PUBLISH | sed 's/.*://' | grep . || echo 80)"
        if [[ ! "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
          warn "Escribe un número de puerto (1-65535)."
        elif port_taken "$PORT"; then
          warn "El puerto $PORT ya está en uso. Elige otro (por ejemplo 8080)."
        else
          break
        fi
      done
      local ip
      ip="$(lan_ip)"
      URL="http://$ip"; [[ "$PORT" == 80 ]] || URL="$URL:$PORT"
      warn "Sin HTTPS: úsalo solo en tu red y no abras este puerto a internet en tu router."
      ;;
    3)
      while true; do
        ask DOMAIN "Dominio público con el que tu proxy sirve la app" "$(env_get .env DOMAIN)"
        DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%%/*}"
        [[ -n "$DOMAIN" ]] && break
      done
      ask PORT "Puerto local al que apuntará tu proxy" "8081"
      URL="https://$DOMAIN"
      ;;
  esac
}

ask_options() {
  title "3. Opciones"
  if [[ -n "$OLD_OPENROUTER" ]]; then
    OPENROUTER="$OLD_OPENROUTER"
    ok "Conservo tu API key de OpenRouter."
  elif confirm "¿Activar el escáner de tickets con IA? Necesita una API key de OpenRouter (https://openrouter.ai/keys)" n; then
    ask_secret OPENROUTER "API key de OpenRouter (no se muestra):"
  else
    OPENROUTER=""
  fi

  JWT="${OLD_JWT:-$(random_hex 32)}"
  PG="${OLD_PG:-}"
  if [[ -z "$PG" ]]; then
    local project volume
    project="$(basename "$PROJECT_ROOT" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')"
    volume="${project}_pgdata"
    if docker volume inspect "$volume" >/dev/null 2>&1; then
      warn "Ya existe una base de datos ($volume). Postgres conserva la contraseña con la que se creó."
      ask PG "Contraseña actual de Postgres (las versiones anteriores a v1 usaban 'budget')" "budget"
    else
      PG="$(random_hex 16)"
    fi
  fi
  MINIO_USER="${OLD_MINIO_USER:-budget}"
  MINIO_PASS="${OLD_MINIO_PASS:-$(random_hex 16)}"
  if [[ -n "$OLD_JWT" ]]; then ok "Conservo las contraseñas y claves actuales."; else ok "Generé claves y contraseñas aleatorias."; fi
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
  local managed='JWT_SECRET|POSTGRES_PASSWORD|MINIO_ROOT_USER|MINIO_ROOT_PASSWORD|OPENROUTER_API_KEY|COMPOSE_FILE|DOMAIN|ACME_EMAIL|LAN_PUBLISH|TRAEFIK_PUBLISH|FRONTEND_PUBLISH|SESSION_COOKIE_SECURE|CORS_ORIGINS'
  grep -Ev "^[[:space:]]*($managed)=" .env.example >"$tmp"
  {
    printf '\n# ---------------------------------------------------------------------------\n'
    printf '# Generado por scripts/install.sh el %s\n' "$(date '+%Y-%m-%d %H:%M')"
    printf '# ---------------------------------------------------------------------------\n'
    printf 'JWT_SECRET=%s\n' "$JWT"
    printf 'POSTGRES_PASSWORD=%s\n' "$PG"
    printf 'MINIO_ROOT_USER=%s\n' "$MINIO_USER"
    printf 'MINIO_ROOT_PASSWORD=%s\n' "$MINIO_PASS"
    printf 'OPENROUTER_API_KEY=%s\n' "$OPENROUTER"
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
  ok "Guardé la configuración en .env (solo legible por ti)${BACKUP:+; la anterior quedó en $BACKUP}."
}

summary() {
  title "Resumen"
  case "$MODE" in
    1) say "  Modo:      dominio con HTTPS (Traefik, puerto 443)"; say "  Dirección: ${B}$URL${N}" ;;
    2) say "  Modo:      red local (HTTP, puerto $PORT)"; say "  Dirección: ${B}$URL${N}" ;;
    3) say "  Modo:      detrás de tu proxy → 127.0.0.1:$PORT"; say "  Dirección: ${B}$URL${N} (cuando tu proxy apunte a 127.0.0.1:$PORT)" ;;
  esac
  say "  Escáner IA: $([[ -n "$OPENROUTER" ]] && echo activado || echo desactivado)"
}

# Sets STARTED=1 when the stack is up. Not called from an `if`: bash disables
# errexit inside functions used as a condition, so failures are checked here.
start_stack() {
  STARTED=0
  title "4. Revisión"
  scripts/preflight.sh \
    || die "La revisión encontró problemas. Corrige .env y vuelve a ejecutar el instalador."

  title "5. Arranque"
  if ! confirm "¿Construyo y arranco budget ahora? (la primera vez tarda unos minutos)" y; then
    say "Cuando quieras: cd $PROJECT_ROOT && docker compose up -d --build --wait"
    return 0
  fi
  docker compose up -d --build --wait \
    || die "No pude arrancar budget. Revisa el error de arriba y docker compose logs; luego vuelve a ejecutar el instalador."
  ok "budget está corriendo."
  docker compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
  STARTED=1
}

offer_backups() {
  command -v crontab >/dev/null 2>&1 || return 0
  if crontab -l 2>/dev/null | grep -q "$PROJECT_ROOT/scripts/backup.sh"; then
    ok "Los backups nocturnos ya estaban programados."
    return 0
  fi
  title "6. Backups"
  if confirm "¿Programo un backup cada noche a las 03:00 y su verificación a las 03:30 (crontab)?" y; then
    mkdir -p "$PROJECT_ROOT/backups"
    {
      crontab -l 2>/dev/null || true
      printf '0 3 * * * %s/scripts/backup.sh >> %s/backups/backup.log 2>&1\n' "$PROJECT_ROOT" "$PROJECT_ROOT"
      printf '30 3 * * * %s/scripts/verify-restore.sh >> %s/backups/verify.log 2>&1\n' "$PROJECT_ROOT" "$PROJECT_ROOT"
    } | crontab -
    ok "Backups programados en $PROJECT_ROOT/backups. Copia esa carpeta fuera del servidor de vez en cuando."
  else
    say "Puedes programarlos después; los comandos están en docs/deploy.md."
  fi
}

finish() {
  title "Listo"
  say "Abre ${B}$URL${N}, elige ${B}Crear cuenta${N} y crea tu hogar."
  [[ "$MODE" == 1 ]] && say "${D}El primer certificado puede tardar un minuto. Si no llega: docker compose logs traefik${N}"
  [[ "$MODE" == 3 ]] && say "${D}Configura tu proxy hacia 127.0.0.1:$PORT con HTTPS (ejemplos en docs/deploy.md).${N}"
  say ""
  say "Comandos útiles (desde $PROJECT_ROOT):"
  say "  docker compose ps              estado"
  say "  docker compose logs -f backend registros"
  say "  scripts/install.sh             cambiar la configuración"
  say "  git pull && docker compose up -d --build   actualizar"
}

main() {
  pick_input
  say "${B}budget${N} · instalador"
  say "${D}Te haré unas preguntas, escribiré .env y arrancaré la app. Ctrl+C para salir.${N}"
  check_prerequisites
  locate_project
  handle_existing_env
  if [[ "$RECONFIGURE" == 1 ]]; then
    ask_mode
    ask_options
    summary
    confirm "¿Guardo esta configuración?" y || { say "Sin cambios."; exit 0; }
    write_env
  else
    MODE=2; URL="(la dirección configurada en .env)"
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
