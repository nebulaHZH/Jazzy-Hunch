"""Local JSON persistence for study plans, student memory, chat history, and materials."""

from __future__ import annotations

import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _now_iso() -> str:
    """Return current local-aware ISO timestamp string."""
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


class MemoryStore:
    """File-backed JSON store for the Super Teacher Agent."""

    def __init__(self, data_dir: Path | str = Path("data")) -> None:
        self.data_dir = Path(data_dir)
        self.materials_dir = self.data_dir / "materials"
        self.plan_path = self.data_dir / "plan.json"
        self.student_memory_path = self.data_dir / "student_memory.json"
        self.chat_history_path = self.data_dir / "chat_history.json"
        self.pydantic_messages_path = self.data_dir / "pydantic_messages.json"
        self.materials_index_path = self.materials_dir / "index.json"
        self._ensure_dirs()

    def _ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.materials_dir.mkdir(parents=True, exist_ok=True)

    def _read_json(self, path: Path, default: Any) -> Any:
        if not path.exists():
            return default
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            return default

    def _write_json(self, path: Path, data: Any) -> None:
        self._ensure_dirs()
        path.write_text(
            json.dumps(data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    # --- Study Plan ---

    def load_plan(self) -> dict[str, Any]:
        """Load the current chaptered study plan."""
        return self._read_json(
            self.plan_path,
            {"title": "", "chapters": []},
        )

    def save_plan(self, plan: dict[str, Any]) -> dict[str, Any]:
        """Save or replace the study plan, normalizing chapter fields."""
        chapters = []
        for idx, ch in enumerate(plan.get("chapters", []), start=1):
            status = ch.get("status", "not_started")
            if status not in {"not_started", "in_progress", "mastered"}:
                status = "not_started"
            chapters.append(
                {
                    "id": str(ch.get("id") or f"ch_{idx}"),
                    "title": str(ch.get("title") or f"第 {idx} 章"),
                    "goal": str(ch.get("goal") or ""),
                    "key_points": [str(kp) for kp in ch.get("key_points", [])],
                    "status": status,
                    "mastery_note": str(ch.get("mastery_note") or ""),
                    "next_review_at": str(ch.get("next_review_at") or ""),
                }
            )
        normalized = {
            "title": str(plan.get("title") or "个性化学习计划"),
            "chapters": chapters,
        }
        self._write_json(self.plan_path, normalized)
        return normalized

    def update_chapter(
        self,
        chapter_id: str,
        status: str,
        mastery_note: str = "",
        next_review_at: str = "",
    ) -> dict[str, Any] | None:
        """Update a single chapter's status, mastery note, and optional review time."""
        if status not in {"not_started", "in_progress", "mastered"}:
            raise ValueError(f"Invalid status: {status}")

        plan = self.load_plan()
        updated_chapter = None
        for ch in plan.get("chapters", []):
            if ch.get("id") == chapter_id:
                ch["status"] = status
                if mastery_note:
                    ch["mastery_note"] = mastery_note
                if next_review_at:
                    ch["next_review_at"] = next_review_at
                updated_chapter = ch
                break

        if updated_chapter is None:
            return None

        self._write_json(self.plan_path, plan)
        return updated_chapter

    # --- Student Memory (Teacher's Notebook) ---

    def load_student_memory(self) -> dict[str, Any]:
        """Load the teacher's long-term notes about the student."""
        return self._read_json(
            self.student_memory_path,
            {
                "learning_style": "",
                "weak_points": [],
                "next_nudge": "",
                "last_active_at": "",
            },
        )

    def save_student_memory(self, mem: dict[str, Any]) -> dict[str, Any]:
        """Save the teacher's notes about the student."""
        current = self.load_student_memory()
        normalized = {
            "learning_style": str(
                mem.get("learning_style", current.get("learning_style", ""))
            ),
            "weak_points": [
                str(w) for w in mem.get("weak_points", current.get("weak_points", []))
            ],
            "next_nudge": str(mem.get("next_nudge", current.get("next_nudge", ""))),
            "last_active_at": str(
                mem.get("last_active_at", current.get("last_active_at", ""))
            ),
        }
        self._write_json(self.student_memory_path, normalized)
        return normalized

    def touch_last_active(self) -> str:
        """Update last_active_at to current time and return the timestamp."""
        mem = self.load_student_memory()
        ts = _now_iso()
        mem["last_active_at"] = ts
        self._write_json(self.student_memory_path, mem)
        return ts

    # --- Chat History ---

    def load_chat_history(self) -> list[dict[str, Any]]:
        """Load persisted chat turns."""
        data = self._read_json(self.chat_history_path, [])
        return data if isinstance(data, list) else []

    def save_chat_history(self, history: list[dict[str, Any]]) -> None:
        """Persist chat turns."""
        self._write_json(self.chat_history_path, history)

    def load_pydantic_messages_json(self) -> bytes | None:
        """Load serialized PydanticAI message history bytes if present."""
        if not self.pydantic_messages_path.exists():
            return None
        return self.pydantic_messages_path.read_bytes()

    def save_pydantic_messages_json(self, raw_bytes: bytes) -> None:
        """Persist serialized PydanticAI message history bytes."""
        self._ensure_dirs()
        self.pydantic_messages_path.write_bytes(raw_bytes)

    # --- Materials Index ---

    def load_materials_index(self) -> list[dict[str, Any]]:
        """Load metadata list for ingested study materials."""
        data = self._read_json(self.materials_index_path, [])
        return data if isinstance(data, list) else []

    def save_materials_index(self, items: list[dict[str, Any]]) -> None:
        """Save metadata list for ingested study materials."""
        self._write_json(self.materials_index_path, items)

    # --- Reset ---

    def reset_all(self) -> None:
        """Clear all persisted study state, chat history, and uploaded materials."""
        if self.data_dir.exists():
            shutil.rmtree(self.data_dir)
        self._ensure_dirs()
