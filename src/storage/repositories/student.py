"""`students` 表数据访问层。"""

from __future__ import annotations

from sqlmodel import Session, select

from src.domain.models import Student


class StudentRepository:
    """封装 `students` 表的数据库操作。"""

    def __init__(self, session: Session) -> None:
        self.session = session

    def add(self, record: Student) -> Student:
        """新增学生记录并返回包含自增主键的实体。"""
        try:
            self.session.add(record)
            self.session.commit()
            self.session.refresh(record)
            return record
        except Exception:
            self.session.rollback()
            raise

    def get_by_id(self, student_id: int) -> Student | None:
        """按主键查询学生记录。"""
        return self.session.get(Student, student_id)

    def list_all(self) -> list[Student]:
        """按主键倒序查询所有学生记录。"""
        stmt = select(Student).order_by(Student.id.desc())  # type: ignore[union-attr]
        return list(self.session.exec(stmt).all())

    def update(self, record: Student) -> Student:
        """提交学生记录变更并返回最新实体。"""
        try:
            self.session.add(record)
            self.session.commit()
            self.session.refresh(record)
            return record
        except Exception:
            self.session.rollback()
            raise

    def delete(self, record: Student) -> None:
        """删除学生记录。"""
        try:
            self.session.delete(record)
            self.session.commit()
        except Exception:
            self.session.rollback()
            raise
