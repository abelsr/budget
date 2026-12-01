"""OAuth 2.1 authorization server for the MCP endpoint.

- ``OAuthClient``: a client registered through dynamic client registration
  (RFC 7591), e.g. Claude or another MCP client.
- ``OAuthGrant``: one user's consent for one client ("a connection"). It also
  carries the single-use authorization code until the client exchanges it.
- ``OAuthToken``: opaque access/refresh tokens. Only their SHA-256 is stored.

Revoking a grant voids every token issued under it.
"""

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.identity import new_id


class OAuthClient(Base):
    __tablename__ = "oauth_clients"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    #: SHA-256 of the client secret; NULL for public clients (auth method "none").
    secret_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    token_endpoint_auth_method: Mapped[str] = mapped_column(String(32), default="none")
    name: Mapped[str] = mapped_column(String(200))
    client_uri: Mapped[str | None] = mapped_column(String(500), nullable=True)
    redirect_uris: Mapped[list[str]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class OAuthGrant(Base):
    __tablename__ = "oauth_grants"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    client_id: Mapped[str] = mapped_column(ForeignKey("oauth_clients.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    scope: Mapped[str] = mapped_column(String(200))
    resource: Mapped[str | None] = mapped_column(String(500), nullable=True)
    redirect_uri: Mapped[str] = mapped_column(String(2000))
    code_hash: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    code_challenge: Mapped[str] = mapped_column(String(128))
    code_expires_at: Mapped[datetime] = mapped_column(DateTime)
    #: Set when the code is exchanged; a grant without it is still pending.
    code_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    client: Mapped[OAuthClient] = relationship()


class OAuthToken(Base):
    __tablename__ = "oauth_tokens"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    grant_id: Mapped[str] = mapped_column(ForeignKey("oauth_grants.id", ondelete="CASCADE"), index=True)
    #: "access" | "refresh"
    kind: Mapped[str] = mapped_column(String(10))
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    grant: Mapped[OAuthGrant] = relationship()
