"""书桌互动工具、SSE 转发与代码检查服务的单元测试。"""

from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

from pydantic_ai.messages import (
    FunctionToolResultEvent,
    ModelMessage,
    ModelResponse,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
)
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel

from src.agent.deps import TeacherDeps
from src.agent.desk_coach import CodeAnnotationOutput, CodeInspectResult, create_code_coach_agent
from src.agent.teacher import create_teacher_agent
from src.agent.tools.desk import (
    annotate_code,
    open_code_lab,
    open_diagram,
    open_reference,
    open_scratchpad,
    set_guide_state,
)
from src.interfaces.web.app import create_app
from src.services.chat import ChatService, _format_events


class DeskToolsTests(unittest.TestCase):
    def test_pure_desk_tools_normalize_payloads(self) -> None:
        code_res = open_code_lab("重试函数", "def f():\n    pass", language="py", task="补完")
        self.assertEqual(code_res["desk_action"], "code_lab")
        self.assertEqual(code_res["language"], "python")
        self.assertIn("def f()", code_res["starter_code"])

        fallback_lang = open_code_lab("未知语言", "x = 1", language="cobol")
        self.assertEqual(fallback_lang["language"], "python")

        pad = open_scratchpad("演算", "画下步骤")
        self.assertEqual(pad["desk_action"], "scratchpad")

        diag = open_diagram("流程图", "flowchart LR\n  A-->B", caption="看箭头")
        self.assertEqual(diag["desk_action"], "diagram")
        self.assertEqual(diag["caption"], "看箭头")

        ann = annotate_code(0, "检查缩进", severity="invalid")  # type: ignore[arg-type]
        self.assertEqual(ann["event_kind"], "code_annotation")
        self.assertEqual(ann["annotation"]["line"], 1)
        self.assertEqual(ann["annotation"]["severity"], "warn")

        guide = set_guide_state(
            "看懂退出条件",
            step_index=9,
            total_steps=4,
            quick_choices=["立刻返回", "跑满三次", " ", "第四个应截断"],
            understood=True,
            mood="unknown",  # type: ignore[arg-type]
        )
        self.assertEqual(guide["event_kind"], "guide_state")
        self.assertEqual(guide["state"]["step_index"], 4)
        self.assertEqual(guide["state"]["total_steps"], 4)
        self.assertEqual(guide["state"]["quick_choices"], ["立刻返回", "跑满三次", "第四个应截断"])
        self.assertEqual(guide["state"]["mood"], "chat")
        self.assertTrue(guide["state"]["understood"])

    def test_open_reference_checks_material_repo(self) -> None:
        missing_repo = MagicMock()
        missing_repo.get_by_id.return_value = None
        missing_ctx = SimpleNamespace(
            deps=TeacherDeps(student_id=1, file_repo=missing_repo, student_repo=MagicMock())
        )
        res_missing = open_reference(missing_ctx, 99)  # type: ignore[arg-type]
        self.assertFalse(res_missing["found"])

        found_repo = MagicMock()
        found_repo.get_by_id.return_value = SimpleNamespace(id=7, name="learn.md")
        found_ctx = SimpleNamespace(
            deps=TeacherDeps(student_id=1, file_repo=found_repo, student_repo=MagicMock())
        )
        res_found = open_reference(found_ctx, 7, heading="重试", excerpt="摘录内容")  # type: ignore[arg-type]
        self.assertEqual(res_found["desk_action"], "reference")
        self.assertEqual(res_found["material_id"], 7)
        self.assertEqual(res_found["filename"], "learn.md")


