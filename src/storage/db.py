from __future__ import annotations

import logging
import os
from collections.abc import Generator

from dotenv import load_dotenv
from sqlalchemy.engine import Engine
from sqlmodel import Session, SQLModel, create_engine, text

logger = logging.getLogger(__name__)

load_dotenv()

_engine: Engine | None = None




def _get_engine() -> Engine:
    """Return cached SQLAlchemy Engine, raising clearly if DATABASE_URL is unset."""
    global _engine
    if _engine is None:
        url = os.getenv("DATABASE_URL", "").strip()
        if not url:
            raise RuntimeError("请在 .env 中配置 DATABASE_URL")
        _engine = create_engine(url, pool_pre_ping=True, echo=False)
    return _engine


def init_db() -> None:
    """Ensure pgvector extension (on PostgreSQL) and create all SQLModel tables."""
    import src.domain.models
    engine = _get_engine()
    if engine.dialect.name == "postgresql":
        try:
            with engine.begin() as conn:
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        except Exception as exc:
            logger.warning("无法自动启用 pgvector 扩展（请确认服务端已安装）: %s", exc)
    SQLModel.metadata.create_all(engine)


def get_session() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a database Session."""
    with Session(_get_engine()) as session:
        yield session
