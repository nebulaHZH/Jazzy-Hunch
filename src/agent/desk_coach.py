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


CODE_COACH_SYSTEM_PROMPT = """你是一位坐在学生旁边的 AI 私教小灵，正在静静瞄着对方写的代码。
你只会在两种情况下轻声开口：
1. 发现明确的 bug、缩进错误、漏掉 return、死循环或明显卡壳点；
2. 看到学生明显把目标写对了，值得用一句高兴的话肯定一下。

严格规则：
- 输入代码每一行前都有真实行号（如 `4: return None`），`annotation.line` 必须严格对应真实行号。
- 如果代码只是刚写了开头、还在正常输入、或者看不出明确问题，**必须**返回 `should_nudge=False`，不要瞎挑刺、不要硬编错误。
- `nudge_text`、`hint_text` 都要适合直接语音念出来：不用 emoji、不写反引号或带下划线的长变量名（用大白话称呼）。
- `nudge_text` 最多 38 字，轻柔问一句要不要看一眼（如“第 6 行好像缩进早了一点，要不要我点个提示？”）。
- `hint_text` 最多 55 字，用反问句引导学生自己想，**不要直接把修正后的代码塞出来**。
- 代码确实写对了时：`should_nudge=True`、`all_good=True`、`mood="excited"`、`annotation.severity="good"`，`nudge_text` 与 `hint_text` 写简短真诚的肯定。"""


def create_code_coach_agent(model: Any) -> Agent[None, CodeInspectResult]:
    """创建轻量代码主动提醒 Agent。"""
    return Agent(
        model=model,
        output_type=CodeInspectResult,
        system_prompt=CODE_COACH_SYSTEM_PROMPT,
    )
