"""基于火山引擎豆包语音合成大模型（Seed-TTS 2.0）的 TTS 服务（纯业务层）。"""

from __future__ import annotations

import base64
from collections.abc import AsyncIterator
import json
import re
import uuid

import aiohttp

from src.errors import TTSEmptyTextError, TTSSynthesisError

DOUBAO_TTS_SSE_URL = "https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse"
DEFAULT_RESOURCE_ID = "seed-tts-2.0"
DEFAULT_VOICE = "zh_female_vv_uranus_bigtts"
DEFAULT_TONE = "chat"
MAX_TTS_CHARS = 1000

DOUBAO_VOICES: list[dict[str, str]] = [
    {"id": "zh_female_vv_uranus_bigtts", "label": "Vivi（女 · 自然陪伴）", "lang": "zh-CN"},
    {"id": "zh_female_xiaohe_uranus_bigtts", "label": "小何（女 · 温柔平实）", "lang": "zh-CN"},
    {"id": "zh_female_shuangkuaisisi_uranus_bigtts", "label": "思思（女 · 爽快利落）", "lang": "zh-CN"},
    {"id": "zh_female_linjianvhai_uranus_bigtts", "label": "邻家女孩（女 · 亲切轻松）", "lang": "zh-CN"},
    {"id": "zh_female_cancan_uranus_bigtts", "label": "灿灿（女 · 知性清晰）", "lang": "zh-CN"},
    {"id": "zh_female_qingxinnvsheng_uranus_bigtts", "label": "清新女声（女 · 干净柔和）", "lang": "zh-CN"},
    {"id": "zh_female_tianmeixiaoyuan_uranus_bigtts", "label": "小源（女 · 甜美轻快）", "lang": "zh-CN"},
    {"id": "zh_female_sajiaoxuemei_uranus_bigtts", "label": "学妹（女 · 灵动俏皮）", "lang": "zh-CN"},
    {"id": "zh_male_taocheng_uranus_bigtts", "label": "小天（男 · 阳光青年）", "lang": "zh-CN"},
    {"id": "zh_male_m191_uranus_bigtts", "label": "云舟（男 · 沉稳叙述）", "lang": "zh-CN"},
    {"id": "zh_male_liufei_uranus_bigtts", "label": "刘飞（男 · 轻松自然）", "lang": "zh-CN"},
    {"id": "zh_male_ruyayichen_uranus_bigtts", "label": "逸辰（男 · 温润儒雅）", "lang": "zh-CN"},
]

DOUBAO_TONES: dict[str, tuple[str, str]] = {
    "chat": ("自然陪聊", "像坐在对面聊天的老朋友一样，语速稍微放缓、松弛自然，句子之间留一点停顿和呼吸感。"),
    "happy": ("轻松笑意", "用轻松幽默、带点笑意的口吻说话，语速从容不赶，停顿自然俏皮。"),
    "warm": ("温柔慢聊", "用温柔耐心、偏慢一点的节奏陪伴对方，句间留白柔和，让人觉得安心。"),
    "calm": ("沉稳讲解", "用清晰沉稳、从容不迫的语气把道理讲明白，关键处和句末自然停顿。"),
    "excited": ("惊喜互动", "用生动有精神、略带惊喜感的语气说话，但节奏清晰不抢话，停顿干脆。"),
}

_ALLOWED_VOICE_IDS = {v["id"] for v in DOUBAO_VOICES}
_RATE_PCT_RE = re.compile(r"^([+-]?\d{1,3})%$")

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


def _parse_speech_rate(rate: float | str) -> int:
    """将语速倍率（如 1.05）或百分比字符串（如 +10%）转为豆包 speech_rate（-50~100）。"""
    offset = 0
    if isinstance(rate, (int, float)):
        offset = round((float(rate) - 1.0) * 100)
    else:
        raw = rate.strip()
        match = _RATE_PCT_RE.match(raw)
        if match:
            offset = int(match.group(1))
        else:
            try:
                offset = round((float(raw) - 1.0) * 100)
            except ValueError:
                offset = 0
    return max(-50, min(100, offset))


