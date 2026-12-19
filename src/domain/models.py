"""SQLModel domain and database table models shared across storage, agent, services, and interfaces."""

from __future__ import annotations

from typing import Literal

from sqlmodel import Field, SQLModel

PlanStatus = Literal["not_started", "in_progress", "completed"]
DetailStatus = Literal["not_started", "in_progress", "mastered"]


class Student(SQLModel, table=True):
    """学生基础信息与跨计划共享的长期偏好。"""

    __tablename__ = "students"

    id: int | None = Field(default=None, primary_key=True, description="学生 id")
    name: str = Field(default="", description="学生姓名或昵称")
    learning_style: str = Field(default="", description="学生的学习偏好与风格")
    created_at: str = Field(default="", description="创建时间")


class StudyPlan(SQLModel, table=True):
    """可共享的学习计划主表。"""

    __tablename__ = "study_plans"

    id: int | None = Field(default=None, primary_key=True, description="计划 id")
    creator_id: int = Field(foreign_key="students.id", index=True, description="创建者 id")
    title: str = Field(default="", description="学习计划标题")
    summary: str = Field(default="", description="对这个计划的概况")
    is_public: bool = Field(default=False, description="是否公开共享给其他学生")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="更新时间")


class MemoryDetail(SQLModel, table=True):
    """计划的详细内容（单篇 Markdown 笔记）。"""

    __tablename__ = "memory_details"

    id: int | None = Field(default=None, primary_key=True, description="计划内容 id")
    study_plan_id: int = Field(foreign_key="study_plans.id", index=True, description="所属计划 id")
    order: int = Field(default=0, description="在计划中的学习顺序")
    title: str = Field(description="这篇 MD 的标题")
    summary: str = Field(default="", description="一句话摘要，给 Agent 当目录看")
    content_md: str = Field(default="", description="这篇笔记的完整 Markdown 正文")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="更新时间")


class StudentPlanProgress(SQLModel, table=True):
    """学生在某份学习计划上的总体进度。"""

    __tablename__ = "student_plan_progress"

    id: int | None = Field(default=None, primary_key=True, description="计划进度 id")
    student_id: int = Field(foreign_key="students.id", index=True, description="学生 id")
    study_plan_id: int = Field(foreign_key="study_plans.id", index=True, description="计划 id")
    status: str = Field(default="not_started", description="整个计划的总体状态")
    current_detail_id: int | None = Field(
        default=None,
        foreign_key="memory_details.id",
        description="当前正在学的 MemoryDetail id",
    )
    student_situation: str = Field(default="", description="学生在该计划下的当前基础与现状")
    last_active_at: str = Field(default="", description="上次活跃时间")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="最后更新时间")


class StudentDetailProgress(SQLModel, table=True):
    """学生在某篇计划细节（MemoryDetail）上的具体掌握进度。"""

    __tablename__ = "student_detail_progress"

    id: int | None = Field(default=None, primary_key=True, description="细节进度 id")
    plan_progress_id: int = Field(
        foreign_key="student_plan_progress.id",
        index=True,
        description="所属计划进度 id（关联 StudentPlanProgress）",
    )
    memory_detail_id: int = Field(
        foreign_key="memory_details.id",
        index=True,
        description="关联的计划内容 id（关联 MemoryDetail）",
    )
    status: str = Field(default="not_started", description="本篇内容的掌握状态")
    mastery_note: str = Field(default="", description="老师对本篇掌握情况、卡壳点或错题的备注")
    next_review_at: str = Field(default="", description="建议下次复习时间")
    created_at: str = Field(default="", description="创建时间")
    updated_at: str = Field(default="", description="最后更新时间")


class TeacherSetting(SQLModel):
    """老师 Agent 的基本设置。"""

    pass


class Files(SQLModel, table=True):
    """上传的原始学习资料文件记录。"""

    __tablename__ = "files"

    id: int | None = Field(default=None, primary_key=True, description="文件 id")
    name: str = Field(description="文件名")
    path: str = Field(description="文件路径")
    size: int = Field(default=0, description="文件大小（字节）")
    created_at: str = Field(default="", description="创建时间")

