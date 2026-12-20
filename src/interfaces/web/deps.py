"""FastAPI 公共依赖。"""

from __future__ import annotations

import os

from fastapi import Depends, Request
from sqlmodel import Session

from src.services.chat import ChatService
from src.services.material import MaterialService
from src.services.student import StudentService
from src.services.tts import TTSService
from src.storage.db import get_session
from src.storage.file_storage import FileStorage
from src.storage.repositories.file import FileRepository
from src.storage.repositories.student import StudentRepository

get_db = get_session


def get_file_storage() -> FileStorage:
    """获取文件存储实例。"""
    return FileStorage()


def get_file_repo(session: Session = Depends(get_session)) -> FileRepository:
    """获取绑定当前请求会话的 FileRepository。"""
    return FileRepository(session)


def get_student_repo(session: Session = Depends(get_session)) -> StudentRepository:
    """获取绑定当前请求会话的 StudentRepository。"""
    return StudentRepository(session)


def get_student_service(
    student_repo: StudentRepository = Depends(get_student_repo),
) -> StudentService:
    """获取 StudentService 实例。"""
    return StudentService(student_repo=student_repo)


def get_teacher_agent(
    request: Request,
    file_repo: FileRepository = Depends(get_file_repo),
    student_repo: StudentRepository = Depends(get_student_repo),
) -> ChatService:
    """从 app.state 获取全局私教 Agent 并包装为 ChatService。"""
    return ChatService(
        agent=request.app.state.teacher_agent,
        file_repo=file_repo,
        student_repo=student_repo,
        code_coach_agent=getattr(request.app.state, "code_coach_agent", None),
    )


def get_material_service(
    request: Request,
    file_repo: FileRepository = Depends(get_file_repo),
    file_storage: FileStorage = Depends(get_file_storage),
) -> MaterialService:
    """获取 MaterialService 实例。"""
    return MaterialService(
        file_repo=file_repo,
        file_storage=file_storage,
        outline_agent=getattr(request.app.state, "outline_agent", None),
        card_coach_agent=getattr(request.app.state, "card_coach_agent", None),
    )


def get_tts_service() -> TTSService:
    """获取绑定豆包 TTS 配置的 TTSService 实例。"""
    return TTSService(
        api_key=os.getenv("DOUBAO_TTS_API_KEY", ""),
        resource_id=os.getenv("DOUBAO_TTS_RESOURCE_ID", "seed-tts-2.0"),
    )


__all__ = [
    "get_session",
    "get_db",
    "get_file_storage",
    "get_file_repo",
    "get_student_repo",
    "get_student_service",
    "get_teacher_agent",
    "get_material_service",
    "get_tts_service",
]
