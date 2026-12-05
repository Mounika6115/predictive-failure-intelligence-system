"""Authentication primitives (stdlib only).

Passwords are stored as PBKDF2-HMAC-SHA256 with a per-user random salt.
Sessions are opaque random tokens; the database keeps only a SHA-256 digest,
so a database leak does not hand out usable session cookies.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import threading
import time
from collections import deque

COOKIE_NAME = "pfis_session"
PBKDF2_ITERATIONS = 600_000
MIN_PASSWORD_LENGTH = 10
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def is_valid_email(email: str) -> bool:
    return bool(_EMAIL_RE.match(normalize_email(email)))


def hash_password(password: str, iterations: int = PBKDF2_ITERATIONS) -> str:
    if not password:
        raise ValueError("Password must not be empty")
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2_sha256${iterations}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    if not password or not stored:
        return False
    try:
        algorithm, iteration_text, salt_hex, digest_hex = stored.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        iterations = int(iteration_text)
        if iterations < 1:
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def validate_password_strength(password: str) -> None:
    if len(password or "") < MIN_PASSWORD_LENGTH:
        raise ValueError(f"Password must be at least {MIN_PASSWORD_LENGTH} characters long")
    if not re.search(r"[A-Z]", password):
        raise ValueError("Password must contain at least one uppercase letter")
    if not re.search(r"[a-z]", password):
        raise ValueError("Password must contain at least one lowercase letter")
    if not re.search(r"[0-9]", password):
        raise ValueError("Password must contain at least one number")


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class LoginRateLimiter:
    """In-process sliding-window limiter for failed sign-in attempts.

    The key is normally ``ip|email``. A successful login clears that key.
    State is intentionally not persisted: a restart clears throttles, which is
    acceptable for a single-process local deployment.
    """

    def __init__(self, max_failures: int = 8, window_seconds: float = 300.0):
        self.max_failures = max(1, int(max_failures))
        self.window_seconds = max(1.0, float(window_seconds))
        self._failures: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _trim(self, key: str, now: float) -> deque[float] | None:
        attempts = self._failures.get(key)
        if attempts is None:
            return None
        cutoff = now - self.window_seconds
        while attempts and attempts[0] <= cutoff:
            attempts.popleft()
        if not attempts:
            self._failures.pop(key, None)
            return None
        return attempts

    def _prune_all(self, now: float) -> None:
        if len(self._failures) < 512:
            return
        cutoff = now - self.window_seconds
        stale = [key for key, attempts in self._failures.items() if not attempts or attempts[-1] <= cutoff]
        for key in stale:
            self._failures.pop(key, None)

    def retry_after(self, key: str) -> float:
        now = time.time()
        with self._lock:
            self._prune_all(now)
            attempts = self._trim(key, now)
            if attempts is None or len(attempts) < self.max_failures:
                return 0.0
            return max(0.0, attempts[0] + self.window_seconds - now)

    def record_failure(self, key: str) -> None:
        now = time.time()
        with self._lock:
            self._prune_all(now)
            attempts = self._trim(key, now)
            if attempts is None:
                attempts = deque()
                self._failures[key] = attempts
            attempts.append(now)

    def clear(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)
