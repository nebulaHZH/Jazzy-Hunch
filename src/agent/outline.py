"""资料自动拆解为知识画布骨架的 PydanticAI Agent。"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

OUTLINE_MAX_CHARS = 18_000


class OutlineCard(BaseModel):
    """画布骨架中的单张卡片。"""

    key: str = Field(description="短英文标识，如 core, scope, trap, q1")
    kind: Literal["concept", "variable", "tutor"] = Field(
        default="concept",
        description="concept=核心概念卡，variable=关键机制/易错点，tutor=小灵开场追问",
    )
    title: str = Field(description="简短标题，12字以内，禁止包含 Markdown 反引号或井号")
    body: str = Field(description="精炼通俗的正文解释（60字以内）")
    code: str = Field(default="", description="若资料含关键代码示例则填纯代码，否则留空")
    tag: str = Field(default="", description="2~5字短标签，如 核心、易错点、示例")


class OutlineEdge(BaseModel):
    """卡片之间的关联连线。"""

    from_key: str = Field(description="起点卡片 key")
    to_key: str = Field(description="终点卡片 key")
    style: Literal["solid", "dashed", "flow"] = Field(
        default="solid",
        description="solid=核心关系，dashed=补充/延伸，flow=追问",
    )


class MaterialOutline(BaseModel):
    """整份学习资料拆解后的画布骨架。"""

    cards: list[OutlineCard] = Field(description="4到6张简洁知识卡片，其中最多1张 tutor 追问卡")
    edges: list[OutlineEdge] = Field(default_factory=list, description="连接这些卡片的3到6条边")


OUTLINE_SYSTEM_PROMPT = """你是一位擅长结构化教学的 AI 私教，负责把用户上传的学习资料拆成适合摆在「无边知识画布」上的初稿骨架。

严格要求：
1. 生成 4 到 6 张卡片：包含 1 张最核心的 concept 概念卡，2~4 张拆解要点或易错点的 concept/variable 卡，以及 1 张放在最后引导思考的 tutor 追问卡。
2. title 必须是干净简短的纯文本（12 字以内），禁止出现反引号、`#`、`**` 等 Markdown 符号。
3. body 用轻松、通俗、有生活感的中文，每张控制在 60 字以内，不要照抄大段原文。
4. 仅在资料中确实有关键代码片段时才填写 code 字段（纯代码，不加 ``` 围栏），否则留空字符串。
5. edges 用卡片的 key 建立 3~6 条清晰的因果或延伸关系，避免孤立卡片或重复连线。"""


def create_outline_agent(model: Any) -> Agent[None, MaterialOutline]:
    """创建输出结构化知识骨架的 Agent。"""
    return Agent(
        model=model,
        output_type=MaterialOutline,
        system_prompt=OUTLINE_SYSTEM_PROMPT,
    )
