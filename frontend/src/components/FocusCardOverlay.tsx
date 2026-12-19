import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Sparkles,
  X,
} from "lucide-react";
import { humanizeToolName } from "../lib/api";
import { renderInlineMarkdown } from "../lib/text";
import type { CanvasBoard, CanvasNode, NodeStatus, ToolTraceItem } from "../types/canvas";

export interface FocusFeedback {
  body: string;
  streaming: boolean;
  tools: ToolTraceItem[];
  promptLabel: string;
}

interface FocusCardOverlayProps {
  board: CanvasBoard;
  focusedNodeId: string | null;
  feedbackMap: Record<string, FocusFeedback>;
  onClose: () => void;
  onSelectNodeId: (nodeId: string) => void;
  onSetNodeStatus: (nodeId: string, status: NodeStatus) => void;
  onRequestCardCoach: (node: CanvasNode, mode: "simplify" | "check", answerText?: string) => void;
}

const STATUS_META: Record<NodeStatus, { label: string; className: string }> = {
  mastered: { label: "已掌握", className: "bg-[#c7f5df] text-[#056143]" },
  active: { label: "学习中", className: "bg-[#d9ebff] text-[#0c4f94]" },
  draft: { label: "待探索", className: "bg-[#edf2f7] text-[#4b5c6e]" },
};

const NEXT_STATUS: Record<NodeStatus, NodeStatus> = {
  draft: "active",
  active: "mastered",
  mastered: "draft",
};

