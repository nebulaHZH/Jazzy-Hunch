"""私教 Agent 工具统一注册。"""

from __future__ import annotations

from pydantic_ai import Agent

from src.agent.deps import TeacherDeps
from src.agent.tools.desk import (
    annotate_code,
    open_code_lab,
    open_diagram,
    open_reference,
    open_scratchpad,
    set_guide_state,
)
from src.agent.tools.material import get_material_info, read_material
from src.agent.tools.student import get_student_message


def register_tools(agent: Agent[TeacherDeps, str]) -> None:
    """向私教 Agent 注册所有工具。

    访问同步 SQLModel Session 的工具必须设 sequential=True，
    防止模型同轮并发调用时跨线程争用同一 Session。
    """
    agent.tool(get_material_info, sequential=True)
    agent.tool(read_material, sequential=True)
    agent.tool(get_student_message, sequential=True)
    agent.tool(open_reference, sequential=True)

    agent.tool_plain(open_code_lab)
    agent.tool_plain(open_scratchpad)
    agent.tool_plain(open_diagram)
    agent.tool_plain(annotate_code)
    agent.tool_plain(set_guide_state)
