from __future__ import annotations

from src.domain.models import Files
from datetime import datetime
from uuid import uuid4
from src.errors import FILEEMPTY, FILETOLARGE, FILENONAME
from pathlib import Path
from fastapi import APIRouter, File, UploadFile,Depends
from sqlmodel import Session
from src.interfaces.web.schemas.material import MaterialUploadResponse
from src.storage.db import get_session
import re

router = APIRouter(prefix="/api/materials", tags=["Materials"])

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB


@router.post("/file", response_model=MaterialUploadResponse)
async def upload_material(
    file: UploadFile = File(...),
    session: Session = Depends(get_session),
) -> MaterialUploadResponse:
    """上传原始学习资料文件，落盘并生成资料 ID。"""

    if not file.filename or not file.filename.strip():
        raise FILENONAME
    raw_bytes = await file.read()
    if not raw_bytes:
        raise FILEEMPTY
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise FILETOLARGE

    target_path = write_in(file.filename,raw_bytes)

    # 存入数据库
    record = Files(name=file.filename, path=str(target_path), size=len(raw_bytes))
    session.add(record)
    session.commit()
    session.refresh(record)

    return MaterialUploadResponse(
        material_id=record.id,
        filename=file.filename,
        size=len(raw_bytes),
    )


def write_in(original_name:str,bs:bytes):
    try:
        safe_stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", Path(original_name).stem).strip() or "file"
        ext = Path(original_name).suffix.lower()
        # uuid4().hex[:8] 取前 8 位就够防重名，文件名更短更好看
        stored_name = f"{safe_stem}_{uuid4().hex[:8]}{ext}"

        save_dir = Path("data/uploads") / datetime.now().strftime("%Y/%m")
        save_dir.mkdir(parents=True, exist_ok=True)

        target_path = save_dir / stored_name
        target_path.write_bytes(bs)

        #存入数据库中


    except Exception as e:
        raise e
    return target_path  