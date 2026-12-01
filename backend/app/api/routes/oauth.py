"""OAuth 2.1 authorization server for MCP clients (docs/mcp.md).

Public endpoints (served at the site root by nginx, not under /api):

  GET  /.well-known/oauth-authorization-server   RFC 8414 metadata
  GET  /.well-known/oauth-protected-resource/... RFC 9728 metadata
  POST /oauth/register                           RFC 7591 dynamic registration
  GET  /oauth/authorize                          → consent page /authorize
  POST /oauth/token                              authorization_code + PKCE, refresh_token
  POST /oauth/revoke                             RFC 7009

Used by the SPA with the session cookie (through /api):

  GET  /oauth/consent?request=…        what the consent page shows
  POST /oauth/consent                  approve or deny → where to send the browser
  GET  /oauth/connections              the user's connected clients
  DELETE /oauth/connections/{id}       disconnect one
"""

import base64
import binascii
import secrets
from typing import Annotated
from urllib.parse import unquote, urlsplit

import jwt
from fastapi import APIRouter, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import CurrentUserDep, DbDep
from app.config import settings
from app.core.rate_limit import client_ip, limiter
from app.models import OAuthClient, OAuthGrant, OAuthToken
from app.services import oauth

router = APIRouter(tags=["oauth"])

NO_STORE = {"Cache-Control": "no-store", "Pragma": "no-cache"}


def _error(code: str, description: str, status: int = 400) -> JSONResponse:
    headers = dict(NO_STORE)
    if status == 401:
        headers["WWW-Authenticate"] = 'Basic realm="budget"'
    return JSONResponse({"error": code, "error_description": description}, status_code=status, headers=headers)


# --------------------------------------------------------------- metadata --
@router.get("/.well-known/oauth-authorization-server", include_in_schema=False)
def authorization_server_metadata(request: Request) -> dict:
    base = oauth.base_url(request)
    return {
        "issuer": base,
        "authorization_endpoint": f"{base}/oauth/authorize",
        "token_endpoint": f"{base}/oauth/token",
        "registration_endpoint": f"{base}/oauth/register",
        "revocation_endpoint": f"{base}/oauth/revoke",
        "scopes_supported": list(oauth.SUPPORTED_SCOPES),
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": list(oauth.AUTH_METHODS),
        "revocation_endpoint_auth_methods_supported": list(oauth.AUTH_METHODS),
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": True,
        "service_documentation": "https://github.com/abelsr/budget/blob/main/docs/mcp.md",
    }


@router.get("/.well-known/oauth-protected-resource", include_in_schema=False)
@router.get("/.well-known/oauth-protected-resource/{resource_path:path}", include_in_schema=False)
def protected_resource_metadata(request: Request, resource_path: str = "mcp") -> dict:
    base = oauth.base_url(request)
    return {
        "resource": f"{base}/{resource_path.strip('/') or 'mcp'}",
        "authorization_servers": [base],
        "scopes_supported": list(oauth.SUPPORTED_SCOPES),
        "bearer_methods_supported": ["header"],
        "resource_name": "Finanzas Familiares",
    }


# ----------------------------------------------------------- registration --
class ClientRegistration(BaseModel):
    redirect_uris: list[str] = Field(min_length=1, max_length=10)
    client_name: str | None = Field(default=None, max_length=200)
    client_uri: str | None = Field(default=None, max_length=500)
    token_endpoint_auth_method: str = "client_secret_basic"
    grant_types: list[str] = ["authorization_code", "refresh_token"]
    response_types: list[str] = ["code"]
    scope: str | None = None


