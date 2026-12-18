"""FastAPI 公共依赖。"""

from __future__ import annotations

from fastapi import Depends
from sqlmodel import Session

from src.services.material import MaterialService
from src.storage.db import get_session
from src.storage.file_storage import FileStorage
from src.storage.repositories.file_repo import FileRepository

get_db = get_session


def get_file_storage() -> FileStorage:
    """获取文件存储实例。"""
    return FileStorage()


def get_file_repo(session: Session = Depends(get_session)) -> FileRepository:
    """获取绑定当前请求会话的 FileRepository。"""
    return FileRepository(session)


def get_material_service(
    file_repo: FileRepository = Depends(get_file_repo),
    file_storage: FileStorage = Depends(get_file_storage),
) -> MaterialService:
    """获取 MaterialService 实例。"""
    return MaterialService(
        file_repo=file_repo,
        file_storage=file_storage,
    )


__all__ = [
    "get_session",
    "get_db",
    "get_file_storage",
    "get_file_repo",
    "get_material_service",
]
