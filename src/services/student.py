"""学生业务逻辑。"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.exc import IntegrityError

from src.domain.models import Student
from src.errors import (
    StudentConflictError,
    StudentNameEmptyError,
    StudentNotFoundError,
)
from src.storage.repositories.student import StudentRepository


class StudentService:
    """编排学生的增删改查与业务校验。"""

    def __init__(self, student_repo: StudentRepository) -> None:
        self.student_repo = student_repo

    def create_student(self, name: str, learning_style: str = "") -> Student:
        """创建学生。"""
        clean_name = name.strip()
        if not clean_name:
            raise StudentNameEmptyError()

        record = Student(
            name=clean_name,
            learning_style=learning_style.strip(),
            created_at=datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        )
        return self.student_repo.add(record)

    def get_student(self, student_id: int) -> Student:
        """按 ID 查询学生，不存在时抛出异常。"""
        record = self.student_repo.get_by_id(student_id)
        if record is None:
            raise StudentNotFoundError()
        return record

    def list_students(self) -> list[Student]:
        """查询所有学生列表。"""
        return self.student_repo.list_all()

    def update_student(
        self,
        student_id: int,
        name: str | None = None,
        learning_style: str | None = None,
    ) -> Student:
        """部分更新学生信息。"""
        record = self.get_student(student_id)

        if name is not None:
            clean_name = name.strip()
            if not clean_name:
                raise StudentNameEmptyError()
            record.name = clean_name

        if learning_style is not None:
            record.learning_style = learning_style.strip()

        return self.student_repo.update(record)

    def delete_student(self, student_id: int) -> None:
        """删除学生。"""
        record = self.get_student(student_id)
        try:
            self.student_repo.delete(record)
        except IntegrityError as exc:
            raise StudentConflictError() from exc