@router.post("/oauth/register", include_in_schema=False)
def register_client(payload: ClientRegistration, request: Request, db: DbDep) -> JSONResponse:
    limiter.check(
        f"oauth-register:{client_ip(request)}", settings.oauth_register_limit, settings.oauth_register_window_seconds
    )
    bad = next((uri for uri in payload.redirect_uris if len(uri) > 2000 or not oauth.redirect_uri_allowed(uri)), None)
    if bad is not None:
        return _error("invalid_redirect_uri", f"Redirect URI not allowed: {bad[:200]}")
    if payload.token_endpoint_auth_method not in oauth.AUTH_METHODS:
        return _error("invalid_client_metadata", "Unsupported token_endpoint_auth_method")
    if not set(payload.grant_types) <= {"authorization_code", "refresh_token"} or "authorization_code" not in payload.grant_types:
        return _error("invalid_client_metadata", "grant_types must include authorization_code")
    if payload.response_types != ["code"]:
        return _error("invalid_client_metadata", "response_types must be ['code']")

    client_id = secrets.token_urlsafe(24)
    secret = None if payload.token_endpoint_auth_method == "none" else oauth.new_secret()
    client = OAuthClient(
        id=client_id,
        secret_hash=oauth.sha256(secret) if secret else None,
        token_endpoint_auth_method=payload.token_endpoint_auth_method,
        name=(payload.client_name or "").strip() or "Cliente MCP",
        client_uri=payload.client_uri,
        redirect_uris=payload.redirect_uris,
    )
    db.add(client)
    db.commit()
    body = {
        "client_id": client_id,
        "client_id_issued_at": int(oauth.utcnow().timestamp()),
        "client_name": client.name,
        "redirect_uris": client.redirect_uris,
        "token_endpoint_auth_method": client.token_endpoint_auth_method,
        "grant_types": payload.grant_types,
        "response_types": ["code"],
    }
    if secret:
        body |= {"client_secret": secret, "client_secret_expires_at": 0}
    return JSONResponse(body, status_code=201, headers=NO_STORE)


# ---------------------------------------------------------- authorization --
def _error_page(message: str) -> HTMLResponse:
    """Shown when the client itself is broken: there is nowhere safe to redirect."""
    return HTMLResponse(
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
        "<title>Autorización no válida</title>"
        "<body style='font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem'>"
        f"<h1>No se pudo autorizar</h1><p>{message}</p><p><a href='/app'>Volver a la app</a></p>",
        status_code=400,
    )


@router.get("/oauth/authorize", include_in_schema=False)
def authorize(
    request: Request,
    db: DbDep,
    client_id: str = "",
    redirect_uri: str | None = None,
    response_type: str = "",
    code_challenge: str | None = None,
    code_challenge_method: str | None = None,
    scope: str | None = None,
    state: str | None = None,
    resource: str | None = None,
):
    client = db.get(OAuthClient, client_id) if client_id else None
    if client is None:
        return _error_page("La aplicación que intenta conectarse no está registrada. Vuelve a agregar el conector.")
    if redirect_uri is None and len(client.redirect_uris) == 1:
        redirect_uri = client.redirect_uris[0]
    if redirect_uri not in client.redirect_uris:
        return _error_page("La dirección de regreso no coincide con la registrada por la aplicación.")

    def fail(code: str, description: str) -> RedirectResponse:
        target = oauth.with_query(redirect_uri, error=code, error_description=description, state=state)
        return RedirectResponse(target, status_code=302)

    if response_type != "code":
        return fail("unsupported_response_type", "Only response_type=code is supported")
    if not code_challenge or code_challenge_method != "S256" or not 43 <= len(code_challenge) <= 128:
        return fail("invalid_request", "PKCE with code_challenge_method=S256 is required")
    scopes = oauth.parse_scope(scope)
    if scopes is None:
        return fail("invalid_scope", f"Supported scopes: {' '.join(oauth.SUPPORTED_SCOPES)}")

    pending = oauth.sign_authorization_request({
        "client_id": client.id,
        "redirect_uri": redirect_uri,
        "code_challenge": code_challenge,
        "scope": " ".join(scopes),
        "state": state,
        "resource": resource,
        "iss": oauth.base_url(request),
    })
    return RedirectResponse(oauth.with_query(f"{oauth.base_url(request)}/authorize", request=pending), status_code=302)


def _pending(token: str) -> dict:
    try:
        return oauth.read_authorization_request(token)
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=400, detail="La solicitud expiró. Vuelve a conectar desde la otra aplicación."
        ) from None


