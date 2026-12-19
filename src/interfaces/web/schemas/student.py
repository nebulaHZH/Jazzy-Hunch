"""学生接口请求与响应模型。"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class StudentCreateRequest(BaseModel):
    """创建学生请求体。"""

    name: str = Field(description="学生姓名或昵称")
    learning_style: str = Field(default="", description="学生的学习偏好与风格")


class StudentUpdateRequest(BaseModel):
    """更新学生请求体（未传入的字段保持不变）。"""

    name: str | None = Field(default=None, description="学生姓名或昵称")
    learning_style: str | None = Field(default=None, description="学生的学习偏好与风格")


class StudentResponse(BaseModel):
    """学生响应体。"""

    model_config = ConfigDict(from_attributes=True)

    id: int = Field(description="学生 ID")
    name: str = Field(description="学生姓名或昵称")
    learning_style: str = Field(description="学生的学习偏好与风格")
    created_at: str = Field(description="创建时间")
