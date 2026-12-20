import { useEffect, useRef, useState } from "react";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type Completion,
  type CompletionContext,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { Compartment, EditorState, StateEffect, StateField } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder,
} from "@codemirror/view";
import { Check, Copy, RotateCcw, Send, X } from "lucide-react";
import {
  detectActiveCall,
  extractLocalSymbols,
  getBuiltinHints,
  normalizeEditorLang,
  type ActiveCallHint,
  type EditorLang,
  type SymbolHint,
} from "../lib/codeHints";

function toCompletion(item: SymbolHint): Completion {
  return {
    label: item.label,
    type: item.kind,
    detail: item.signature ?? "",
    info: item.doc,
    boost: item.doc.startsWith("当前代码") ? 3 : item.kind === "function" ? 2 : 0,
    apply: item.insertCall
      ? (view, _completion, from, to) => {
          const insert = `${item.label}()`;
          const cursorPos = item.signature === "()" ? from + insert.length : from + item.label.length + 1;
          view.dispatch({
            changes: { from, to, insert },
            selection: { anchor: cursorPos },
          });
        }
      : item.label,
  };
}

function buildCompletionSource(lang: EditorLang) {
  const { globals, methods } = getBuiltinHints(lang);
  return (context: CompletionContext) => {
    const memberWord = context.matchBefore(/\.\w*/);
    const docText = context.state.doc.toString();

    if (memberWord) {
      return {
        from: memberWord.from + 1,
        options: methods.map(toCompletion),
      };
    }

    const word = context.matchBefore(/[\w$]+/);
    if (!word && !context.explicit) return null;

    const locals = extractLocalSymbols(docText, lang);
    const merged = new Map<string, SymbolHint>();
    for (const item of globals) merged.set(item.label, item);
    for (const item of locals) merged.set(item.label, item);

    return {
      from: word ? word.from : context.pos,
      options: Array.from(merged.values()).map(toCompletion),
    };
  };
}

function langExtension(lang: EditorLang) {
  if (lang === "javascript") return javascript();
  if (lang === "typescript") return javascript({ typescript: true });
  return python();
}

const editorTheme = EditorView.theme({
  "&": {
    backgroundColor: "#141f2c",
    color: "#eaf2fb",
    fontSize: "13px",
    fontFamily: "var(--font-mono)",
    maxHeight: "340px",
  },
  ".cm-scroller": {
    overflow: "auto",
    lineHeight: "1.65",
    minHeight: "132px",
  },
  ".cm-content": {
    padding: "10px 0",
  },
  ".cm-gutters": {
    backgroundColor: "#101924",
    color: "#5e7894",
    borderRight: "1px solid #24364a",
    paddingRight: "4px",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(36, 130, 222, 0.08)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "rgba(36, 130, 222, 0.14)",
    color: "#b7d4f2",
  },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    backgroundColor: "#1a2838",
    border: "1px solid #2f4660",
    borderRadius: "10px",
    overflow: "hidden",
    boxShadow: "0 12px 30px -12px rgba(0, 0, 0, 0.55)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    padding: "4px 10px",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "#2482de",
    color: "#ffffff",
  },
  ".cm-completionDetail": {
    fontStyle: "normal",
    opacity: "0.78",
    marginLeft: "6px",
  },
  ".cm-tooltip.cm-completionInfo": {
    backgroundColor: "#162332",
    border: "1px solid #2f4660",
    borderRadius: "8px",
    color: "#d4e4f5",
    padding: "6px 10px",
    fontSize: "12px",
  },
  ".cm-ai-line-error": {
    backgroundColor: "rgba(240, 101, 101, 0.16)",
    boxShadow: "inset 3px 0 0 #f06565",
  },
  ".cm-ai-line-warn": {
    backgroundColor: "rgba(240, 180, 76, 0.14)",
    boxShadow: "inset 3px 0 0 #f0b44c",
  },
  ".cm-ai-line-good": {
    backgroundColor: "rgba(58, 210, 159, 0.13)",
    boxShadow: "inset 3px 0 0 #3ad29f",
  },
});

