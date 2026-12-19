"""学习资料 HTTP 路由。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, UploadFile

from src.errors import MaterialNoNameError
from src.interfaces.web.deps import get_material_service
from src.interfaces.web.schemas.material import (
    CardDetailRequest,
    CardDetailResponse,
    MaterialContentResponse,
    MaterialListItem,
    MaterialOutlineResponse,
    MaterialUploadResponse,
    OutlineCardItem,
    OutlineEdgeItem,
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


@router.post("/{material_id}/outline", response_model=MaterialOutlineResponse)
async def generate_material_outline(
    material_id: int,
    service: MaterialService = Depends(get_material_service),
) -> MaterialOutlineResponse:
    """将指定资料自动拆解为 4~6 张初始画布知识卡片与连线。"""
    record, outline = await service.generate_outline(material_id)
    if record.id is None:
        raise RuntimeError("数据库未返回文件 ID")

    return MaterialOutlineResponse(
        material_id=record.id,
        filename=record.name,
        cards=[OutlineCardItem(**card.model_dump()) for card in outline.cards],
        edges=[OutlineEdgeItem(**edge.model_dump()) for edge in outline.edges],
    )


@router.post("/card-detail", response_model=CardDetailResponse)
async def generate_card_detail(
    payload: CardDetailRequest,
    service: MaterialService = Depends(get_material_service),
) -> CardDetailResponse:
    """为单张知识卡生成详细讲解与 1~2 个检验问题。"""
    deep_dive = await service.generate_card_detail(
        title=payload.title,
        body=payload.body,
        code=payload.code,
        material_id=payload.material_id,
    )
    return CardDetailResponse(
        detail=deep_dive.detail,
        questions=deep_dive.questions,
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
