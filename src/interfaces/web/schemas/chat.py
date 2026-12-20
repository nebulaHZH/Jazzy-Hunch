"""对话接口请求与响应模型。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ChatHistoryItem(BaseModel):
    """近期对话上下文单条记录。"""

    role: Literal["user", "assistant"]
    content: str = Field(default="")


class ChatResponse(BaseModel):
    """非流式对话响应体。"""

    reply: str
    called_tools: list[str] = Field(default_factory=list)


class ChatRequest(BaseModel):
    """对话请求体。"""

    message: str = Field(description="消息内容")
    student_id: int = Field(description="学生 ID")
    material_ids: list[int] = Field(default_factory=list, description="附带的资料 ID 列表")
    mode: Literal["guided", "free"] | None = Field(default=None, description="当前共学模式")
    history: list[ChatHistoryItem] = Field(default_factory=list, description="近期对话上下文")
    current_code: str = Field(default="", description="学生当前代码框内容")
    current_code_language: str = Field(default="python", description="当前代码语言")
    current_code_task: str = Field(default="", description="当前代码练习目标")
    current_notes: str = Field(default="", description="学生当前草稿纸内容")


class CodeAnnotationSchema(BaseModel):
    """单行代码批注高亮。"""

    line: int = Field(ge=1)
    message: str
    severity: Literal["error", "warn", "good"] = "warn"


class CodeInspectRequest(BaseModel):
    """停笔/连删主动代码检查请求体。"""

    code: str = Field(description="学生当前代码")
    language: str = Field(default="python", description="编程语言")
    task: str = Field(default="", description="当前练习目标")
    recent_context: str = Field(default="", description="最近一轮聊天摘要")


class CodeInspectResponse(BaseModel):
    """实时代码检查响应体。"""

    should_nudge: bool = False
    all_good: bool = False
    nudge_text: str = ""
    hint_text: str = ""
    annotation: CodeAnnotationSchema | None = None
    mood: Literal["chat", "happy", "warm", "calm", "excited"] = "warm"
