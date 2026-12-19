import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Highlighter,
  Pin,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DEMO_READING_MARKDOWN } from "../data/initialCanvas";
import { getMaterialContent, humanizeToolName } from "../lib/api";
import type {
  CanvasBoard,
  MarginAnnotation,
  MarginHighlight,
  UploadedMaterial,
} from "../types/canvas";

interface MarginBookViewProps {
  board: CanvasBoard;
  materials: UploadedMaterial[];
  uploading: boolean;
  onChangeSource: (sourceKey: string) => void;
  onUploadClick: () => void;
  onAskMargin: (params: {
    sourceKey: string;
    blockIndex: number;
    quote: string;
    kind: "question" | "quiz";
    materialId?: number;
  }) => void;
  onReplyAnnotation: (annotation: MarginAnnotation, replyText: string, materialId?: number) => void;
  onAddHighlight: (sourceKey: string, blockIndex: number, text: string) => void;
  onRemoveHighlight: (id: string) => void;
  onPinToCanvas: (payload: {
    title: string;
    body: string;
    code?: string;
    annotationId?: string;
    materialId?: number;
  }) => void;
  onDeleteAnnotation: (id: string) => void;
}

interface ReadingBlock {
  kind: "heading" | "paragraph" | "code";
  level?: number;
  text: string;
  lang?: string;
  code?: string;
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
      const lang = line.trim().slice(3).trim() || "text";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push({ kind: "code", lang, text: codeLines.join("\n") });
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

function renderInlineFormatted(
  text: string,
  highlights: MarginHighlight[],
): React.ReactNode[] {
  const phrases = highlights
    .map((h) => h.text.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  const renderCodeSpans = (chunk: string, keyPrefix: string): React.ReactNode[] => {
    const parts = chunk.split(/(`[^`]+`)/g);
    return parts.map((part, idx) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={`${keyPrefix}-c-${idx}`}
            className="mx-0.5 px-1.5 py-0.5 rounded-md bg-[#e7f1fb] text-[#0c4f94] font-mono text-[0.9em]"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <span key={`${keyPrefix}-t-${idx}`}>{part}</span>;
    });
  };

  if (phrases.length === 0) return renderCodeSpans(text, "base");

  const escaped = phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "g");
  const segments = text.split(regex);

  return segments.map((seg, idx) => {
    const matched = highlights.find((h) => h.text === seg);
    if (!matched) return <span key={`seg-${idx}`}>{renderCodeSpans(seg, `s${idx}`)}</span>;
    const tone =
      matched.color === "mint"
        ? "bg-[#d8f7ea] border-b-2 border-[#26c48c] text-[#056143]"
        : matched.color === "amber"
          ? "bg-[#fff1dc] border-b-2 border-[#e5a24a] text-[#7a4b12]"
          : "bg-[#d9ebff] border-b-2 border-[#1b6fc2]/60 text-[#0c4f94]";
    return (
      <mark key={`hl-${idx}`} className={`rounded-xs px-0.5 ${tone}`}>
        {renderCodeSpans(seg, `h${idx}`)}
      </mark>
    );
  });
}

export function MarginBookView({
  board,
  materials,
  uploading,
  onChangeSource,
  onUploadClick,
  onAskMargin,
  onReplyAnnotation,
  onAddHighlight,
  onRemoveHighlight,
  onPinToCanvas,
  onDeleteAnnotation,
}: MarginBookViewProps) {
  const sourceKey = board.bookSourceKey || (board.isDemo ? "demo" : "board");
  const [contentCache, setContentCache] = useState<
    Record<number, { filename: string; content: string; truncated: boolean }>
  >({});
  const [loadingMat, setLoadingMat] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedBlock, setSelectedBlock] = useState<number | null>(null);
  const [selectedQuote, setSelectedQuote] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [showAllSources, setShowAllSources] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const activeMaterialId = sourceKey.startsWith("mat:")
    ? Number(sourceKey.slice(4))
    : undefined;

  useEffect(() => {
    if (activeMaterialId === undefined || Number.isNaN(activeMaterialId)) {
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
          [activeMaterialId]: {
            filename: res.filename,
            content: res.content,
            truncated: res.truncated,
          },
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
  }, [activeMaterialId, contentCache]);

  const blocks = useMemo<ReadingBlock[]>(() => {
    if (sourceKey === "demo") {
      return parseMarkdownBlocks(DEMO_READING_MARKDOWN);
    }
    if (activeMaterialId !== undefined && contentCache[activeMaterialId]) {
      return parseMarkdownBlocks(contentCache[activeMaterialId].content);
    }
    if (sourceKey === "board") {
      const cardBlocks: ReadingBlock[] = [];
      for (const n of board.nodes.filter((item) => !item.archived)) {
        cardBlocks.push({
          kind: "heading",
          level: 2,
          text: n.title,
          materialId: n.materialId,
        });
        if (n.body) {
          cardBlocks.push({
            kind: "paragraph",
            text: n.body,
            materialId: n.materialId,
          });
        }
        if (n.code) {
          cardBlocks.push({
            kind: "code",
            lang: "python",
            text: n.code,
            materialId: n.materialId,
          });
        }
      }
      return cardBlocks;
    }
    return [];
  }, [activeMaterialId, board.nodes, contentCache, sourceKey]);

  const annotations = useMemo(() => {
    if (showAllSources) return board.annotations;
    return board.annotations.filter((a) => a.sourceKey === sourceKey);
  }, [board.annotations, showAllSources, sourceKey]);

  const highlightsForBlock = (blockIndex: number) =>
    board.highlights.filter((h) => h.sourceKey === sourceKey && h.blockIndex === blockIndex);

  const handleBlockMouseUp = (idx: number, fallbackText: string) => {
    const sel = window.getSelection()?.toString().trim() ?? "";
    setSelectedBlock(idx);
    setSelectedQuote(sel && sel.length <= 220 ? sel : fallbackText.slice(0, 140));
  };

  const handleSubmitReply = (ann: MarginAnnotation) => {
    const text = (replyDrafts[ann.id] ?? "").trim();
    if (!text || ann.streaming) return;
    onReplyAnnotation(ann, text, activeMaterialId);
    setReplyDrafts((prev) => ({ ...prev, [ann.id]: "" }));
  };

  const activeHighlights = board.highlights.filter((h) => h.sourceKey === sourceKey);

  return (
    <div className="fixed inset-0 pt-[76px] pb-[86px] px-5 md:px-8 overflow-y-auto thin-scroll">
      <div className="max-w-[1160px] mx-auto grid grid-cols-1 lg:grid-cols-[minmax(0,1.42fr)_minmax(300px,0.9fr)] gap-6 items-start">
        {/* 左页：精读原文 */}
        <section className="glass-card-hero rounded-3xl p-6 md:p-8 min-h-[480px]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b border-[#d8e3ee]/80">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[#e7f1fb] flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 text-[#1b6fc2]" />
              </span>
              <select
                value={sourceKey}
                onChange={(e) => {
                  setSelectedBlock(null);
                  setSelectedQuote("");
                  onChangeSource(e.target.value);
                }}
                className="rounded-full bg-white/85 border border-[#cbd8e3] px-3 py-1.5 text-[12.5px] font-medium text-[#0b1d2d] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/35 max-w-[260px]"
              >
                <option value="board">当前画布卡片合集</option>
                <option value="demo">示例：2.3 闭包与自由变量</option>
                {materials.map((m) => (
                  <option key={m.material_id} value={`mat:${m.material_id}`}>
                    资料：{m.filename}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={onUploadClick}
              disabled={uploading}
              className="rounded-full px-3 py-1.5 bg-white/85 hover:bg-white border border-[#cbd8e3] text-[12px] font-medium text-[#1b6fc2] flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? "上传中…" : "上传原文"}
            </button>
          </div>

          {loadingMat ? (
            <div className="space-y-3 py-8">
              <div className="h-6 w-2/5 rounded-lg bg-[#e3edf7] animate-pulse" />
              <div className="h-4 w-full rounded-lg bg-[#edf4fb] animate-pulse" />
              <div className="h-4 w-11/12 rounded-lg bg-[#edf4fb] animate-pulse" />
              <div className="h-4 w-4/5 rounded-lg bg-[#edf4fb] animate-pulse" />
            </div>
          ) : loadError ? (
            <div className="rounded-2xl bg-[#fff3ec] border border-[#f2cfc0] px-4 py-3 text-[13px] text-[#8d3e28]">
              读取资料正文失败：{loadError}
            </div>
          ) : blocks.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-[14.5px] font-medium text-[#2c3f52]">
                这一页还没有可精读的原文
              </p>
              <p className="text-[12.5px] text-[#5c7185]">
                上传一份 .md / .txt / .pdf，或先打开示例章节体验边读边批注。
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={onUploadClick}
                  className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-4 py-1.5 text-[12.5px] font-medium"
                >
                  上传第一份资料
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSource("demo")}
                  className="rounded-full bg-white/85 hover:bg-white border border-[#cbd8e3] text-[#1b6fc2] px-4 py-1.5 text-[12.5px] font-medium"
                >
                  先看示例原文
                </button>
              </div>
            </div>
          ) : (
            <div ref={contentRef} className="space-y-4">
              {activeMaterialId !== undefined && contentCache[activeMaterialId]?.truncated && (
                <div className="rounded-xl bg-[#eef6ff] border border-[#c7def7] px-3 py-2 text-[11.5px] text-[#0c4f94]">
                  文件较长，当前已展示前 10 万字用于精读批注。
                </div>
              )}

              {blocks.map((block, idx) => {
                const isSelected = selectedBlock === idx;
                const linkedCount = board.annotations.filter(
                  (a) => a.sourceKey === sourceKey && a.blockIndex === idx,
                ).length;
                const blockHls = highlightsForBlock(idx);

                return (
                  <div
                    key={idx}
                    onMouseUp={() => handleBlockMouseUp(idx, block.text)}
                    className={`group relative rounded-2xl px-3.5 py-2.5 -mx-3.5 transition-colors ${
                      isSelected
                        ? "bg-[#edf5ff]/85 ring-1 ring-[#1b6fc2]/25"
                        : "hover:bg-[#f4f8fc]/80"
                    }`}
                  >
                    {/* 选中/悬停浮动批注操作条 */}
                    {isSelected && (
                      <div className="mb-2 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onAskMargin({
                              sourceKey,
                              blockIndex: idx,
                              quote: selectedQuote || block.text.slice(0, 140),
                              kind: "question",
                              materialId: block.materialId ?? activeMaterialId,
                            })
                          }
                          className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-2.5 py-1 text-[11.5px] font-medium flex items-center gap-1"
                        >
                          <Sparkles className="w-3 h-3" />
                          问小灵
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onAskMargin({
                              sourceKey,
                              blockIndex: idx,
                              quote: selectedQuote || block.text.slice(0, 140),
                              kind: "quiz",
                              materialId: block.materialId ?? activeMaterialId,
                            })
                          }
                          className="rounded-full bg-[#e3f5ee] hover:bg-[#cdeee0] text-[#056143] px-2.5 py-1 text-[11.5px] font-medium"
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
                                selectedQuote || block.text.slice(0, 32),
                              )
                            }
                            className="rounded-full bg-white hover:bg-[#edf5ff] border border-[#cbd8e3] text-[#0c4f94] px-2.5 py-1 text-[11.5px] font-medium flex items-center gap-1"
                          >
                            <Highlighter className="w-3 h-3" />
                            涂高光
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onPinToCanvas({
                              title:
                                block.kind === "heading"
                                  ? block.text
                                  : `旁注摘录 · ${block.text.slice(0, 14)}`,
                              body: selectedQuote || block.text,
                              code: block.kind === "code" ? block.text : undefined,
                              materialId: block.materialId ?? activeMaterialId,
                            })
                          }
                          className="rounded-full bg-white hover:bg-[#edf5ff] border border-[#cbd8e3] text-[#3a4d60] px-2.5 py-1 text-[11.5px] font-medium flex items-center gap-1"
                        >
                          <Pin className="w-3 h-3" />
                          钉到画布
                        </button>
                      </div>
                    )}

                    {block.kind === "heading" ? (
                      <h2
                        className={`font-semibold tracking-tight text-[#0b1d2d] select-text ${
                          block.level === 1 ? "text-[22px]" : "text-[17px]"
                        }`}
                      >
                        {block.text}
                      </h2>
                    ) : block.kind === "code" ? (
                      <pre className="rounded-2xl bg-[#182838] text-[#e9f2fa] px-4 py-3.5 text-[12.5px] leading-relaxed font-mono overflow-x-auto select-text">
                        <code>{block.text}</code>
                      </pre>
                    ) : (
                      <p className="text-[14.5px] leading-[1.9] text-[#223446] select-text break-words">
                        {renderInlineFormatted(block.text, blockHls)}
                      </p>
                    )}

                    {linkedCount > 0 && (
                      <span className="absolute top-2.5 right-3 px-2 py-0.5 rounded-full bg-[#d9ebff] text-[#0c4f94] text-[10.5px] font-medium">
                        {linkedCount} 条批注
                      </span>
                    )}
                  </div>
                );
              })}

              {activeHighlights.length > 0 && (
                <div className="pt-4 mt-4 border-t border-[#e1ebf4] flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#607387] mr-1">已涂高光：</span>
                  {activeHighlights.map((hl) => (
                    <button
                      key={hl.id}
                      type="button"
                      onClick={() => onRemoveHighlight(hl.id)}
                      title="点击取消该高光"
                      className="px-2 py-0.5 rounded-full bg-[#e3f0ff] hover:bg-[#ffe3de] text-[#0c4f94] hover:text-[#a33d2e] text-[11px] transition-colors truncate max-w-[180px]"
                    >
                      {hl.text} ×
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 右栏：页边批注区 */}
        <aside className="space-y-3.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[13px] font-semibold text-[#223446]">
              页边批注 ({annotations.length})
            </span>
            {board.annotations.length > annotations.length || showAllSources ? (
              <button
                type="button"
                onClick={() => setShowAllSources((v) => !v)}
                className="text-[11.5px] text-[#1b6fc2] hover:underline"
              >
                {showAllSources ? "只看当前页" : "显示全部"}
              </button>
            ) : (
              <span className="text-[11.5px] text-[#607387]">点选左侧段落即可生成</span>
            )}
          </div>

          {annotations.length === 0 ? (
            <div className="glass-card rounded-2xl p-6 text-center space-y-2 border border-dashed border-[#aac2da]">
              <Sparkles className="w-5 h-5 text-[#1b6fc2]/70 mx-auto" />
              <p className="text-[13px] font-medium text-[#2c3f52]">
                页边还空着
              </p>
              <p className="text-[12px] text-[#5c7185] leading-relaxed">
                在左页点一下任意段落（或划选一句话），点「问小灵」或「出道题」，批注就会长在这里。
              </p>
            </div>
          ) : (
            annotations.map((ann) => {
              const toolsOpen = Boolean(expandedTools[ann.id]);
              return (
                <div
                  key={ann.id}
                  onClick={() => {
                    if (ann.sourceKey === sourceKey) setSelectedBlock(ann.blockIndex);
                  }}
                  className="glass-card rounded-2xl p-4 space-y-2.5 transition-shadow hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                          ann.kind === "quiz"
                            ? "bg-[#d8f7ea] text-[#056143]"
                            : "bg-[#d9ebff] text-[#0c4f94]"
                        }`}
                      >
                        {ann.streaming
                          ? "小灵思考中…"
                          : ann.kind === "quiz"
                            ? "随堂小测"
                            : "页边讲解"}
                      </span>
                      <span className="text-[11px] text-[#6b7e91]">{ann.createdAt}</span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteAnnotation(ann.id);
                      }}
                      className="p-1 rounded-full hover:bg-[#ffe3de] text-[#8a9aab] hover:text-[#b54c3b]"
                      title="删除批注"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {ann.quote && (
                    <div className="text-[11.5px] text-[#4b5d70] border-l-2 border-[#1b6fc2]/45 pl-2.5 py-0.5 line-clamp-2 bg-[#f3f8fc]/70 rounded-r-lg">
                      “{ann.quote}”
                    </div>
                  )}

                  <div className="text-[13.5px] font-semibold text-[#0b1d2d]">{ann.title}</div>
                  <p className="text-[13px] leading-relaxed text-[#2c3f52] whitespace-pre-wrap break-words select-text">
                    {ann.body || (ann.streaming ? "正在翻阅上下文并整理批注…" : "")}
                    {ann.streaming && (
                      <span className="inline-block w-1.5 h-3.5 ml-0.5 bg-[#1b6fc2]/70 align-middle animate-pulse" />
                    )}
                  </p>

                  {/* 折叠工具回执 */}
                  {ann.tools && ann.tools.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedTools((prev) => ({ ...prev, [ann.id]: !prev[ann.id] }));
                        }}
                        className="w-full flex items-center justify-between gap-2 rounded-full bg-[#e3f5ee]/85 hover:bg-[#d5f0e5] px-2.5 py-1 text-[11px] text-[#0c694d]"
                      >
                        <span className="truncate">
                          已参考 {ann.tools.length} 个线索 ·{" "}
                          {humanizeToolName(ann.tools[ann.tools.length - 1].tool_name)}
                        </span>
                        {toolsOpen ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>
                      {toolsOpen && (
                        <div className="mt-1.5 space-y-1 rounded-xl bg-white/75 border border-[#cbd8e3]/70 p-2 text-[11px]">
                          {ann.tools.map((t) => (
                            <div key={t.tool_call_id} className="text-[#4a5c6e] break-all">
                              <span className="font-mono text-[#1b6fc2]">{t.tool_name}</span>
                              {t.content && <span className="ml-1.5">{t.content.slice(0, 120)}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 继续交卷 / 追问 */}
                  {!ann.streaming && (
                    <div className="flex items-center gap-1.5 rounded-full bg-white/90 border border-[#c7d6e4] pl-3 pr-1 py-1 focus-within:ring-2 focus-within:ring-[#1b6fc2]/30">
                      <input
                        value={replyDrafts[ann.id] ?? ""}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [ann.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleSubmitReply(ann);
                          }
                        }}
                        placeholder="写下你的理解，交卷追问…"
                        className="flex-1 min-w-0 bg-transparent border-none text-[12px] focus:outline-none select-text"
                      />
                      <button
                        type="button"
                        onClick={() => handleSubmitReply(ann)}
                        disabled={!(replyDrafts[ann.id] ?? "").trim()}
                        className="w-6 h-6 rounded-full bg-[#1b6fc2] disabled:bg-[#b5c9de] text-white flex items-center justify-center shrink-0"
                        title="发送"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex justify-end pt-0.5">
                    {ann.pinnedNodeId ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#056143]">
                        <Check className="w-3 h-3" />
                        已钉回画布
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPinToCanvas({
                            title: ann.title,
                            body: ann.body,
                            annotationId: ann.id,
                            materialId: activeMaterialId,
                          });
                        }}
                        disabled={ann.streaming || !ann.body}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#edf5ff] hover:bg-[#1b6fc2] text-[#1b6fc2] hover:text-white disabled:opacity-50 text-[11px] font-medium transition-colors"
                      >
                        <Pin className="w-3 h-3" />
                        钉回画布
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </aside>
      </div>
    </div>
  );
}
