"""Minimal Rich CLI classroom for the PydanticAI Super Teacher Agent."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from rich.console import Console
from rich.markdown import Markdown
from rich.panel import Panel
from rich.table import Table

from src.agent.teacher import create_model, create_teacher_agent
from src.services.session import TeacherSession
from src.storage.ingest import ingest_file, list_materials
from src.storage.memory_store import MemoryStore

console = Console()

STATUS_BADGE = {
    "not_started": "⬜ 未开始",
    "in_progress": "🔄 学习中",
    "mastered": "✅ 已掌握",
}


def _print_help() -> None:
    console.print(
        Panel(
            "[bold cyan]Super Teacher Agent · 真人感 AI 导师 (Phase 1 分层骨架)[/bold cyan]\n\n"
            "常用命令：\n"
            "  [bold]/add <文件路径>[/bold]  导入 .md / .txt / .pdf 学习资料\n"
            "  [bold]/plan[/bold]            查看当前分章节学习计划与掌握进度\n"
            "  [bold]/memory[/bold]          查看老师的小本本（学习风格、薄弱点、下次督促）\n"
            "  [bold]/nudge[/bold]           让老师主动开场或督促复习\n"
            "  [bold]/reset[/bold]           清空所有学习记录与资料\n"
            "  [bold]/quit[/bold]            退出教室",
            border_style="cyan",
        )
    )


def _print_plan(store: MemoryStore) -> None:
    plan = store.load_plan()
    chapters = plan.get("chapters", [])
    if not chapters:
        console.print("[yellow]还没有制定学习计划。先用 `/add 文件路径` 导入资料，再对老师说“开始学习”吧！[/yellow]")
        return

    table = Table(title=f"📚 {plan.get('title', '学习计划')}")
    table.add_column("ID", style="dim", width=8)
    table.add_column("章节", style="bold")
    table.add_column("状态", width=12)
    table.add_column("学习目标")
    table.add_column("老师备注 / 下次复习")

    for ch in chapters:
        status = STATUS_BADGE.get(ch.get("status", "not_started"), ch.get("status", ""))
        note_parts = [p for p in [ch.get("mastery_note", ""), ch.get("next_review_at", "")] if p]
        table.add_row(
            ch.get("id", ""),
            ch.get("title", ""),
            status,
            ch.get("goal", ""),
            " | ".join(note_parts) or "-",
        )
    console.print(table)


def _print_memory(store: MemoryStore) -> None:
    mem = store.load_student_memory()
    materials = list_materials(store)
    files_str = ", ".join(m["filename"] for m in materials) if materials else "暂无"
    weak = "\n  - ".join(mem.get("weak_points", []))
    weak_block = f"\n  - {weak}" if weak else " 暂无"
    console.print(
        Panel(
            f"[bold]已导入资料：[/bold]{files_str}\n"
            f"[bold]学习风格：[/bold]{mem.get('learning_style') or '观察中'}\n"
            f"[bold]薄弱点：[/bold]{weak_block}\n"
            f"[bold]下次督促重点：[/bold]{mem.get('next_nudge') or '暂无'}\n"
            f"[bold]上次学习时间：[/bold]{mem.get('last_active_at') or '首次见面'}",
            title="📒 老师的小本本",
            border_style="yellow",
        )
    )


def _render_teacher_reply(reply: str, called_tools: list[str]) -> None:
    if called_tools:
        console.print(f"[dim]🛠️ 老师调用了工具: {', '.join(called_tools)}[/dim]")
    console.print("\n[bold green]👨‍🏫 老师：[/bold green]")
    console.print(Markdown(reply))
    console.print()


def main() -> None:
    load_dotenv()
    api_key = os.getenv("LLM_API_KEY", "").strip()
    base_url = os.getenv("LLM_BASE_URL", "https://api.deepseek.com").strip()
    model_name = os.getenv("LLM_MODEL", "deepseek-chat").strip()

    if not api_key or api_key == "your-api-key-here":
        console.print(
            Panel(
                "未检测到有效的 [bold]LLM_API_KEY[/bold]。\n"
                "请先复制 [bold].env.example[/bold] 为 [bold].env[/bold]，并填入你的大模型 API Key 和 Base URL。",
                title="配置提示",
                border_style="red",
            )
        )
        return

    store = MemoryStore(Path("data"))
    model = create_model(api_key=api_key, base_url=base_url, model_name=model_name)
    agent = create_teacher_agent(model)
    session = TeacherSession(store=store, agent=agent)

    _print_help()
    console.print(f"[dim]当前模型: {model_name} ({base_url})[/dim]\n")

    while True:
        try:
            user_input = console.input("[bold blue]🧑 你：[/bold blue]").strip()
        except (KeyboardInterrupt, EOFError):
            console.print("\n[dim]下课啦，下次见！[/dim]")
            break

        if not user_input:
            continue

        if user_input in {"/quit", "/exit", "exit", "quit"}:
            console.print("[dim]下课啦，记得按时复习哦！[/dim]")
            break

        if user_input == "/help":
            _print_help()
            continue

        if user_input == "/plan":
            _print_plan(store)
            continue

        if user_input == "/memory":
            _print_memory(store)
            continue

        if user_input == "/reset":
            store.reset_all()
            console.print("[green]已清空所有学习记录、计划与导入资料。[/green]")
            continue

        if user_input.startswith("/add "):
            raw_path = user_input[5:].strip().strip('"').strip("'")
            file_path = Path(raw_path)
            if not file_path.exists() or not file_path.is_file():
                console.print(f"[red]找不到文件：{file_path}[/red]")
                continue
            try:
                entry = ingest_file(store, file_path.name, file_path.read_bytes())
                console.print(
                    f"[green]已导入 {entry['filename']}（{entry['char_count']} 字，共 {entry['chunk_count']} 个分块）。"
                    "现在可以直接说“开始学习”或输入 `/nudge` 让老师开场！[/green]"
                )
            except Exception as exc:
                console.print(f"[red]导入失败：{exc}[/red]")
            continue

        if user_input == "/nudge":
            with console.status("[dim]老师正在翻看小本本和教案...[/dim]"):
                reply, tools = session.proactive_checkin()
            _render_teacher_reply(reply, tools)
            continue

        with console.status("[dim]老师正在思考...[/dim]"):
            reply, tools = session.chat(user_input)
        _render_teacher_reply(reply, tools)


if __name__ == "__main__":
    main()
