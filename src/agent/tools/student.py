"""学生信息相关工具。"""

from __future__ import annotations

from typing import Any

from pydantic_ai import RunContext

from src.agent.deps import TeacherDeps


def get_student_message(ctx: RunContext[TeacherDeps]) -> dict[str, Any]:
    """查询当前学生的基础信息与学习偏好。"""
    student = ctx.deps.student_repo.get_by_id(ctx.deps.student_id)
    if student is None:
        return {"found": False, "message": f"未找到当前学生（ID={ctx.deps.student_id}）"}
    return {
        "found": True,
        "id": student.id,
        "name": student.name,
        "learning_style": student.learning_style,
    }
