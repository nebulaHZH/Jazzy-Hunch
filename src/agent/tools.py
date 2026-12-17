"""PydanticAI tool registrations for the Super Teacher Agent."""

from __future__ import annotations

import json

from pydantic_ai import Agent, RunContext

from src.domain.models import ChapterStatus, StudyPlan
from src.storage.ingest import list_materials as _list_materials
from src.storage.ingest import read_material_chunks
from src.storage.memory_store import MemoryStore


def register_tools(agent: Agent[MemoryStore, str]) -> None:
    """Attach all teacher tools to the given PydanticAI agent."""

    @agent.tool
    def list_materials(ctx: RunContext[MemoryStore]) -> str:
        """列出学生已上传的所有学习资料及其字数、分块数。"""
        items = _list_materials(ctx.deps)
        if not items:
            return "当前还没有上传任何学习资料。请提醒学生使用 `/add 文件路径` 导入 .md / .txt / .pdf 文件。"
        return json.dumps(items, ensure_ascii=False, indent=2)

    @agent.tool
    def read_material(
        ctx: RunContext[MemoryStore],
        filename: str,
        start_chunk: int = 0,
        num_chunks: int = 2,
    ) -> str:
        """按分块读取指定学习资料的正文内容，用于备课、出题或核对细节。"""
        return read_material_chunks(
            ctx.deps,
            filename=filename,
            start_chunk=start_chunk,
            num_chunks=num_chunks,
        )

    @agent.tool
    def save_study_plan(ctx: RunContext[MemoryStore], plan: StudyPlan) -> str:
        """创建或更新分章节的学习计划。当你读完资料、决定好教学路线时调用。"""
        saved = ctx.deps.save_plan(plan.model_dump())
        return json.dumps(
            {
                "ok": True,
                "title": saved["title"],
                "chapter_count": len(saved["chapters"]),
            },
            ensure_ascii=False,
        )

    @agent.tool
    def update_chapter_progress(
        ctx: RunContext[MemoryStore],
        chapter_id: str,
        status: ChapterStatus,
        mastery_note: str = "",
        next_review_at: str = "",
    ) -> str:
        """更新某一章节的学习状态、老师评语和建议复习时间。"""
        updated = ctx.deps.update_chapter(
            chapter_id=chapter_id,
            status=status,
            mastery_note=mastery_note,
            next_review_at=next_review_at,
        )
        if updated is None:
            return f"未找到章节 '{chapter_id}'，请先检查当前学习计划中的章节 ID。"
        return json.dumps({"ok": True, "chapter": updated}, ensure_ascii=False)

    @agent.tool
    def update_student_memory(
        ctx: RunContext[MemoryStore],
        learning_style: str = "",
        weak_points: list[str] | None = None,
        next_nudge: str = "",
    ) -> str:
        """更新老师的小本本（长期记忆）：记录学生的学习风格、薄弱点、以及下次主动督促时要抓的重点。"""
        current = ctx.deps.load_student_memory()
        merged = {
            "learning_style": learning_style if learning_style else current.get("learning_style", ""),
            "weak_points": weak_points if weak_points is not None else current.get("weak_points", []),
            "next_nudge": next_nudge if next_nudge else current.get("next_nudge", ""),
            "last_active_at": current.get("last_active_at", ""),
        }
        saved = ctx.deps.save_student_memory(merged)
        return json.dumps({"ok": True, "student_memory": saved}, ensure_ascii=False)
