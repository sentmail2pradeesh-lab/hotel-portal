import asyncio
import json
from typing import Optional
from fastapi import APIRouter, Request, Query, Header, HTTPException, status
from fastapi.responses import StreamingResponse
import jwt

from backend.database import get_db
from backend.app.core.config import SECRET_KEY, ALGORITHM
from backend.app.core.security import verify_property_access
from backend.app.services.event_bus import event_bus

router = APIRouter(prefix="/events", tags=["Real-time Events"])

def authenticate_event_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        return payload
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid SSE authentication token.")

@router.get("/stream/{firm_id}")
async def event_stream(
    firm_id: str,
    request: Request,
    token: Optional[str] = Query(None),
    authorization: Optional[str] = Header(None),
):
    """
    Server-Sent Events (SSE) live stream for instant multi-clerk front desk synchronization.
    Enforces strict property-level RBAC/tenant isolation before opening the subscription,
    and closes the DB session immediately before streaming so open SSE connections do not
    hold pooled MySQL connections hostage.
    """
    auth_token = token
    if not auth_token and authorization and authorization.startswith("Bearer "):
        auth_token = authorization.split(" ")[1]

    if not auth_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication token required for SSE stream.")

    payload = authenticate_event_token(auth_token)

    db_dep = request.app.dependency_overrides.get(get_db, get_db)
    db_gen = db_dep()
    if hasattr(db_gen, "__next__"):
        db = next(db_gen)
        try:
            allowed = verify_property_access(payload, firm_id, db)
        finally:
            db_gen.close()
    else:
        allowed = verify_property_access(payload, firm_id, db_gen)

    if not allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized to subscribe to events for this property.")

    queue = await event_bus.subscribe(firm_id)
    connected_payload = json.dumps({"status": "connected", "firm_id": firm_id})

    async def sse_generator():
        yield f"event: connected\ndata: {connected_payload}\n\n"
        try:
            while True:
                try:
                    # Wait up to 15 seconds for an event; if timeout, send keep-alive ping
                    message = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield message
                except asyncio.TimeoutError:
                    yield ": keepalive-ping\n\n"
        except asyncio.CancelledError:
            pass
        finally:
            await event_bus.unsubscribe(firm_id, queue)

    return StreamingResponse(
        sse_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )
