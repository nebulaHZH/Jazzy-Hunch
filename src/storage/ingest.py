"""Document ingestion and chunked reading for .txt, .md, and .pdf files."""

from __future__ import annotations

import io
import math
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from src.storage.memory_store import MemoryStore

DEFAULT_CHUNK_SIZE = 2000


def _safe_stem(filename: str) -> str:
    """Sanitize a filename to a safe storage name while preserving readability."""
    name = Path(filename).name
    sanitized = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip()
    return sanitized or "material"


def _normalize_text(text: str) -> str:
    """Normalize line endings and collapse excessive blank lines."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _extract_text(filename: str, raw_bytes: bytes) -> str:
    """Extract plain text from .txt, .md, or .pdf bytes."""
    ext = Path(filename).suffix.lower()
    if ext in {".txt", ".md", ".markdown"}:
        for encoding in ("utf-8", "utf-8-sig", "gb18030", "latin-1"):
            try:
                return _normalize_text(raw_bytes.decode(encoding))
            except UnicodeDecodeError:
                continue
        return _normalize_text(raw_bytes.decode("utf-8", errors="replace"))

    if ext == ".pdf":
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages: list[str] = []
        for idx, page in enumerate(reader.pages, start=1):
            page_text = (page.extract_text() or "").strip()
            if page_text:
                pages.append(f"[Page {idx}]\n{page_text}")
        return _normalize_text("\n\n".join(pages))

    raise ValueError(f"不支持的文件格式: {ext or '(无后缀)'}。目前支持 .txt, .md, .pdf")


def ingest_file(
    store: MemoryStore,
    filename: str,
    raw_bytes: bytes,
    chunk_size: int = DEFAULT_CHUNK_SIZE,
) -> dict[str, Any]:
    """Extract text from uploaded file, save to store.materials_dir, and update index."""
    text = _extract_text(filename, raw_bytes)
    if not text:
        raise ValueError(f"文件 {filename} 未能提取出有效文本（如果是扫描版 PDF，请先转为文本或 Markdown）。")

    safe_name = _safe_stem(filename)
    stored_filename = f"{safe_name}.txt"
    stored_path = store.materials_dir / stored_filename
    stored_path.write_text(text, encoding="utf-8")

    char_count = len(text)
    chunk_count = max(1, math.ceil(char_count / chunk_size))
    uploaded_at = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")

    entry = {
        "filename": safe_name,
        "stored_file": stored_filename,
        "char_count": char_count,
        "chunk_count": chunk_count,
        "chunk_size": chunk_size,
        "uploaded_at": uploaded_at,
    }

    index = [item for item in store.load_materials_index() if item.get("filename") != safe_name]
    index.append(entry)
    store.save_materials_index(index)
    return entry


def list_materials(store: MemoryStore) -> list[dict[str, Any]]:
    """Return metadata for all ingested materials."""
    return store.load_materials_index()


def read_material_chunks(
    store: MemoryStore,
    filename: str,
    start_chunk: int = 0,
    num_chunks: int = 2,
    chunk_size: int = DEFAULT_CHUNK_SIZE,
) -> str:
    """Read a slice of text chunks from an ingested material."""
    index = store.load_materials_index()
    match = next(
        (item for item in index if item.get("filename") == filename),
        None,
    )
    if match is None:
        safe_name = _safe_stem(filename)
        match = next(
            (item for item in index if item.get("filename") == safe_name),
            None,
        )
    if match is None:
        available = [item.get("filename", "") for item in index]
        return f"未找到资料 '{filename}'。当前可用资料: {available}"

    stored_path = store.materials_dir / match["stored_file"]
    if not stored_path.exists():
        return f"资料文件 '{match['stored_file']}' 丢失，请重新上传。"

    text = stored_path.read_text(encoding="utf-8")
    effective_chunk_size = int(match.get("chunk_size") or chunk_size)
    total_chunks = max(1, math.ceil(len(text) / effective_chunk_size))

    start = max(0, int(start_chunk))
    count = max(1, min(int(num_chunks), 5))
    end = min(total_chunks, start + count)

    if start >= total_chunks:
        return f"资料 '{match['filename']}' 共有 {total_chunks} 个分块 (0 ~ {total_chunks - 1})，请求的 start_chunk={start} 超出范围。"

    parts: list[str] = []
    for idx in range(start, end):
        slice_text = text[idx * effective_chunk_size : (idx + 1) * effective_chunk_size]
        parts.append(f"[Chunk {idx} / {total_chunks - 1} | {match['filename']}]\n{slice_text}")

    return "\n\n---\n\n".join(parts)
