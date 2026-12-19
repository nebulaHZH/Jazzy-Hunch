import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  Plus,
  Sparkles,
} from "lucide-react";
import { humanizeToolName } from "../lib/api";
import type { CanvasBoard, CanvasNode, NodeStatus, ToolTraceItem } from "../types/canvas";

export interface DeckFeedback {
  body: string;
  streaming: boolean;
  tools: ToolTraceItem[];
  promptLabel: string;
}

interface CardDeckViewProps {
  board: CanvasBoard;
  feedbackMap: Record<string, DeckFeedback>;
  onChangeDeckIndex: (index: number) => void;
  onSetNodeStatus: (nodeId: string, status: NodeStatus) => void;
  onRequestCardCoach: (node: CanvasNode, mode: "simplify" | "check", answerText?: string) => void;
  onCreateCard: () => void;
  onGoToBook: () => void;
  onOpenDemoBoard: () => void;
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

export function CardDeckView({
  board,
  feedbackMap,
  onChangeDeckIndex,
  onSetNodeStatus,
  onRequestCardCoach,
  onCreateCard,
  onGoToBook,
  onOpenDemoBoard,
}: CardDeckViewProps) {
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

  const safeIndex = deck.length > 0 ? Math.min(board.deckIndex, deck.length - 1) : 0;
  const currentCard = deck[safeIndex];
  const prevCard = safeIndex > 0 ? deck[safeIndex - 1] : undefined;
  const nextCard = safeIndex < deck.length - 1 ? deck[safeIndex + 1] : undefined;

  useEffect(() => {
    setHintOpen(false);
    setToolsExpanded(false);
    setAnswerText("");
  }, [currentCard?.id]);

  // 查找画布上与当前卡相连的其它笔记/小灵追问作为“悄悄看个提示”
  const connectedHints = useMemo(() => {
    if (!currentCard) return [];
    const linkedIds = new Set<string>();
    for (const edge of board.edges) {
      if (edge.from === currentCard.id) linkedIds.add(edge.to);
      if (edge.to === currentCard.id) linkedIds.add(edge.from);
    }
    return board.nodes.filter((n) => linkedIds.has(n.id) && !n.archived);
  }, [board.edges, board.nodes, currentCard]);

  if (allCards.length === 0) {
    return (
      <div className="fixed inset-0 flex items-center justify-center px-6 pb-10">
        <div className="glass-card-hero rounded-3xl p-8 max-w-[460px] w-full text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#e7f1fb] flex items-center justify-center mx-auto">
            <Sparkles className="w-6 h-6 text-[#1b6fc2]" />
          </div>
          <h2 className="text-[20px] font-semibold text-[#0b1d2d]">卡牌台还是空的</h2>
          <p className="text-[13.5px] text-[#4b5d70] leading-relaxed">
            当前画布里的每张知识卡都会自动出现在这里，让你一次专注闯关 1 张。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={onCreateCard}
              className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-4 py-1.5 text-[12.5px] font-medium flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              新建卡片
            </button>
            <button
              type="button"
              onClick={onGoToBook}
              className="rounded-full bg-white/85 hover:bg-white border border-[#cbd8e3] text-[#1b6fc2] px-4 py-1.5 text-[12.5px] font-medium flex items-center gap-1"
            >
              <BookOpen className="w-3.5 h-3.5" />
              去旁注书精读
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenDemoBoard}
            className="text-[12px] text-[#5c7185] hover:text-[#1b6fc2]"
          >
            打开「Python 闭包岛」示例卡组 →
          </button>
        </div>
      </div>
    );
  }

  if (onlyPending && deck.length === 0) {
    return (
      <div className="fixed inset-0 flex items-center justify-center px-6 pb-10">
        <div className="glass-card-hero rounded-3xl p-8 max-w-[440px] w-full text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#c7f5df] text-[#056143] flex items-center justify-center mx-auto">
            <Check className="w-6 h-6" />
          </div>
          <h2 className="text-[20px] font-semibold text-[#0b1d2d]">这一组卡片全部掌握啦！</h2>
          <p className="text-[13px] text-[#4b5d70]">
            共 {allCards.length} 张卡片都已标为「已掌握」。你可以回到全部卡片复盘，或者新建下一块画布。
          </p>
          <button
            type="button"
            onClick={() => setOnlyPending(false)}
            className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-5 py-1.5 text-[13px] font-medium"
          >
            查看全部卡片
          </button>
        </div>
      </div>
    );
  }

