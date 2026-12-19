import { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  GripVertical,
  Link2,
  Maximize2,
  Pencil,
  Sparkles,
  Trash2,
} from "lucide-react";
import { humanizeToolName } from "../lib/api";
import { renderInlineMarkdown } from "../lib/text";
import type { CanvasNode, NodeStatus } from "../types/canvas";

interface NodeCardProps {
  node: CanvasNode;
  zoom: number;
  isMagnetTarget: boolean;
  isLinkMode: boolean;
  isLinkSelected: boolean;
  isHero: boolean;
  isOutlining?: boolean;
  onMove: (id: string, x: number, y: number) => void;
  onDragEnd: (id: string) => void;
  onMeasure: (id: string, height: number) => void;
  onCycleStatus: (id: string) => void;
  onUpdate: (id: string, patch: Partial<CanvasNode>) => void;
  onArchive: (id: string) => void;
  onDelete: (id: string) => void;
  onAskFromNode: (node: CanvasNode, prompt: string) => void;
  onLinkClick: (id: string) => void;
  onFocusCard: (node: CanvasNode) => void;
  onOpenMaterial?: (materialId: number) => void;
  onOutlineMaterial?: (materialId: number, anchorNode: CanvasNode) => void;
}

const STATUS_META: Record<NodeStatus, { label: string; className: string }> = {
  mastered: {
    label: "已掌握",
    className: "bg-[#c7f5df] text-[#056143]",
  },
  active: {
    label: "学习中",
    className: "bg-[#d9ebff] text-[#0c4f94]",
  },
  draft: {
    label: "待探索",
    className: "bg-[#edf2f7] text-[#4b5c6e]",
  },
};

