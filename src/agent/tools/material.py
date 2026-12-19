"""学习资料相关工具。"""

from __future__ import annotations

import math
from pathlib import Path

from pydantic_ai import RunContext

from src.agent.deps import TeacherDeps
from src.storage.ingest import DEFAULT_CHUNK_SIZE, _extract_text


def get_material_info(ctx: RunContext[TeacherDeps], material_id: int) -> str:
    """根据资料 ID 查询已上传的文件元信息（文件名、类型、大小）。"""
    record = ctx.deps.file_repo.get_by_id(material_id)
    if record is None:
        return f"未找到资料 {material_id}"
    ext = Path(record.name).suffix.lower() or "无后缀"
    return f"资料ID={record.id}, 文件名={record.name}, 类型={ext}, 大小={record.size}字节"


def read_material(
    ctx: RunContext[TeacherDeps],
    material_id: int,
    start_chunk: int = 0,
    num_chunks: int = 2,
) -> str:
    """按分块读取指定资料的文本内容（支持 .txt / .md / .pdf）。"""
    record = ctx.deps.file_repo.get_by_id(material_id)
    if record is None:
        return f"未找到资料 {material_id}"

    target_path = Path(record.path)
    if not target_path.exists() or not target_path.is_file():
        return f"资料 '{record.name}' 的底层文件不存在，请重新上传。"

    try:
        text = _extract_text(record.name, target_path.read_bytes())
    except ValueError as exc:
        return str(exc)
    except OSError as exc:
        return f"读取资料 '{record.name}' 失败: {exc}"

    if not text:
        return f"资料 '{record.name}' 未能提取出有效文本（如果是扫描版 PDF，请先转为文本或 Markdown）。"

    total_chunks = max(1, math.ceil(len(text) / DEFAULT_CHUNK_SIZE))
    start = max(0, int(start_chunk))
    count = max(1, min(int(num_chunks), 5))
    end = min(total_chunks, start + count)

    if start >= total_chunks:
        return (
            f"资料 '{record.name}' 共有 {total_chunks} 个分块 (0 ~ {total_chunks - 1})，"
            f"请求的 start_chunk={start} 超出范围。"
        )

    parts = [
        f"[Chunk {idx} / {total_chunks - 1} | {record.name}]\n"
        f"{text[idx * DEFAULT_CHUNK_SIZE : (idx + 1) * DEFAULT_CHUNK_SIZE]}"
        for idx in range(start, end)
    ]
    return "\n\n---\n\n".join(parts)
