"""基于 edge-tts 的中文神经网络语音合成服务（纯业务层，不依赖 FastAPI）。"""

from __future__ import annotations

from collections.abc import AsyncIterator
import re

import edge_tts

from src.errors import TTSEmptyTextError, TTSSynthesisError

DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"
MAX_TTS_CHARS = 1000

CHINESE_VOICES: list[dict[str, str]] = [
    {"id": "zh-CN-XiaoxiaoNeural", "label": "晓晓（女 · 温柔自然）", "lang": "zh-CN"},
    {"id": "zh-CN-XiaoyiNeural", "label": "晓伊（女 · 活泼轻快）", "lang": "zh-CN"},
    {"id": "zh-CN-YunxiNeural", "label": "云希（男 · 阳光少年）", "lang": "zh-CN"},
    {"id": "zh-CN-YunjianNeural", "label": "云健（男 · 沉稳叙述）", "lang": "zh-CN"},
    {"id": "zh-CN-YunyangNeural", "label": "云扬（男 · 清晰播音）", "lang": "zh-CN"},
    {"id": "zh-CN-YunxiaNeural", "label": "云夏（男 · 少年感）", "lang": "zh-CN"},
    {"id": "zh-CN-liaoning-XiaobeiNeural", "label": "晓北（女 · 东北话）", "lang": "zh-CN"},
    {"id": "zh-CN-shaanxi-XiaoniNeural", "label": "晓妮（女 · 陕西话）", "lang": "zh-CN"},
]

_ALLOWED_VOICE_IDS = {v["id"] for v in CHINESE_VOICES}
_RATE_RE = re.compile(r"^[+-]\d{1,2}%$")
_PITCH_RE = re.compile(r"^[+-]\d{1,2}Hz$")


class TTSService:
    """校验朗读参数并通过 edge-tts 流式输出 MP3 音频字节。"""

    def list_voices(self) -> list[dict[str, str]]:
        """返回可选中文神经网络音色列表。"""
        return CHINESE_VOICES

    def prepare_params(
        self,
        *,
        text: str,
        voice: str = DEFAULT_VOICE,
        rate: str = "+0%",
        pitch: str = "+0Hz",
    ) -> tuple[str, str, str, str]:
        """校验并规范化合成参数。"""
        clean_text = text.strip()
        if not clean_text:
            raise TTSEmptyTextError()
        if len(clean_text) > MAX_TTS_CHARS:
            clean_text = clean_text[:MAX_TTS_CHARS]

        chosen_voice = voice if voice in _ALLOWED_VOICE_IDS else DEFAULT_VOICE
        safe_rate = rate if _RATE_RE.match(rate.strip()) else "+0%"
        safe_pitch = pitch if _PITCH_RE.match(pitch.strip()) else "+0Hz"
        return clean_text, chosen_voice, safe_rate, safe_pitch

    async def stream_audio(
        self,
        *,
        text: str,
        voice: str = DEFAULT_VOICE,
        rate: str = "+0%",
        pitch: str = "+0Hz",
    ) -> AsyncIterator[bytes]:
        """按分片流式产出 MP3 音频字节。"""
        clean_text, chosen_voice, safe_rate, safe_pitch = self.prepare_params(
            text=text,
            voice=voice,
            rate=rate,
            pitch=pitch,
        )
        comm = edge_tts.Communicate(
            text=clean_text,
            voice=chosen_voice,
            rate=safe_rate,
            pitch=safe_pitch,
        )
        emitted = False
        try:
            async for chunk in comm.stream():
                if chunk.get("type") == "audio":
                    data = chunk.get("data")
                    if data:
                        emitted = True
                        yield data
        except Exception as exc:
            raise TTSSynthesisError(f"语音合成出错：{exc}") from exc

        if not emitted:
            raise TTSSynthesisError("未获取到有效音频数据")
