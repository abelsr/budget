"""HTTP transports for the MCP server, behind OAuth bearer tokens.

  /mcp            Streamable HTTP (current MCP spec; responses stream as SSE)
  /mcp/sse        HTTP+SSE (the older transport, for clients that only speak it)
  /mcp/messages/  where SSE clients POST their messages

Each request must carry ``Authorization: Bearer <access token>`` issued by
/oauth/token. Without it the answer is 401 with a ``WWW-Authenticate`` header
that points the client at the protected-resource metadata, which is how MCP
clients discover the OAuth flow.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import anyio.to_thread
from fastapi import FastAPI
from mcp.server.sse import SseServerTransport
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route
from starlette.types import Receive, Scope, Send

from app.mcp_server.tools import ACCESS_SCOPE_KEY, _session, bind_app, mcp
from app.services import oauth

# Bearer tokens, not cookies, authenticate every request, so DNS rebinding
# (the reason the SDK checks Host/Origin) cannot borrow a browser's session.
_NO_HOST_CHECK = TransportSecuritySettings(enable_dns_rebinding_protection=False)

_sse = SseServerTransport("/mcp/messages/", security_settings=_NO_HOST_CHECK)
_streamable: StreamableHTTPSessionManager | None = None


def _verify(token: str) -> oauth.AccessContext | None:
    with _session() as db:
        return oauth.verify_access_token(db, token)


class _Authenticated:
    """ASGI wrapper: resolves the bearer token, then hands over to the transport."""

    def __init__(self, handler, resource_path: str) -> None:
        self.handler = handler
        self.resource_path = resource_path

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        request = Request(scope)
        header = request.headers.get("authorization", "")
        token = header[7:].strip() if header[:7].lower() == "bearer " else ""
        access = await anyio.to_thread.run_sync(_verify, token) if token else None
        if access is None:
            metadata = oauth.resource_metadata_url(request, self.resource_path)
            challenge = f'Bearer realm="budget", resource_metadata="{metadata}"'
            if token:
                challenge += ', error="invalid_token", error_description="The access token is invalid or expired"'
            response = JSONResponse(
                {"error": "invalid_token" if token else "unauthorized", "error_description": "Authentication required"},
                status_code=401,
                headers={"WWW-Authenticate": challenge},
            )
            await response(scope, receive, send)
            return
        scope[ACCESS_SCOPE_KEY] = access
        await self.handler(scope, receive, send)


async def _streamable_http(scope: Scope, receive: Receive, send: Send) -> None:
    if _streamable is None:  # pragma: no cover - only outside the app lifespan
        await Response("MCP server is not running", status_code=503)(scope, receive, send)
        return
    await _streamable.handle_request(scope, receive, send)


async def _sse_stream(scope: Scope, receive: Receive, send: Send) -> None:
    server = mcp._lowlevel_server
    async with _sse.connect_sse(scope, receive, send) as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


def install(app: FastAPI) -> None:
    bind_app(app)
    app.router.routes.extend([
        Route("/mcp", _Authenticated(_streamable_http, "mcp"), methods=["GET", "POST", "DELETE"]),
        Route("/mcp/sse", _Authenticated(_sse_stream, "mcp/sse"), methods=["GET"]),
        Route("/mcp/messages/", _Authenticated(_sse.handle_post_message, "mcp/sse"), methods=["POST"]),
    ])


@asynccontextmanager
async def lifespan() -> AsyncIterator[None]:
    """Runs the Streamable HTTP session manager (one per app lifespan)."""
    global _streamable
    # Stateless: every POST is self-contained, so a backend restart (e.g. an
    # in-app update) never strands a client with an unknown session id.
    manager = StreamableHTTPSessionManager(app=mcp._lowlevel_server, stateless=True, security_settings=_NO_HOST_CHECK)
    async with manager.run():
        _streamable = manager
        try:
            yield
        finally:
            _streamable = None
