"""Pure Pydantic domain models shared across storage, agent, services, and interfaces."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

PlanStatus = Literal["not_started", "in_progress", "completed"]
DetailStatus = Literal["not_started", "in_progress", "mastered"]


class Student(BaseModel):
    """学生基础信息与跨计划共享的长期偏好。"""

    id: int = Field(description="学生 id")
    name: str = Field(default="", description="学生姓名或昵称")
    learning_style: str = Field(default="", description="学生的学习偏好与风格")
    created_at: str = Field(default="", description="创建时间")


class StudyPlan(BaseModel):
    """可共享的学习计划主表。"""

    id: int = Field(description="计划 id")
    creator_id: int = Field(description="创建者id")
    title: str = Field(default="", description="学习计划标题")
    summary: str = Field(default="", description="对这个计划的概况")
    is_public: bool = Field(default=False, description="是否公开共享给其他学生")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="更新时间")


class MemoryDetail(BaseModel):
    """计划的详细内容（单篇 Markdown 笔记）。"""

    id: int = Field(description="计划内容 id")
    study_plan_id: int = Field(description="所属计划 id")
    order: int = Field(default=0, description="在计划中的学习顺序")
    title: str = Field(description="这篇 MD 的标题")
    summary: str = Field(default="", description="一句话摘要，给 Agent 当目录看")
    content_md: str = Field(default="", description="这篇笔记的完整 Markdown 正文")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="更新时间")


class StudentPlanProgress(BaseModel):
    """学生在某份学习计划上的总体进度。"""

    id: int = Field(description="计划进度 id")
    student_id: int = Field(description="学生 id")
    study_plan_id: int = Field(description="计划 id")
    status: PlanStatus = Field(default="not_started", description="整个计划的总体状态")
    current_detail_id: int | None = Field(default=None, description="当前正在学的 MemoryDetail id")
    student_situation: str = Field(default="", description="学生在该计划下的当前基础与现状")
    last_active_at: str = Field(default="", description="上次活跃时间")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="最后更新时间")


class StudentDetailProgress(BaseModel):
    """学生在某篇计划细节（MemoryDetail）上的具体掌握进度。"""

    id: int = Field(description="细节进度 id")
    plan_progress_id: int = Field(description="所属计划进度 id（关联 StudentPlanProgress）")
    memory_detail_id: int = Field(description="关联的计划内容 id（关联 MemoryDetail）")
    status: DetailStatus = Field(default="not_started", description="本篇内容的掌握状态")
    mastery_note: str = Field(default="", description="老师对本篇掌握情况、卡壳点或错题的备注")
    next_review_at: str = Field(default="", description="建议下次复习时间")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="最后更新时间")


class TeacherSetting(BaseModel):
    """老师 Agent 的基本设置。"""

    pass