@router.get("/oauth/consent")
def consent_details(request: str, db: DbDep, user: CurrentUserDep) -> dict:
    pending = _pending(request)
    client = db.get(OAuthClient, pending["client_id"])
    if client is None:
        raise HTTPException(status_code=400, detail="La aplicación ya no está registrada.")
    redirect_host = urlsplit(pending["redirect_uri"])
    return {
        "clientName": client.name,
        "clientUri": client.client_uri,
        "redirectHost": redirect_host.netloc or f"{redirect_host.scheme}://",
        "scopes": pending["scope"].split(),
        "userEmail": user.email,
        "householdName": user.household.name if user.household else None,
    }


class ConsentDecision(BaseModel):
    request: str
    approve: bool
    #: The user may downgrade to read-only on the consent page.
    allow_write: bool = Field(default=True, alias="allowWrite")


@router.post("/oauth/consent")
def consent_decision(payload: ConsentDecision, db: DbDep, user: CurrentUserDep) -> dict:
    pending = _pending(payload.request)
    redirect_uri, state = pending["redirect_uri"], pending.get("state")
    if not payload.approve:
        return {"redirectTo": oauth.with_query(redirect_uri, error="access_denied", state=state, iss=pending.get("iss"))}
    if db.get(OAuthClient, pending["client_id"]) is None:
        raise HTTPException(status_code=400, detail="La aplicación ya no está registrada.")
    scopes = pending["scope"].split()
    if not payload.allow_write:
        scopes = [s for s in scopes if s != oauth.SCOPE_WRITE]
    code = oauth.new_secret()
    db.add(OAuthGrant(
        client_id=pending["client_id"],
        user_id=user.id,
        scope=" ".join(scopes),
        resource=pending.get("resource"),
        redirect_uri=redirect_uri,
        code_hash=oauth.sha256(code),
        code_challenge=pending["code_challenge"],
        code_expires_at=oauth.utcnow() + oauth.CODE_TTL,
    ))
    db.commit()
    return {"redirectTo": oauth.with_query(redirect_uri, code=code, state=state, iss=pending.get("iss"))}


# ------------------------------------------------------------------ token --
def _authenticate_client(
    db, authorization: str | None, client_id: str | None, client_secret: str | None
) -> OAuthClient | JSONResponse:
    if authorization and authorization.lower().startswith("basic "):
        try:
            decoded = base64.b64decode(authorization[6:]).decode()
            basic_id, _, basic_secret = decoded.partition(":")
        except (binascii.Error, UnicodeDecodeError):
            return _error("invalid_client", "Malformed Basic credentials", 401)
        client_id, client_secret = unquote(basic_id), unquote(basic_secret)
    client = db.get(OAuthClient, client_id) if client_id else None
    if client is None:
        return _error("invalid_client", "Unknown client", 401)
    if client.secret_hash is not None:
        if not client_secret or not secrets.compare_digest(oauth.sha256(client_secret), client.secret_hash):
            return _error("invalid_client", "Invalid client credentials", 401)
    return client


