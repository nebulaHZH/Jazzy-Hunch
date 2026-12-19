import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Highlighter,
  Pin,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { DEMO_READING_MARKDOWN } from "../data/initialCanvas";
import { getMaterialContent } from "../lib/api";
import { extractPlainTitle, renderInlineMarkdown } from "../lib/text";
import type { CanvasBoard, CanvasNode, UploadedMaterial } from "../types/canvas";

interface MarginBookDrawerProps {
  open: boolean;
  board: CanvasBoard;
  materials: UploadedMaterial[];
  uploading: boolean;
  outliningMaterialId: number | null;
  onClose: () => void;
  onChangeSource: (sourceKey: string) => void;
  onUploadClick: () => void;
  onOutlineMaterial: (materialId: number) => void;
  onSpawnFromBook: (params: {
    sourceKey: string;
    blockIndex: number;
    quote: string;
    action: "ask" | "quiz" | "pin";
    title?: string;
    code?: string;
    materialId?: number;
  }) => void;
  onAddHighlight: (sourceKey: string, blockIndex: number, text: string) => void;
  onRemoveHighlight: (id: string) => void;
  onFocusNode: (node: CanvasNode) => void;
}

interface ReadingBlock {
  kind: "heading" | "paragraph" | "code";
  level?: number;
  text: string;
  materialId?: number;
}

function parseMarkdownBlocks(raw: string): ReadingBlock[] {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const blocks: ReadingBlock[] = [];
  const lines = normalized.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push({ kind: "code", text: codeLines.join("\n") });
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    if (headingMatch) {
      blocks.push({
        kind: "heading",
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paraLines.join(" ") });
  }

  return blocks;
}

