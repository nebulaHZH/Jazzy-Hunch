"""对话 SSE HTTP 路由。"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from src.interfaces.web.deps import get_teacher_agent
from src.interfaces.web.schemas.chat import ChatRequest, CodeInspectRequest, CodeInspectResponse
from src.services.chat import ChatService

router = APIRouter(prefix="/talk", tags=["Talk"])


@router.post("/message")
async def chat(
    req: ChatRequest,
    agent: ChatService = Depends(get_teacher_agent),
) -> StreamingResponse:
    """流式发送对话消息，通过 SSE 推送工具状态与回复文本。

    0.001s  接住 A ──▶ 发出大模型请求（碰到 await，挂起 A）
    0.002s  接住 B ──▶ 发出大模型请求（碰到 await，挂起 B）
    0.003s  接住 C ──▶ 发出大模型请求（碰到 await，挂起 C）
    ... 接下来 5 秒 A、B、C 同时在等大模型回包 ...
    3.200s  B 先回包 ──▶ 唤醒 B，返回给 B
    4.100s  A 回包   ──▶ 唤醒 A，返回给 A
    """

    history_dicts = [item.model_dump() for item in req.history]

    async def event_generator() -> AsyncIterator[str]:
        async for item in agent.send_message(
            message=req.message,
            student_id=req.student_id,
            material_ids=req.material_ids,
            mode=req.mode,
            history=history_dicts,
            current_code=req.current_code,
            current_code_language=req.current_code_language,
            current_code_task=req.current_code_task,
            current_notes=req.current_notes,
        ):
            yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/inspect-code", response_model=CodeInspectResponse)
async def inspect_code(
    req: CodeInspectRequest,
    agent: ChatService = Depends(get_teacher_agent),
) -> CodeInspectResponse:
    """轻量检查学生当前代码，用于自由书桌停笔/连删时的主动提醒。"""
    result = await agent.inspect_code(
        req.code,
        language=req.language,
        task=req.task,
        recent_context=req.recent_context,
    )
    return CodeInspectResponse(**result)
