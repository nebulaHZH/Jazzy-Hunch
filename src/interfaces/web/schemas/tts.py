"""语音合成接口请求与响应模型。"""

from __future__ import annotations

from pydantic import BaseModel, Field


class TTSVoiceItem(BaseModel):
    """单个可选音色描述。"""

    id: str = Field(description="edge-tts 音色 ID")
    label: str = Field(description="中文展示名称")
    lang: str = Field(default="zh-CN", description="语言区域")


class TTSRequest(BaseModel):
    """语音合成请求体。"""

    text: str = Field(min_length=1, max_length=1000, description="要朗读的文本")
    voice: str = Field(default="zh-CN-XiaoxiaoNeural", description="音色 ID")
    rate: str = Field(default="+0%", description="语速调整，如 +10% 或 -10%")
    pitch: str = Field(default="+0Hz", description="音调调整，如 +5Hz 或 -5Hz")
