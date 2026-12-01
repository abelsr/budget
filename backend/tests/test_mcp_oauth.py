"""MCP server behind OAuth 2.1: discovery, registration, consent, PKCE,
token rotation, revocation and the tools themselves (Streamable HTTP)."""

import base64
import hashlib
import json
from urllib.parse import parse_qs, urlsplit

import jwt
import pytest
from sqlalchemy import select

from app.config import settings
from app.core.security import get_current_user, revoke_user_refresh_tokens
from app.models import OAuthGrant, Transaction
from app.services import oauth
from tests.helpers import create_account, create_category

REDIRECT = "https://claude.ai/api/mcp/auth_callback"
VERIFIER = "v" * 64
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()
MCP_HEADERS = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}


# ---------------------------------------------------------------- helpers --
def register(client, **overrides) -> dict:
    body = {"client_name": "Claude", "redirect_uris": [REDIRECT], "token_endpoint_auth_method": "none", **overrides}
    response = client.post("/oauth/register", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def authorize(client, client_id: str, **params) -> str:
    """Runs /oauth/authorize and returns the signed pending request."""
    query = {
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "response_type": "code",
        "code_challenge": CHALLENGE,
        "code_challenge_method": "S256",
        "state": "xyz",
        **params,
    }
    response = client.get("/oauth/authorize", params=query, follow_redirects=False)
    assert response.status_code == 302, response.text
    location = urlsplit(response.headers["location"])
    assert location.path == "/authorize"
    return parse_qs(location.query)["request"][0]


def approve(client, headers, pending: str, allow_write: bool = True) -> str:
    response = client.post("/oauth/consent", json={"request": pending, "approve": True, "allowWrite": allow_write}, headers=headers)
    assert response.status_code == 200, response.text
    query = parse_qs(urlsplit(response.json()["redirectTo"]).query)
    assert query["state"] == ["xyz"]
    assert query["iss"] == ["http://testserver"]  # RFC 9207
    return query["code"][0]


def exchange(client, client_id: str, code: str, verifier: str = VERIFIER):
    return client.post(
        "/oauth/token",
        data={"grant_type": "authorization_code", "code": code, "code_verifier": verifier, "client_id": client_id, "redirect_uri": REDIRECT},
    )


def connect(client, headers, *, allow_write: bool = True) -> tuple[str, dict]:
    registered = register(client)
    code = approve(client, headers, authorize(client, registered["client_id"]), allow_write)
    response = exchange(client, registered["client_id"], code)
    assert response.status_code == 200, response.text
    return registered["client_id"], response.json()


def rpc(client, access_token: str, method: str, params: dict | None = None):
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
    response = client.post("/mcp", json=body, headers={**MCP_HEADERS, "Authorization": f"Bearer {access_token}"})
    assert response.status_code == 200, response.text
    if response.headers["content-type"].startswith("text/event-stream"):
        data = [line[5:].strip() for line in response.text.splitlines() if line.startswith("data:")]
        return json.loads(data[-1])
    return response.json()


def call_tool(client, access_token: str, name: str, arguments: dict | None = None) -> dict:
    result = rpc(client, access_token, "tools/call", {"name": name, "arguments": arguments or {}})["result"]
    if result.get("isError"):
        return {"error": result["content"][0]["text"]}
    return result.get("structuredContent") or json.loads(result["content"][0]["text"])


@pytest.fixture(name="budget")
def budget_fixture(client, world):
    headers = world["headers1"]
    food = create_category(client, headers, name="Comida")
    salary = create_category(client, headers, name="Sueldo", type="income")
    cash = create_account(client, headers, name="Efectivo", openingBalance=500)
    return {**world, "food": food, "salary": salary, "cash": cash}


# --------------------------------------------------------------- discovery --
def test_unauthenticated_mcp_points_to_resource_metadata(client):
    response = client.post("/mcp", json={}, headers=MCP_HEADERS)
    assert response.status_code == 401
    challenge = response.headers["www-authenticate"]
    assert 'resource_metadata="http://testserver/.well-known/oauth-protected-resource/mcp"' in challenge

    resource = client.get("/.well-known/oauth-protected-resource/mcp").json()
    assert resource["resource"] == "http://testserver/mcp"
    assert resource["authorization_servers"] == ["http://testserver"]

    sse = client.get("/mcp/sse")
    assert sse.status_code == 401
    assert "oauth-protected-resource/mcp/sse" in sse.headers["www-authenticate"]
    assert client.get("/.well-known/oauth-protected-resource/mcp/sse").json()["resource"] == "http://testserver/mcp/sse"


def test_authorization_server_metadata(client, monkeypatch):
    monkeypatch.setattr(settings, "public_url", "https://budget.example.com/")
    meta = client.get("/.well-known/oauth-authorization-server").json()
    assert meta["issuer"] == "https://budget.example.com"
    assert meta["token_endpoint"] == "https://budget.example.com/oauth/token"
    assert meta["code_challenge_methods_supported"] == ["S256"]
    assert "none" in meta["token_endpoint_auth_methods_supported"]


# ------------------------------------------------------------ registration --
@pytest.mark.parametrize(
    "uri,ok",
    [
        ("https://claude.ai/api/mcp/auth_callback", True),
        ("http://localhost:33418/callback", True),
        ("http://127.0.0.1:5000/cb", True),
        ("cursor://anysphere.cursor-retrieval/oauth/callback", True),
        ("http://evil.example.com/cb", False),
        ("javascript:alert(1)", False),
        ("https://claude.ai/cb#frag", False),
    ],
)
def test_redirect_uri_rules(client, uri, ok):
    response = client.post("/oauth/register", json={"redirect_uris": [uri], "token_endpoint_auth_method": "none"})
    assert (response.status_code == 201) is ok, response.text


def test_registration_is_rate_limited(client, monkeypatch):
    monkeypatch.setattr(settings, "oauth_register_limit", 2)
    register(client)
    register(client)
    assert client.post("/oauth/register", json={"redirect_uris": [REDIRECT]}).status_code == 429


# ------------------------------------------------------------ authorization --
def test_authorize_rejects_unknown_client_and_foreign_redirect(client):
    assert client.get("/oauth/authorize", params={"client_id": "nope"}).status_code == 400
    registered = register(client)
    response = client.get(
        "/oauth/authorize",
        params={"client_id": registered["client_id"], "redirect_uri": "https://evil.example.com/cb", "response_type": "code"},
        follow_redirects=False,
    )
    assert response.status_code == 400  # never redirect to an unregistered URI


def test_authorize_requires_pkce(client):
    registered = register(client)
    response = client.get(
        "/oauth/authorize",
        params={"client_id": registered["client_id"], "redirect_uri": REDIRECT, "response_type": "code", "state": "s"},
        follow_redirects=False,
    )
    assert response.status_code == 302
    query = parse_qs(urlsplit(response.headers["location"]).query)
    assert query["error"] == ["invalid_request"] and query["state"] == ["s"]


def test_consent_shows_client_and_requires_login(client, world):
    pending = authorize(client, register(client)["client_id"])
    assert client.get("/oauth/consent", params={"request": pending}).status_code == 401
    details = client.get("/oauth/consent", params={"request": pending}, headers=world["headers1"]).json()
    assert details["clientName"] == "Claude"
    assert details["redirectHost"] == "claude.ai"
    assert details["scopes"] == ["budget:read", "budget:write"]


def test_deny_redirects_with_access_denied(client, world):
    pending = authorize(client, register(client)["client_id"])
    response = client.post("/oauth/consent", json={"request": pending, "approve": False}, headers=world["headers1"])
    assert parse_qs(urlsplit(response.json()["redirectTo"]).query)["error"] == ["access_denied"]


def test_pending_request_is_not_a_session_token(client, session, world):
    pending = authorize(client, register(client)["client_id"])
    assert get_current_user(session, pending) is None
    tampered = jwt.encode({**oauth.read_authorization_request(pending), "client_id": "x"}, "wrong-secret-of-32-bytes-000000000")
    assert client.get("/oauth/consent", params={"request": tampered}, headers=world["headers1"]).status_code == 400


# ------------------------------------------------------------------- token --
def test_wrong_verifier_and_code_replay(client, world):
    registered = register(client)
    code = approve(client, world["headers1"], authorize(client, registered["client_id"]))
    assert exchange(client, registered["client_id"], code, verifier="w" * 64).json()["error"] == "invalid_grant"

    first = exchange(client, registered["client_id"], code)
    assert first.status_code == 200
    replay = exchange(client, registered["client_id"], code)
    assert replay.json()["error"] == "invalid_grant"
    # The replay voided the tokens issued with that code.
    assert client.post("/mcp", json={}, headers={**MCP_HEADERS, "Authorization": f"Bearer {first.json()['access_token']}"}).status_code == 401


def test_refresh_rotates_and_detects_reuse(client, world):
    client_id, tokens = connect(client, world["headers1"])
    refreshed = client.post("/oauth/token", data={"grant_type": "refresh_token", "refresh_token": tokens["refresh_token"], "client_id": client_id})
    assert refreshed.status_code == 200, refreshed.text
    new = refreshed.json()
    assert new["refresh_token"] != tokens["refresh_token"]
    assert rpc(client, new["access_token"], "tools/list")["result"]["tools"]

    reused = client.post("/oauth/token", data={"grant_type": "refresh_token", "refresh_token": tokens["refresh_token"], "client_id": client_id})
    assert reused.json()["error"] == "invalid_grant"
    # Reuse of a rotated token revokes the whole connection.
    assert client.post("/mcp", json={}, headers={**MCP_HEADERS, "Authorization": f"Bearer {new['access_token']}"}).status_code == 401


def test_confidential_client_needs_its_secret(client, world):
    registered = register(client, token_endpoint_auth_method="client_secret_basic")
    assert registered["client_secret"]
    code = approve(client, world["headers1"], authorize(client, registered["client_id"]))
    data = {"grant_type": "authorization_code", "code": code, "code_verifier": VERIFIER, "redirect_uri": REDIRECT}
    assert client.post("/oauth/token", data={**data, "client_id": registered["client_id"]}).status_code == 401
    basic = base64.b64encode(f"{registered['client_id']}:{registered['client_secret']}".encode()).decode()
    response = client.post("/oauth/token", data=data, headers={"Authorization": f"Basic {basic}"})
    assert response.status_code == 200, response.text


def test_expired_access_token_is_rejected(client, session, world):
    _, tokens = connect(client, world["headers1"])
    row = session.get(oauth.OAuthToken, oauth.sha256(tokens["access_token"]))
    row.expires_at = oauth.utcnow()
    session.commit()
    response = client.post("/mcp", json={}, headers={**MCP_HEADERS, "Authorization": f"Bearer {tokens['access_token']}"})
    assert response.status_code == 401
    assert 'error="invalid_token"' in response.headers["www-authenticate"]


# --------------------------------------------------------------- revocation --
def test_connections_list_and_disconnect(client, world):
    _, tokens = connect(client, world["headers1"])
    listing = client.get("/oauth/connections", headers=world["headers1"]).json()
    assert listing["mcpUrl"] == "http://testserver/mcp"
    [connection] = listing["connections"]
    assert connection["clientName"] == "Claude"
    assert client.get("/oauth/connections", headers=world["headers2"]).json()["connections"] == []
    assert client.delete(f"/oauth/connections/{connection['id']}", headers=world["headers2"]).status_code == 404

    assert client.delete(f"/oauth/connections/{connection['id']}", headers=world["headers1"]).status_code == 204
    assert client.post("/mcp", json={}, headers={**MCP_HEADERS, "Authorization": f"Bearer {tokens['access_token']}"}).status_code == 401
    assert client.get("/oauth/connections", headers=world["headers1"]).json()["connections"] == []


def test_password_change_disconnects_clients(client, session, world):
    _, tokens = connect(client, world["headers1"])
    revoke_user_refresh_tokens(session, world["u1"].id)
    session.commit()
    assert session.scalar(select(OAuthGrant)).revoked_at is not None
    assert client.post("/mcp", json={}, headers={**MCP_HEADERS, "Authorization": f"Bearer {tokens['access_token']}"}).status_code == 401


def test_revoke_endpoint(client, world):
    client_id, tokens = connect(client, world["headers1"])
    assert client.post("/oauth/revoke", data={"token": tokens["refresh_token"], "client_id": client_id}).status_code == 200
    assert client.post("/mcp", json={}, headers={**MCP_HEADERS, "Authorization": f"Bearer {tokens['access_token']}"}).status_code == 401


# ------------------------------------------------------------------- tools --
def test_tools_read_and_write_as_the_user(client, session, budget):
    _, tokens = connect(client, budget["headers1"])
    token = tokens["access_token"]
    init = rpc(client, token, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}})
    assert init["result"]["serverInfo"]["name"] == "budget"
    names = {t["name"] for t in rpc(client, token, "tools/list")["result"]["tools"]}
    assert {"get_overview", "search_transactions", "add_transaction", "add_transfer"} <= names

    created = call_tool(client, token, "add_transaction", {
        "type": "expense", "amount": 120.5, "category": "comida", "account": "Efectivo", "date": "2026-11-20", "note": "Tacos",
    })
    assert created["created"]["category"] == "Comida"
    assert created["created"]["date"] == "2026-11-20"
    tx = session.scalar(select(Transaction).where(Transaction.note == "Tacos"))
    assert tx.member_id == budget["u1"].id and float(tx.amount) == 120.5

    found = call_tool(client, token, "search_transactions", {"text": "taco"})
    assert [t["note"] for t in found["transactions"]] == ["Tacos"]
    overview = call_tool(client, token, "get_overview")
    assert overview["household"] == "Hogar Uno"
    assert {"name": "Efectivo", "kind": "cash", "balance": 379.5, "personal": False} in overview["accounts"]
    summary = call_tool(client, token, "get_month_summary", {"month": "2026-11"})
    assert summary["byCategory"] == [{"category": "Comida", "total": 120.5, "share": 100.0}]

    # Names that do not exist come back as a helpful tool error, not a crash.
    assert "not found" in call_tool(client, token, "add_transaction", {
        "type": "expense", "amount": 1, "category": "Viajes", "account": "Efectivo",
    })["error"]
    # An income category cannot be used for an expense.
    assert "Options: Comida" in call_tool(client, token, "add_transaction", {
        "type": "expense", "amount": 1, "category": "Sueldo", "account": "Efectivo",
    })["error"]


