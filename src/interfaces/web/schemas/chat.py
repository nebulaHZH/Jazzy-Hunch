"""对话接口请求与响应模型。"""

from __future__ import annotations

from pydantic import BaseModel, Field


class ChatResponse(BaseModel):
    """非流式对话响应体。"""

    reply: str
    called_tools: list[str] = Field(default_factory=list)


class ChatRequest(BaseModel):
    """对话请求体。"""

    message: str = Field(description="消息内容")
    student_id: int = Field(description="学生 ID")
    material_ids: list[int] = Field(default_factory=list, description="附带的资料 ID 列表")
