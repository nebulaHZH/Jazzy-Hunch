"""资料拆解骨架与卡片详解/出题的 PydanticAI Agent。"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

OUTLINE_MAX_CHARS = 18_000


class OutlineCard(BaseModel):
    """画布学习地图中的单张摘要卡片。"""

    key: str = Field(description="短英文标识，如 step1, step2, pitfall")
    order: int = Field(default=1, ge=1, le=6, description="推荐学习顺序，从 1 开始递增")
    kind: Literal["concept", "variable"] = Field(
        default="concept",
        description="concept=主线概念卡，variable=延伸/避坑/机制卡",
    )
    title: str = Field(description="简短标题，12字以内，禁止包含 Markdown 反引号或井号")
    body: str = Field(description="精炼一句话摘要（45字以内），方便在画布上快速扫读")
    code: str = Field(default="", description="若资料含关键代码示例则填纯代码，否则留空")
    tag: str = Field(default="", description="2~4字短标签，如 核心、避坑、示例")


class OutlineEdge(BaseModel):
    """卡片之间的有向关系连线。"""

    from_key: str = Field(description="起点卡片 key")
    to_key: str = Field(description="终点卡片 key")
    label: str = Field(
        default="下一步",
        description="2~4个字的关系说明，如 先理解、引出、常见误区、用来解决、下一步",
    )
    style: Literal["solid", "dashed"] = Field(
        default="solid",
        description="solid=主线顺序，dashed=补充或避坑分支",
    )


class MaterialOutline(BaseModel):
    """整份学习资料拆解后的画布学习地图。"""

    cards: list[OutlineCard] = Field(description="按学习顺序排列的 4 到 5 张简洁卡片")
    edges: list[OutlineEdge] = Field(default_factory=list, description="3 到 5 条带关系词的有向边")


class CardDeepDive(BaseModel):
    """点击单张知识卡后弹出的详细讲解与自动检验问题。"""

    detail: str = Field(
        description="通俗清晰、结合生活类比或原文要点的详细讲解（180~320字，可用 **加粗** 和行内 `代码`）"
    )
    questions: list[str] = Field(
        description="1 到 2 个简短、具体、能检验是否真懂的思考题或场景题（不要直接给出答案）"
    )


OUTLINE_SYSTEM_PROMPT = """你是一位擅长把复杂资料整理成清晰学习路径的 AI 私教。

请把学习资料拆解为适合摆在「学习地图画布」上的精简骨架：
1. 生成 4 到 5 张卡片（按 order=1,2,3,4,5 排好推荐阅读顺序），不要额外生成单独的追问卡（用户点任意卡都会自动生成详解和问题）。
2. title 必须是干净简短的纯文本（12字以内），禁止出现反引号、`#`、`**` 等 Markdown 符号。
3. body 只写一句话核心摘要（45字以内），保持画布清爽易扫读；不要堆砌长段解释。
4. 仅在资料中确实有关键代码片段时填写 code 字段（纯代码，不加 ``` 围栏），否则留空。
5. edges 建立 3~5 条清晰的有向关系，每条边必须填写 2~4 字的中文 label（例如：`先理解`、`下一步`、`常见误区`、`用来解决`、`前提`），避免孤立节点或重复连线。
   - 主线顺序用 `style="solid"`，旁枝避坑/补充用 `style="dashed"`。"""

CARD_COACH_SYSTEM_PROMPT = """你是一位温暖且直击本质的 AI 私教。用户刚刚在知识地图上点开了一张卡片，希望看到对应详细内容并接受 1~2 个小问题检验。

严格要求：
1. detail 用 180~320 字把这张卡讲透：包含核心原理、一个贴近生活的比喻或小例子、以及最容易踩的 1 个坑；可适度使用 **加粗** 和行内 `代码`，不要写大段标题。
2. questions 生成恰好 2 个简短、具体的场景题或费曼提问（每题 40 字以内，不要附带答案），帮用户立刻验证自己有没有真懂。
3. 如果提供了参考资料正文，讲解和问题必须紧扣资料内容，不要编造资料里没有的冷僻概念。"""


def create_outline_agent(model: Any) -> Agent[None, MaterialOutline]:
    """创建输出带顺序与关系词的知识地图 Agent。"""
    return Agent(
        model=model,
        output_type=MaterialOutline,
        system_prompt=OUTLINE_SYSTEM_PROMPT,
    )


def create_card_coach_agent(model: Any) -> Agent[None, CardDeepDive]:
    """创建生成卡片详细讲解与 1~2 个检验问题的 Agent。"""
    return Agent(
        model=model,
        output_type=CardDeepDive,
        system_prompt=CARD_COACH_SYSTEM_PROMPT,
    )
