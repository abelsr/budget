"""budget updater: updates the running stack when the instance admin asks.

Runs in its own container (compose profile "updater") with the Docker socket
and the repository mounted at the same absolute path as on the host
(BUDGET_DIR), so `docker compose` resolves every path exactly like it does on
the host. It only listens on the compose network and every request except
/healthz needs `Authorization: Bearer $UPDATER_TOKEN`; the backend is the only
client.

  GET  /status   version info and the state of the last update
  POST /check    git fetch, then /status
  POST /update   start an update in the background (409 if one is running)

An update runs: git fetch → scripts/backup.sh → git merge --ff-only →
docker compose up -d --build --wait (every service except this one). If the
updater's own code changed, a short-lived sibling container recreates it
afterwards, because a container cannot recreate itself.

Git runs as the owner of the repository (su-exec), so .git never ends up
owned by root on the host.
"""

import hmac
import json
import os
import socket
import subprocess
import sys
import threading
import time
from collections import deque
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TOKEN = os.environ.get("UPDATER_TOKEN", "")
BUDGET_DIR = Path(os.environ.get("BUDGET_DIR", ""))
BRANCH = os.environ.get("UPDATE_BRANCH", "main")
STATE_FILE = Path(os.environ.get("STATE_DIR", "/state")) / "status.json"
CHECK_EVERY_SECONDS = 6 * 3600
SELF_SERVICE = "updater"

_lock = threading.Lock()
_log: deque[str] = deque(maxlen=200)
_state: dict = {
    "state": "idle",  # idle | running | succeeded | failed
    "step": None,
    "error": None,
    "startedAt": None,
    "finishedAt": None,
    "fromSha": None,
    "toSha": None,
    "checkedAt": None,
}


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def log(line: str) -> None:
    stamped = f"{datetime.now().strftime('%H:%M:%S')} {line.rstrip()}"
    _log.append(stamped)
    print(stamped, flush=True)


def save_state() -> None:
    try:
        STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = STATE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps({**_state, "log": list(_log)}))
        tmp.replace(STATE_FILE)
    except OSError as exc:  # state is a convenience; never fail an update for it
        print(f"could not save state: {exc}", file=sys.stderr, flush=True)


def load_state() -> None:
    try:
        saved = json.loads(STATE_FILE.read_text())
    except (OSError, ValueError):
        return
    _log.extend(saved.pop("log", []))
    _state.update({k: v for k, v in saved.items() if k in _state})
    if _state["state"] == "running":  # the container stopped mid-update
        _state.update(state="failed", error="La actualización se interrumpió (el actualizador se reinició).", finishedAt=now())
        save_state()


# ------------------------------------------------------------------ commands --
def _owner() -> str:
    st = BUDGET_DIR.stat()
    return f"{st.st_uid}:{st.st_gid}"


def _env() -> dict[str, str]:
    # PWD feeds the ${BUDGET_DIR:-${PWD}} fallback in docker-compose.yml.
    return {**os.environ, "PWD": str(BUDGET_DIR), "HOME": "/tmp", "GIT_TERMINAL_PROMPT": "0"}


