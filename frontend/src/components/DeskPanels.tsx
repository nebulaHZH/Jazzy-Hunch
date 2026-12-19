import { useEffect, useId, useMemo, useRef, useState } from "react";
import mermaid from "mermaid";
import {
  BookOpen,
  Code2,
  Eraser,
  GitFork,
  Lightbulb,
  PenTool,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { getMaterialContent } from "../lib/api";
import type {
  CodeLabPayload,
  DeskToolKind,
  DiagramPayload,
  ReferencePayload,
  ScratchpadPayload,
  UploadedMaterial,
} from "../types/desk";

mermaid.initialize({
  startOnLoad: false,
  theme: "base",
  themeVariables: {
    primaryColor: "#e6f2ff",
    primaryBorderColor: "#1b6fc2",
    primaryTextColor: "#0d1f33",
    lineColor: "#4a78a8",
    secondaryColor: "#e8faf2",
    tertiaryColor: "#f7f9fc",
    fontFamily: "Noto Sans SC, sans-serif",
  },
  securityLevel: "strict",
});

interface DeskPanelsProps {
  activeTool: DeskToolKind;
  onSelectTool: (kind: DeskToolKind) => void;
  onClose: () => void;
  codeLab: CodeLabPayload & { code: string };
  onChangeCode: (patch: Partial<CodeLabPayload & { code: string }>) => void;
  onSubmitCode: () => void;
  scratchpad: ScratchpadPayload & { notes: string };
  onChangeScratchpad: (patch: Partial<ScratchpadPayload & { notes: string }>) => void;
  onSubmitScratchpad: (hasDrawing: boolean) => void;
  diagram: DiagramPayload;
  onChangeDiagram: (patch: Partial<DiagramPayload>) => void;
  onAskDiagram: () => void;
  reference: ReferencePayload;
  onChangeReference: (patch: Partial<ReferencePayload>) => void;
  onAskReferenceQuote: (quote: string, filename: string, materialId: number) => void;
  materials: UploadedMaterial[];
  uploading: boolean;
  onUploadClick: () => void;
  streaming: boolean;
}

const TOOL_TABS: { id: DeskToolKind; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "code_lab", label: "代码板", icon: Code2 },
  { id: "scratchpad", label: "草稿纸", icon: PenTool },
  { id: "diagram", label: "图解板", icon: GitFork },
  { id: "reference", label: "原文书", icon: BookOpen },
];

