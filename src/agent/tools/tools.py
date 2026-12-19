"""私教 Agent 工具统一注册。"""

from __future__ import annotations

from pydantic_ai import Agent

from src.agent.deps import TeacherDeps
from src.agent.tools.material import get_material_info, read_material
from src.agent.tools.student import get_student_message


def register_tools(agent: Agent[TeacherDeps, str]) -> None:
    """向私教 Agent 注册所有工具。"""
    agent.tool(get_material_info)
    agent.tool(read_material)
    agent.tool(get_student_message)
