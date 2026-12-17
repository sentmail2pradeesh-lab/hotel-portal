import asyncio
import json
import logging
from typing import Dict, Set, Optional

logger = logging.getLogger(__name__)

class EventBus:
    """
    In-memory Server-Sent Events (SSE) broadcaster for multi-clerk front desk sync.
    Distributes real-time property mutation events to all connected front desk browsers.
    """
    def __init__(self):
        # Maps firm_id -> Set of asyncio.Queue
        self._subscribers: Dict[str, Set[asyncio.Queue]] = {}
        self._lock = asyncio.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop):
        self._loop = loop

    async def subscribe(self, firm_id: str) -> asyncio.Queue:
        try:
            self._loop = asyncio.get_running_loop()
        except RuntimeError:
            pass
        queue = asyncio.Queue(maxsize=100)
        async with self._lock:
            if firm_id not in self._subscribers:
                self._subscribers[firm_id] = set()
            self._subscribers[firm_id].add(queue)
            logger.info("New SSE client subscribed for firm %s. Active clients: %d", firm_id, len(self._subscribers[firm_id]))
        return queue

    async def unsubscribe(self, firm_id: str, queue: asyncio.Queue):
        async with self._lock:
            if firm_id in self._subscribers and queue in self._subscribers[firm_id]:
                self._subscribers[firm_id].remove(queue)
                if not self._subscribers[firm_id]:
                    del self._subscribers[firm_id]
                logger.info("SSE client unsubscribed for firm %s", firm_id)

    async def broadcast(self, firm_id: str, event_type: str, data: dict = None):
        """Broadcasts an event asynchronously to all active sessions for a property."""
        async with self._lock:
            queues = list(self._subscribers.get(firm_id, []))

        if not queues:
            return

        payload = {
            "type": event_type,
            "data": data or {},
            "firm_id": firm_id
        }
        message = f"event: {event_type}\ndata: {json.dumps(payload)}\n\n"

        for q in queues:
            try:
                q.put_nowait(message)
            except asyncio.QueueFull:
                logger.warning("SSE queue full for firm %s, discarding event %s", firm_id, event_type)

    async def broadcast_all(self, event_type: str, data: dict = None):
        """Broadcasts an event to all subscribed properties (e.g. global staff/property updates)."""
        async with self._lock:
            firm_ids = list(self._subscribers.keys())
        for fid in firm_ids:
            await self.broadcast(fid, event_type, data)

event_bus = EventBus()

def broadcast_sync(firm_id: Optional[str], event_type: str, data: dict = None):
    """Helper to dispatch SSE broadcast from synchronous FastAPI route handlers (worker threads)."""
    try:
        target_coro = event_bus.broadcast(firm_id, event_type, data) if firm_id else event_bus.broadcast_all(event_type, data)
        loop = event_bus._loop
        if loop and loop.is_running():
            asyncio.run_coroutine_threadsafe(target_coro, loop)
            return
        try:
            running_loop = asyncio.get_running_loop()
            event_bus._loop = running_loop
            running_loop.create_task(target_coro)
        except RuntimeError:
            target_coro.close()
    except Exception as exc:
        logger.warning("Failed to dispatch SSE broadcast: %s", exc)

