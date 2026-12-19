"""语音合成 HTTP 路由（火山引擎豆包 Seed-TTS 2.0）。"""

from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from src.errors import TTSSynthesisError
from src.interfaces.web.deps import get_tts_service
from src.interfaces.web.schemas.tts import TTSRequest, TTSVoiceItem
from src.services.tts import TTSService

router = APIRouter(prefix="/api/tts", tags=["TTS"])


@router.get("/voices", response_model=list[TTSVoiceItem])
async def list_voices(
    service: TTSService = Depends(get_tts_service),
) -> list[TTSVoiceItem]:
    """返回可选的豆包 Seed-TTS 2.0 音色列表。"""
    return [TTSVoiceItem(**item) for item in service.list_voices()]


@router.post("")
async def synthesize_speech(
    payload: TTSRequest,
    service: TTSService = Depends(get_tts_service),
) -> StreamingResponse:
    """将文本通过豆包 Seed-TTS 2.0 流式合成为 MP3 音频。"""
    # 先校验参数，确保无效请求直接返回 400 JSON
    service.prepare_params(
        text=payload.text,
        voice=payload.voice,
        rate=payload.rate,
        tone=payload.tone,
    )

    stream = service.stream_audio(
        text=payload.text,
        voice=payload.voice,
        rate=payload.rate,
        tone=payload.tone,
    )
    # 预拉取首包：若上游异常直接转 502 JSON，避免返回空 MP3 流
    try:
        first_chunk = await stream.__anext__()
    except StopAsyncIteration as exc:
        raise TTSSynthesisError("未获取到有效音频数据") from exc

    async def body() -> AsyncIterator[bytes]:
        yield first_chunk
        async for chunk in stream:
            yield chunk

    return StreamingResponse(
        body(),
        media_type="audio/mpeg",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
