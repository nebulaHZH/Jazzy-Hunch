"""本地文件存储。"""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from uuid import uuid4

_INVALID_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


class FileStorage:
    """负责上传文件的本地磁盘读写。"""

    def __init__(self, base_dir: Path | str = Path("data/uploads")) -> None:
        self.base_dir = Path(base_dir)

    def save(self, original_name: str, raw_bytes: bytes) -> Path:
        """按年/月目录保存文件并返回存储路径。"""
        clean_name = Path(original_name).name
        safe_stem = _INVALID_CHARS_RE.sub("_", Path(clean_name).stem).strip() or "file"
        ext = re.sub(r"[^a-zA-Z0-9.]", "", Path(clean_name).suffix.lower())
        stored_name = f"{safe_stem}_{uuid4().hex[:8]}{ext}"

        save_dir = self.base_dir / datetime.now().strftime("%Y/%m")
        save_dir.mkdir(parents=True, exist_ok=True)

        target_path = save_dir / stored_name
        target_path.write_bytes(raw_bytes)
        return target_path

    def delete(self, path: Path | str) -> None:
        """删除指定路径文件。"""
        Path(path).unlink(missing_ok=True)
