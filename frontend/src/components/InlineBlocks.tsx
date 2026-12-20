import { useEffect, useId, useRef, useState } from "react";
import mermaid from "mermaid";
import {
  BookOpen,
  Eraser,
  Send,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { getMaterialContent } from "../lib/api";
import { CodeEditorBlock as InlineCodeBlock } from "./CodeEditorBlock";

export { InlineCodeBlock };

mermaid.initialize({
  startOnLoad: false,
  theme: "base",
  themeVariables: {
    primaryColor: "#eaf4ff",
    primaryBorderColor: "#1b6fc2",
    primaryTextColor: "#142334",
    lineColor: "#5078a3",
    secondaryColor: "#eaf9f2",
    tertiaryColor: "#faf9f6",
    fontFamily: "Noto Sans SC, sans-serif",
  },
  securityLevel: "strict",
});

type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "paragraph"; text: string };

function parseBlocks(raw: string): Block[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim().toLowerCase() || "text";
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

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2].trim() });
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "list", ordered: false, items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "list", ordered: true, items });
      continue;
    }

    if (!trimmed) {
      i += 1;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paraLines.join("\n") });
  }
  return blocks;
}

function renderInline(text: string, prefix: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={`${prefix}-c-${idx}`}
          className="mx-0.5 px-1.5 py-0.5 rounded-md bg-[#eef4fb] text-[#155ca3] font-mono text-[0.87em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={`${prefix}-b-${idx}`} className="font-semibold text-[#162230]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={`${prefix}-t-${idx}`}>{part}</span>;
  });
}

