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
from src.agent.desk_coach import MAX_INSPECT_CODE_CHARS, CodeInspectResult
from src.errors import CodeInspectError
from src.storage.repositories.file import FileRepository
from src.storage.repositories.student import StudentRepository

_DESK_ACTION_KINDS = {"code_lab", "scratchpad", "diagram", "reference"}
_MAX_HISTORY_TURNS = 8
_MAX_HISTORY_CHARS = 260
_MAX_CODE_CONTEXT_CHARS = 4_000
_MAX_NOTES_CONTEXT_CHARS = 800


def _number_lines(code: str) -> tuple[str, int]:
    """为代码加上 1-based 行号，方便模型准确返回批注行号。"""
    lines = code.replace("\r\n", "\n").split("\n")
    numbered = "\n".join(f"{idx}: {line}" for idx, line in enumerate(lines, start=1))
    return numbered, len(lines)


def _format_events(event: Any) -> list[dict[str, Any]]:
    """将 PydanticAI 流式事件转换为前端可消费的 SSE 事件列表。"""
    if isinstance(event, FunctionToolCallEvent):
        return [
            {
                "type": "tool_call",
                "tool_call_id": event.part.tool_call_id,
                "tool_name": event.part.tool_name,
                "args": event.part.args,
                "status": "running",
            }
        ]
    if isinstance(event, FunctionToolResultEvent):
        is_retry = isinstance(event.part, RetryPromptPart)
        status = "retried" if is_retry else getattr(event.part, "outcome", "success")
        raw_content = event.part.content
        preview = (
            raw_content
            if isinstance(raw_content, str)
            else json.dumps(raw_content, ensure_ascii=False, default=str)
        )
        items: list[dict[str, Any]] = [
            {
                "type": "tool_result",
                "tool_call_id": event.part.tool_call_id,
                "tool_name": event.part.tool_name,
                "status": status,
                "content": preview[:200],
            }
        ]
        # 结构化书桌道具/批注/推导状态必须走独立事件，避免被 200 字预览截断
        if not is_retry and status != "retried" and isinstance(raw_content, dict):
            if raw_content.get("desk_action") in _DESK_ACTION_KINDS:
                items.append(
                    {
                        "type": "desk_action",
                        "tool_call_id": event.part.tool_call_id,
                        "tool_name": event.part.tool_name,
                        "status": status,
                        "payload": raw_content,
                    }
                )
            elif raw_content.get("event_kind") == "code_annotation" and isinstance(
                raw_content.get("annotation"), dict
            ):
                items.append(
                    {
                        "type": "code_annotation",
                        "tool_call_id": event.part.tool_call_id,
                        "tool_name": event.part.tool_name,
                        "annotation": raw_content["annotation"],
                    }
                )
            elif raw_content.get("event_kind") == "guide_state" and isinstance(
                raw_content.get("state"), dict
            ):
                items.append(
                    {
                        "type": "guide_state",
                        "tool_call_id": event.part.tool_call_id,
                        "tool_name": event.part.tool_name,
                        "state": raw_content["state"],
                    }
                )
        return items
    if isinstance(event, PartStartEvent) and isinstance(event.part, TextPart) and event.part.content:
        return [{"type": "text_delta", "content": event.part.content}]
    if isinstance(event, PartDeltaEvent) and isinstance(event.delta, TextPartDelta):
        return [{"type": "text_delta", "content": event.delta.content_delta}]
    return []