export function DeskPanels(props: DeskPanelsProps) {
  const { activeTool, onSelectTool, onClose } = props;

  return (
    <aside className="flex flex-col h-full bg-white border-l border-[#e3e9f2] shadow-[-8px_0_30px_-18px_rgba(18,42,66,0.12)]">
      {/* 极简桌面工具切换栏 */}
      <div className="h-[52px] px-3 border-b border-[#e6ecf4] flex items-center justify-between gap-2 shrink-0 bg-[#fafcff]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {TOOL_TABS.map(({ id, label, icon: Icon }) => {
            const active = id === activeTool;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTool(id)}
                className={`px-2.5 py-1.5 rounded-lg text-[12.5px] font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? "bg-[#e7f1fb] text-[#1b6fc2]"
                    : "text-[#58687a] hover:bg-[#eff4fa] hover:text-[#172330]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-[#eef3f9] text-[#5c6d80] shrink-0"
          title="收起右侧桌面"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 工具内容 */}
      <div className="flex-1 min-h-0 flex flex-col">
        {activeTool === "code_lab" && (
          <CodeLabBody
            state={props.codeLab}
            onChange={props.onChangeCode}
            onSubmit={props.onSubmitCode}
            streaming={props.streaming}
          />
        )}
        {activeTool === "scratchpad" && (
          <ScratchpadBody
            state={props.scratchpad}
            onChange={props.onChangeScratchpad}
            onSubmit={props.onSubmitScratchpad}
            streaming={props.streaming}
          />
        )}
        {activeTool === "diagram" && (
          <DiagramBody
            state={props.diagram}
            onChange={props.onChangeDiagram}
            onAsk={props.onAskDiagram}
            streaming={props.streaming}
          />
        )}
        {activeTool === "reference" && (
          <ReferenceBody
            state={props.reference}
            onChange={props.onChangeReference}
            onAskQuote={props.onAskReferenceQuote}
            materials={props.materials}
            uploading={props.uploading}
            onUploadClick={props.onUploadClick}
          />
        )}
      </div>
    </aside>
  );
}

function CodeLabBody({
  state,
  onChange,
  onSubmit,
  streaming,
}: {
  state: CodeLabPayload & { code: string };
  onChange: (patch: Partial<CodeLabPayload & { code: string }>) => void;
  onSubmit: () => void;
  streaming: boolean;
}) {
  const [hintOpen, setHintOpen] = useState(false);
  const lineCount = Math.max(12, state.code.split("\n").length + 2);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${state.code.slice(0, start)}  ${state.code.slice(end)}`;
      onChange({ code: next });
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-4 py-3 border-b border-[#edf1f7] space-y-2 bg-[#fdfefe] shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[#172330] truncate">
            {state.title || "代码练习板"}
          </h3>
          <select
            value={state.language || "python"}
            onChange={(e) => onChange({ language: e.target.value })}
            className="rounded-md border border-[#d6e0ec] bg-white px-2 py-0.5 text-[11.5px] font-mono text-[#334659] focus:outline-none"
          >
            <option value="python">python</option>
            <option value="javascript">javascript</option>
            <option value="typescript">typescript</option>
            <option value="sql">sql</option>
            <option value="go">go</option>
            <option value="text">text</option>
          </select>
        </div>

        <p className="text-[12.5px] leading-relaxed text-[#455668]">
          {state.task || "在这里动手写代码或改 bug，完成后交给老师逐行检查与追问。"}
        </p>

        {state.hints && (
          <div>
            <button
              type="button"
              onClick={() => setHintOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#1b6fc2] hover:underline"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              {hintOpen ? "收起提示" : "卡住了？看一点提示"}
            </button>
            {hintOpen && (
              <p className="mt-1 rounded-lg bg-[#eef6ff] px-3 py-2 text-[12px] text-[#0c4f94]">
                {state.hints}
              </p>
            )}
          </div>
        )}
      </div>

      {/* 深色带行号编辑器 */}
      <div className="flex-1 min-h-0 flex bg-[#162230] overflow-auto thin-scroll">
        <div
          aria-hidden
          className="select-none py-3.5 pl-3 pr-2.5 text-right font-mono text-[12px] leading-[1.65] text-[#5c7692] bg-[#121c28] border-r border-[#24364a] shrink-0"
        >
          {Array.from({ length: lineCount }).map((_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>
        <textarea
          value={state.code}
          onChange={(e) => onChange({ code: e.target.value })}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          placeholder="# 在这里写下你的实现..."
          className="flex-1 min-w-0 min-h-full bg-transparent text-[#eaf2fa] font-mono text-[13px] leading-[1.65] p-3.5 resize-none focus:outline-none placeholder:text-[#5c7692]"
        />
      </div>

      {/* 底栏提交 */}
      <div className="px-4 py-2.5 border-t border-[#e6ecf4] bg-[#fafcff] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onChange({ code: state.starter_code || "" })}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] text-[#556779] hover:bg-[#edf3f9]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          重置代码
        </button>
        <button
          type="button"
          disabled={!state.code.trim() || streaming}
          onClick={onSubmit}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#a9c5e2] text-white text-[12.5px] font-medium transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
          交给老师判断
        </button>
      </div>
    </div>
  );
}

function ScratchpadBody({
  state,
  onChange,
  onSubmit,
  streaming,
}: {
  state: ScratchpadPayload & { notes: string };
  onChange: (patch: Partial<ScratchpadPayload & { notes: string }>) => void;
  onSubmit: (hasDrawing: boolean) => void;
  streaming: boolean;
}) {
  const [mode, setMode] = useState<"write" | "draw">("write");
  const [inkColor, setInkColor] = useState("#172330");
  const [erasing, setErasing] = useState(false);
  const [strokeCount, setStrokeCount] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const historyRef = useRef<string[]>([]);

  useEffect(() => {
    if (mode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
      const prev = historyRef.current[historyRef.current.length - 1];
      canvas.width = Math.round(rect.width);
      canvas.height = Math.round(rect.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#fffdf8";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (prev) {
          const img = new Image();
          img.onload = () => ctx.drawImage(img, 0, 0);
          img.src = prev;
        }
      }
    }
  }, [mode]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    historyRef.current.push(canvas.toDataURL());
    if (historyRef.current.length > 20) historyRef.current.shift();
    drawingRef.current = true;
    const p = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = getPoint(e);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = erasing ? "#fffdf8" : inkColor;
    ctx.lineWidth = erasing ? 18 : 2.6;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const handleUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    setStrokeCount((c) => c + 1);
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const last = historyRef.current.pop();
    if (!canvas || !ctx || !last) return;
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
    };
    img.src = last;
    setStrokeCount((c) => Math.max(0, c - 1));
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    historyRef.current.push(canvas.toDataURL());
    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setStrokeCount(0);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-4 py-3 border-b border-[#edf1f7] space-y-2 bg-[#fdfefe] shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[#172330] truncate">
            {state.title || "草稿演算纸"}
          </h3>
          <div className="inline-flex rounded-lg bg-[#eef3f9] p-0.5 text-[11.5px]">
            <button
              type="button"
              onClick={() => setMode("write")}
              className={`px-2.5 py-0.5 rounded-md font-medium ${
                mode === "write" ? "bg-white text-[#1b6fc2] shadow-xs" : "text-[#58687a]"
              }`}
            >
              文字演算
            </button>
            <button
              type="button"
              onClick={() => setMode("draw")}
              className={`px-2.5 py-0.5 rounded-md font-medium ${
                mode === "draw" ? "bg-white text-[#1b6fc2] shadow-xs" : "text-[#58687a]"
              }`}
            >
              手写涂鸦
            </button>
          </div>
        </div>
        <p className="text-[12.5px] leading-relaxed text-[#455668]">
          {state.prompt || "写推导步骤、画状态变化，或者随手演算给你自己理思路。"}
        </p>
      </div>

      {mode === "write" ? (
        <textarea
          value={state.notes}
          onChange={(e) => onChange({ notes: e.target.value })}
          placeholder="步骤 1：先写已知条件…&#10;步骤 2：推导/画变量变化…"
          className="flex-1 min-h-0 scratch-paper px-5 py-3 text-[14px] text-[#1c2b3a] focus:outline-none resize-none overflow-y-auto thin-scroll"
        />
      ) : (
        <div className="flex-1 min-h-0 flex flex-col bg-[#fffdf8]">
          <div className="px-3 py-2 border-b border-[#efe9da] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              {["#172330", "#1b6fc2", "#c45443"].map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => {
                    setErasing(false);
                    setInkColor(color);
                  }}
                  style={{ backgroundColor: color }}
                  className={`w-5 h-5 rounded-full transition-transform ${
                    !erasing && inkColor === color ? "ring-2 ring-offset-1 ring-[#1b6fc2] scale-110" : ""
                  }`}
                />
              ))}
              <button
                type="button"
                onClick={() => setErasing((v) => !v)}
                className={`ml-1 p-1 rounded-md ${
                  erasing ? "bg-[#e7f1fb] text-[#1b6fc2]" : "text-[#58687a] hover:bg-[#f2ece0]"
                }`}
                title="橡皮擦"
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleUndo}
                className="p-1 rounded-md text-[#58687a] hover:bg-[#f2ece0]"
                title="撤销一笔"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="p-1 rounded-md text-[#b54c3b] hover:bg-[#ffe7e2]"
                title="清空画纸"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <canvas
            ref={canvasRef}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={handleUp}
            onPointerCancel={handleUp}
            className="flex-1 w-full h-full touch-none cursor-crosshair"
          />
        </div>
      )}

      <div className="px-4 py-2.5 border-t border-[#e6ecf4] bg-[#fafcff] flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11.5px] text-[#6d7e90]">
          {strokeCount > 0 ? "含手写草图（建议同时补一句文字结论）" : "草稿内容会自动保存在当前会话"}
        </span>
        <button
          type="button"
          disabled={(!state.notes.trim() && strokeCount === 0) || streaming}
          onClick={() => onSubmit(strokeCount > 0)}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#a9c5e2] text-white text-[12.5px] font-medium shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          给老师看
        </button>
      </div>
    </div>
  );
}