/** 嵌在活手账正文里现场渲染的 Mermaid 图解 */
export function InlineMermaidBlock({
  mermaidCode,
  title,
  caption,
  compact = false,
  streaming,
  onAskDiagram,
  onDismiss,
}: {
  mermaidCode: string;
  title?: string;
  caption?: string;
  compact?: boolean;
  streaming: boolean;
  onAskDiagram: (code: string, title?: string) => void;
  onDismiss?: () => void;
}) {
  const uid = useId().replace(/:/g, "");
  const [svg, setSvg] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    const clean = mermaidCode.trim();
    if (!clean) return;
    let cancelled = false;
    mermaid
      .render(`jm_${uid}_${Date.now()}`, clean)
      .then((res) => {
        if (cancelled) return;
        setSvg(res.svg);
        setErr(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setSvg("");
        setErr(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [mermaidCode, uid]);

  return (
    <div
      className={`my-4 rounded-2xl border border-[#e3ddd1] bg-white shadow-[0_10px_28px_-20px_rgba(24,38,56,0.22)] ${
        compact ? "px-4 py-3 space-y-2" : "p-4 space-y-2.5"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-[#1d3044]">
          {title || "随手画的示意图"}
        </span>
        <div className="flex items-center gap-2 text-[11.5px]">
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="text-[#697c90] hover:text-[#1b6fc2]"
          >
            {showRaw ? "看图" : "源码"}
          </button>
          <button
            type="button"
            disabled={streaming}
            onClick={() => onAskDiagram(mermaidCode, title)}
            className="text-[#1b6fc2] font-medium hover:underline disabled:opacity-50"
          >
            帮我按箭头讲
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-0.5 rounded hover:bg-[#eef3f8] text-[#697c90]"
              title="收起"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {showRaw || err ? (
        <pre className="rounded-xl bg-[#f5f8fc] p-3 text-[12px] font-mono text-[#2c4054] overflow-x-auto">
          <code>{mermaidCode}</code>
        </pre>
      ) : svg ? (
        <div
          className={`w-full overflow-x-auto flex justify-center py-1 [&_svg]:max-w-full [&_svg]:h-auto ${
            compact ? "[&_svg]:max-h-[168px]" : ""
          }`}
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="py-6 text-center text-[12px] text-[#7a8b9d]">正在画图…</div>
      )}
      {caption && <p className="text-[12px] text-[#5e7184]">{caption}</p>}
    </div>
  );
}

/** 嵌在当前手账里的暖色草稿纸（文字演算 + 手写涂鸦） */
export function InlineScratchBlock({
  title,
  prompt,
  starterNotes,
  streaming,
  onNotesChange,
  onSubmit,
  onDismiss,
}: {
  title?: string;
  prompt?: string;
  starterNotes?: string;
  streaming: boolean;
  onNotesChange?: (notes: string) => void;
  onSubmit: (notes: string, hasDrawing: boolean) => void;
  onDismiss?: () => void;
}) {
  const [notes, setNotes] = useState(starterNotes ?? "");
  const [mode, setMode] = useState<"write" | "draw">("write");
  const [ink, setInk] = useState("#1f2d3d");
  const [erasing, setErasing] = useState(false);
  const [strokes, setStrokes] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const historyRef = useRef<string[]>([]);

  useEffect(() => {
    if (mode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    canvas.width = Math.round(rect.width);
    canvas.height = Math.round(rect.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fffdf6";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, [mode]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="my-4 rounded-2xl border border-[#ece3cf] bg-[#fffdf6] shadow-[0_8px_24px_-16px_rgba(92,70,30,0.2)] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-[#efe7d4] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[13px] font-semibold text-[#3f3524]">
            {title || "随手草稿纸"}
          </span>
          {prompt && <p className="text-[12px] text-[#6d6048] truncate">{prompt}</p>}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex rounded-lg bg-[#f2ebdb] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setMode("write")}
              className={`px-2 py-0.5 rounded-md ${mode === "write" ? "bg-white text-[#3f3524] font-medium" : "text-[#7a6b52]"}`}
            >
              写步骤
            </button>
            <button
              type="button"
              onClick={() => setMode("draw")}
              className={`px-2 py-0.5 rounded-md ${mode === "draw" ? "bg-white text-[#3f3524] font-medium" : "text-[#7a6b52]"}`}
            >
              画草图
            </button>
          </div>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-1 rounded-md hover:bg-[#f2ebdb] text-[#7a6b52]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {mode === "write" ? (
        <textarea
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            onNotesChange?.(e.target.value);
          }}
          rows={5}
          placeholder="边算边写：第一步… 第二步…"
          className="w-full scratch-paper px-4 py-2 text-[14px] text-[#2c261c] focus:outline-none resize-y"
        />
      ) : (
        <div>
          <div className="px-3 py-1.5 border-b border-[#efe7d4] flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {["#1f2d3d", "#1b6fc2", "#c45443"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setErasing(false);
                    setInk(c);
                  }}
                  style={{ backgroundColor: c }}
                  className={`w-4 h-4 rounded-full ${!erasing && ink === c ? "ring-2 ring-offset-1 ring-[#1b6fc2]" : ""}`}
                />
              ))}
              <button
                type="button"
                onClick={() => setErasing((v) => !v)}
                className={`ml-1 p-1 rounded ${erasing ? "bg-[#e7f1fb] text-[#1b6fc2]" : "text-[#7a6b52]"}`}
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const canvas = canvasRef.current;
                  const ctx = canvas?.getContext("2d");
                  const prev = historyRef.current.pop();
                  if (!canvas || !ctx || !prev) return;
                  const img = new Image();
                  img.onload = () => {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    ctx.drawImage(img, 0, 0);
                  };
                  img.src = prev;
                  setStrokes((s) => Math.max(0, s - 1));
                }}
                className="p-1 text-[#7a6b52] hover:bg-[#f2ebdb] rounded"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const canvas = canvasRef.current;
                  const ctx = canvas?.getContext("2d");
                  if (!canvas || !ctx) return;
                  historyRef.current.push(canvas.toDataURL());
                  ctx.fillStyle = "#fffdf6";
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                  setStrokes(0);
                }}
                className="p-1 text-[#b54c3b] hover:bg-[#ffe7e2] rounded"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              const canvas = canvasRef.current;
              const ctx = canvas?.getContext("2d");
              if (!canvas || !ctx) return;
              historyRef.current.push(canvas.toDataURL());
              drawingRef.current = true;
              const p = point(e);
              ctx.beginPath();
              ctx.moveTo(p.x, p.y);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!drawingRef.current) return;
              const ctx = canvasRef.current?.getContext("2d");
              if (!ctx) return;
              const p = point(e);
              ctx.lineCap = "round";
              ctx.lineJoin = "round";
              ctx.strokeStyle = erasing ? "#fffdf6" : ink;
              ctx.lineWidth = erasing ? 16 : 2.5;
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
            }}
            onPointerUp={() => {
              if (!drawingRef.current) return;
              drawingRef.current = false;
              setStrokes((s) => s + 1);
            }}
            onPointerCancel={() => {
              drawingRef.current = false;
            }}
            className="w-full h-[220px] touch-none cursor-crosshair block"
          />
        </div>
      )}

      <div className="px-4 py-2 border-t border-[#efe7d4] flex items-center justify-between gap-2">
        <span className="text-[11px] text-[#8b7a5e]">
          {strokes > 0 ? "已画草图，建议配一句文字给老师看" : "写完可以直接递给老师看"}
        </span>
        <button
          type="button"
          disabled={(!notes.trim() && strokes === 0) || streaming}
          onClick={() => onSubmit(notes, strokes > 0)}
          className="inline-flex items-center gap-1 rounded-full bg-[#3f3524] hover:bg-[#2b2318] disabled:opacity-40 text-white px-3.5 py-1 text-[12px] font-medium"
        >
          <Send className="w-3 h-3" />
          给老师看
        </button>
      </div>
    </div>
  );
}

/** 夹在活手账里的参考资料书签卡片 */
export function InlineRefBlock({
  materialId,
  filename,
  heading,
  excerpt,
  highlightNote,
  staticContent,
  onAskQuote,
  onDismiss,
}: {
  materialId: number;
  filename?: string;
  heading?: string;
  excerpt?: string;
  highlightNote?: string;
  staticContent?: string;
  onAskQuote: (quote: string, filename: string, materialId: number) => void;
  onDismiss?: () => void;
}) {
  const [expanded, setExpanded] = useState(!excerpt);
  const [content, setContent] = useState(staticContent ?? "");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (staticContent) {
      setContent(staticContent);
      return;
    }
    if (!expanded || content || !materialId) return;
    let cancelled = false;
    setLoading(true);
    getMaterialContent(materialId)
      .then((res) => {
        if (!cancelled) setContent(res.content);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [content, expanded, materialId, staticContent]);

  const displayName = filename || `资料 #${materialId}`;

  return (
    <div className="my-4 rounded-2xl border border-[#dce6f2] bg-[#f7fafe] p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#154f8a] min-w-0">
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            《{displayName}》{heading ? ` · ${heading}` : ""}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-[11.5px] text-[#1b6fc2] hover:underline"
          >
            {expanded ? "收起全文" : "翻开全文"}
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-0.5 rounded hover:bg-[#e5effa] text-[#607387]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {excerpt && (
        <div className="border-l-2 border-[#1b6fc2]/60 pl-3 py-0.5 text-[13.5px] leading-relaxed text-[#22364a]">
          “{excerpt}”
          {highlightNote && <p className="mt-1 text-[12px] text-[#556d85]">{highlightNote}</p>}
        </div>
      )}

      {expanded && (
        <div className="pt-2 border-t border-[#e3edf7] max-h-[280px] overflow-y-auto thin-scroll">
          {loading ? (
            <p className="text-[12px] text-[#6c7f92]">正在翻开资料…</p>
          ) : (
            <pre
              onMouseUp={() => {
                const sel = window.getSelection()?.toString().trim();
                if (sel && sel.length >= 4 && sel.length <= 260) {
                  onAskQuote(sel, displayName, materialId);
                }
              }}
              className="whitespace-pre-wrap break-words font-sans text-[13px] leading-[1.8] text-[#283c50] select-text"
            >
              {content || "未能读取到正文内容。"}
            </pre>
          )}
          <p className="mt-2 text-[11px] text-[#75889c]">划选任意一句话，老师会立刻给你讲解。</p>
        </div>
      )}
    </div>
  );
}

/** 将老师的回复渲染成温润的书稿正文（代码块原地可改，mermaid 原地出图） */
export function LivingJournalEntry({
  content,
  streaming,
  onSubmitCode,
  onAskDiagram,
}: {
  content: string;
  streaming: boolean;
  onSubmitCode: (code: string, language: string, title?: string) => void;
  onAskDiagram: (code: string, title?: string) => void;
}) {
  const blocks = parseBlocks(content);
  return (
    <div className="space-y-3 text-[15.5px] leading-[1.88] text-[#243242] break-words">
      {blocks.map((block, idx) => {
        if (block.kind === "code") {
          if (block.lang === "mermaid") {
            return (
              <InlineMermaidBlock
                key={idx}
                mermaidCode={block.text}
                streaming={streaming}
                onAskDiagram={onAskDiagram}
              />
            );
          }
          return (
            <InlineCodeBlock
              key={idx}
              initialCode={block.text}
              language={block.lang === "text" ? "python" : block.lang}
              streaming={streaming}
              onSubmitCode={onSubmitCode}
            />
          );
        }
        if (block.kind === "heading") {
          return (
            <h3
              key={idx}
              className={`font-semibold text-[#15212f] pt-2 ${
                block.level === 1 ? "text-[19px]" : "text-[16.5px]"
              }`}
            >
              {renderInline(block.text, `h${idx}`)}
            </h3>
          );
        }
        if (block.kind === "list") {
          const Tag = block.ordered ? "ol" : "ul";
          return (
            <Tag
              key={idx}
              className={`pl-5 space-y-1.5 ${block.ordered ? "list-decimal" : "list-disc"}`}
            >
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item, `l${idx}_${j}`)}</li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInline(block.text, `p${idx}`)}
          </p>
        );
      })}
    </div>
  );
}
