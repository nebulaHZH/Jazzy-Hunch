"""学习资料 HTTP 路由。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, UploadFile

from src.errors import MaterialNoNameError
from src.interfaces.web.deps import get_material_service
from src.interfaces.web.schemas.material import (
    MaterialContentResponse,
    MaterialListItem,
    MaterialUploadResponse,
)
from src.services.material import MaterialService

router = APIRouter(prefix="/api/materials", tags=["Materials"])


@router.get("", response_model=list[MaterialListItem])
async def list_materials(
    service: MaterialService = Depends(get_material_service),
) -> list[MaterialListItem]:
    """按上传时间倒序返回所有已入库资料。"""
    records = service.list_materials()
    return [
        MaterialListItem(
            material_id=record.id,
            filename=record.name,
            size=record.size,
            created_at=record.created_at,
        )
        for record in records
        if record.id is not None
    ]


@router.get("/{material_id}/content", response_model=MaterialContentResponse)
async def get_material_content(
    material_id: int,
    service: MaterialService = Depends(get_material_service),
) -> MaterialContentResponse:
    """读取指定资料的文本正文，供活页旁注书展示与划词批注。"""
    record, text, truncated = service.get_material_content(material_id)
    if record.id is None:
        raise RuntimeError("数据库未返回文件 ID")

    return MaterialContentResponse(
        material_id=record.id,
        filename=record.name,
        size=record.size,
        content=text,
        truncated=truncated,
    )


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