export function NodeCard({
  node,
  zoom,
  isMagnetTarget,
  isLinkMode,
  isLinkSelected,
  isHero,
  isOutlining,
  onMove,
  onDragEnd,
  onMeasure,
  onCycleStatus,
  onUpdate,
  onArchive,
  onDelete,
  onAskFromNode,
  onLinkClick,
  onFocusCard,
  onOpenMaterial,
  onOutlineMaterial,
}: NodeCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const [replyText, setReplyText] = useState("");
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(node.title);
  const [draftBody, setDraftBody] = useState(node.body);

  useEffect(() => {
    setDraftTitle(node.title);
    setDraftBody(node.body);
  }, [node.title, node.body]);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const report = () => onMeasure(node.id, el.offsetHeight);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [node.id, onMeasure, node.body, node.streaming, toolsExpanded, editing]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, input, textarea, [data-no-drag]")) {
      e.stopPropagation();
      return;
    }

    if (isLinkMode) {
      e.stopPropagation();
      onLinkClick(node.id);
      return;
    }

    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: node.x,
      originY: node.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current;
    if (!st) return;
    const dx = (e.clientX - st.startX) / zoom;
    const dy = (e.clientY - st.startY) / zoom;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) st.moved = true;
    onMove(node.id, Math.round(st.originX + dx), Math.round(st.originY + dy));
  };

  const handlePointerUp = () => {
    if (!dragState.current) return;
    const didMove = dragState.current.moved;
    dragState.current = null;
    if (didMove) {
      onDragEnd(node.id);
      return;
    }
    // 轻点知识卡（非拖动、非编辑）直接弹出详细内容与自动检验问题
    if (!editing && !isLinkMode && node.kind !== "tutor" && node.kind !== "material") {
      onFocusCard(node);
    }
  };

  const submitReply = () => {
    const trimmed = replyText.trim();
    if (!trimmed || node.streaming) return;
    onAskFromNode(node, trimmed);
    setReplyText("");
  };

  const saveEdit = () => {
    onUpdate(node.id, {
      title: draftTitle.trim() || node.title,
      body: draftBody,
    });
    setEditing(false);
  };

  const statusMeta = STATUS_META[node.status];
  const baseGlass = isHero ? "glass-card-hero" : "glass-card";
  const tilt = node.tilt ?? 0;

  return (
    <div
      ref={cardRef}
      style={{
        transform: `translate(${node.x}px, ${node.y}px) rotate(${tilt}deg)`,
        width: node.width,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={[
        "group absolute top-0 left-0 rounded-2xl transition-shadow duration-200",
        baseGlass,
        isHero ? "p-6" : "p-4",
        isLinkMode ? "cursor-pointer" : "cursor-grab active:cursor-grabbing",
        isLinkMode && !isLinkSelected ? "hover:ring-2 hover:ring-[#1b6fc2]/40" : "",
        isLinkSelected ? "ring-2 ring-[#1b6fc2] shadow-[0_14px_34px_-10px_rgba(27,111,194,0.3)]" : "",
        isMagnetTarget ? "glass-card-magnet z-30" : toolsExpanded ? "z-30" : "z-10 hover:z-20",
      ].join(" ")}
    >
      {/* 便签胶带装饰 */}
      {node.kind === "note" && (
        <div className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-14 h-4 rounded-sm bg-[#cfe3ff]/75 backdrop-blur-sm border border-white/85 rotate-1" />
      )}

      {/* 小灵悬浮光球 */}
      {node.kind === "tutor" && (
        <div
          className={[
            "pointer-events-none absolute -top-5 -right-4 w-11 h-11 rounded-full glass-card-hero flex items-center justify-center",
            node.streaming ? "animate-pulse-soft" : "animate-float-slow",
          ].join(" ")}
        >
          <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#2976c7] to-[#45dfa4] flex items-center justify-center shadow-sm">
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </div>
        </div>
      )}

      {/* 顶栏徽章与悬停操作 */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          {node.order !== undefined && node.kind !== "tutor" && node.kind !== "material" && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-semibold font-mono ${
                node.status === "mastered"
                  ? "bg-[#26c48c] text-white"
                  : "bg-[#0b1d2d] text-white"
              }`}
            >
              {String(node.order).padStart(2, "0")}
            </span>
          )}
          {node.kind === "tutor" ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#d9ebff]/80 text-[#1b6fc2] text-[11px] font-medium">
              {node.streaming ? "小灵思考中…" : "小灵回应"}
            </span>
          ) : node.kind === "material" ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#d9ebff]/80 text-[#0c4f94] text-[11px] font-medium">
              <FileText className="w-3 h-3" />
              资料 #{node.materialId}
            </span>
          ) : node.kind === "note" ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#b54c3b]">
              <span className="w-2 h-2 rounded-full bg-[#c45443]" />
              我的笔记
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onCycleStatus(node.id)}
              title="点击切换掌握状态"
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-opacity hover:opacity-85 ${statusMeta.className}`}
            >
              {node.status === "mastered" && <Check className="w-3 h-3" />}
              {statusMeta.label}
            </button>
          )}

          {node.tag && (
            <span className="px-2 py-0.5 rounded-full bg-white/70 border border-[#cbd8e3]/70 text-[#415161] text-[11px]">
              {node.tag}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          {!editing && node.kind !== "tutor" && (
            <button
              type="button"
              onClick={() => onFocusCard(node)}
              title="专注学这张卡"
              className="p-1 rounded-full hover:bg-[#d9ebff] text-[#1b6fc2]"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          {!editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              title="编辑卡片"
              className="p-1 rounded-full hover:bg-[#dce9f6]/70 text-[#4b5c6e]"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onArchive(node.id)}
            title="收入收集盒"
            className="p-1 rounded-full hover:bg-[#dce9f6]/70 text-[#4b5c6e]"
          >
            <Archive className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(node.id)}
            title="删除卡片"
            className="p-1 rounded-full hover:bg-[#ffe3de] text-[#b54c3b]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <span className="p-0.5 text-[#7a8b9c]">
            <GripVertical className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>

      {/* 主体或内联编辑 */}
      {editing ? (
        <div className="space-y-2" data-no-drag>
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            className="w-full rounded-xl bg-white/90 border border-[#cbd8e3] px-2.5 py-1.5 text-[14px] font-semibold text-[#0b1d2d] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/40 select-text"
          />
          <textarea
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            rows={4}
            className="w-full rounded-xl bg-white/90 border border-[#cbd8e3] px-2.5 py-1.5 text-[13px] leading-relaxed text-[#253647] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/40 resize-none select-text"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDraftTitle(node.title);
                setDraftBody(node.body);
                setEditing(false);
              }}
              className="px-2.5 py-1 rounded-full text-[12px] text-[#4b5c6e] hover:bg-white/80"
            >
              取消
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="px-3 py-1 rounded-full bg-[#1b6fc2] text-white text-[12px] font-medium hover:bg-[#145ca3]"
            >
              保存
            </button>
          </div>
        </div>
      ) : (
        <>
          <h3
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditing(true);
            }}
            className={`font-semibold text-[#0b1d2d] tracking-tight mb-1.5 ${
              isHero ? "text-[20px] leading-snug" : "text-[16px] leading-snug"
            }`}
          >
            {node.title}
          </h3>
          <p
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditing(true);
            }}
            className={`text-[#334659] whitespace-pre-wrap break-words select-text ${
              isHero ? "text-[14px] leading-relaxed" : "text-[13px] leading-relaxed"
            } ${node.kind !== "tutor" && node.kind !== "material" ? "line-clamp-3" : ""}`}
          >
            {node.body
              ? renderInlineMarkdown(node.body, [], node.id)
              : node.streaming
                ? "正在酝酿灵感…"
                : ""}
            {node.streaming && (
              <span className="inline-block w-1.5 h-3.5 ml-0.5 bg-[#1b6fc2]/70 rounded-xs align-middle animate-pulse" />
            )}
          </p>
        </>
      )}

      {/* 代码块 */}
      {node.code && !editing && (
        <pre className="mt-3 rounded-xl bg-[#182838] text-[#e9f2fa] px-3.5 py-3 text-[12px] leading-relaxed font-mono overflow-x-auto select-text">
          <code>{node.code}</code>
        </pre>
      )}

      {/* 人性化折叠工具回执 */}
      {node.tools && node.tools.length > 0 && (
        <div className="mt-3" data-no-drag>
          <button
            type="button"
            onClick={() => setToolsExpanded((v) => !v)}
            className="w-full flex items-center justify-between gap-2 rounded-full bg-[#e3f5ee]/85 hover:bg-[#d5f0e5] px-3 py-1.5 text-[11.5px] text-[#0c694d] transition-colors"
          >
            <span className="truncate">
              {node.tools.some((t) => t.status === "running")
                ? `正在${humanizeToolName(node.tools[node.tools.length - 1].tool_name)}…`
                : `已参考 ${node.tools.length} 个线索 · ${humanizeToolName(node.tools[node.tools.length - 1].tool_name)}`}
            </span>
            {toolsExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
          </button>

          {toolsExpanded && (
            <div className="mt-2 space-y-1.5 rounded-xl bg-white/75 border border-[#cbd8e3]/70 p-2.5 text-[11.5px]">
              {node.tools.map((t) => (
                <div
                  key={t.tool_call_id}
                  className="rounded-lg bg-[#f3f8fc] px-2.5 py-1.5 border border-[#dce7f1]"
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="font-mono text-[#1b6fc2] truncate">{t.tool_name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
                        t.status === "running"
                          ? "bg-[#d9ebff] text-[#0c4f94]"
                          : t.status === "retried"
                            ? "bg-[#ffe3de] text-[#a33d2e]"
                            : "bg-[#c7f5df] text-[#056143]"
                      }`}
                    >
                      {t.status === "running" ? "执行中" : t.status === "retried" ? "重试中" : "已完成"}
                    </span>
                  </div>
                  {t.content && (
                    <p className="text-[#4a5c6e] line-clamp-3 break-all select-text">{t.content}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 资料节点快捷操作：打开旁注书精读 + AI 拆解成知识骨架 */}
      {node.kind === "material" && node.materialId !== undefined && !editing && (
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenMaterial?.(node.materialId!)}
            className="flex-1 rounded-full bg-white hover:bg-[#edf5ff] border border-[#cbd8e3] text-[#1b6fc2] py-1.5 px-2.5 text-[12px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            打开原文
          </button>
          <button
            type="button"
            disabled={isOutlining}
            onClick={() => onOutlineMaterial?.(node.materialId!, node)}
            className="flex-1 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#8db8e2] text-white py-1.5 px-2.5 text-[12px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isOutlining ? "拆解中…" : "AI 拆骨架"}
          </button>
        </div>
      )}

      {/* AI 追问卡片内联回复框 */}
      {node.kind === "tutor" && !node.streaming && !editing && (
        <div
          data-no-drag
          className="mt-3.5 flex items-center gap-1.5 rounded-full bg-white/85 border border-[#c7d6e4] pl-3.5 pr-1.5 py-1 focus-within:ring-2 focus-within:ring-[#1b6fc2]/35 transition-shadow"
        >
          <input
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submitReply();
              }
            }}
            placeholder="写想法，或把两张卡拖近对比…"
            className="w-full bg-transparent border-none p-0 text-[12.5px] text-[#0b1d2d] placeholder:text-[#6f8295] focus:outline-none select-text"
          />
          <button
            type="button"
            onClick={submitReply}
            disabled={!replyText.trim()}
            className="w-7 h-7 rounded-full bg-[#1b6fc2] disabled:bg-[#b5c9de] text-white flex items-center justify-center shrink-0 hover:bg-[#145ca3] transition-colors"
            title="发送给小灵"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 知识卡底部轻量引导：提示点击弹出详解与问题 */}
      {node.kind !== "tutor" && node.kind !== "material" && !editing && !isLinkMode && (
        <div className="mt-3 pt-2 border-t border-[#e8eff6] flex items-center justify-between text-[11px] text-[#6b7e91] group-hover:text-[#1b6fc2] transition-colors">
          <span>
            {node.questions && node.questions.length > 0
              ? `已生成 ${node.questions.length} 道检验题`
              : "点击查看详解与出题"}
          </span>
          <span className="font-medium">精学 →</span>
        </div>
      )}

      {/* 连线模式角标 */}
      {isLinkMode && (
        <div className="pointer-events-none absolute -bottom-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#1b6fc2] text-white text-[10px] font-medium flex items-center gap-1 shadow-sm">
          <Link2 className="w-2.5 h-2.5" />
          {isLinkSelected ? "已选起点" : "点选连接"}
        </div>
      )}
    </div>
  );
}