function splitTopLevelArgs(sig: string): string[] {
  const inner = sig.startsWith("(") && sig.endsWith(")") ? sig.slice(1, -1) : sig;
  if (!inner.trim()) return [];
  const args: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of inner) {
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      args.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

function renderSignature(sig: string, activeIndex: number) {
  const args = splitTopLevelArgs(sig);
  if (args.length === 0) return <span className="text-[#9cc5f0]">{sig}</span>;
  return (
    <span className="text-[#9cc5f0]">
      (
      {args.map((arg, idx) => {
        const isActive = idx === activeIndex || (activeIndex >= args.length && arg.startsWith("*"));
        return (
          <span key={`${arg}-${idx}`}>
            {idx > 0 && ", "}
            <span className={isActive ? "text-[#ffd875] font-semibold underline decoration-[#ffd875]/60 underline-offset-2" : ""}>
              {arg}
            </span>
          </span>
        );
      })}
      )
    </span>
  );
}

export interface CodeAnnotation {
  line: number; // 1-indexed
  message: string;
  severity?: "error" | "warn" | "good";
}

const setAnnotationEffect = StateEffect.define<CodeAnnotation | null>();

class InlineHintWidget extends WidgetType {
  readonly message: string;
  readonly severity: "error" | "warn" | "good";

  constructor(message: string, severity: "error" | "warn" | "good") {
    super();
    this.message = message;
    this.severity = severity;
  }

  toDOM() {
    const span = document.createElement("span");
    const cls =
      this.severity === "error"
        ? "bg-[#f06565]/20 text-[#ff9f9f] border-[#f06565]/45"
        : this.severity === "good"
          ? "bg-[#3ad29f]/18 text-[#7becc4] border-[#3ad29f]/45"
          : "bg-[#f0b44c]/20 text-[#ffd98b] border-[#f0b44c]/45";
    span.className = `ml-3 px-2 py-0.5 rounded-full border font-sans text-[11px] whitespace-nowrap align-middle ${cls}`;
    span.textContent = `${this.severity === "good" ? "✓ " : "← "}${this.message}`;
    return span;
  }

  eq(other: InlineHintWidget) {
    return other.message === this.message && other.severity === this.severity;
  }
}

const annotationField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    for (const eff of tr.effects) {
      if (eff.is(setAnnotationEffect)) {
        const ann = eff.value;
        if (!ann || ann.line < 1 || ann.line > tr.state.doc.lines) {
          return Decoration.none;
        }
        const severity = ann.severity ?? "warn";
        const lineObj = tr.state.doc.line(ann.line);
        const lineCls =
          severity === "error"
            ? "cm-ai-line-error"
            : severity === "good"
              ? "cm-ai-line-good"
              : "cm-ai-line-warn";
        return Decoration.set([
          Decoration.line({ attributes: { class: lineCls } }).range(lineObj.from),
          Decoration.widget({
            widget: new InlineHintWidget(ann.message, severity),
            side: 1,
          }).range(lineObj.to),
        ]);
      }
    }
    return decos.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export interface CodeEditorBlockProps {
  initialCode: string;
  language: string;
  title?: string;
  task?: string;
  streaming: boolean;
  fillHeight?: boolean;
  annotation?: CodeAnnotation | null;
  onCodeChange?: (code: string) => void;
  onActivity?: (kind: "typing" | "delete" | "focus") => void;
  onSubmitCode: (code: string, language: string, title?: string) => void;
  onDismiss?: () => void;
}

export function CodeEditorBlock({
  initialCode,
  language,
  title,
  task,
  streaming,
  fillHeight = false,
  annotation = null,
  onCodeChange,
  onActivity,
  onSubmitCode,
  onDismiss,
}: CodeEditorBlockProps) {
  const [lang, setLang] = useState<EditorLang>(() => normalizeEditorLang(language));
  const [code, setCode] = useState(initialCode);
  const [copied, setCopied] = useState(false);
  const [activeCall, setActiveCall] = useState<ActiveCallHint | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompRef = useRef(new Compartment());
  const completeCompRef = useRef(new Compartment());
  const prevInitialRef = useRef(initialCode);
  const submitRef = useRef({ code, lang, title, streaming, onSubmitCode, onCodeChange, onActivity });

  useEffect(() => {
    submitRef.current = { code, lang, title, streaming, onSubmitCode, onCodeChange, onActivity };
  }, [code, lang, title, streaming, onSubmitCode, onCodeChange, onActivity]);

  useEffect(() => {
    setLang(normalizeEditorLang(language));
  }, [language]);

  useEffect(() => {
    if (!hostRef.current) return;
    const langComp = langCompRef.current;
    const completeComp = completeCompRef.current;
    const startLang = normalizeEditorLang(language);

    const state = EditorState.create({
      doc: initialCode,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        history(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        oneDark,
        editorTheme,
        annotationField,
        placeholder("直接在这里写代码，输入字母或 . 自动弹出函数提示（Ctrl+Space 手动唤起）"),
        langComp.of(langExtension(startLang)),
        completeComp.of(
          autocompletion({
            activateOnTyping: true,
            override: [buildCompletionSource(startLang)],
          }),
        ),
        keymap.of([
          {
            key: "Mod-Enter",
            run: () => {
              const cur = submitRef.current;
              if (cur.code.trim() && !cur.streaming) {
                cur.onSubmitCode(cur.code, cur.lang, cur.title);
              }
              return true;
            },
          },
          ...closeBracketsKeymap,
          ...completionKeymap,
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          const text = update.state.doc.toString();
          if (update.docChanged) {
            setCode(text);
            submitRef.current.onCodeChange?.(text);
            let sawDelete = false;
            let sawInsert = false;
            update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
              if (toA > fromA && inserted.length === 0) sawDelete = true;
              if (inserted.length > 0) sawInsert = true;
            });
            if (sawDelete && !sawInsert) submitRef.current.onActivity?.("delete");
            else if (sawInsert) submitRef.current.onActivity?.("typing");
          }
          if (update.focusChanged && update.view.hasFocus) {
            submitRef.current.onActivity?.("focus");
          }
          if (update.docChanged || update.selectionSet) {
            const head = update.state.selection.main.head;
            setActiveCall(detectActiveCall(text, head, submitRef.current.lang));
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 仅挂载时创建一次编辑器，后续通过 dispatch/reconfigure 增量更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 语言切换时原地重配高亮与补全词库，不丢失代码和撤销栈
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        langCompRef.current.reconfigure(langExtension(lang)),
        completeCompRef.current.reconfigure(
          autocompletion({
            activateOnTyping: true,
            override: [buildCompletionSource(lang)],
          }),
        ),
      ],
    });
    const head = view.state.selection.main.head;
    setActiveCall(detectActiveCall(view.state.doc.toString(), head, lang));
  }, [lang]);

  // AI 流式生成新代码或切换空白编辑器时同步，不干扰正常输入
  useEffect(() => {
    if (initialCode === prevInitialRef.current) return;
    prevInitialRef.current = initialCode;
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (initialCode !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: initialCode },
      });
      setCode(initialCode);
    }
  }, [initialCode]);

  // 同步老师的行内高亮与批注
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: setAnnotationEffect.of(annotation ?? null),
    });
  }, [annotation]);

  const handleReset = () => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    view.dispatch({
      changes: { from: 0, to: current.length, insert: initialCode },
    });
    setCode(initialCode);
    view.focus();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 忽略剪贴板权限错误
    }
  };

  return (
    <div
      className={`my-4 rounded-2xl overflow-hidden border border-[#2a3b4f] bg-[#162230] shadow-[0_10px_28px_-14px_rgba(22,34,48,0.45)] text-left ${
        fillHeight ? "h-full flex flex-col" : ""
      }`}
    >
      <div className="px-4 py-2 bg-[#1d2d40] flex items-center justify-between gap-2 text-[11.5px] text-[#abc2d9]">
        <div className="flex items-center gap-2 min-w-0">
          <select
            value={lang}
            onChange={(e) => setLang(normalizeEditorLang(e.target.value))}
            aria-label="编程语言"
            className="rounded-md bg-[#122030] border border-[#2f4660] px-1.5 py-0.5 font-mono text-[11px] uppercase text-[#6cb6ff] focus:outline-none focus:ring-1 focus:ring-[#6cb6ff]"
          >
            <option value="python">Python</option>
            <option value="javascript">JavaScript</option>
            <option value="typescript">TypeScript</option>
          </select>
          {title && <span className="text-[#dce9f5] font-medium truncate">{title}</span>}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-white/10"
          >
            {copied ? <Check className="w-3 h-3 text-[#45dfa4]" /> : <Copy className="w-3 h-3" />}
            {copied ? "已复制" : "复制"}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-white/10"
            title="恢复原代码"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-0.5 rounded hover:bg-white/10"
              title="收起"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {task && (
        <div className="px-4 py-2 bg-[#1a2838] border-b border-[#25374b] text-[12.5px] text-[#cfe0f2]">
          {task}
        </div>
      )}

      <div
        ref={hostRef}
        className={`w-full ${fillHeight ? "flex-1 min-h-0 cm-editor-fill" : ""}`}
      />

      {activeCall && (
        <div className="px-4 py-1.5 bg-[#122030] border-t border-[#25374b] flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-mono">
          <span className="px-1.5 py-0.5 rounded bg-[#2482de]/20 text-[#79beff] font-semibold">
            fx
          </span>
          <span className="text-[#eaf2fb]">
            {activeCall.name}
            {renderSignature(activeCall.signature, activeCall.paramIndex)}
          </span>
          <span className="font-sans text-[#8fb0cf]">— {activeCall.doc}</span>
        </div>
      )}

      <div className="px-4 py-2 bg-[#1a2736] border-t border-[#25374b] flex items-center justify-between gap-2">
        <span className="text-[11px] text-[#839db7]">
          支持函数补全与参数提示 · <kbd className="font-mono text-[#b3cbe3]">Ctrl+Space</kbd> 提示 ·{" "}
          <kbd className="font-mono text-[#b3cbe3]">Ctrl+Enter</kbd> 提交
        </span>
        <button
          type="button"
          disabled={!code.trim() || streaming}
          onClick={() => onSubmitCode(code, lang, title)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#2482de] hover:bg-[#1b6fc2] disabled:bg-[#3f5d7a] text-white px-3.5 py-1 text-[12px] font-medium transition-colors shrink-0"
        >
          <Send className="w-3 h-3" />
          写好了，你看看
        </button>
      </div>
    </div>
  );
}
