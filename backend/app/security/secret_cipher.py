from __future__ import annotations

import base64
import binascii
import hashlib
import logging
from threading import Lock

from cryptography.fernet import Fernet, InvalidToken

from app.config import settings

logger = logging.getLogger(__name__)

ENC_PREFIX = "enc:v1:"

_plaintext_warning_lock = Lock()
_plaintext_warning_logged = False


def _warn_plaintext_once() -> None:
    global _plaintext_warning_logged
    with _plaintext_warning_lock:
        if _plaintext_warning_logged:
            return
        _plaintext_warning_logged = True
    logger.warning(
        "APP_SECRET_KEY is not configured; persisting LLM API keys in plaintext. "
        "Set APP_SECRET_KEY to enable Fernet encryption at rest."
    )


def reset_plaintext_warning_state() -> None:
    """Reset the one-time plaintext persistence warning latch (for tests)."""
    global _plaintext_warning_logged
    with _plaintext_warning_lock:
        _plaintext_warning_logged = False


def is_encrypted(value: str | None) -> bool:
    """Return True when value carries the versioned Fernet ciphertext prefix."""
    return isinstance(value, str) and value.strip().startswith(ENC_PREFIX)


def _derive_fernet_key(secret_key: str) -> bytes:
    """Use a valid 44-byte urlsafe-base64 Fernet key directly or derive via SHA-256."""
    raw_bytes = secret_key.encode("utf-8")
    if len(raw_bytes) == 44:
        try:
            decoded = base64.urlsafe_b64decode(raw_bytes)
            if len(decoded) == 32 and base64.urlsafe_b64encode(decoded) == raw_bytes:
                return raw_bytes
        except (ValueError, binascii.Error):
            pass
    return base64.urlsafe_b64encode(hashlib.sha256(raw_bytes).digest())


class SecretCipher:
    """Fernet encryption utility for persisted LLM API keys at rest."""

    def __init__(self, secret_key: str | bytes | None = None) -> None:
        raw_key: str | bytes | None = (
            settings.app_secret_key if secret_key is None else secret_key
        )
        if isinstance(raw_key, bytes):
            raw_key = raw_key.decode("utf-8")
        normalized = raw_key.strip() if isinstance(raw_key, str) else ""
        self._fernet: Fernet | None = (
            Fernet(_derive_fernet_key(normalized)) if normalized else None
        )

    @property
    def is_configured(self) -> bool:
        return self._fernet is not None

    @staticmethod
    def is_encrypted(value: str | None) -> bool:
        return is_encrypted(value)

    def encrypt(self, value: str | None) -> str | None:
        if value is None or not isinstance(value, str) or not value.strip():
            return None
        if self.is_encrypted(value):
            return value.strip()
        if self._fernet is None:
            _warn_plaintext_once()
            return value
        token = self._fernet.encrypt(value.encode("utf-8")).decode("ascii")
        return f"{ENC_PREFIX}{token}"

    def decrypt(
        self,
        value: str | None,
        *,
        field_name: str | None = None,
    ) -> tuple[str | None, bool]:
        if value is None or not isinstance(value, str):
            return None, False
        cleaned = value.strip()
        if not cleaned:
            return None, False
        if not self.is_encrypted(cleaned):
            return value, False

        label = field_name or "secret"
        if self._fernet is None:
            logger.warning(
                "Stored %s is encrypted but APP_SECRET_KEY is not configured. "
                "Set APP_SECRET_KEY or re-enter the affected API key in Settings.",
                label,
            )
            return None, True

        token = cleaned[len(ENC_PREFIX) :]
        if not token:
            logger.warning(
                "Stored %s has an empty ciphertext payload. "
                "Please re-enter the affected API key in Settings.",
                label,
            )
            return None, True

        try:
            plaintext = self._fernet.decrypt(token.encode("utf-8")).decode("utf-8")
        except (InvalidToken, ValueError, UnicodeDecodeError):
            logger.warning(
                "Stored %s could not be decrypted with the current APP_SECRET_KEY "
                "(InvalidToken). Restore APP_SECRET_KEY or re-enter the affected "
                "API key in Settings.",
                label,
            )
            return None, True

        return (plaintext if plaintext.strip() else None), False
