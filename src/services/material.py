"""学习资料文件业务逻辑。"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from src.domain.models import Files
from src.errors import (
    MaterialEmptyError,
    MaterialNoNameError,
    MaterialNotFoundError,
    MaterialTooLargeError,
)
from src.storage.file_storage import FileStorage
from src.storage.ingest import _extract_text
from src.storage.repositories.file import FileRepository

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB
MAX_CONTENT_PREVIEW_CHARS = 100_000


class MaterialService:
    """编排文件校验、落盘存储与元数据入库。"""

    def __init__(
        self,
        file_repo: FileRepository,
        file_storage: FileStorage,
        max_upload_bytes: int = MAX_UPLOAD_BYTES,
    ) -> None:
        self.file_repo = file_repo
        self.file_storage = file_storage
        self.max_upload_bytes = max_upload_bytes

    def upload_material(self, filename: str, raw_bytes: bytes) -> Files:
        """校验并保存上传文件，写入元数据记录。"""
        clean_name = filename.strip()
        if not clean_name:
            raise MaterialNoNameError()
        if not raw_bytes:
            raise MaterialEmptyError()
        if len(raw_bytes) > self.max_upload_bytes:
            raise MaterialTooLargeError()

        # TODO：存文件，后面可以选择放在OSS
        saved_path = self.file_storage.save(clean_name, raw_bytes)

        # 写进记录
        record = Files(
            name=clean_name,
            path=str(saved_path),
            size=len(raw_bytes),
            created_at=datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        )
        try:
            return self.file_repo.add(record)
        except Exception:
            self.file_storage.delete(saved_path)
            raise

    def list_materials(self) -> list[Files]:
        """按时间倒序返回已上传资料列表。"""
        return self.file_repo.list_all()

    def get_material_content(self, material_id: int) -> tuple[Files, str, bool]:
        """读取指定资料的提取正文，返回 (记录, 文本, 是否截断)。"""
        record = self.file_repo.get_by_id(material_id)
        if record is None:
            raise MaterialNotFoundError(f"未找到资料 {material_id}")

        target_path = Path(record.path)
        if not target_path.exists() or not target_path.is_file():
            raise MaterialNotFoundError(f"资料「{record.name}」的底层文件不存在，请重新上传")

        try:
            text = _extract_text(record.name, target_path.read_bytes())
        except ValueError as exc:
            raise MaterialEmptyError(str(exc)) from exc
        except OSError as exc:
            raise MaterialNotFoundError(f"读取资料「{record.name}」失败: {exc}") from exc

        truncated = len(text) > MAX_CONTENT_PREVIEW_CHARS
        if truncated:
            text = text[:MAX_CONTENT_PREVIEW_CHARS]
        return record, text, truncated
