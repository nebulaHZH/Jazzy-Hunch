"""FastAPI shared dependencies."""

from __future__ import annotations

from src.storage.db import get_session

get_db = get_session

__all__ = ["get_session", "get_db"]
