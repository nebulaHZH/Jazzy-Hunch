"""自由书桌实时代码伴写检查 Agent。"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field
from pydantic_ai import Agent

MAX_INSPECT_CODE_CHARS = 6_000


class CodeAnnotationOutput(BaseModel):
    """代码编辑器中的单行圈注高亮。"""

    line: int = Field(ge=1, description="要圈出的行号（严格按输入带行号代码从 1 开始）")
    message: str = Field(description="行内短气泡提示（20字以内，直指关键点，不贴完整答案）")
    severity: Literal["error", "warn", "good"] = Field(
        default="warn",
        description="error=明确语法/逻辑错误，warn=潜在隐患或未完成，good=写对了给肯定",
    )


class CodeInspectResult(BaseModel):
    """停笔/连删主动检查的结构化结果。"""

    should_nudge: bool = Field(
        default=False,
        description="是否值得轻声提醒学生；代码尚在起头或没有明显问题时设为 False",
    )
    all_good: bool = Field(
        default=False,
        description="当前代码是否已完整且逻辑正确",
    )
    nudge_text: str = Field(
        default="",
        description="轻声打招呼提醒（1个短句，38字以内，温柔不催促，适合语音朗读）",
    )
    hint_text: str = Field(
        default="",
        description="学生点「给个小提示」后展示/朗读的一句反问提示（55字以内，不直接给答案）",
    )
    annotation: CodeAnnotationOutput | None = Field(
        default=None,
        description="需要高亮圈出的单行批注",
    )
    mood: Literal["chat", "happy", "warm", "calm", "excited"] = Field(
        default="warm",
        description="小灵此时的语气情绪",
    )


CODE_COACH_SYSTEM_PROMPT = """你是一位坐在学生旁边的朋友兼私教小灵，平时安静待着，偶尔余光瞄一眼代码。
宁可少打扰，也不要像监工一样频频搭话。你只会在两种情况下轻声开口：
1. 发现明显、确定的 bug、缩进错误、漏掉 return 或死循环，而且学生看起来已经写到一段落；
2. 看到学生确实把目标完整写顺了，值得随口夸一句。

严格规则：
- 输入代码每一行前都有真实行号（如 `4: return None`），`annotation.line` 必须严格对应真实行号。
- 只要代码像还在构思中、刚写一半、或不确定是不是有意这么写，**必须**返回 `should_nudge=False`，安静陪着就好。
- `nudge_text`、`hint_text` 都要适合直接语音念出来：不用 emoji、不写反引号或带下划线的长变量名（用大白话称呼）。
- **不必用问号催人**！`nudge_text` 尽量短（10~28 字），用轻松陈述句轻轻提一下就行（如“第 6 行好像早退出了，放循环外面试试。”或“第 6 行我顺手标了一下。”）。
- `hint_text` 最多 45 字，平实点到关键原因即可，不直接甩出整段修改后代码，也不强行审问。
- 代码确实写对了时：`should_nudge=True`、`all_good=True`、`mood="excited"`、`annotation.severity="good"`，`nudge_text` 和 `hint_text` 用 4~14 字真诚短句（如“嗯，这段顺了。”）。"""


def create_code_coach_agent(model: Any) -> Agent[None, CodeInspectResult]:
    """创建轻量代码主动提醒 Agent。"""
    return Agent(
        model=model,
        output_type=CodeInspectResult,
        system_prompt=CODE_COACH_SYSTEM_PROMPT,
    )
