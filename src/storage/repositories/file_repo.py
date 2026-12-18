"""`files` 表数据访问层。"""

from __future__ import annotations

from sqlmodel import Session, select

from src.domain.models import Files


class FileRepository:
    """封装 `files` 表的数据库操作。"""

    def __init__(self, session: Session) -> None:
        self.session = session

    def add(self, record: Files) -> Files:
        """新增文件记录并返回包含自增主键的实体。"""
        try:
            self.session.add(record)
            self.session.commit()
            self.session.refresh(record)
            return record
        except Exception:
            self.session.rollback()
            raise

    def get_by_id(self, file_id: int) -> Files | None:
        """按主键查询文件记录。"""
        return self.session.get(Files, file_id)

    def list_all(self) -> list[Files]:
        """按时间倒序查询所有文件记录。"""
        stmt = select(Files).order_by(Files.id.desc())  # type: ignore[union-attr]
        return list(self.session.exec(stmt).all())

    def delete(self, record: Files) -> None:
        """删除文件记录。"""
        try:
            self.session.delete(record)
            self.session.commit()
        except Exception:
            self.session.rollback()
            raise
