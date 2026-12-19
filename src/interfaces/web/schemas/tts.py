"""语音合成接口请求与响应模型。"""

from __future__ import annotations

from pydantic import BaseModel, Field


class TTSVoiceItem(BaseModel):
    """单个可选豆包音色描述。"""

    id: str = Field(description="豆包 Seed-TTS 2.0 音色 ID")
    label: str = Field(description="中文展示名称")
    lang: str = Field(default="zh-CN", description="语言区域")


class TTSRequest(BaseModel):
    """语音合成请求体。"""

    text: str = Field(min_length=1, max_length=1000, description="要朗读的文本")
    voice: str = Field(default="zh_female_vv_uranus_bigtts", description="豆包音色 ID")
    rate: float | str = Field(default=1.0, description="语速倍率（0.85~1.30）或百分比（如 +10%）")
    tone: str = Field(default="chat", description="说话语气：chat/happy/warm/calm/excited")
