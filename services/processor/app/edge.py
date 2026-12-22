"""Only the website's edge proxy may use the job API (M8B, ADR-041).

The site is static files on a CDN; its Worker forwards `/api/processor/*` here.
The processor's public address could otherwise be called by anyone, which would
spend the free hosting allowance and let a caller pick any address for the
per-client limits. So, when `PROCESSOR_EDGE_SECRET` is set:

* every request except `/health/*` must carry `X-Edge-Secret` equal to it, or it
  is refused with ``403 forbidden`` before any route runs (deny by default: a
  route added later is protected too);
* after that check, `X-Edge-Client-Address` (set by the Worker from the
  network-layer address Cloudflare reports) is kept for `app.jobs.client` to use
  as the caller. Without a valid secret the header never gets that far.

Health checks stay open: the hosting platform's probes and uptime monitors have
no secret and learn nothing from a "live" or "ready".

Pure ASGI, so no request or response body is buffered. The secret is compared in
constant time and is never logged or echoed.
"""

from __future__ import annotations

import hmac
from typing import Final

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.errors import MESSAGES, STATUS, ErrorCode

SECRET_HEADER: Final[bytes] = b"x-edge-secret"
CLIENT_HEADER: Final[bytes] = b"x-edge-client-address"
_OPEN_PREFIX: Final[str] = "/health/"


class EdgeGateMiddleware:
    def __init__(self, app: ASGIApp, secret: str) -> None:
        self.app = app
        self._secret = secret.encode()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"].startswith(_OPEN_PREFIX):
            await self.app(scope, receive, send)
            return

        provided: bytes | None = None
        client: bytes | None = None
        for name, value in scope["headers"]:
            if name == SECRET_HEADER:
                provided = value
            elif name == CLIENT_HEADER:
                client = value

        if provided is None or not hmac.compare_digest(provided, self._secret):
            code = ErrorCode.FORBIDDEN
            response = JSONResponse(
                status_code=STATUS[code],
                content={"detail": {"code": code.value, "message": MESSAGES[code]}},
            )
            await response(scope, receive, send)
            return

        if client is not None:
            scope.setdefault("state", {})["edge_client_address"] = client.decode(
                "latin-1"
            )
        await self.app(scope, receive, send)
