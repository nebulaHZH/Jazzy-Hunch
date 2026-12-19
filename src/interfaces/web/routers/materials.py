"""学习资料 HTTP 路由。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, UploadFile

from src.errors import MaterialNoNameError
from src.interfaces.web.deps import get_material_service
from src.interfaces.web.schemas.material import MaterialUploadResponse
from src.services.material import MaterialService

router = APIRouter(prefix="/api/materials", tags=["Materials"])


@router.post("/file", response_model=MaterialUploadResponse)
async def upload_material(
    file: UploadFile = File(...),
    service: MaterialService = Depends(get_material_service),
) -> MaterialUploadResponse:
    """上传原始学习资料文件，返回落盘后的资料 ID。"""
    if not file.filename:
        raise MaterialNoNameError()

    raw_bytes = await file.read()
    record = service.upload_material(filename=file.filename, raw_bytes=raw_bytes)

    if record.id is None:
        raise RuntimeError("数据库未返回文件 ID")

    return MaterialUploadResponse(
        material_id=record.id,
        filename=record.name,
        size=record.size,
    )