def run(cmd: list[str], *, as_owner: bool = False, capture: bool = False, check: bool = True) -> str:
    if as_owner:
        cmd = ["su-exec", _owner(), *cmd]
    if not capture:
        log("$ " + " ".join(cmd[2:] if as_owner else cmd))
    proc = subprocess.Popen(cmd, cwd=BUDGET_DIR, env=_env(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    output = []
    assert proc.stdout is not None
    for line in proc.stdout:
        output.append(line)
        if not capture:
            log(line)
    code = proc.wait()
    if check and code != 0:
        raise RuntimeError(f"`{' '.join(cmd)}` terminó con código {code}")
    return "".join(output).strip()


def git(*args: str, capture: bool = True, check: bool = True) -> str:
    return run(["git", "-c", "safe.directory=*", *args], as_owner=True, capture=capture, check=check)


def commit_info(ref: str) -> dict | None:
    out = git("log", "-1", "--format=%H%x09%h%x09%cI%x09%s", ref, check=False)
    if not out or "\t" not in out:
        return None
    sha, short, date, subject = out.split("\t", 3)
    return {"sha": sha, "short": short, "date": date, "subject": subject}


def version_info() -> dict:
    current = commit_info("HEAD")
    latest = commit_info(f"origin/{BRANCH}")
    behind = None
    changes: list[dict] = []
    if current and latest:
        behind = int(git("rev-list", "--count", f"HEAD..origin/{BRANCH}", check=False) or 0)
        for line in git("log", "--format=%h%x09%s", "-n", "30", f"HEAD..origin/{BRANCH}", check=False).splitlines():
            short, _, subject = line.partition("\t")
            changes.append({"short": short, "subject": subject})
    return {"branch": BRANCH, "current": current, "latest": latest, "behind": behind, "changes": changes}


def fetch() -> None:
    git("fetch", "--quiet", "origin", f"+refs/heads/{BRANCH}:refs/remotes/origin/{BRANCH}", capture=False)
    _state["checkedAt"] = now()
    save_state()


def status() -> dict:
    return {**_state, **version_info(), "log": list(_log)[-60:]}


# ------------------------------------------------------------------- update --
def _services() -> list[str]:
    names = run(["docker", "compose", "config", "--services"], capture=True).split()
    return [name for name in names if name != SELF_SERVICE]


def _recreate_self_later() -> None:
    """Start a sibling container that recreates this one once we are done."""
    me = socket.gethostname()
    image = run(["docker", "inspect", "--format", "{{.Config.Image}}", me], capture=True)
    mount = f"{BUDGET_DIR}:{BUDGET_DIR}"
    run([
        "docker", "run", "-d", "--rm",
        "-v", "/var/run/docker.sock:/var/run/docker.sock", "-v", mount,
        "-w", str(BUDGET_DIR), "-e", f"PWD={BUDGET_DIR}", "--entrypoint", "sh", image,
        "-c", f"sleep 3 && docker compose up -d --build --no-deps {SELF_SERVICE}",
    ])


def step(name: str) -> None:
    _state["step"] = name
    log(f"== {name}")
    save_state()


def do_update() -> None:
    try:
        step("Descargando cambios")
        fetch()
        _state["fromSha"] = git("rev-parse", "HEAD")
        target = git("rev-parse", f"origin/{BRANCH}")
        _state["toSha"] = target

        if (BUDGET_DIR / "scripts" / "backup.sh").exists():
            step("Respaldando la base de datos")
            run(["bash", "scripts/backup.sh"])
            backups = BUDGET_DIR / "backups"
            if backups.exists():  # backup.sh ran as root; hand the files back
                run(["chown", "-R", _owner(), str(backups)], capture=True)

        step("Aplicando la nueva versión")
        try:
            git("merge", "--ff-only", f"origin/{BRANCH}", capture=False)
        except RuntimeError as exc:
            raise RuntimeError(
                "El código del servidor tiene cambios propios que no están en la versión publicada, "
                f"así que no se puede actualizar solo. Revísalo con `git status` en {BUDGET_DIR}."
            ) from exc

        step("Reconstruyendo y reiniciando la app")
        run(["docker", "compose", "up", "-d", "--build", "--wait", *_services()])

        changed_self = git("diff", "--name-only", _state["fromSha"], target, "--", "updater/", check=False)
        _state.update(state="succeeded", step=None, finishedAt=now())
        log("== Listo")
        save_state()
        if changed_self:
            log("El actualizador cambió; se reiniciará en unos segundos.")
            _recreate_self_later()
    except Exception as exc:  # report every failure to the UI
        log(f"ERROR: {exc}")
        _state.update(state="failed", error=str(exc), finishedAt=now())
        save_state()


def start_update() -> bool:
    with _lock:
        if _state["state"] == "running":
            return False
        _log.clear()
        _state.update(state="running", step="Preparando", error=None, startedAt=now(), finishedAt=None, fromSha=None, toSha=None)
        save_state()
    threading.Thread(target=do_update, daemon=True).start()
    return True


def periodic_check() -> None:
    while True:
        if _state["state"] != "running":
            try:
                fetch()
            except Exception as exc:
                print(f"periodic check failed: {exc}", file=sys.stderr, flush=True)
        time.sleep(CHECK_EVERY_SECONDS)


# --------------------------------------------------------------------- HTTP --
class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: dict) -> None:
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _authorized(self) -> bool:
        given = self.headers.get("Authorization", "")
        return hmac.compare_digest(given.encode(), f"Bearer {TOKEN}".encode())

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/healthz":
            return self._send(200, {"ok": True})
        if not self._authorized():
            return self._send(401, {"detail": "unauthorized"})
        if self.path == "/status":
            return self._send(200, status())
        self._send(404, {"detail": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self._authorized():
            return self._send(401, {"detail": "unauthorized"})
        if self.path == "/check":
            try:
                fetch()
            except Exception as exc:
                log(f"ERROR al buscar actualizaciones: {exc}")
            return self._send(200, status())
        if self.path == "/update":
            if not start_update():
                return self._send(409, {"detail": "update already running"})
            return self._send(200, status())
        self._send(404, {"detail": "not found"})

    def log_message(self, fmt: str, *args) -> None:  # keep the container log for updates
        pass


def main() -> None:
    if len(TOKEN) < 32:
        sys.exit("UPDATER_TOKEN must be at least 32 characters (openssl rand -hex 32).")
    if not (BUDGET_DIR.is_absolute() and (BUDGET_DIR / "docker-compose.yml").exists()):
        sys.exit(f"BUDGET_DIR must be the absolute path of the budget checkout (got {BUDGET_DIR!s}).")
    load_state()
    threading.Thread(target=periodic_check, daemon=True).start()
    print(f"updater listening on :8080 for {BUDGET_DIR} (branch {BRANCH})", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()


if __name__ == "__main__":
    main()
