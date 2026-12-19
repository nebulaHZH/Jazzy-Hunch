from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class MaterialUploadResponse(BaseModel):
    """Response returned after uploading a raw study material file."""

    material_id: int = Field(description="资料唯一 ID")
    filename: str = Field(description="原始文件名")
    size: int = Field(description="文件大小（字节）")


class MaterialListItem(BaseModel):
    """Single uploaded study material item returned in list responses."""

    material_id: int = Field(description="资料唯一 ID")
    filename: str = Field(description="原始文件名")
    size: int = Field(description="文件大小（字节）")
    created_at: str = Field(description="上传时间")


class MaterialContentResponse(BaseModel):
    """Extracted readable text content for a study material file."""

    material_id: int = Field(description="资料唯一 ID")
    filename: str = Field(description="原始文件名")
    size: int = Field(description="文件大小（字节）")
    content: str = Field(description="提取后的纯文本/Markdown 正文")
    truncated: bool = Field(default=False, description="是否因长度超过预览上限而截断")


class OutlineCardItem(BaseModel):
    """Single generated skeleton card for the knowledge canvas."""

    key: str
    kind: Literal["concept", "variable", "tutor"]
    title: str
    body: str
    code: str = ""
    tag: str = ""


class OutlineEdgeItem(BaseModel):
    """Edge connecting two generated skeleton cards."""

    from_key: str
    to_key: str
    style: Literal["solid", "dashed", "flow"] = "solid"


class MaterialOutlineResponse(BaseModel):
    """Structured canvas skeleton extracted from a study material."""

    material_id: int
    filename: str
    cards: list[OutlineCardItem]
    edges: list[OutlineEdgeItem]