class TTSService:
    """调用火山引擎豆包语音合成 2.0 单向 SSE 接口，流式产出 MP3 字节。"""

    def __init__(
        self,
        *,
        api_key: str,
        resource_id: str = DEFAULT_RESOURCE_ID,
    ) -> None:
        self._api_key = api_key.strip()
        self._resource_id = resource_id.strip() or DEFAULT_RESOURCE_ID

    def list_voices(self) -> list[dict[str, str]]:
        """返回可选豆包 Seed-TTS 2.0 音色列表。"""
        return DOUBAO_VOICES

    def prepare_params(
        self,
        *,
        text: str,
        voice: str = DEFAULT_VOICE,
        rate: float | str = 1.0,
        tone: str = DEFAULT_TONE,
    ) -> tuple[str, str, int, str]:
        """校验并规范化合成参数，返回 (清洗后文本, 音色ID, speech_rate, context_text)。"""
        clean_text = clean_text_for_speech(text)
        if not clean_text or not _SPEAKABLE_RE.search(clean_text):
            raise TTSEmptyTextError()
        if len(clean_text) > MAX_TTS_CHARS:
            clean_text = clean_text[:MAX_TTS_CHARS]

        chosen_voice = voice if voice in _ALLOWED_VOICE_IDS else DEFAULT_VOICE
        speech_rate = _parse_speech_rate(rate)
        _, context_text = DOUBAO_TONES.get(tone, DOUBAO_TONES[DEFAULT_TONE])
        return clean_text, chosen_voice, speech_rate, context_text

    async def stream_audio(
        self,
        *,
        text: str,
        voice: str = DEFAULT_VOICE,
        rate: float | str = 1.0,
        tone: str = DEFAULT_TONE,
    ) -> AsyncIterator[bytes]:
        """按 SSE 分片向豆包 Seed-TTS 2.0 请求并流式产出 MP3 音频字节。"""
        clean_text, chosen_voice, speech_rate, context_text = self.prepare_params(
            text=text,
            voice=voice,
            rate=rate,
            tone=tone,
        )
        if not self._api_key:
            raise TTSSynthesisError("未配置豆包语音 API Key（DOUBAO_TTS_API_KEY）")

        headers = {
            "X-Api-Key": self._api_key,
            "X-Api-Resource-Id": self._resource_id,
            "X-Api-Request-Id": str(uuid.uuid4()),
            "Content-Type": "application/json",
        }
        payload = {
            "user": {"uid": "jazzy_hunch"},
            "req_params": {
                "text": clean_text,
                "speaker": chosen_voice,
                "audio_params": {
                    "format": "mp3",
                    "sample_rate": 24000,
                    "speech_rate": speech_rate,
                },
                "additions": json.dumps(
                    {"context_texts": [context_text]},
                    ensure_ascii=False,
                ),
            },
        }

        emitted = False
        timeout = aiohttp.ClientTimeout(total=45, sock_connect=10, sock_read=30)
        try:
            async with aiohttp.ClientSession(timeout=timeout) as session:
                async with session.post(
                    DOUBAO_TTS_SSE_URL,
                    headers=headers,
                    json=payload,
                ) as resp:
                    if resp.status != 200:
                        detail = (await resp.text())[:240]
                        raise TTSSynthesisError(f"豆包语音接口 HTTP {resp.status}：{detail}")

                    pending = b""
                    async for raw_chunk in resp.content.iter_any():
                        pending += raw_chunk
                        while b"\n" in pending:
                            raw_line, pending = pending.split(b"\n", 1)
                            audio_bytes = self._parse_sse_line(raw_line)
                            if audio_bytes:
                                emitted = True
                                yield audio_bytes

                    if pending.strip():
                        audio_bytes = self._parse_sse_line(pending)
                        if audio_bytes:
                            emitted = True
                            yield audio_bytes
        except TTSSynthesisError:
            raise
        except Exception as exc:
            raise TTSSynthesisError(f"豆包语音合成出错：{exc}") from exc

        if not emitted:
            raise TTSSynthesisError("未从豆包语音获取到有效音频数据")

    @staticmethod
    def _parse_sse_line(raw_line: bytes) -> bytes | None:
        """解析单行 SSE JSON，遇到业务错误直接抛 TTSSynthesisError。"""
        line = raw_line.decode("utf-8", errors="replace").strip()
        if not line.startswith("data:"):
            return None
        data_str = line[5:].strip()
        if not data_str:
            return None
        try:
            obj = json.loads(data_str)
        except json.JSONDecodeError:
            return None

        code = obj.get("code")
        if code is not None and code not in (0, 20000000):
            raise TTSSynthesisError(f"豆包语音错误 {code}：{obj.get('message', '')}")

        audio_b64 = obj.get("data")
        if not audio_b64:
            return None
        return base64.b64decode(audio_b64)