class ChatService:
    """编排私教对话流式执行、书桌互动事件转发与实时代码伴写检查。"""

    def __init__(
        self,
        agent: Agent[TeacherDeps, str],
        file_repo: FileRepository,
        student_repo: StudentRepository,
        code_coach_agent: Agent[None, CodeInspectResult] | None = None,
    ) -> None:
        self.agent = agent
        self.file_repo = file_repo
        self.student_repo = student_repo
        self.code_coach_agent = code_coach_agent

    def _build_user_prompt(
        self,
        message: str,
        material_ids: list[int],
        *,
        mode: str | None = None,
        history: list[dict[str, str]] | None = None,
        current_code: str = "",
        current_code_language: str = "python",
        current_code_task: str = "",
        current_notes: str = "",
    ) -> str:
        """拼装附带资料、当前书桌状态、共学模式与近期上下文的输入提示。"""
        sections: list[str] = []
        if material_ids:
            refs = ", ".join(str(mid) for mid in material_ids)
            sections.append(f"[本次对话附带资料 ID: {refs}]")

        if mode == "guided":
            sections.append(
                "[当前共学模式: 手把手推导（guided）。按需调用 set_guide_state 同步进度与情绪；不必每轮都出选项或提问（没问题要选时 quick_choices 传 []），讲完或点头回应完可以直接留白停顿。]"
            )
        elif mode == "free":
            sections.append(
                "[当前共学模式: 自由书桌（free）。安静松弛地陪着，不必每轮结尾抛问题；按需调用道具工具和 annotate_code。]"
            )

        desk_parts: list[str] = []
        trimmed_code = (current_code or "").strip()
        if trimmed_code:
            numbered, _ = _number_lines(trimmed_code[:_MAX_CODE_CONTEXT_CHARS])
            task_hint = f"（练习目标：{current_code_task.strip()[:120]}）" if current_code_task.strip() else ""
            desk_parts.append(
                f"当前代码框（{current_code_language or 'python'}）{task_hint}：\n{numbered}"
            )
        trimmed_notes = (current_notes or "").strip()
        if trimmed_notes:
            desk_parts.append(f"当前草稿纸内容：\n{trimmed_notes[:_MAX_NOTES_CONTEXT_CHARS]}")
        if desk_parts:
            sections.append("[学生当前书桌快照]\n" + "\n\n".join(desk_parts))

        if history:
            lines: list[str] = []
            for turn in history[-_MAX_HISTORY_TURNS:]:
                content = (turn.get("content") or "").strip()
                if not content:
                    continue
                speaker = "我" if turn.get("role") == "user" else "你"
                lines.append(f"{speaker}：{content[:_MAX_HISTORY_CHARS]}")
            if lines:
                sections.append("[刚才聊到]\n" + "\n\n".join(lines))

        if not sections:
            return message
        return "\n\n".join(sections) + f"\n\n---\n我刚刚说：\n{message}"

    async def send_message(
        self,
        message: str,
        student_id: int,
        material_ids: list[int],
        *,
        mode: str | None = None,
        history: list[dict[str, str]] | None = None,
        current_code: str = "",
        current_code_language: str = "python",
        current_code_task: str = "",
        current_notes: str = "",
    ) -> AsyncIterator[dict[str, Any]]:
        """流式发送消息并依次产出工具状态、书桌互动事件与文本片段。"""
        deps = TeacherDeps(
            student_id=student_id,
            file_repo=self.file_repo,
            student_repo=self.student_repo,
        )
        user_prompt = self._build_user_prompt(
            message,
            material_ids,
            mode=mode,
            history=history,
            current_code=current_code,
            current_code_language=current_code_language,
            current_code_task=current_code_task,
            current_notes=current_notes,
        )
        try:
            async with self.agent.run_stream_events(user_prompt, deps=deps) as events:
                async for event in events:
                    for payload in _format_events(event):
                        yield payload
            yield {"type": "done"}
        except Exception as exc:
            yield {"type": "error", "content": str(exc)}

    async def inspect_code(
        self,
        code: str,
        *,
        language: str = "python",
        task: str = "",
        recent_context: str = "",
    ) -> dict[str, Any]:
        """在学生停笔或连删时轻量检查代码，决定是否轻声提醒并圈出行号。"""
        trimmed = (code or "").strip()
        if not trimmed or self.code_coach_agent is None:
            return {
                "should_nudge": False,
                "all_good": False,
                "nudge_text": "",
                "hint_text": "",
                "annotation": None,
                "mood": "warm",
            }

        numbered, line_count = _number_lines(trimmed[:MAX_INSPECT_CODE_CHARS])
        prompt_parts = [f"语言：{language or 'python'}"]
        if task.strip():
            prompt_parts.append(f"当前目标：{task.strip()[:160]}")
        if recent_context.strip():
            prompt_parts.append(f"刚才聊到：{recent_context.strip()[:260]}")
        prompt_parts.append(f"学生当前代码（共 {line_count} 行，行号从 1 开始）：\n{numbered}")

        try:
            run_result = await self.code_coach_agent.run("\n\n".join(prompt_parts))
        except Exception as exc:
            raise CodeInspectError(f"代码检查失败：{exc}") from exc

        data = run_result.output
        annotation_dict: dict[str, Any] | None = None
        if data.annotation is not None:
            safe_line = max(1, min(max(1, line_count), int(data.annotation.line)))
            annotation_dict = {
                "line": safe_line,
                "message": data.annotation.message.strip()[:48],
                "severity": data.annotation.severity,
            }
        return {
            "should_nudge": bool(data.should_nudge),
            "all_good": bool(data.all_good),
            "nudge_text": data.nudge_text.strip()[:80],
            "hint_text": data.hint_text.strip()[:120],
            "annotation": annotation_dict,
            "mood": data.mood,
        }
