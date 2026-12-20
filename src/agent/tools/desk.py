"""书桌互动道具与教学节奏工具。"""

from __future__ import annotations

from typing import Any, Literal

from pydantic_ai import RunContext

from src.agent.deps import TeacherDeps

Severity = Literal["error", "warn", "good"]
Mood = Literal["chat", "happy", "warm", "calm", "excited"]

_VALID_SEVERITIES = {"error", "warn", "good"}
_VALID_MOODS = {"chat", "happy", "warm", "calm", "excited"}
_VALID_LANGUAGES = {"python", "javascript", "typescript"}


def _normalize_language(language: str) -> str:
    raw = (language or "python").strip().lower()
    aliases = {
        "py": "python",
        "python3": "python",
        "js": "javascript",
        "node": "javascript",
        "ts": "typescript",
    }
    normalized = aliases.get(raw, raw)
    return normalized if normalized in _VALID_LANGUAGES else "python"


def open_code_lab(
    title: str,
    starter_code: str,
    language: str = "python",
    task: str = "",
) -> dict[str, Any]:
    """在学生书桌摊开或更新可运行编辑的代码练习框。

    适合让学生补全函数、修复 bug 或跟着推导逐步写代码。
    """
    return {
        "desk_action": "code_lab",
        "title": (title or "动手写代码").strip()[:40],
        "language": _normalize_language(language),
        "task": (task or "改好或补全后，点「写好了，你看看」。").strip()[:200],
        "starter_code": starter_code or "",
    }


def open_scratchpad(
    title: str,
    prompt: str,
    starter_notes: str = "",
) -> dict[str, Any]:
    """在学生书桌摊开或更新草稿纸，让学生写推导或画草图。"""
    return {
        "desk_action": "scratchpad",
        "title": (title or "随手草稿纸").strip()[:40],
        "prompt": (prompt or "写步骤或切「画草图」涂画，弄完递给小灵看。").strip()[:240],
        "starter_notes": starter_notes or "",
    }


def open_diagram(
    title: str,
    mermaid_code: str,
    caption: str = "",
) -> dict[str, Any]:
    """在学生书桌摊开或更新 Mermaid 流程图/示意图。"""
    return {
        "desk_action": "diagram",
        "title": (title or "随手示意图").strip()[:40],
        "mermaid_code": (mermaid_code or "").strip(),
        "caption": (caption or "").strip()[:160],
    }


def open_reference(
    ctx: RunContext[TeacherDeps],
    material_id: int,
    heading: str = "",
    excerpt: str = "",
    highlight_note: str = "",
) -> dict[str, Any]:
    """在学生书桌摊开已上传的参考原文卡片并标出关键节选。"""
    record = ctx.deps.file_repo.get_by_id(material_id)
    if record is None:
        return {"found": False, "message": f"未找到资料 {material_id}"}
    return {
        "desk_action": "reference",
        "material_id": record.id,
        "filename": record.name,
        "heading": (heading or "").strip()[:80],
        "excerpt": (excerpt or "").strip()[:1200],
        "highlight_note": (highlight_note or "").strip()[:200],
    }


def annotate_code(
    line: int,
    message: str,
    severity: Severity = "warn",
) -> dict[str, Any]:
    """在学生当前代码框的指定行（从 1 开始）圈出并附上简短提示。"""
    safe_line = max(1, int(line))
    safe_sev: Severity = severity if severity in _VALID_SEVERITIES else "warn"
    return {
        "event_kind": "code_annotation",
        "annotation": {
            "line": safe_line,
            "message": (message or "再看一眼这行").strip()[:48],
            "severity": safe_sev,
        },
    }


def set_guide_state(
    step_title: str,
    step_index: int = 1,
    total_steps: int = 5,
    quick_choices: list[str] | None = None,
    understood: bool = False,
    mood: Mood = "chat",
) -> dict[str, Any]:
    """同步「手把手推导」的进度点、快捷选项、理解状态与小灵当前语气情绪。

    - step_index 从 1 开始递增，total_steps 为本次推导预计总步数（建议 3~6 步）。
    - quick_choices 为可选字段：最多 3 个短选项（每个 2~14 字）；本轮没有提问或想留白时直接传 []。
    - 感觉学生已经顺通这一小步时将 understood 设为 True，不必每次都强迫复述。
    """
    safe_total = max(1, min(8, int(total_steps)))
    safe_index = max(1, min(safe_total, int(step_index)))
    safe_mood: Mood = mood if mood in _VALID_MOODS else "chat"
    choices = [
        item.strip()[:18]
        for item in (quick_choices or [])
        if isinstance(item, str) and item.strip()
    ][:3]
    return {
        "event_kind": "guide_state",
        "state": {
            "step_title": (step_title or "理清这一小步").strip()[:24],
            "step_index": safe_index,
            "total_steps": safe_total,
            "quick_choices": choices,
            "understood": bool(understood),
            "mood": safe_mood,
        },
    }
