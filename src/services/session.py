"""Stateful teacher session orchestration shared across CLI, Web, and IM interfaces."""

from __future__ import annotations

from typing import Any

from pydantic_ai import Agent
from pydantic_ai.messages import ModelMessagesTypeAdapter, ToolCallPart

from src.storage.memory_store import MemoryStore

PROACTIVE_CHECKIN_TRIGGER = (
    "[系统提示：学生刚刚打开了教室。请结合当前已上传资料、学习计划、上次学习时间(last_active_at)"
    "以及你的小本本(weak_points / next_nudge)，像一位真实的私教老师一样主动打招呼、"
    "自然地督促复习或直接开启下一步学习。如果学生还没制定计划但已上传资料，请先读资料并制定计划。]"
)


def _extract_called_tools(messages: list[Any]) -> list[str]:
    """Extract ordered tool names called during a run for observability."""
    called: list[str] = []
    for msg in messages:
        for part in getattr(msg, "parts", []):
            if isinstance(part, ToolCallPart):
                called.append(part.tool_name)
    return called


class TeacherSession:
    """Orchestrates multi-turn teaching conversations and memory persistence."""

    def __init__(self, store: MemoryStore, agent: Agent[MemoryStore, str]) -> None:
        self.store = store
        self.agent = agent

    def _load_message_history(self) -> list[Any]:
        raw = self.store.load_pydantic_messages_json()
        if not raw:
            return []
        try:
            messages = ModelMessagesTypeAdapter.validate_json(raw)
            return messages[-40:]
        except Exception:
            return []

    def chat(self, user_message: str) -> tuple[str, list[str]]:
        """Send a student message to the Teacher Agent and persist conversation state."""
        history = self._load_message_history()
        result = self.agent.run_sync(
            user_message,
            deps=self.store,
            message_history=history,
        )
        reply = (result.output or "").strip()
        called_tools = _extract_called_tools(result.new_messages())

        self.store.save_pydantic_messages_json(result.all_messages_json())
        chat_log = self.store.load_chat_history()
        chat_log.append({"role": "user", "content": user_message})
        chat_log.append({"role": "assistant", "content": reply})
        self.store.save_chat_history(chat_log)
        self.store.touch_last_active()
        return reply, called_tools

    def proactive_checkin(self) -> tuple[str, list[str]]:
        """Trigger the teacher to open/nudge first without adding a fake user bubble."""
        history = self._load_message_history()
        result = self.agent.run_sync(
            PROACTIVE_CHECKIN_TRIGGER,
            deps=self.store,
            message_history=history,
        )
        reply = (result.output or "").strip()
        called_tools = _extract_called_tools(result.new_messages())

        self.store.save_pydantic_messages_json(result.all_messages_json())
        chat_log = self.store.load_chat_history()
        chat_log.append({"role": "assistant", "content": reply})
        self.store.save_chat_history(chat_log)
        self.store.touch_last_active()
        return reply, called_tools