export function MarginBookDrawer({
  open,
  board,
  materials,
  uploading,
  outliningMaterialId,
  onClose,
  onChangeSource,
  onUploadClick,
  onOutlineMaterial,
  onSpawnFromBook,
  onAddHighlight,
  onRemoveHighlight,
  onFocusNode,
}: MarginBookDrawerProps) {
  const sourceKey = board.bookSourceKey || (board.isDemo ? "demo" : "board");
  const [contentCache, setContentCache] = useState<
    Record<number, { content: string; truncated: boolean }>
  >({});
  const [loadingMat, setLoadingMat] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<number | null>(null);
  const [selectedQuote, setSelectedQuote] = useState("");

  const activeMaterialId = sourceKey.startsWith("mat:")
    ? Number(sourceKey.slice(4))
    : undefined;

  useEffect(() => {
    if (!open || activeMaterialId === undefined || Number.isNaN(activeMaterialId)) {
      setLoadError(null);
      return;
    }
    if (contentCache[activeMaterialId]) {
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadingMat(true);
    setLoadError(null);
    getMaterialContent(activeMaterialId)
      .then((res) => {
        if (cancelled) return;
        setContentCache((prev) => ({
          ...prev,
          [activeMaterialId]: { content: res.content, truncated: res.truncated },
        }));
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingMat(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeMaterialId, contentCache, open]);

  const blocks = useMemo<ReadingBlock[]>(() => {
    if (sourceKey === "demo") {
      return parseMarkdownBlocks(DEMO_READING_MARKDOWN);
    }
    if (activeMaterialId !== undefined && contentCache[activeMaterialId]) {
      return parseMarkdownBlocks(contentCache[activeMaterialId].content);
    }
    if (sourceKey === "board") {
      const items: ReadingBlock[] = [];
      for (const n of board.nodes.filter((item) => !item.archived)) {
        items.push({ kind: "heading", level: 2, text: n.title, materialId: n.materialId });
        if (n.body) items.push({ kind: "paragraph", text: n.body, materialId: n.materialId });
        if (n.code) items.push({ kind: "code", text: n.code, materialId: n.materialId });
      }
      return items;
    }
    return [];
  }, [activeMaterialId, board.nodes, contentCache, sourceKey]);

  if (!open) return null;

  const activeHighlights = board.highlights.filter((h) => h.sourceKey === sourceKey);
  const highlightsForBlock = (idx: number) =>
    activeHighlights.filter((h) => h.blockIndex === idx);

  const handleMouseUp = (idx: number, fallbackText: string) => {
    const sel = window.getSelection()?.toString().trim() ?? "";
    setSelectedBlock(idx);
    setSelectedQuote(sel && sel.length <= 220 ? sel : fallbackText);
  };

  return (
    <aside
      data-scroll-lock
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed top-[68px] bottom-[84px] left-5 z-30 w-[min(460px,calc(100vw-40px))] glass-card-hero rounded-3xl flex flex-col overflow-hidden"
    >
      {/* 顶栏：资料选择 + 拆骨架 + 上传 + 收起 */}
      <div className="px-5 pt-4 pb-3 border-b border-[#e1ebf4] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-[#e7f1fb] flex items-center justify-center shrink-0">
              <BookOpen className="w-3.5 h-3.5 text-[#1b6fc2]" />
            </span>
            <span className="text-[14px] font-semibold text-[#0b1d2d] truncate">
              活页旁注书
            </span>
            <span className="hidden sm:inline text-[11px] text-[#6b7e91] whitespace-nowrap">
              · 点段落直接贴上右侧画布
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full hover:bg-[#dce9f6] text-[#4b5c6e] shrink-0"
            title="收起旁注书"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sourceKey}
            onChange={(e) => {
              setSelectedBlock(null);
              setSelectedQuote("");
              onChangeSource(e.target.value);
            }}
            className="flex-1 min-w-0 rounded-full bg-[#f4f8fc] border border-[#d4e1ee] px-3 py-1 text-[12px] font-medium text-[#0b1d2d] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/30"
          >
            <option value="demo">示例：2.3 闭包与自由变量</option>
            <option value="board">当前画布卡片合集</option>
            {materials.map((m) => (
              <option key={m.material_id} value={`mat:${m.material_id}`}>
                {m.filename}
              </option>
            ))}
          </select>

          {activeMaterialId !== undefined && (
            <button
              type="button"
              disabled={outliningMaterialId === activeMaterialId}
              onClick={() => onOutlineMaterial(activeMaterialId)}
              className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#8db8e2] text-white px-2.5 py-1 text-[11.5px] font-medium flex items-center gap-1 shrink-0"
              title="让 AI 把这份资料自动拆解为 4~6 张画布卡片"
            >
              <Sparkles className="w-3 h-3" />
              {outliningMaterialId === activeMaterialId ? "拆解中…" : "拆骨架"}
            </button>
          )}

          <button
            type="button"
            onClick={onUploadClick}
            disabled={uploading}
            className="rounded-full bg-white hover:bg-[#edf5ff] border border-[#cbd8e3] text-[#1b6fc2] px-2.5 py-1 text-[11.5px] font-medium flex items-center gap-1 shrink-0"
            title="上传 .md / .txt / .pdf"
          >
            <Upload className="w-3 h-3" />
            {uploading ? "…" : "上传"}
          </button>
        </div>
      </div>

      {/* 正文阅读区 */}
      <div className="flex-1 overflow-y-auto thin-scroll px-5 py-4 space-y-3">
        {loadingMat ? (
          <div className="space-y-3 py-6">
            <div className="h-5 w-2/5 rounded-lg bg-[#e3edf7] animate-pulse" />
            <div className="h-4 w-full rounded-lg bg-[#edf4fb] animate-pulse" />
            <div className="h-4 w-5/6 rounded-lg bg-[#edf4fb] animate-pulse" />
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-[#fff3ec] border border-[#f2cfc0] px-4 py-3 text-[12.5px] text-[#8d3e28]">
            读取资料失败：{loadError}
          </div>
        ) : blocks.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-[13.5px] font-medium text-[#2c3f52]">还没有可精读的原文</p>
            <p className="text-[12px] text-[#5c7185]">
              上传一份 .md / .txt / .pdf，会自动帮你拆成画布骨架并在左侧展开原文。
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={onUploadClick}
                className="rounded-full bg-[#1b6fc2] text-white px-3.5 py-1.5 text-[12px] font-medium"
              >
                上传笔记
              </button>
              <button
                type="button"
                onClick={() => onChangeSource("demo")}
                className="rounded-full bg-[#f4f8fc] border border-[#cbd8e3] text-[#1b6fc2] px-3.5 py-1.5 text-[12px] font-medium"
              >
                看示例原文
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeMaterialId !== undefined && contentCache[activeMaterialId]?.truncated && (
              <div className="rounded-xl bg-[#eef6ff] px-3 py-1.5 text-[11px] text-[#0c4f94]">
                原文较长，当前仅展示前 10 万字。
              </div>
            )}

            {blocks.map((block, idx) => {
              const isSelected = selectedBlock === idx;
              const linkedCards = board.nodes.filter(
                (n) => !n.archived && n.sourceKey === sourceKey && n.sourceBlockIndex === idx,
              );
              const quoteText = selectedQuote || block.text;

              return (
                <div
                  key={idx}
                  onMouseUp={() => handleMouseUp(idx, block.text)}
                  className={`rounded-2xl px-3 py-2 -mx-1 transition-colors ${
                    isSelected
                      ? "bg-[#edf5ff]/90 ring-1 ring-[#1b6fc2]/25"
                      : "hover:bg-[#f5f9fd]"
                  }`}
                >
                  {isSelected && (
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onSpawnFromBook({
                            sourceKey,
                            blockIndex: idx,
                            quote: quoteText,
                            action: "ask",
                            materialId: block.materialId ?? activeMaterialId,
                          })
                        }
                        className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-2.5 py-1 text-[11px] font-medium flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        问小灵
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSpawnFromBook({
                            sourceKey,
                            blockIndex: idx,
                            quote: quoteText,
                            action: "quiz",
                            materialId: block.materialId ?? activeMaterialId,
                          })
                        }
                        className="rounded-full bg-[#d8f7ea] hover:bg-[#c3f0dd] text-[#056143] px-2.5 py-1 text-[11px] font-medium"
                      >
                        出道题
                      </button>
                      {block.kind === "paragraph" && (
                        <button
                          type="button"
                          onClick={() =>
                            onAddHighlight(
                              sourceKey,
                              idx,
                              selectedQuote || block.text.slice(0, 28),
                            )
                          }
                          className="rounded-full bg-white border border-[#cbd8e3] text-[#0c4f94] px-2.5 py-1 text-[11px] font-medium flex items-center gap-1"
                        >
                          <Highlighter className="w-3 h-3" />
                          涂高光
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onSpawnFromBook({
                            sourceKey,
                            blockIndex: idx,
                            quote: quoteText,
                            action: "pin",
                            title:
                              block.kind === "heading"
                                ? extractPlainTitle(block.text, 16)
                                : extractPlainTitle(quoteText, 14),
                            code: block.kind === "code" ? block.text : undefined,
                            materialId: block.materialId ?? activeMaterialId,
                          })
                        }
                        className="rounded-full bg-white border border-[#cbd8e3] text-[#3a4d60] px-2.5 py-1 text-[11px] font-medium flex items-center gap-1"
                      >
                        <Pin className="w-3 h-3" />
                        贴到画布
                      </button>
                    </div>
                  )}

                  {block.kind === "heading" ? (
                    <h2
                      className={`font-semibold tracking-tight text-[#0b1d2d] select-text ${
                        block.level === 1 ? "text-[19px]" : "text-[15.5px]"
                      }`}
                    >
                      {block.text}
                    </h2>
                  ) : block.kind === "code" ? (
                    <pre className="rounded-xl bg-[#182838] text-[#e9f2fa] px-3.5 py-3 text-[12px] leading-relaxed font-mono overflow-x-auto select-text">
                      <code>{block.text}</code>
                    </pre>
                  ) : (
                    <p className="text-[13.5px] leading-[1.85] text-[#233648] select-text break-words">
                      {renderInlineMarkdown(block.text, highlightsForBlock(idx), `bk${idx}`)}
                    </p>
                  )}

                  {linkedCards.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {linkedCards.map((card) => (
                        <button
                          key={card.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onFocusNode(card);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#e3f0ff] hover:bg-[#cde3ff] text-[#0c4f94] text-[10.5px] font-medium transition-colors"
                        >
                          <Pin className="w-2.5 h-2.5" />
                          已在画布：{card.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {activeHighlights.length > 0 && (
              <div className="pt-3 border-t border-[#e1ebf4] flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#607387]">高光：</span>
                {activeHighlights.map((hl) => (
                  <button
                    key={hl.id}
                    type="button"
                    onClick={() => onRemoveHighlight(hl.id)}
                    title="点击移除"
                    className="px-2 py-0.5 rounded-full bg-[#e3f0ff] hover:bg-[#ffe3de] text-[#0c4f94] hover:text-[#a33d2e] text-[10.5px] truncate max-w-[160px]"
                  >
                    {hl.text} ×
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
