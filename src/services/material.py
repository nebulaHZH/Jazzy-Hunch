"""学习资料文件业务逻辑。"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from src.agent.outline import OUTLINE_MAX_CHARS, CardDeepDive, MaterialOutline
from src.domain.models import Files
from src.errors import (
    MaterialEmptyError,
    MaterialNoNameError,
    MaterialNotFoundError,
    MaterialTooLargeError,
    OutlineGenerationError,
)
from src.storage.file_storage import FileStorage
from src.storage.ingest import _extract_text
from src.storage.repositories.file import FileRepository

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB
MAX_CONTENT_PREVIEW_CHARS = 100_000


class MaterialService:
    """编排文件校验、落盘存储与元数据入库。"""

    def __init__(
        self,
        file_repo: FileRepository,
        file_storage: FileStorage,
        max_upload_bytes: int = MAX_UPLOAD_BYTES,
        outline_agent: Any | None = None,
        card_coach_agent: Any | None = None,
    ) -> None:
        self.file_repo = file_repo
        self.file_storage = file_storage
        self.max_upload_bytes = max_upload_bytes
        self.outline_agent = outline_agent
        self.card_coach_agent = card_coach_agent

    def upload_material(self, filename: str, raw_bytes: bytes) -> Files:
        """校验并保存上传文件，写入元数据记录。"""
        clean_name = filename.strip()
        if not clean_name:
            raise MaterialNoNameError()
        if not raw_bytes:
            raise MaterialEmptyError()
        if len(raw_bytes) > self.max_upload_bytes:
            raise MaterialTooLargeError()

        # TODO：存文件，后面可以选择放在OSS
        saved_path = self.file_storage.save(clean_name, raw_bytes)

        # 写进记录
        record = Files(
            name=clean_name,
            path=str(saved_path),
            size=len(raw_bytes),
            created_at=datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        )
        try:
            return self.file_repo.add(record)
        except Exception:
            self.file_storage.delete(saved_path)
            raise

    def list_materials(self) -> list[Files]:
        """按时间倒序返回已上传资料列表。"""
        return self.file_repo.list_all()

    def get_material_content(self, material_id: int) -> tuple[Files, str, bool]:
        """读取指定资料的提取正文，返回 (记录, 文本, 是否截断)。"""
        record = self.file_repo.get_by_id(material_id)
        if record is None:
            raise MaterialNotFoundError(f"未找到资料 {material_id}")

        target_path = Path(record.path)
        if not target_path.exists() or not target_path.is_file():
            raise MaterialNotFoundError(f"资料「{record.name}」的底层文件不存在，请重新上传")

        try:
            text = _extract_text(record.name, target_path.read_bytes())
        except ValueError as exc:
            raise MaterialEmptyError(str(exc)) from exc
        except OSError as exc:
            raise MaterialNotFoundError(f"读取资料「{record.name}」失败: {exc}") from exc

        truncated = len(text) > MAX_CONTENT_PREVIEW_CHARS
        if truncated:
            text = text[:MAX_CONTENT_PREVIEW_CHARS]
        return record, text, truncated

    async def generate_outline(self, material_id: int) -> tuple[Files, MaterialOutline]:
        """调用结构化 Agent 将资料拆解为 4~6 张初始画布卡片与连线。"""
        if self.outline_agent is None:
            raise OutlineGenerationError("知识骨架生成能力尚未初始化")

        record, text, _ = self.get_material_content(material_id)
        if not text.strip():
            raise MaterialEmptyError(f"资料「{record.name}」没有可用于拆解的文本内容")

        excerpt = text[:OUTLINE_MAX_CHARS]
        prompt = f"资料文件名：{record.name}\n\n资料正文如下：\n{excerpt}"

        try:
            result = await self.outline_agent.run(prompt)
        except Exception as exc:
            raise OutlineGenerationError(f"AI 拆解资料失败：{exc}") from exc

        outline: MaterialOutline = result.output
        sorted_cards = sorted(outline.cards, key=lambda c: c.order)[:5]
        valid_keys = {c.key for c in sorted_cards}
        filtered_edges = [
            edge
            for edge in outline.edges
            if edge.from_key in valid_keys
            and edge.to_key in valid_keys
            and edge.from_key != edge.to_key
        ]
        return record, MaterialOutline(cards=sorted_cards, edges=filtered_edges[:6])

    async def generate_card_detail(
        self,
        title: str,
        body: str,
        code: str = "",
        material_id: int | None = None,
    ) -> CardDeepDive:
        """为点击的知识卡生成详细讲解与 1~2 个检验问题。"""
        if self.card_coach_agent is None:
            raise OutlineGenerationError("卡片详解生成能力尚未初始化")

        clean_title = title.strip()
        if not clean_title:
            raise MaterialEmptyError("卡片标题不能为空")

        parts = [f"知识卡标题：{clean_title}", f"卡片摘要：{body.strip()}"]
        if code.strip():
            parts.append(f"相关代码：\n{code.strip()}")

        if material_id is not None:
            try:
                record, text, _ = self.get_material_content(material_id)
                if text.strip():
                    parts.append(
                        f"参考资料《{record.name}》（节选）：\n{text[:OUTLINE_MAX_CHARS]}"
                    )
            except (MaterialNotFoundError, MaterialEmptyError):
                # 关联资料已移除时仍基于卡片本身内容生成讲解
                pass

        prompt = "\n\n".join(parts)
        try:
            result = await self.card_coach_agent.run(prompt)
        except Exception as exc:
            raise OutlineGenerationError(f"生成卡片详解失败：{exc}") from exc

        deep_dive: CardDeepDive = result.output
        clean_questions = [q.strip() for q in deep_dive.questions if q.strip()][:2]
        return CardDeepDive(detail=deep_dive.detail.strip(), questions=clean_questions)
