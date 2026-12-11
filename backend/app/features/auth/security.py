"""Password hashing and session tokens — standard library only.

Passwords are hashed with scrypt (memory-hard, in `hashlib`). The stored
string carries its own parameters — `scrypt$n$r$p$salt$hash` — so the cost can
be raised later without breaking existing hashes.
"""

import base64
import hashlib
import hmac
import secrets

SCRYPT_N = 2**15  # CPU/memory cost (~32 MiB with r=8)
SCRYPT_R = 8
SCRYPT_P = 1
_MAXMEM = 128 * 1024 * 1024


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(
        password.encode(), salt=salt, n=n, r=r, p=p, maxmem=_MAXMEM, dklen=32
    )


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    """Constant-time check of `password` against a stored hash."""
    try:
        algo, n, r, p, salt, digest = stored.split("$")
        if algo != "scrypt":
            return False
        got = _scrypt(password, _unb64(salt), int(n), int(r), int(p))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(got, _unb64(digest))


# Checked when the email is unknown, so a wrong email takes as long as a wrong
# password (no timing hint about which accounts exist).
DUMMY_HASH = hash_password(secrets.token_urlsafe(16))


def new_token() -> str:
    """A fresh session token for the cookie (256 bits)."""
    return secrets.token_urlsafe(32)


def token_id(token: str) -> str:
    """The stored id of a session token (its SHA-256)."""
    return hashlib.sha256(token.encode()).hexdigest()
