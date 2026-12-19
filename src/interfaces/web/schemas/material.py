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
    order: int = 1
    kind: Literal["concept", "variable"]
    title: str
    body: str
    code: str = ""
    tag: str = ""


class OutlineEdgeItem(BaseModel):
    """Edge connecting two generated skeleton cards."""

    from_key: str
    to_key: str
    label: str = "下一步"
    style: Literal["solid", "dashed"] = "solid"


class MaterialOutlineResponse(BaseModel):
    """Structured canvas skeleton extracted from a study material."""

    material_id: int
    filename: str
    cards: list[OutlineCardItem]
    edges: list[OutlineEdgeItem]


class CardDetailRequest(BaseModel):
    """Request payload for expanding a card into detail plus check questions."""

    title: str = Field(description="卡片标题")
    body: str = Field(default="", description="卡片摘要")
    code: str = Field(default="", description="可选代码片段")
    material_id: int | None = Field(default=None, description="可选关联资料 ID")


class CardDetailResponse(BaseModel):
    """Expanded explanation and 1-2 comprehension questions for a card."""

    detail: str = Field(description="详细讲解")
    questions: list[str] = Field(description="1~2 个检验问题")
