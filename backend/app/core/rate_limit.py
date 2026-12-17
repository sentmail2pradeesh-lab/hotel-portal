import time
from collections import defaultdict, deque
from threading import Lock
from fastapi import HTTPException, Request, status


class SlidingWindowRateLimiter:
    """
    Thread-safe in-memory sliding-window rate limiter for authentication & sensitive endpoints.
    Protects against brute-force password guessing and registration spam.
    """
    def __init__(self, max_failures: int = 10, window_seconds: int = 60):
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self._failures: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def _client_key(self, request: Request, scope: str) -> str:
        forwarded = request.headers.get("x-forwarded-for")
        ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "unknown")
        return f"{scope}:{ip}"

    def _prune(self, dq: deque[float], now: float) -> None:
        cutoff = now - self.window_seconds
        while dq and dq[0] < cutoff:
            dq.popleft()

    def check(self, request: Request, scope: str = "auth") -> None:
        key = self._client_key(request, scope)
        now = time.monotonic()
        with self._lock:
            dq = self._failures[key]
            self._prune(dq, now)
            if len(dq) >= self.max_failures:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many failed attempts. Please wait a minute before trying again."
                )

    def record_failure(self, request: Request, scope: str = "auth") -> None:
        key = self._client_key(request, scope)
        now = time.monotonic()
        with self._lock:
            dq = self._failures[key]
            self._prune(dq, now)
            dq.append(now)

    def clear(self, request: Request, scope: str = "auth") -> None:
        key = self._client_key(request, scope)
        with self._lock:
            self._failures.pop(key, None)

    def reset_all(self) -> None:
        with self._lock:
            self._failures.clear()


auth_rate_limiter = SlidingWindowRateLimiter(max_failures=10, window_seconds=60)