function DiagramBody({
  state,
  onChange,
  onAsk,
  streaming,
}: {
  state: DiagramPayload;
  onChange: (patch: Partial<DiagramPayload>) => void;
  onAsk: () => void;
  streaming: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const [svgHtml, setSvgHtml] = useState("");
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [editingSource, setEditingSource] = useState(false);

  useEffect(() => {
    const src = state.mermaid_code.trim();
    if (!src) {
      setSvgHtml("");
      setRenderErr(null);
      return;
    }
    let cancelled = false;
    mermaid
      .render(`m_${uid}_${Date.now()}`, src)
      .then((res) => {
        if (cancelled) return;
        setSvgHtml(res.svg);
        setRenderErr(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setSvgHtml("");
        setRenderErr(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [state.mermaid_code, uid]);

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-4 py-3 border-b border-[#edf1f7] flex items-center justify-between gap-2 bg-[#fdfefe] shrink-0">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-[#172330] truncate">
            {state.title || "图解板"}
          </h3>
          {state.caption && (
            <p className="text-[12px] text-[#56687a] truncate">{state.caption}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setEditingSource((v) => !v)}
          className="px-2.5 py-1 rounded-lg border border-[#d6e0ec] text-[11.5px] text-[#455668] hover:bg-[#f2f6fb] shrink-0"
        >
          {editingSource ? "看渲染图" : "看/改代码"}
        </button>
      </div>

      {editingSource ? (
        <textarea
          value={state.mermaid_code}
          onChange={(e) => onChange({ mermaid_code: e.target.value })}
          spellCheck={false}
          className="flex-1 min-h-0 bg-[#162230] text-[#e9f2fb] font-mono text-[12.5px] leading-relaxed p-4 resize-none focus:outline-none"
        />
      ) : (
        <div className="flex-1 min-h-0 overflow-auto thin-scroll p-5 flex flex-col items-center justify-center bg-[#f9fbfe]">
          {renderErr ? (
            <div className="max-w-sm rounded-xl bg-[#fff3ec] border border-[#f2cfc0] px-4 py-3 text-[12.5px] text-[#8d3e28] space-y-1">
              <div className="font-medium">Mermaid 语法未能渲染</div>
              <p className="text-[11.5px] break-all opacity-90">{renderErr}</p>
            </div>
          ) : svgHtml ? (
            <div
              className="w-full flex items-center justify-center [&_svg]:max-w-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: svgHtml }}
            />
          ) : (
            <div className="text-center space-y-2 max-w-xs text-[#647587]">
              <GitFork className="w-7 h-7 mx-auto text-[#9db4cc]" />
              <p className="text-[13px]">还没有图解内容</p>
              <p className="text-[12px]">
                在对话里说“画张图给我讲”，或者点老师回复里 Mermaid 代码块的「在图解板打开」。
              </p>
            </div>
          )}
        </div>
      )}

      <div className="px-4 py-2.5 border-t border-[#e6ecf4] bg-[#fafcff] flex items-center justify-end shrink-0">
        <button
          type="button"
          disabled={!state.mermaid_code.trim() || streaming}
          onClick={onAsk}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#a9c5e2] text-white text-[12.5px] font-medium"
        >
          <Send className="w-3.5 h-3.5" />
          让老师逐步讲解这张图
        </button>
      </div>
    </div>
  );
}

function ReferenceBody({
  state,
  onChange,
  onAskQuote,
  materials,
  uploading,
  onUploadClick,
}: {
  state: ReferencePayload;
  onChange: (patch: Partial<ReferencePayload>) => void;
  onAskQuote: (quote: string, filename: string, materialId: number) => void;
  materials: UploadedMaterial[];
  uploading: boolean;
  onUploadClick: () => void;
}) {
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedText, setSelectedText] = useState("");

  const activeId = state.material_id || materials[0]?.material_id || 0;
  const activeMeta = useMemo(
    () => materials.find((m) => m.material_id === activeId),
    [materials, activeId],
  );

  useEffect(() => {
    if (!activeId) {
      setContent("");
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getMaterialContent(activeId)
      .then((res) => {
        if (!cancelled) setContent(res.content);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  const handleMouseUp = () => {
    const sel = window.getSelection()?.toString().trim() ?? "";
    setSelectedText(sel.slice(0, 360));
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="px-4 py-2.5 border-b border-[#edf1f7] flex items-center gap-2 bg-[#fdfefe] shrink-0">
        <select
          value={activeId || ""}
          onChange={(e) => {
            const id = Number(e.target.value);
            const meta = materials.find((m) => m.material_id === id);
            onChange({ material_id: id, filename: meta?.filename });
          }}
          className="flex-1 min-w-0 rounded-lg border border-[#d6e0ec] bg-white px-2.5 py-1 text-[12.5px] text-[#172330] focus:outline-none"
        >
          {materials.length === 0 ? (
            <option value="">暂无资料</option>
          ) : (
            materials.map((m) => (
              <option key={m.material_id} value={m.material_id}>
                {m.filename}
              </option>
            ))
          )}
        </select>
        <button
          type="button"
          onClick={onUploadClick}
          disabled={uploading}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#cbd8e3] text-[12px] text-[#1b6fc2] hover:bg-[#eef6ff] shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          {uploading ? "上传中…" : "上传"}
        </button>
      </div>

      {state.excerpt && (
        <div className="mx-4 mt-3 rounded-xl bg-[#eef6ff] border border-[#c7def7] px-3.5 py-2.5 space-y-1 shrink-0">
          <div className="text-[11px] font-semibold text-[#0c4f94]">
            老师圈出的重点{state.heading ? ` · ${state.heading}` : ""}
          </div>
          <p className="text-[12.5px] text-[#17324d] line-clamp-3">“{state.excerpt}”</p>
          {state.highlight_note && (
            <p className="text-[11.5px] text-[#3a5a7a]">{state.highlight_note}</p>
          )}
        </div>
      )}

      <div
        onMouseUp={handleMouseUp}
        className="flex-1 min-h-0 overflow-y-auto thin-scroll px-5 py-4"
      >
        {loading ? (
          <div className="space-y-2.5 py-4">
            <div className="h-4 w-1/3 rounded bg-[#e6eef7] animate-pulse" />
            <div className="h-3.5 w-full rounded bg-[#edf3fa] animate-pulse" />
            <div className="h-3.5 w-5/6 rounded bg-[#edf3fa] animate-pulse" />
          </div>
        ) : error ? (
          <div className="rounded-xl bg-[#fff3ec] px-3.5 py-2.5 text-[12.5px] text-[#8d3e28]">
            {error}
          </div>
        ) : !content ? (
          <div className="py-12 text-center text-[13px] text-[#647587] space-y-2">
            <BookOpen className="w-7 h-7 mx-auto text-[#a0b6cc]" />
            <p>上传 .md / .txt / .pdf 后，可以在这里边看原文边划句问老师。</p>
          </div>
        ) : (
          <pre className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-[1.82] text-[#223446] select-text">
            {content}
          </pre>
        )}
      </div>

      {selectedText && activeId > 0 && (
        <div className="px-4 py-2.5 border-t border-[#e6ecf4] bg-[#f4f8fd] flex items-center justify-between gap-2 shrink-0">
          <span className="text-[12px] text-[#3b5268] truncate">已选中：“{selectedText}”</span>
          <button
            type="button"
            onClick={() => {
              onAskQuote(selectedText, activeMeta?.filename || `资料#${activeId}`, activeId);
              setSelectedText("");
            }}
            className="px-3 py-1 rounded-full bg-[#1b6fc2] text-white text-[12px] font-medium shrink-0"
          >
            问老师这段
          </button>
        </div>
      )}
    </div>
  );
}
