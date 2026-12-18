"""学习资料文件业务逻辑。"""

from __future__ import annotations

from datetime import datetime, timezone

from src.domain.models import Files
from src.storage.file_storage import FileStorage
from src.storage.repositories.file_repo import FileRepository

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB


class MaterialError(Exception):
    """资料业务异常基类。"""


class MaterialNoNameError(MaterialError):
    """文件名为空。"""


class MaterialEmptyError(MaterialError):
    """文件内容为空。"""


class MaterialTooLargeError(MaterialError):
    """文件大小超过上限。"""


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
            raise MaterialNoNameError("文件名不能为空")
        if not raw_bytes:
            raise MaterialEmptyError("上传的文件不能为空")
        if len(raw_bytes) > self.max_upload_bytes:
            raise MaterialTooLargeError("文件过大，最大支持 20MB")

        saved_path = self.file_storage.save(clean_name, raw_bytes)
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
