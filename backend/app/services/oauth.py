"""OAuth 2.1 authorization server used by the MCP endpoint (docs/mcp.md).

Tokens are opaque random strings; the database keeps only their SHA-256, so a
leaked backup cannot be replayed. Every token belongs to a grant (one user's
consent for one client) and revoking the grant voids all of its tokens.
"""

import base64
import hashlib
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlsplit, urlunsplit, parse_qsl

import jwt
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session
from starlette.requests import Request

from app.config import settings
from app.models import OAuthGrant, OAuthToken

SCOPE_READ = "budget:read"
SCOPE_WRITE = "budget:write"
SUPPORTED_SCOPES = (SCOPE_READ, SCOPE_WRITE)
AUTH_METHODS = ("none", "client_secret_post", "client_secret_basic")

CODE_TTL = timedelta(minutes=5)
REQUEST_TTL = timedelta(minutes=10)
#: Audience of the signed "pending authorization" token handed to the consent
#: page. The session decoder rejects any JWT with an audience, so this token
#: can never be used as a login.
REQUEST_AUDIENCE = "budget:oauth-authorization-request"
#: Writing last_used_at on every MCP call would mean a write per request.
LAST_USED_RESOLUTION = timedelta(minutes=5)


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def new_secret() -> str:
    return secrets.token_urlsafe(32)


# ------------------------------------------------------------------- URLs --
def base_url(request: Request) -> str:
    """Public origin of the app, without a trailing slash."""
    if settings.public_url:
        return settings.public_url.rstrip("/")
    return str(request.base_url).rstrip("/")


def mcp_url(request: Request) -> str:
    return f"{base_url(request)}/mcp"


def resource_metadata_url(request: Request, resource_path: str = "mcp") -> str:
    return f"{base_url(request)}/.well-known/oauth-protected-resource/{resource_path}"


def with_query(url: str, **params: str | None) -> str:
    parts = urlsplit(url)
    query = parse_qsl(parts.query, keep_blank_values=True)
    query += [(k, v) for k, v in params.items() if v is not None]
    return urlunsplit(parts._replace(query=urlencode(query)))


# ----------------------------------------------------------------- scopes --
def parse_scope(raw: str | None) -> list[str] | None:
    """Requested scopes in canonical order; all of them when none is given.

    Returns ``None`` when the request names a scope this server does not know.
    """
    if not raw or not raw.strip():
        return list(SUPPORTED_SCOPES)
    requested = set(raw.split())
    if not requested <= set(SUPPORTED_SCOPES):
        return None
    if SCOPE_WRITE in requested:  # writing without reading makes no sense
        requested.add(SCOPE_READ)
    return [s for s in SUPPORTED_SCOPES if s in requested]


# ------------------------------------------------------- redirect URIs --
_LOOPBACK = {"localhost", "127.0.0.1", "[::1]", "::1"}
_FORBIDDEN_SCHEMES = {"javascript", "data", "file", "vbscript", "blob", "about"}


def redirect_uri_allowed(uri: str) -> bool:
    """https anywhere, http only on loopback (native apps), or a private-use
    scheme such as ``cursor://`` (RFC 8252). No fragments."""
    try:
        parts = urlsplit(uri)
    except ValueError:
        return False
    if parts.fragment or not parts.scheme:
        return False
    scheme = parts.scheme.lower()
    if scheme == "https":
        return bool(parts.netloc)
    if scheme == "http":
        return (parts.hostname or "") in _LOOPBACK
    return scheme not in _FORBIDDEN_SCHEMES and re.fullmatch(r"[a-z][a-z0-9+.-]*", scheme) is not None


# ------------------------------------------------------------------ PKCE --
def pkce_matches(verifier: str, challenge: str) -> bool:
    digest = hashlib.sha256(verifier.encode()).digest()
    computed = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    return secrets.compare_digest(computed, challenge)


# ------------------------------------------------- authorization request --
def sign_authorization_request(params: dict[str, str | None]) -> str:
    payload = {**params, "aud": REQUEST_AUDIENCE, "exp": datetime.now(timezone.utc) + REQUEST_TTL}
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def read_authorization_request(token: str) -> dict:
    """Raises ``jwt.PyJWTError`` when the request is forged or expired."""
    return jwt.decode(
        token, settings.jwt_secret, algorithms=[settings.jwt_algorithm], audience=REQUEST_AUDIENCE
    )


# ---------------------------------------------------------------- tokens --
def issue_tokens(db: Session, grant: OAuthGrant) -> dict:
    """New access + refresh token pair for a grant (token endpoint response)."""
    now = utcnow()
    access, refresh = new_secret(), new_secret()
    access_ttl = timedelta(minutes=settings.oauth_access_token_minutes)
    db.add_all([
        OAuthToken(token_hash=sha256(access), grant_id=grant.id, kind="access", expires_at=now + access_ttl),
        OAuthToken(
            token_hash=sha256(refresh),
            grant_id=grant.id,
            kind="refresh",
            expires_at=now + timedelta(days=settings.oauth_refresh_token_days),
        ),
    ])
    grant.last_used_at = now
    db.flush()
    return {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": int(access_ttl.total_seconds()),
        "refresh_token": refresh,
        "scope": grant.scope,
    }


def revoke_grant(db: Session, grant: OAuthGrant) -> None:
    now = utcnow()
    if grant.revoked_at is None:
        grant.revoked_at = now
    grant.code_hash = None
    db.execute(
        update(OAuthToken)
        .where(OAuthToken.grant_id == grant.id, OAuthToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    db.flush()


def revoke_user_grants(db: Session, user_id: str) -> None:
    """Disconnects every client of a user (password change, member removal)."""
    for grant in db.scalars(select(OAuthGrant).where(OAuthGrant.user_id == user_id, OAuthGrant.revoked_at.is_(None))):
        revoke_grant(db, grant)


@dataclass(frozen=True)
class AccessContext:
    user_id: str
    grant_id: str
    scopes: frozenset[str]

    def can_write(self) -> bool:
        return SCOPE_WRITE in self.scopes


def verify_access_token(db: Session, token: str) -> AccessContext | None:
    row = db.get(OAuthToken, sha256(token))
    now = utcnow()
    if row is None or row.kind != "access" or row.revoked_at is not None or row.expires_at <= now:
        return None
    grant = row.grant
    if grant.revoked_at is not None:
        return None
    if grant.last_used_at is None or now - grant.last_used_at > LAST_USED_RESOLUTION:
        grant.last_used_at = now
        db.commit()
    return AccessContext(user_id=grant.user_id, grant_id=grant.id, scopes=frozenset(grant.scope.split()))


def purge_expired(db: Session) -> int:
    """Deletes expired tokens and authorizations that were never completed.

    Clients refresh about hourly and each refresh stores a new pair, so
    without this the table grows forever. A rotated refresh token is kept
    until it expires, because reuse detection needs it.
    """
    now = utcnow()
    tokens = db.execute(delete(OAuthToken).where(OAuthToken.expires_at < now)).rowcount or 0
    pending = db.execute(
        delete(OAuthGrant).where(OAuthGrant.code_used_at.is_(None), OAuthGrant.code_expires_at < now - timedelta(days=1))
    ).rowcount or 0
    db.commit()
    return tokens + pending
