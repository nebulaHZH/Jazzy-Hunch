"""Unit tests for domain models, storage, PydanticAI teacher agent, and session service."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

from src.agent.teacher import create_teacher_agent
from src.domain.models import Chapter, StudyPlan
from src.services.session import TeacherSession
from src.storage.ingest import ingest_file, list_materials, read_material_chunks
from src.storage.memory_store import MemoryStore


class CoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.store = MemoryStore(Path(self.tmp_dir.name))

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_domain_models(self) -> None:
        plan = StudyPlan(
            title="Agent 架构课",
            chapters=[
                Chapter(
                    id="ch_1",
                    title="分层解耦",
                    goal="理解单向依赖原则",
                    key_points=["domain", "storage", "agent", "services", "interfaces"],
                )
            ],
        )
        self.assertEqual(plan.chapters[0].status, "not_started")

    def test_ingest_and_read_chunks(self) -> None:
        content = ("第一段：Agent 核心是循环调用工具。\n" * 120).encode("utf-8")
        entry = ingest_file(self.store, "agent_notes.md", content, chunk_size=500)
        self.assertEqual(entry["filename"], "agent_notes.md")
        self.assertGreater(entry["chunk_count"], 1)

        listed = list_materials(self.store)
        self.assertEqual(len(listed), 1)

        chunk_text = read_material_chunks(
            self.store, "agent_notes.md", start_chunk=0, num_chunks=1
        )
        self.assertIn("[Chunk 0 /", chunk_text)
        self.assertIn("Agent 核心是循环调用工具", chunk_text)

    def test_memory_store_plan_and_student_memory(self) -> None:
        self.store.save_plan(
            {
                "title": "Agent 入门课",
                "chapters": [
                    {
                        "id": "ch_1",
                        "title": "什么是 Tool Calling",
                        "goal": "能解释大模型如何调用外部函数",
                        "key_points": ["Schema", "循环"],
                    }
                ],
            }
        )
        updated = self.store.update_chapter(
            "ch_1",
            status="mastered",
            mastery_note="用外卖骑手类比讲得很清楚",
            next_review_at="2026-12-21",
        )
        self.assertIsNotNone(updated)
        self.assertEqual(updated["status"], "mastered")
        self.assertEqual(updated["next_review_at"], "2026-12-21")

        self.store.save_student_memory(
            {
                "learning_style": "喜欢生活类比",
                "weak_points": ["上下文窗口管理"],
                "next_nudge": "抽查 Tool Calling 的终止条件",
            }
        )
        loaded_mem = self.store.load_student_memory()
        self.assertEqual(loaded_mem["learning_style"], "喜欢生活类比")
        self.assertEqual(loaded_mem["weak_points"], ["上下文窗口管理"])

    def test_pydantic_ai_agent_tool_calling_and_proactive_checkin(self) -> None:
        step = {"count": 0}

        def fake_model(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
            step["count"] += 1
            if step["count"] == 1:
                plan_payload = {
                    "plan": {
                        "title": "Python Agent 实战",
                        "chapters": [
                            {
                                "id": "ch_1",
                                "title": "工具调用循环",
                                "goal": "理解工具如何被注册与触发",
                                "key_points": ["@agent.tool", "RunContext"],
                                "status": "in_progress",
                            }
                        ],
                    }
                }
                return ModelResponse(
                    parts=[
                        ToolCallPart(
                            tool_name="save_study_plan",
                            args=json.dumps(plan_payload, ensure_ascii=False),
                            tool_call_id="call_1",
                        )
                    ]
                )
            return ModelResponse(
                parts=[TextPart("计划已经帮你排好啦！我们先从第 1 章《工具调用循环》开始。")]
            )

        agent = create_teacher_agent(FunctionModel(fake_model))
        session = TeacherSession(store=self.store, agent=agent)

        reply, called_tools = session.chat("帮我制定学习计划")
        self.assertIn("第 1 章", reply)
        self.assertEqual(called_tools, ["save_study_plan"])

        saved_plan = self.store.load_plan()
        self.assertEqual(saved_plan["title"], "Python Agent 实战")
        self.assertEqual(len(saved_plan["chapters"]), 1)

        def checkin_model(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
            return ModelResponse(
                parts=[TextPart("嗨！我刚看了下你的进度，咱们今天把第 1 章的 RunContext 过一遍？")]
            )

        checkin_session = TeacherSession(
            store=self.store,
            agent=create_teacher_agent(FunctionModel(checkin_model)),
        )
        nudge_reply, nudge_tools = checkin_session.proactive_checkin()
        self.assertIn("RunContext", nudge_reply)
        self.assertEqual(nudge_tools, [])

        chat_log = self.store.load_chat_history()
        self.assertEqual([t["role"] for t in chat_log], ["user", "assistant", "assistant"])


if __name__ == "__main__":
    unittest.main()
