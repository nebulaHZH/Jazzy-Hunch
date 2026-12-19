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

_FENCED_SCRATCH_RE = re.compile(r"```scratchpad[\s\S]*?(?:```|$)", re.IGNORECASE)
_FENCED_MERMAID_RE = re.compile(r"```mermaid[\s\S]*?(?:```|$)", re.IGNORECASE)
_FENCED_CODE_RE = re.compile(r"```[\s\S]*?(?:```|$)")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\(https?://[^)]+\)")
_URL_RE = re.compile(r"https?://\S+")
_EMOJI_RE = re.compile(
    "["
    "\U0001F000-\U0001FAFF"
    "\U00002600-\U000027BF"
    "\U00002300-\U000023FF"
    "\U00002B00-\U00002BFF"
    "\U000025A0-\U000025FF"
    "\U0000FE0E\U0000FE0F\U0000200D\U000020E3"
    "]+"
)
_HEADING_RE = re.compile(r"^\s*#+\s*", re.MULTILINE)
_QUOTE_RE = re.compile(r"^\s*>\s*", re.MULTILINE)
_BULLET_RE = re.compile(r"^\s*[-*•+]\s+", re.MULTILINE)
_ARROW_RE = re.compile(r"→|=>|->|➔|➜|[\u2190-\u21FF]")
_NUM_TILDE_RE = re.compile(r"(\d)\s*[~～]\s*(\d)")
_DASH_RUN_RE = re.compile(r"[—–]{2,}|-{2,}")
_ELLIPSIS_RE = re.compile(r"…+|\.{3,}")
_COLON_OUTSIDE_TIME_RE = re.compile(r"(?<!\d)[:：]|[:：](?!\d)")
_WORD_SLASH_RE = re.compile(r"(?<!\d)/(?!\d)")
_SPEAKABLE_RE = re.compile(r"[0-9A-Za-z\u4e00-\u9fff]")


def clean_text_for_speech(raw: str) -> str:
    """清理不适合直接朗读的符号、下划线、Markdown 与表情，优化口语断句。"""
    text = _FENCED_SCRATCH_RE.sub("，我给你摊了张草稿纸。", raw)
    text = _FENCED_MERMAID_RE.sub("，图我画在眼前了。", text)
    text = _FENCED_CODE_RE.sub("，代码我放你面前了。", text)
    text = _MD_LINK_RE.sub(r"\1", text)
    text = _URL_RE.sub("", text)
    text = _EMOJI_RE.sub("", text)
    text = _HEADING_RE.sub("", text)
    text = _QUOTE_RE.sub("", text)
    text = _BULLET_RE.sub("", text)
    text = _ARROW_RE.sub("，", text)
    text = _NUM_TILDE_RE.sub(r"\1到\2", text)
    text = re.sub(r"[~～`]+|\*\*|~~|\*", "", text)
    text = re.sub(r"_+", " ", text)
    text = _DASH_RUN_RE.sub("，", text)
    text = _ELLIPSIS_RE.sub("……", text)
    text = _COLON_OUTSIDE_TIME_RE.sub("，", text)
    text = re.sub(r"[<>{}\[\]|\\^]", "", text)
    text = _WORD_SLASH_RE.sub("、", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s*([，。！？；、])\s*", r"\1", text)
    text = re.sub(r"[，、]{2,}", "，", text)
    text = re.sub(r"，+([。！？；])", r"\1", text)
    text = re.sub(r"([。！？；])，+", r"\1", text)
    text = re.sub(r"^[，。、；\s]+", "", text)
    text = re.sub(r"[，、]+$", "", text)
    return text.strip()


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
        clean_text = clean_text_for_speech(text)
        if not clean_text or not _SPEAKABLE_RE.search(clean_text):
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