  const feedback = feedbackMap[currentCard.id];
  const statusMeta = STATUS_META[currentCard.status];

  const handleSubmitCheck = () => {
    const trimmed = answerText.trim();
    if (!trimmed || feedback?.streaming) return;
    onRequestCardCoach(currentCard, "check", trimmed);
    setAnswerText("");
  };

  const handleMasterAndNext = () => {
    onSetNodeStatus(currentCard.id, "mastered");
    if (nextCard) {
      onChangeDeckIndex(safeIndex + 1);
    } else if (deck.length > 1) {
      onChangeDeckIndex(0);
    }
  };

  return (
    <div className="fixed inset-0 pt-[74px] pb-[86px] px-4 md:px-8 overflow-y-auto thin-scroll flex flex-col items-center justify-center gap-5">
      {/* 顶部简洁进度条 */}
      <div className="glass-pill rounded-full px-4 py-1.5 flex flex-wrap items-center justify-center gap-3">
        <div className="flex items-center gap-1.5">
          {deck.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onChangeDeckIndex(idx)}
              title={c.title}
              className={`h-2 rounded-full transition-all ${
                idx === safeIndex
                  ? "w-5 bg-[#1b6fc2]"
                  : c.status === "mastered"
                    ? "w-2 bg-[#26c48c]"
                    : "w-2 bg-[#c7d6e4] hover:bg-[#9bb6cf]"
              }`}
            />
          ))}
        </div>
        <span className="text-[12px] font-medium text-[#2c3f52]">
          {String(safeIndex + 1).padStart(2, "0")} / {String(deck.length).padStart(2, "0")}
        </span>
        <span className="text-[11.5px] text-[#056143]">
          已掌握 {masteredCount}/{allCards.length}
        </span>
        <button
          type="button"
          onClick={() => {
            setOnlyPending((v) => !v);
            onChangeDeckIndex(0);
          }}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
            onlyPending
              ? "bg-[#1b6fc2] text-white"
              : "bg-[#edf4fb] text-[#4b5d70] hover:text-[#1b6fc2]"
          }`}
        >
          {onlyPending ? "仅看未掌握" : "全部卡片"}
        </button>
      </div>

      {/* 居中单卡闯关舞台（左右叠层影子 + 两侧大按钮） */}
      <div className="relative w-full max-w-[960px] flex items-center justify-center gap-4">
        {/* 左侧快捷按钮 */}
        <button
          type="button"
          onClick={() => onRequestCardCoach(currentCard, "simplify")}
          disabled={feedback?.streaming}
          className="hidden md:flex glass-pill hover:bg-white rounded-full px-4 py-2 text-[12.5px] font-medium text-[#2c3f52] hover:text-[#1b6fc2] items-center gap-1.5 shrink-0 transition-all active:scale-95 disabled:opacity-60 z-20"
        >
          <ArrowLeft className="w-4 h-4" />
          再讲浅一点
        </button>

        {/* 主卡片 + 左右露出叠卡影子 */}
        <div className="relative w-full max-w-[600px]">
          {prevCard && (
            <button
              type="button"
              onClick={() => onChangeDeckIndex(safeIndex - 1)}
              title={`上一张：${prevCard.title}`}
              className="hidden sm:block absolute inset-y-6 -left-10 w-24 glass-card rounded-3xl -rotate-6 opacity-55 hover:opacity-80 transition-opacity z-0 cursor-pointer"
            />
          )}
          {nextCard && (
            <button
              type="button"
              onClick={() => onChangeDeckIndex(safeIndex + 1)}
              title={`下一张：${nextCard.title}`}
              className="hidden sm:block absolute inset-y-6 -right-10 w-24 glass-card rounded-3xl rotate-6 opacity-55 hover:opacity-80 transition-opacity z-0 cursor-pointer"
            />
          )}

          <div className="relative z-10 glass-card-hero rounded-3xl p-6 md:p-8 space-y-5">
            {/* 卡头 */}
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

              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#2976c7] to-[#45dfa4] flex items-center justify-center shadow-sm shrink-0">
                <Sparkles className="w-4.5 h-4.5 text-white" />
              </div>
            </div>

            {/* 核心内容 */}
            <div className="space-y-2.5">
              <h2 className="text-[22px] md:text-[24px] font-semibold tracking-tight text-[#0b1d2d] leading-snug">
                {currentCard.title}
              </h2>
              <p className="text-[14.5px] leading-relaxed text-[#2f4254] whitespace-pre-wrap break-words select-text">
                {currentCard.body}
              </p>
            </div>

            {currentCard.code && (
              <pre className="rounded-2xl bg-[#182838] text-[#e9f2fa] px-4 py-3.5 text-[12.5px] leading-relaxed font-mono overflow-x-auto select-text">
                <code>{currentCard.code}</code>
              </pre>
            )}

            {/* 悄悄看个提示（关联画布卡片） */}
            <div className="rounded-2xl bg-[#f3f8fc]/90 border border-[#dce7f1]">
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
                      这张卡暂时还没连线其他卡片。可以先在「画布」把它和相关卡片连起来，或点左侧「再讲浅一点」。
                    </p>
                  ) : (
                    connectedHints.map((h) => (
                      <div key={h.id} className="rounded-xl bg-white/85 px-3 py-2 border border-white">
                        <div className="font-semibold text-[#0b1d2d] text-[12px] mb-0.5">
                          {h.title}
                        </div>
                        <p className="text-[12px] leading-relaxed">{h.body}</p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 小灵实时批改 / 浅讲反馈 */}
            {feedback && (
              <div className="rounded-2xl bg-[#eef6ff]/90 border border-[#c7def7] p-4 space-y-2">
                <div className="flex items-center justify-between text-[11.5px] font-medium text-[#0c4f94]">
                  <span>{feedback.streaming ? "小灵思考中…" : feedback.promptLabel}</span>
                </div>
                <p className="text-[13.5px] leading-relaxed text-[#223446] whitespace-pre-wrap break-words select-text">
                  {feedback.body || (feedback.streaming ? "正在组织更通俗的类比…" : "")}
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
                      <div className="mt-1.5 space-y-1 rounded-xl bg-white/80 p-2 text-[11px] text-[#4a5c6e]">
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

            {/* 费曼讲一遍交卷框 */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitCheck();
              }}
              className="flex items-center gap-2 rounded-full bg-white/90 border border-[#c7d6e4] pl-4 pr-1.5 py-1.5 focus-within:ring-2 focus-within:ring-[#1b6fc2]/35"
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

            {/* 移动端操作行 */}
            <div className="flex md:hidden items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onRequestCardCoach(currentCard, "simplify")}
                disabled={feedback?.streaming}
                className="flex-1 rounded-full bg-white/85 border border-[#cbd8e3] py-2 text-[12.5px] font-medium text-[#2c3f52]"
              >
                ← 再讲浅一点
              </button>
              <button
                type="button"
                onClick={handleMasterAndNext}
                className="flex-1 rounded-full bg-[#26c48c] text-white py-2 text-[12.5px] font-medium"
              >
                我懂啦 →
              </button>
            </div>
          </div>
        </div>

        {/* 右侧快捷按钮 */}
        <button
          type="button"
          onClick={handleMasterAndNext}
          className="hidden md:flex rounded-full bg-[#26c48c] hover:bg-[#1dae7a] text-white shadow-[0_10px_24px_-8px_rgba(38,196,140,0.5)] px-5 py-2 text-[12.5px] font-semibold items-center gap-1.5 shrink-0 transition-all active:scale-95 z-20"
        >
          我懂啦
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
