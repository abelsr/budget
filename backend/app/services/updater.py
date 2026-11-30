"""Client for the optional updater service (compose profile "updater").

The updater runs next to the stack with access to the Docker socket and the
repository. The backend never touches Docker itself: it forwards status,
check and update requests to the updater over the compose network,
authenticated with UPDATER_TOKEN.
"""

from typing import Any

import httpx

from app.config import settings


class UpdaterUnavailable(Exception):
    """The updater is disabled (no token) or did not answer."""


class UpdaterBusy(Exception):
    """An update is already running."""


def enabled() -> bool:
    return bool(settings.updater_token)


def _request(method: str, path: str, timeout: float) -> dict[str, Any]:
    if not enabled():
        raise UpdaterUnavailable("disabled")
    try:
        response = httpx.request(
            method,
            f"{settings.updater_url.rstrip('/')}{path}",
            headers={"Authorization": f"Bearer {settings.updater_token}"},
            timeout=timeout,
        )
    except httpx.HTTPError as exc:
        raise UpdaterUnavailable(str(exc)) from exc
    if response.status_code == 409:
        raise UpdaterBusy()
    if response.status_code != 200:
        raise UpdaterUnavailable(f"updater answered {response.status_code}")
    return response.json()


def status() -> dict[str, Any]:
    return _request("GET", "/status", timeout=5)


def check() -> dict[str, Any]:
    # git fetch over the network can take a few seconds.
    return _request("POST", "/check", timeout=30)


def start_update() -> dict[str, Any]:
    return _request("POST", "/update", timeout=10)
