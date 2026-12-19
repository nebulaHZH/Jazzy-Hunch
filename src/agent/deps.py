"""Agent 运行时依赖容器。"""

from __future__ import annotations

from dataclasses import dataclass

from src.storage.repositories.file import FileRepository
from src.storage.repositories.student import StudentRepository


@dataclass
class TeacherDeps:
    """私教 Agent 单次调用所需的上下文依赖。"""

    student_id: int
    file_repo: FileRepository
    student_repo: StudentRepository
