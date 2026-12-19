"""私教 Agent 工具统一注册。"""

from __future__ import annotations

from pydantic_ai import Agent

from src.agent.deps import TeacherDeps
from src.agent.tools.material import get_material_info, read_material
from src.agent.tools.student import get_student_message


def register_tools(agent: Agent[TeacherDeps, str]) -> None:
    """向私教 Agent 注册所有工具。

    工具共享单次请求注入的同步 SQLModel Session；设 sequential=True
    防止模型同轮并发调用多个工具时跨线程争用同一 Session。
    """
    agent.tool(get_material_info, sequential=True)
    agent.tool(read_material, sequential=True)
    agent.tool(get_student_message, sequential=True)