@router.post("/oauth/token", include_in_schema=False)
def token(
    request: Request,
    db: DbDep,
    grant_type: Annotated[str, Form()],
    code: Annotated[str | None, Form()] = None,
    redirect_uri: Annotated[str | None, Form()] = None,
    code_verifier: Annotated[str | None, Form()] = None,
    refresh_token: Annotated[str | None, Form()] = None,
    scope: Annotated[str | None, Form()] = None,
    client_id: Annotated[str | None, Form()] = None,
    client_secret: Annotated[str | None, Form()] = None,
    resource: Annotated[str | None, Form()] = None,  # noqa: ARG001 - accepted (RFC 8707), tokens are opaque
) -> JSONResponse:
    client = _authenticate_client(db, request.headers.get("authorization"), client_id, client_secret)
    if isinstance(client, JSONResponse):
        return client

    if grant_type == "authorization_code":
        if not code or not code_verifier:
            return _error("invalid_request", "code and code_verifier are required")
        grant = db.scalar(select(OAuthGrant).where(OAuthGrant.code_hash == oauth.sha256(code)))
        if grant is None or grant.client_id != client.id or grant.revoked_at is not None:
            return _error("invalid_grant", "Invalid authorization code")
        if grant.code_used_at is not None:
            # A replayed code means it leaked: void everything issued with it.
            oauth.revoke_grant(db, grant)
            db.commit()
            return _error("invalid_grant", "Authorization code already used")
        if grant.code_expires_at <= oauth.utcnow():
            return _error("invalid_grant", "Authorization code expired")
        if redirect_uri is not None and redirect_uri != grant.redirect_uri:
            return _error("invalid_grant", "redirect_uri does not match")
        if not oauth.pkce_matches(code_verifier, grant.code_challenge):
            return _error("invalid_grant", "PKCE verification failed")
        grant.code_used_at = oauth.utcnow()
        body = oauth.issue_tokens(db, grant)
        db.commit()
        return JSONResponse(body, headers=NO_STORE)

    if grant_type == "refresh_token":
        if not refresh_token:
            return _error("invalid_request", "refresh_token is required")
        row = db.get(OAuthToken, oauth.sha256(refresh_token))
        if row is None or row.kind != "refresh" or row.grant.client_id != client.id:
            return _error("invalid_grant", "Invalid refresh token")
        grant = row.grant
        if row.revoked_at is not None and grant.revoked_at is None:
            # Refresh tokens rotate; an old one coming back means it was stolen.
            oauth.revoke_grant(db, grant)
            db.commit()
            return _error("invalid_grant", "Refresh token already used")
        if row.revoked_at is not None or grant.revoked_at is not None or row.expires_at <= oauth.utcnow():
            return _error("invalid_grant", "Refresh token expired or revoked")
        if scope:
            narrowed = oauth.parse_scope(scope)
            if narrowed is None or not set(narrowed) <= set(grant.scope.split()):
                return _error("invalid_scope", "Cannot widen the granted scope")
            grant.scope = " ".join(narrowed)
        row.revoked_at = oauth.utcnow()
        body = oauth.issue_tokens(db, grant)
        db.commit()
        return JSONResponse(body, headers=NO_STORE)

    return _error("unsupported_grant_type", "Use authorization_code or refresh_token")


@router.post("/oauth/revoke", include_in_schema=False)
def revoke(
    request: Request,
    db: DbDep,
    token: Annotated[str, Form()],
    token_type_hint: Annotated[str | None, Form()] = None,  # noqa: ARG001
    client_id: Annotated[str | None, Form()] = None,
    client_secret: Annotated[str | None, Form()] = None,
) -> JSONResponse:
    client = _authenticate_client(db, request.headers.get("authorization"), client_id, client_secret)
    if isinstance(client, JSONResponse):
        return client
    row = db.get(OAuthToken, oauth.sha256(token))
    if row is not None and row.grant.client_id == client.id:
        if row.kind == "refresh":
            oauth.revoke_grant(db, row.grant)
        else:
            row.revoked_at = row.revoked_at or oauth.utcnow()
        db.commit()
    return JSONResponse({}, headers=NO_STORE)  # RFC 7009: 200 even for unknown tokens


# ------------------------------------------------------------ connections --
class ConnectionOut(BaseModel):
    id: str
    client_name: str = Field(serialization_alias="clientName")
    scopes: list[str]
    created_at: str = Field(serialization_alias="createdAt")
    last_used_at: str | None = Field(serialization_alias="lastUsedAt")


@router.get("/oauth/connections")
def list_connections(request: Request, db: DbDep, user: CurrentUserDep) -> dict:
    grants = db.scalars(
        select(OAuthGrant)
        .where(
            OAuthGrant.user_id == user.id,
            OAuthGrant.revoked_at.is_(None),
            OAuthGrant.code_used_at.is_not(None),
        )
        .order_by(OAuthGrant.created_at.desc())
    ).all()
    connections = [
        ConnectionOut(
            id=g.id,
            client_name=g.client.name,
            scopes=g.scope.split(),
            created_at=g.created_at.isoformat() + "Z",
            last_used_at=g.last_used_at.isoformat() + "Z" if g.last_used_at else None,
        ).model_dump(by_alias=True)
        for g in grants
    ]
    return {"mcpUrl": oauth.mcp_url(request), "connections": connections}


@router.delete("/oauth/connections/{grant_id}", status_code=204)
def delete_connection(grant_id: str, db: DbDep, user: CurrentUserDep) -> None:
    grant = db.get(OAuthGrant, grant_id)
    if grant is None or grant.user_id != user.id:
        raise HTTPException(status_code=404, detail="Conexión no encontrada")
    oauth.revoke_grant(db, grant)
    db.commit()

