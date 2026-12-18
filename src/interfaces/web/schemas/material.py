from __future__ import annotations

from pydantic import BaseModel, Field


class MaterialUploadResponse(BaseModel):
    """Response returned after uploading a raw study material file."""

    material_id: int = Field(description="资料唯一 ID")
    filename: str = Field(description="原始文件名")
    size: int = Field(description="文件大小（字节）")
