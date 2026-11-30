"""In-app updates: only the instance admin (owner of the oldest household)
can see or trigger them, and the backend only relays to the updater."""

from datetime import datetime

import pytest

from app.config import settings
from app.services import updater
from tests.helpers import auth_headers, create_user

STATUS = {"state": "idle", "behind": 2, "current": {"short": "abc1234"}, "changes": []}


@pytest.fixture(name="admin_world")
def admin_world_fixture(session, world):
    # Make household 1 unambiguously the oldest one.
    world["h1"].created_at = datetime(2026, 1, 1)
    world["h2"].created_at = datetime(2026, 6, 1)
    session.commit()
    return world


@pytest.fixture(name="token")
def token_fixture(monkeypatch):
    monkeypatch.setattr(settings, "updater_token", "t" * 40)


def test_non_admin_gets_admin_false_without_contacting_updater(client, admin_world, token, monkeypatch):
    monkeypatch.setattr(updater, "status", lambda: pytest.fail("updater must not be called"))
    response = client.get("/system/update", headers=admin_world["headers2"])
    assert response.status_code == 200
    assert response.json() == {"admin": False, "enabled": False, "reachable": False, "status": None}


def test_non_admin_cannot_check_or_update(client, admin_world, token):
    assert client.post("/system/update/check", headers=admin_world["headers2"]).status_code == 403
    assert client.post("/system/update", headers=admin_world["headers2"]).status_code == 403


def test_other_member_of_first_household_is_not_admin(client, session, admin_world, token):
    member = create_user(session, "member@example.com", "Miembro", household_id=admin_world["h1"].id)
    session.commit()
    assert client.get("/system/update", headers=auth_headers(member)).json()["admin"] is False


def test_admin_sees_disabled_without_token(client, admin_world, monkeypatch):
    monkeypatch.setattr(settings, "updater_token", None)
    body = client.get("/system/update", headers=admin_world["headers1"]).json()
    assert body == {"admin": True, "enabled": False, "reachable": False, "status": None}
    assert client.post("/system/update", headers=admin_world["headers1"]).status_code == 503


def test_admin_gets_status_from_updater(client, admin_world, token, monkeypatch):
    monkeypatch.setattr(updater, "status", lambda: STATUS)
    body = client.get("/system/update", headers=admin_world["headers1"]).json()
    assert body == {"admin": True, "enabled": True, "reachable": True, "status": STATUS}


def test_unreachable_updater_is_reported_not_raised(client, admin_world, token, monkeypatch):
    def down():
        raise updater.UpdaterUnavailable("connection refused")

    monkeypatch.setattr(updater, "status", down)
    monkeypatch.setattr(updater, "check", down)
    body = client.get("/system/update", headers=admin_world["headers1"]).json()
    assert body["reachable"] is False and body["enabled"] is True
    assert client.post("/system/update/check", headers=admin_world["headers1"]).status_code == 503


def test_admin_can_check_and_start(client, admin_world, token, monkeypatch):
    monkeypatch.setattr(updater, "check", lambda: {**STATUS, "behind": 3})
    monkeypatch.setattr(updater, "start_update", lambda: {**STATUS, "state": "running"})
    assert client.post("/system/update/check", headers=admin_world["headers1"]).json()["status"]["behind"] == 3
    assert client.post("/system/update", headers=admin_world["headers1"]).json()["status"]["state"] == "running"


def test_update_already_running_is_409(client, admin_world, token, monkeypatch):
    def busy():
        raise updater.UpdaterBusy()

    monkeypatch.setattr(updater, "start_update", busy)
    assert client.post("/system/update", headers=admin_world["headers1"]).status_code == 409


def test_legacy_household_without_owner_uses_oldest_member(client, session, admin_world, token, monkeypatch):
    admin_world["h1"].owner_id = None
    session.commit()
    monkeypatch.setattr(updater, "status", lambda: STATUS)
    assert client.get("/system/update", headers=admin_world["headers1"]).json()["admin"] is True


def test_client_sends_token_and_maps_errors(monkeypatch):
    calls = []

    class Response:
        def __init__(self, code, body=None):
            self.status_code, self._body = code, body

        def json(self):
            return self._body

    def fake_request(method, url, headers, timeout):
        calls.append((method, url, headers["Authorization"]))
        return responses.pop(0)

    monkeypatch.setattr(settings, "updater_token", "s" * 40)
    monkeypatch.setattr(settings, "updater_url", "http://updater:8080/")
    monkeypatch.setattr(updater.httpx, "request", fake_request)
    responses = [Response(200, STATUS), Response(409), Response(500)]
    assert updater.status() == STATUS
    with pytest.raises(updater.UpdaterBusy):
        updater.start_update()
    with pytest.raises(updater.UpdaterUnavailable):
        updater.check()
    assert calls[0] == ("GET", "http://updater:8080/status", "Bearer " + "s" * 40)

    def boom(*args, **kwargs):
        raise updater.httpx.ConnectError("refused")

    monkeypatch.setattr(updater.httpx, "request", boom)
    with pytest.raises(updater.UpdaterUnavailable):
        updater.status()