class ChatServiceEventTests(unittest.TestCase):
    def test_format_events_emits_untruncated_structured_events(self) -> None:
        long_code = "def retry():\n" + ("    x = 1\n" * 40)
        part = ToolReturnPart(
            tool_name="open_code_lab",
            content={
                "desk_action": "code_lab",
                "title": "重试练习",
                "language": "python",
                "task": "补完返回",
                "starter_code": long_code,
            },
            tool_call_id="call_1",
        )
        events = _format_events(FunctionToolResultEvent(part=part))
        self.assertEqual([e["type"] for e in events], ["tool_result", "desk_action"])
        self.assertEqual(len(events[0]["content"]), 200)
        self.assertEqual(events[1]["payload"]["starter_code"], long_code)

        ann_part = ToolReturnPart(
            tool_name="annotate_code",
            content={
                "event_kind": "code_annotation",
                "annotation": {"line": 4, "message": "这里缩进早了", "severity": "error"},
            },
            tool_call_id="call_2",
        )
        ann_events = _format_events(FunctionToolResultEvent(part=ann_part))
        self.assertEqual([e["type"] for e in ann_events], ["tool_result", "code_annotation"])
        self.assertEqual(ann_events[1]["annotation"]["line"], 4)

        guide_part = ToolReturnPart(
            tool_name="set_guide_state",
            content={
                "event_kind": "guide_state",
                "state": {
                    "step_title": "看退出时机",
                    "step_index": 2,
                    "total_steps": 5,
                    "quick_choices": ["立刻返回", "接着循环"],
                    "understood": False,
                    "mood": "calm",
                },
            },
            tool_call_id="call_3",
        )
        guide_events = _format_events(FunctionToolResultEvent(part=guide_part))
        self.assertEqual([e["type"] for e in guide_events], ["tool_result", "guide_state"])
        self.assertEqual(guide_events[1]["state"]["mood"], "calm")

        retry_part = ToolReturnPart(
            content={"desk_action": "code_lab"},
            tool_name="open_code_lab",
            tool_call_id="call_4",
            outcome="retried",
        )
        retry_events = _format_events(FunctionToolResultEvent(part=retry_part))
        self.assertEqual([e["type"] for e in retry_events], ["tool_result"])

        not_found_part = ToolReturnPart(
            tool_name="open_reference",
            content={"found": False, "message": "未找到资料 99"},
            tool_call_id="call_5",
        )
        nf_events = _format_events(FunctionToolResultEvent(part=not_found_part))
        self.assertEqual([e["type"] for e in nf_events], ["tool_result"])

    def test_build_user_prompt_numbers_code_and_includes_context(self) -> None:
        svc = ChatService(
            agent=create_teacher_agent(FunctionModel(lambda _m, _i: ModelResponse(parts=[TextPart("ok")]))),
            file_repo=MagicMock(),
            student_repo=MagicMock(),
        )
        prompt = svc._build_user_prompt(
            "帮我看看",
            [3],
            mode="guided",
            history=[{"role": "user", "content": "我想学重试"}, {"role": "assistant", "content": "好呀"}],
            current_code="def a():\n    return 1",
            current_code_language="python",
            current_code_task="完成重试",
            current_notes="先画循环",
        )
        self.assertIn("[本次对话附带资料 ID: 3]", prompt)
        self.assertIn("guided", prompt)
        self.assertIn("1: def a():\n2:     return 1", prompt)
        self.assertIn("先画循环", prompt)
        self.assertIn("我想学重试", prompt)
        self.assertIn("帮我看看", prompt)

    def test_stream_emits_desk_action_annotation_and_guide_state(self) -> None:
        async def fake_stream(messages: list[ModelMessage], info: AgentInfo):
            tool_names = {t.name for t in info.function_tools}
            self.assertTrue(
                {
                    "open_code_lab",
                    "open_scratchpad",
                    "open_diagram",
                    "open_reference",
                    "annotate_code",
                    "set_guide_state",
                }.issubset(tool_names)
            )
            if len(messages) == 1:
                yield {
                    0: DeltaToolCall(
                        name="annotate_code",
                        json_args='{"line": 2, "message": "看看缩进", "severity": "error"}',
                        tool_call_id="t1",
                    )
                }
                yield {
                    1: DeltaToolCall(
                        name="set_guide_state",
                        json_args='{"step_title": "查缩进", "step_index": 2, "total_steps": 4, "quick_choices": ["放循环外", "放循环内"], "understood": false, "mood": "warm"}',
                        tool_call_id="t2",
                    )
                }
                return
            yield "先瞄一眼第 2 行的缩进，你觉得它该待在哪？"

        svc = ChatService(
            agent=create_teacher_agent(FunctionModel(stream_function=fake_stream)),
            file_repo=MagicMock(),
            student_repo=MagicMock(),
        )

        async def collect() -> list[dict]:
            return [
                item
                async for item in svc.send_message(
                    "这行对吗",
                    student_id=1,
                    material_ids=[],
                    mode="guided",
                    current_code="for i in range(3):\n    return None",
                )
            ]

        emitted = asyncio.run(collect())
        types = [e["type"] for e in emitted]
        self.assertIn("code_annotation", types)
        self.assertIn("guide_state", types)
        self.assertIn("text_delta", types)
        self.assertEqual(emitted[-1]["type"], "done")

    def test_inspect_code_clamps_line_and_handles_empty(self) -> None:
        empty_svc = ChatService(
            agent=create_teacher_agent(FunctionModel(lambda _m, _i: ModelResponse(parts=[TextPart("ok")]))),
            file_repo=MagicMock(),
            student_repo=MagicMock(),
            code_coach_agent=None,
        )
        empty_res = asyncio.run(empty_svc.inspect_code("   "))
        self.assertFalse(empty_res["should_nudge"])

        def fake_coach(_messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
            return ModelResponse(
                parts=[
                    ToolCallPart(
                        tool_name=info.output_tools[0].name,
                        args=CodeInspectResult(
                            should_nudge=True,
                            all_good=False,
                            nudge_text="第 2 行好像早退出了，要不要提示？",
                            hint_text="第一次没拿到时，后面的次数还有机会跑吗？",
                            annotation=CodeAnnotationOutput(
                                line=99, message="退出太早", severity="error"
                            ),
                            mood="warm",
                        ).model_dump(),
                    )
                ]
            )

        coach_svc = ChatService(
            agent=create_teacher_agent(FunctionModel(lambda _m, _i: ModelResponse(parts=[TextPart("ok")]))),
            file_repo=MagicMock(),
            student_repo=MagicMock(),
            code_coach_agent=create_code_coach_agent(FunctionModel(fake_coach)),
        )
        res = asyncio.run(coach_svc.inspect_code("for i in range(3):\n    return None"))
        self.assertTrue(res["should_nudge"])
        self.assertEqual(res["annotation"]["line"], 2)
        self.assertEqual(res["annotation"]["severity"], "error")

    def test_app_registers_inspect_code_route(self) -> None:
        app = create_app()
        paths = set(app.openapi()["paths"].keys())
        self.assertIn("/talk/message", paths)
        self.assertIn("/talk/inspect-code", paths)


if __name__ == "__main__":
    unittest.main()
