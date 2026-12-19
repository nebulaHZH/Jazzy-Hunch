"""聊天业务逻辑。"""

from __future__ import annotations

from collections.abc import AsyncIterator
import json
from typing import Any

from pydantic_ai import Agent
from pydantic_ai.messages import (
    FunctionToolCallEvent,
    FunctionToolResultEvent,
    PartDeltaEvent,
    PartStartEvent,
    RetryPromptPart,
    TextPart,
    TextPartDelta,
)

from src.agent.deps import TeacherDeps
from src.storage.repositories.file import FileRepository
from src.storage.repositories.student import StudentRepository


def _format_event(event: Any) -> dict[str, Any] | None:
    """将 PydanticAI 流式事件转换为前端可消费的字典。"""
    if isinstance(event, FunctionToolCallEvent):
        return {
            "type": "tool_call",
            "tool_call_id": event.part.tool_call_id,
            "tool_name": event.part.tool_name,
            "args": event.part.args,
            "status": "running",
        }
    if isinstance(event, FunctionToolResultEvent):
        status = (
            "retried"
            if isinstance(event.part, RetryPromptPart)
            else getattr(event.part, "outcome", "success")
        )
        raw_content = event.part.content
        preview = (
            raw_content
            if isinstance(raw_content, str)
            else json.dumps(raw_content, ensure_ascii=False, default=str)
        )
        return {
            "type": "tool_result",
            "tool_call_id": event.part.tool_call_id,
            "tool_name": event.part.tool_name,
            "status": status,
            "content": preview[:200],
        }
    if isinstance(event, PartStartEvent) and isinstance(event.part, TextPart) and event.part.content:
        return {"type": "text_delta", "content": event.part.content}
    if isinstance(event, PartDeltaEvent) and isinstance(event.delta, TextPartDelta):
        return {"type": "text_delta", "content": event.delta.content_delta}
    return None


class ChatService:
    """编排私教对话流式执行与工具事件转发。"""

    def __init__(
        self,
        agent: Agent[TeacherDeps, str],
        file_repo: FileRepository,
        student_repo: StudentRepository,
    ) -> None:
        self.agent = agent
        self.file_repo = file_repo
        self.student_repo = student_repo

    def _build_user_prompt(self, message: str, material_ids: list[int]) -> str:
        """附带资料 ID 提示，引导 Agent 按需调用工具读取资料。"""
        if not material_ids:
            return message
        refs = ", ".join(str(mid) for mid in material_ids)
        return f"[本次对话附带资料 ID: {refs}]\n\n{message}"

    async def send_message(
        self,
        message: str,
        student_id: int,
        material_ids: list[int],
    ) -> AsyncIterator[dict[str, Any]]:
        """流式发送消息并依次产出工具状态与文本片段。"""
        deps = TeacherDeps(
            student_id=student_id,
            file_repo=self.file_repo,
            student_repo=self.student_repo,
        )
        user_prompt = self._build_user_prompt(message, material_ids)
        try:
            async with self.agent.run_stream_events(user_prompt, deps=deps) as events:
                async for event in events:
                    payload = _format_event(event)
                    if payload is not None:
                        yield payload
            yield {"type": "done"}
        except Exception as exc:
            yield {"type": "error", "content": str(exc)}