def test_other_household_sees_nothing(client, budget):
    _, mine = connect(client, budget["headers1"])
    call_tool(client, mine["access_token"], "add_transaction", {"type": "expense", "amount": 5, "category": "Comida", "account": "Efectivo", "note": "privado"})
    _, theirs = connect(client, budget["headers2"])
    assert call_tool(client, theirs["access_token"], "search_transactions", {"text": "privado"})["transactions"] == []
    assert "not found" in call_tool(client, theirs["access_token"], "add_transaction", {
        "type": "expense", "amount": 1, "category": "Comida", "account": "Efectivo",
    })["error"]


def test_read_only_connection_cannot_write(client, budget):
    _, tokens = connect(client, budget["headers1"], allow_write=False)
    assert tokens["scope"] == "budget:read"
    result = call_tool(client, tokens["access_token"], "add_transaction", {"type": "expense", "amount": 1, "category": "Comida", "account": "Efectivo"})
    assert "read-only" in result["error"]
    assert call_tool(client, tokens["access_token"], "list_categories", {"type": "income"}) == {"result": [{"id": budget["salary"]["id"], "name": "Sueldo", "type": "income"}]}


def test_purge_drops_expired_tokens_and_stale_pending_grants(client, session, world):
    from datetime import timedelta

    _, tokens = connect(client, world["headers1"])
    approve(client, world["headers1"], authorize(client, register(client)["client_id"]))  # never exchanged
    access = session.get(oauth.OAuthToken, oauth.sha256(tokens["access_token"]))
    access.expires_at = oauth.utcnow() - timedelta(minutes=1)
    pending = session.scalar(select(OAuthGrant).where(OAuthGrant.code_used_at.is_(None)))
    pending.code_expires_at = oauth.utcnow() - timedelta(days=2)
    session.commit()

    assert oauth.purge_expired(session) == 2
    assert session.get(oauth.OAuthToken, oauth.sha256(tokens["refresh_token"])) is not None
    assert len(session.scalars(select(OAuthGrant)).all()) == 1