export function FocusCardOverlay({
  board,
  focusedNodeId,
  feedbackMap,
  onClose,
  onSelectNodeId,
  onSetNodeStatus,
  onRequestCardCoach,
}: FocusCardOverlayProps) {
  const [onlyPending, setOnlyPending] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [answerText, setAnswerText] = useState("");

  const allCards = useMemo(
    () => board.nodes.filter((n) => !n.archived && n.kind !== "tutor"),
    [board.nodes],
  );
  const masteredCount = useMemo(
    () => allCards.filter((n) => n.status === "mastered").length,
    [allCards],
  );
  const deck = useMemo(
    () => (onlyPending ? allCards.filter((n) => n.status !== "mastered") : allCards),
    [allCards, onlyPending],
  );

  const activeIndex = useMemo(() => {
    if (!focusedNodeId) return 0;
    const found = deck.findIndex((c) => c.id === focusedNodeId);
    return found >= 0 ? found : 0;
  }, [deck, focusedNodeId]);

  const currentCard = deck[activeIndex];
  const prevCard = activeIndex > 0 ? deck[activeIndex - 1] : undefined;
  const nextCard = activeIndex < deck.length - 1 ? deck[activeIndex + 1] : undefined;

  useEffect(() => {
    setHintOpen(false);
    setToolsExpanded(false);
    setAnswerText("");
  }, [currentCard?.id]);

  useEffect(() => {
    if (!focusedNodeId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusedNodeId, onClose]);

  const connectedHints = useMemo(() => {
    if (!currentCard) return [];
    const linked = new Set<string>();
    for (const edge of board.edges) {
      if (edge.from === currentCard.id) linked.add(edge.to);
      if (edge.to === currentCard.id) linked.add(edge.from);
    }
    return board.nodes.filter((n) => linked.has(n.id) && !n.archived);
  }, [board.edges, board.nodes, currentCard]);

  if (!focusedNodeId || !currentCard) return null;

  const feedback = feedbackMap[currentCard.id];
  const statusMeta = STATUS_META[currentCard.status];
  const allDone = onlyPending && deck.length === 0;

  const handleMasterAndNext = () => {
    onSetNodeStatus(currentCard.id, "mastered");
    if (nextCard) {
      onSelectNodeId(nextCard.id);
    } else {
      onClose();
    }
  };

  const handleSubmitCheck = () => {
    const trimmed = answerText.trim();
    if (!trimmed || feedback?.streaming) return;
    onRequestCardCoach(currentCard, "check", trimmed);
    setAnswerText("");
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-40 bg-[#dde9f6]/55 backdrop-blur-md flex flex-col items-center justify-center px-4 py-10 gap-5 overflow-y-auto"
    >
      {/* 顶部进度条与关闭 */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-pill rounded-full px-4 py-1.5 flex items-center gap-3"
      >
        <div className="flex items-center gap-1.5">
          {deck.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectNodeId(c.id)}
              title={c.title}
              className={`h-2 rounded-full transition-all ${
                idx === activeIndex
                  ? "w-5 bg-[#1b6fc2]"
                  : c.status === "mastered"
                    ? "w-2 bg-[#26c48c]"
                    : "w-2 bg-[#c7d6e4] hover:bg-[#9bb6cf]"
              }`}
            />
          ))}
        </div>
        <span className="text-[12px] font-medium text-[#2c3f52]">
          {String(activeIndex + 1).padStart(2, "0")} / {String(deck.length).padStart(2, "0")}
        </span>
        <span className="text-[11.5px] text-[#056143]">
          已掌握 {masteredCount}/{allCards.length}
        </span>
        <button
          type="button"
          onClick={() => setOnlyPending((v) => !v)}
          className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
            onlyPending ? "bg-[#1b6fc2] text-white" : "bg-[#edf4fb] text-[#4b5d70]"
          }`}
        >
          {onlyPending ? "未掌握" : "全部"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-full hover:bg-[#dce9f6] text-[#4b5c6e]"
          title="回到画布 (Esc)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 居中单卡舞台 */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[940px] flex items-center justify-center gap-4"
      >
        <button
          type="button"
          onClick={() => onRequestCardCoach(currentCard, "simplify")}
          disabled={feedback?.streaming}
          className="hidden md:flex glass-pill hover:bg-white rounded-full px-4 py-2 text-[12.5px] font-medium text-[#2c3f52] hover:text-[#1b6fc2] items-center gap-1.5 shrink-0 transition-all active:scale-95 disabled:opacity-60 z-20"
        >
          <ArrowLeft className="w-4 h-4" />
          再讲浅一点
        </button>

        <div className="relative w-full max-w-[600px]">
          {prevCard && (
            <button
              type="button"
              onClick={() => onSelectNodeId(prevCard.id)}
              title={`上一张：${prevCard.title}`}
              className="hidden sm:block absolute inset-y-6 -left-9 w-20 glass-card rounded-3xl -rotate-6 opacity-60 hover:opacity-85 transition-opacity z-0 cursor-pointer"
            />
          )}
          {nextCard && (
            <button
              type="button"
              onClick={() => onSelectNodeId(nextCard.id)}
              title={`下一张：${nextCard.title}`}
              className="hidden sm:block absolute inset-y-6 -right-9 w-20 glass-card rounded-3xl rotate-6 opacity-60 hover:opacity-85 transition-opacity z-0 cursor-pointer"
            />
          )}

          <div className="relative z-10 glass-card-hero rounded-3xl p-6 md:p-8 space-y-5">
            {allDone ? (
              <div className="py-6 text-center space-y-3">
                <Check className="w-10 h-10 text-[#056143] mx-auto" />
                <h2 className="text-[20px] font-semibold">这一组卡片全部掌握啦</h2>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full bg-[#1b6fc2] text-white px-5 py-1.5 text-[13px] font-medium"
                >
                  返回画布
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onSetNodeStatus(currentCard.id, NEXT_STATUS[currentCard.status])
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-medium ${statusMeta.className}`}
                    >
                      {currentCard.status === "mastered" && <Check className="w-3 h-3" />}
                      {statusMeta.label}
                    </button>
                    {currentCard.tag && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#edf4fb] text-[#415161] text-[11.5px]">
                        {currentCard.tag}
                      </span>
                    )}
                  </div>
                  <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#2976c7] to-[#45dfa4] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-white" />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h2 className="text-[22px] font-semibold tracking-tight text-[#0b1d2d] leading-snug">
                    {currentCard.title}
                  </h2>
                  <p className="text-[14.5px] leading-relaxed text-[#2f4254] whitespace-pre-wrap break-words select-text">
                    {renderInlineMarkdown(currentCard.body, [], currentCard.id)}
                  </p>
                </div>

                {currentCard.code && (
                  <pre className="rounded-2xl bg-[#182838] text-[#e9f2fa] px-4 py-3.5 text-[12.5px] leading-relaxed font-mono overflow-x-auto select-text">
                    <code>{currentCard.code}</code>
                  </pre>
                )}

                <div className="rounded-2xl bg-[#f3f8fc] border border-[#dce7f1]">
                  <button
                    type="button"
                    onClick={() => setHintOpen((v) => !v)}
                    className="w-full px-4 py-2.5 flex items-center justify-between text-[12.5px] font-medium text-[#1b6fc2]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Lightbulb className="w-4 h-4" />
                      悄悄看个提示（关联 {connectedHints.length} 张画布卡）
                    </span>
                    {hintOpen ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                  {hintOpen && (
                    <div className="px-4 pb-3.5 space-y-2 text-[12.5px] text-[#3a4d60]">
                      {connectedHints.length === 0 ? (
                        <p className="text-[#607387]">
                          这张卡暂时还没连线其他卡片，点左侧「再讲浅一点」让小灵补充类比吧。
                        </p>
                      ) : (
                        connectedHints.map((h) => (
                          <div key={h.id} className="rounded-xl bg-white px-3 py-2 border border-[#e3edf6]">
                            <div className="font-semibold text-[#0b1d2d] text-[12px] mb-0.5">
                              {h.title}
                            </div>
                            <p className="text-[12px] leading-relaxed">
                              {renderInlineMarkdown(h.body, [], `hint_${h.id}`)}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {feedback && (
                  <div className="rounded-2xl bg-[#eef6ff] border border-[#c7def7] p-4 space-y-2">
                    <div className="text-[11.5px] font-medium text-[#0c4f94]">
                      {feedback.streaming ? "小灵思考中…" : feedback.promptLabel}
                    </div>
                    <p className="text-[13.5px] leading-relaxed text-[#223446] whitespace-pre-wrap break-words select-text">
                      {feedback.body
                        ? renderInlineMarkdown(feedback.body, [], `fb_${currentCard.id}`)
                        : feedback.streaming
                          ? "正在组织更通俗的类比…"
                          : ""}
                      {feedback.streaming && (
                        <span className="inline-block w-1.5 h-3.5 ml-0.5 bg-[#1b6fc2]/70 align-middle animate-pulse" />
                      )}
                    </p>
                    {feedback.tools.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setToolsExpanded((v) => !v)}
                          className="w-full flex items-center justify-between rounded-full bg-[#e3f5ee] px-3 py-1 text-[11px] text-[#0c694d]"
                        >
                          <span className="truncate">
                            已参考 {feedback.tools.length} 个线索 ·{" "}
                            {humanizeToolName(feedback.tools[feedback.tools.length - 1].tool_name)}
                          </span>
                          {toolsExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                          )}
                        </button>
                        {toolsExpanded && (
                          <div className="mt-1.5 space-y-1 rounded-xl bg-white p-2 text-[11px] text-[#4a5c6e]">
                            {feedback.tools.map((t) => (
                              <div key={t.tool_call_id} className="break-all">
                                <span className="font-mono text-[#1b6fc2]">{t.tool_name}</span>
                                {t.content && <span className="ml-1.5">{t.content.slice(0, 120)}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmitCheck();
                  }}
                  className="flex items-center gap-2 rounded-full bg-white border border-[#c7d6e4] pl-4 pr-1.5 py-1.5 focus-within:ring-2 focus-within:ring-[#1b6fc2]/35"
                >
                  <input
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    placeholder="用自己的话讲一遍，让小灵验收…"
                    className="flex-1 min-w-0 bg-transparent border-none text-[13px] focus:outline-none select-text"
                  />
                  <button
                    type="submit"
                    disabled={!answerText.trim() || feedback?.streaming}
                    className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#b5c9de] text-white px-3.5 py-1.5 text-[12px] font-medium flex items-center gap-1 shrink-0"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                    交卷
                  </button>
                </form>

                <div className="flex md:hidden items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onRequestCardCoach(currentCard, "simplify")}
                    disabled={feedback?.streaming}
                    className="flex-1 rounded-full bg-white border border-[#cbd8e3] py-2 text-[12.5px] font-medium text-[#2c3f52]"
                  >
                    ← 再讲浅一点
                  </button>
                  <button
                    type="button"
                    onClick={handleMasterAndNext}
                    className="flex-1 rounded-full bg-[#26c48c] text-white py-2 text-[12.5px] font-medium"
                  >
                    {nextCard ? "我懂啦 →" : "我懂啦 · 回画布"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleMasterAndNext}
          className="hidden md:flex rounded-full bg-[#26c48c] hover:bg-[#1dae7a] text-white shadow-[0_10px_24px_-8px_rgba(38,196,140,0.5)] px-5 py-2 text-[12.5px] font-semibold items-center gap-1.5 shrink-0 transition-all active:scale-95 z-20"
        >
          {nextCard ? "我懂啦" : "完成回画布"}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
