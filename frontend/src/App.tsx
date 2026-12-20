import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  Bell,
  BellOff,
  Code2,
  Eye,
  FileText,
  GitBranch,
  HelpCircle,
  History,
  Library,
  Mic,
  MicOff,
  PenTool,
  PhoneCall,
  PhoneOff,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { BookShelfDrawer } from "./components/BookShelfDrawer";
import { CompanionOrb, EMOTION_META, renderInlineCaption, type OrbMood } from "./components/CompanionOrb";
import { DemoStage } from "./components/DemoStage";
import {
  DeskBoard,
  arrangeDeskRects,
  ensureWindowRect,
  type DeskRailEntry,
  type DeskRect,
  type DeskWindowItem,
} from "./components/DeskBoard";
import {
  InlineCodeBlock,
  InlineMermaidBlock,
  InlineRefBlock,
  InlineScratchBlock,
  LivingJournalEntry,
} from "./components/InlineBlocks";
import { VoiceSettingsPopover } from "./components/VoiceSettingsPopover";
import { useVoiceConversation } from "./hooks/useVoiceConversation";
import {
  createStudent,
  deleteStudent,
  humanizeToolName,
  inspectCode,
  listMaterials,
  listStudents,
  streamChat,
  uploadMaterial,
} from "./lib/api";
import {
  DEFAULT_VOICE_ID,
  SentenceSpeaker,
  TONE_OPTIONS,
  fetchServerVoices,
  stripPropBlocks,
  type VoiceOption,
  type VoiceSettings,
  type VoiceTone,
} from "./lib/voice";
import type {
  ChatTurn,
  CodeAnnotation,
  DeskActionPayload,
  DeskSession,
  DeskSubMode,
  DeskToolKind,
  GuideState,
  Student,
  ToolTraceItem,
  UploadedMaterial,
} from "./types/desk";

const DESK_ORDER: DeskToolKind[] = ["diagram", "code_lab", "scratchpad", "reference"];

function orderKinds(kinds: DeskToolKind[]): DeskToolKind[] {
  return [...kinds].sort((a, b) => DESK_ORDER.indexOf(a) - DESK_ORDER.indexOf(b));
}

const SESSION_STORAGE_KEY = "jazzy_hunch_voice_stage_v2";
const VOICE_STORAGE_KEY = "jazzy_hunch_doubao_voice_v1";
const VALID_TONES = new Set<string>(TONE_OPTIONS.map((t) => t.value));

function createEmptySession(title = "今天的学习", materialIds: number[] = []): DeskSession {
  return {
    id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    materialIds,
    messages: [],
    codeLab: {
      desk_action: "code_lab",
      title: "",
      language: "python",
      task: "",
      starter_code: "",
      code: "",
    },
    scratchpad: { desk_action: "scratchpad", title: "", prompt: "", notes: "" },
    diagram: { desk_action: "diagram", title: "", mermaid_code: "", caption: "" },
    reference: { desk_action: "reference", material_id: materialIds[0] ?? 0 },
    updatedAt: new Date().toISOString(),
  };
}

function loadSessions(): { sessions: DeskSession[]; activeId: string } {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { sessions?: DeskSession[]; activeId?: string };
      if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
        const activeId = parsed.sessions.some((s) => s.id === parsed.activeId)
          ? (parsed.activeId as string)
          : parsed.sessions[0].id;
        return { sessions: parsed.sessions, activeId };
      }
    }
  } catch {
    // 忽略异常本地数据
  }
  const first = createEmptySession();
  return { sessions: [first], activeId: first.id };
}

function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<VoiceSettings>;
      return {
        enabled: typeof p.enabled === "boolean" ? p.enabled : true,
        voiceId: typeof p.voiceId === "string" && p.voiceId ? p.voiceId : DEFAULT_VOICE_ID,
        rate: typeof p.rate === "number" ? Math.max(0.85, Math.min(1.3, p.rate)) : 1.0,
        tone: typeof p.tone === "string" && VALID_TONES.has(p.tone) ? (p.tone as VoiceTone) : "chat",
      };
    }
  } catch {
    // 忽略异常
  }
  return { enabled: true, voiceId: DEFAULT_VOICE_ID, rate: 1.0, tone: "chat" };
}

function nowTime(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

/**
 * 从 AI 当前回复中的 fenced block 自动抽出舞台道具：
 * - ```scratchpad -> 摊开草稿纸
 * - ```mermaid -> 摊开图解板
 * - ```python / js / ... -> 摊开可编辑代码板
 */
function extractPropFromMarkdown(raw: string): DeskActionPayload | null {
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null = null;
  let last: RegExpExecArray | null = null;
  while ((match = regex.exec(raw)) !== null) {
    last = match;
  }
  if (!last) return null;

  const lang = (last[1] || "text").trim().toLowerCase();
  const body = last[2].trim();
  if (!body) return null;

  if (lang === "scratchpad") {
    try {
      const obj = JSON.parse(body) as {
        title?: string;
        prompt?: string;
        starter_notes?: string;
      };
      return {
        desk_action: "scratchpad",
        title: obj.title || "随手草稿纸",
        prompt: obj.prompt || "写步骤或切到「画草图」演算，完事给小灵看。",
        starter_notes: obj.starter_notes || "",
      };
    } catch {
      return {
        desk_action: "scratchpad",
        title: "随手草稿纸",
        prompt: body,
        starter_notes: "",
      };
    }
  }

  if (lang === "mermaid") {
    return {
      desk_action: "diagram",
      title: "随手画的示意图",
      mermaid_code: body,
      caption: "",
    };
  }

  return {
    desk_action: "code_lab",
    title: "动手改这段代码",
    language: lang === "text" ? "python" : lang,
    task: "改好或补全后，点下方「写好了，你看看」。",
    starter_code: body,
  };
}

function extractAnnotationFromMarkdown(raw: string): CodeAnnotation | null {
  const regex = /```annotate\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null = null;
  let last: RegExpExecArray | null = null;
  while ((match = regex.exec(raw)) !== null) {
    last = match;
  }
  if (!last) return null;
  try {
    const obj = JSON.parse((last[1] ?? "").trim()) as {
      line?: number;
      message?: string;
      severity?: "error" | "warn" | "good";
    };
    if (typeof obj.line !== "number" || !obj.message) return null;
    const sev =
      obj.severity === "error" || obj.severity === "good" ? obj.severity : "warn";
    return {
      line: Math.max(1, Math.round(obj.line)),
      message: obj.message.trim().slice(0, 48),
      severity: sev,
    };
  } catch {
    return null;
  }
}

function buildHistoryPayload(history: ChatTurn[]): { role: "user" | "assistant"; content: string }[] {
  return history
    .filter((m) => !m.streaming && m.content.trim())
    .slice(-8)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 260),
    }));
}

export default function App() {
  const initial = useMemo(() => loadSessions(), []);
  const [sessions, setSessions] = useState<DeskSession[]>(initial.sessions);
  const [activeSessionId, setActiveSessionId] = useState<string>(initial.activeId);

  const [shelfOpen, setShelfOpen] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [demoMode, setDemoMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("demo") === "1";
  });
  const [openProps, setOpenProps] = useState<Partial<Record<DeskToolKind, DeskActionPayload>>>({});
  const [deskRects, setDeskRects] = useState<Record<string, DeskRect>>({});
  const openPropsRef = useRef(openProps);
  openPropsRef.current = openProps;

  // 真实后端共学状态：推导/自由模式 + 进度状态 + 实时代码批注与主动提醒
  const [subMode, setSubMode] = useState<DeskSubMode>("guided");
  const [guideState, setGuideState] = useState<GuideState | null>(null);
  const [codeAnnotation, setCodeAnnotation] = useState<CodeAnnotation | null>(null);
  const [proactiveEnabled, setProactiveEnabled] = useState(true);
  const [checkingCode, setCheckingCode] = useState(false);
  const [glance, setGlance] = useState<"center" | "desk">("center");
  const [nudge, setNudge] = useState<{
    text: string;
    hintText: string;
    annotation: CodeAnnotation | null;
    mood: VoiceTone;
  } | null>(null);

  const codeDraftRef = useRef("");
  const codeLangRef = useRef("python");
  const codeTaskRef = useRef("");
  const notesDraftRef = useRef("");
  const lastInspectedCodeRef = useRef("");
  const lastInspectAtRef = useRef(0);
  const deleteStreakRef = useRef(0);
  const idleTimerRef = useRef<number | null>(null);
  const glanceTimerRef = useRef<number | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const subModeRef = useRef(subMode);
  const proactiveRef = useRef(proactiveEnabled);
  subModeRef.current = subMode;
  proactiveRef.current = proactiveEnabled;

  const openPropPanel = useCallback((payload: DeskActionPayload, preserveDraft = false) => {
    const kind = payload.desk_action;
    if (kind === "code_lab" && !preserveDraft) {
      codeDraftRef.current = payload.starter_code ?? "";
      codeLangRef.current = payload.language || "python";
      codeTaskRef.current = payload.task || "";
      lastInspectedCodeRef.current = "";
      setCodeAnnotation(null);
      setNudge(null);
    } else if (kind === "scratchpad" && !preserveDraft) {
      notesDraftRef.current = payload.starter_notes ?? "";
    }
    const prev = openPropsRef.current;
    const next = { ...prev, [kind]: payload };
    openPropsRef.current = next;
    setOpenProps(next);
    // 绝不重置其他已拖放/缩放好的窗口位置与大小
    setDeskRects((prevRects) => ensureWindowRect(prevRects, kind));
  }, []);

  const clearDeskProps = useCallback(() => {
    setOpenProps({});
    openPropsRef.current = {};
    setGuideState(null);
    setCodeAnnotation(null);
    setNudge(null);
    codeDraftRef.current = "";
    codeTaskRef.current = "";
    notesDraftRef.current = "";
    lastInspectedCodeRef.current = "";
    inspectAbortRef.current?.abort();
    // 切换会话时仅隐藏当前已开内容，不清空各材料位置记忆
    setDeskRects((prev) => {
      const next: Record<string, DeskRect> = {};
      for (const [k, v] of Object.entries(prev)) {
        next[k] = { ...v, minimized: true };
      }
      return next;
    });
  }, []);

  const closePropPanel = useCallback((kind: DeskToolKind) => {
    if (kind === "code_lab") {
      codeDraftRef.current = "";
      codeTaskRef.current = "";
      lastInspectedCodeRef.current = "";
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      inspectAbortRef.current?.abort();
      setCodeAnnotation(null);
      setNudge(null);
    } else if (kind === "scratchpad") {
      notesDraftRef.current = "";
    }
    setOpenProps((prev) => {
      const copy = { ...prev };
      delete copy[kind];
      openPropsRef.current = copy;
      return copy;
    });
    // 保留该材料的坐标与尺寸，下次点击再展开仍回到老位置
    setDeskRects((prev) => {
      const cur = prev[kind];
      if (!cur) return prev;
      return { ...prev, [kind]: { ...cur, minimized: true } };
    });
  }, []);

  const minimizePropPanel = useCallback((kind: DeskToolKind) => {
    setDeskRects((prev) => {
      const cur = prev[kind];
      if (!cur) return prev;
      return { ...prev, [kind]: { ...cur, minimized: true } };
    });
  }, []);

  const togglePropPanel = useCallback(
    (kind: DeskToolKind, fallbackPayload: DeskActionPayload) => {
      if (openProps[kind] && !deskRects[kind]?.minimized) {
        setDeskRects((prev) => {
          const cur = prev[kind];
          if (!cur) return prev;
          return { ...prev, [kind]: { ...cur, minimized: true } };
        });
      } else {
        openPropPanel(openProps[kind] ?? fallbackPayload, Boolean(openProps[kind]));
      }
    },
    [deskRects, openPropPanel, openProps],
  );

  const tidyDeskPanels = useCallback(
    (boardW?: number) => {
      const visible = orderKinds(
        (Object.keys(openProps) as DeskToolKind[]).filter((k) => !deskRects[k]?.minimized),
      );
      if (visible.length === 0) return;
      setDeskRects((prev) => ({ ...prev, ...arrangeDeskRects(visible, boardW) }));
    },
    [deskRects, openProps],
  );

  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => loadVoiceSettings());
  const [companionMood, setCompanionMood] = useState<VoiceTone>(() => loadVoiceSettings().tone);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [streaming, setStreaming] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [currentStudent, setCurrentStudent] = useState<Student | null>(null);
  const [materials, setMaterials] = useState<UploadedMaterial[]>([]);
  const [backendOnline, setBackendOnline] = useState(false);

  const [typedText, setTypedText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const speakerRef = useRef<SentenceSpeaker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0],
    [sessions, activeSessionId],
  );

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    const duration = msg.length > 28 ? 6500 : 4600;
    noticeTimer.current = window.setTimeout(() => setNotice(null), duration);
  }, []);

  // 加载后端豆包 Seed-TTS 2.0 音色列表
  useEffect(() => {
    let cancelled = false;
    fetchServerVoices()
      .then((list) => {
        if (cancelled) return;
        setVoices(list);
        setVoiceSettings((prev) => {
          if (list.length > 0 && !list.some((v) => v.id === prev.voiceId)) {
            return { ...prev, voiceId: list[0].id };
          }
          return prev;
        });
      })
      .catch((err) => {
        if (!cancelled) {
          showNotice(`加载豆包音色失败：${err instanceof Error ? err.message : String(err)}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showNotice]);

  useEffect(() => {
    const speaker = new SentenceSpeaker(
      (isSpeaking) => setSpeaking(isSpeaking),
      (msg) => showNotice(msg),
    );
    speaker.updateSettings({ ...voiceSettings, tone: companionMood });
    speakerRef.current = speaker;
    return () => {
      speaker.stop();
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (glanceTimerRef.current) window.clearTimeout(glanceTimerRef.current);
      inspectAbortRef.current?.abort();
    };
  }, [showNotice]);

  useEffect(() => {
    speakerRef.current?.updateSettings({ ...voiceSettings, tone: companionMood });
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify(voiceSettings));
    } catch {
      // 忽略
    }
  }, [voiceSettings, companionMood]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const sanitized = sessions.map((s) => ({
          ...s,
          messages: s.messages.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
        }));
        localStorage.setItem(
          SESSION_STORAGE_KEY,
          JSON.stringify({ sessions: sanitized, activeId: activeSessionId }),
        );
      } catch {
        // 忽略
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [sessions, activeSessionId]);

  const updateSession = useCallback(
    (sessionId: string, updater: (s: DeskSession) => DeskSession) => {
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? updater(s) : s)));
    },
    [],
  );

  const syncBackend = useCallback(async () => {
    try {
      const list = await listStudents();
      setBackendOnline(true);
      setStudents(list);
      setCurrentStudent((prev) =>
        list.length === 0 ? null : list.find((s) => s.id === prev?.id) ?? list[0],
      );
    } catch {
      setBackendOnline(false);
      return;
    }
    try {
      setMaterials(await listMaterials());
    } catch {
      // 保留已有列表
    }
  }, []);

  useEffect(() => {
    void syncBackend();
  }, [syncBackend]);

  const ensureStudent = useCallback((): Student | null => {
    if (!backendOnline) {
      showNotice("后端暂未连接，请确认后端已启动。");
      return null;
    }
    if (!currentStudent) {
      setShelfOpen(true);
      showNotice("先在书架里告诉我你叫什么名字吧～");
      return null;
    }
    return currentStudent;
  }, [backendOnline, currentStudent, showNotice]);

  const speakAndStream = useCallback(
    async (opts: {
      session: DeskSession;
      prompt: string;
      visibleText?: string;
      extraMaterialIds?: number[];
      titleIfEmpty?: string;
    }) => {
      const student = ensureStudent();
      if (!student || streaming) return;

      speakerRef.current?.stop();
      inspectAbortRef.current?.abort();
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      setNudge(null);
      setVoiceMenuOpen(false);
      const targetId = opts.session.id;
      const mergedMatIds = Array.from(
        new Set([...opts.session.materialIds, ...(opts.extraMaterialIds ?? [])]),
      );

      const userTurn: ChatTurn = {
        id: `u_${Date.now()}`,
        role: "user",
        content: opts.visibleText ?? opts.prompt,
        createdAt: nowTime(),
      };
      const aiId = `a_${Date.now() + 1}`;
      const aiTurn: ChatTurn = {
        id: aiId,
        role: "assistant",
        content: "",
        streaming: true,
        tools: [],
        deskActions: [],
        createdAt: nowTime(),
      };

      const historyPayload = buildHistoryPayload(opts.session.messages);
      const codeSnapshot = codeDraftRef.current;
      const codeLangSnapshot = codeLangRef.current;
      const codeTaskSnapshot = codeTaskRef.current;
      const notesSnapshot = notesDraftRef.current;
      updateSession(targetId, (s) => ({
        ...s,
        title:
          s.messages.length === 0
            ? opts.titleIfEmpty ?? (opts.visibleText ?? opts.prompt).slice(0, 16)
            : s.title,
        materialIds: mergedMatIds,
        updatedAt: new Date().toISOString(),
        messages: [...s.messages, userTurn, aiTurn],
      }));

      setStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;
      let accText = "";
      let gotExplicitDeskAction = false;
      let gotExplicitAnnotation = false;
      let lastAutoPropKey = "";
      let lastAutoAnnKey = "";

      try {
        await streamChat({
          message: opts.prompt,
          studentId: student.id,
          materialIds: mergedMatIds,
          mode: subModeRef.current,
          history: historyPayload,
          currentCode: codeSnapshot,
          currentCodeLanguage: codeLangSnapshot,
          currentCodeTask: codeTaskSnapshot,
          currentNotes: notesSnapshot,
          signal: controller.signal,
          onEvent: (ev) => {
            if (ev.type === "tool_call") {
              const item: ToolTraceItem = {
                tool_call_id: ev.tool_call_id,
                tool_name: ev.tool_name,
                args: ev.args,
                status: "running",
              };
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === aiId ? { ...m, tools: [...(m.tools ?? []), item] } : m,
                ),
              }));
            } else if (ev.type === "tool_result") {
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === aiId
                    ? {
                        ...m,
                        tools: (m.tools ?? []).map((t) =>
                          t.tool_call_id === ev.tool_call_id
                            ? { ...t, status: ev.status, content: ev.content }
                            : t,
                        ),
                      }
                    : m,
                ),
              }));
            } else if (ev.type === "desk_action") {
              gotExplicitDeskAction = true;
              openPropPanel(ev.payload);
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === aiId
                    ? { ...m, deskActions: [...(m.deskActions ?? []), ev.payload] }
                    : m,
                ),
              }));
            } else if (ev.type === "code_annotation") {
              gotExplicitAnnotation = true;
              setCodeAnnotation(ev.annotation);
            } else if (ev.type === "guide_state") {
              setGuideState(ev.state);
              if (ev.state.mood) {
                setCompanionMood(ev.state.mood);
              }
            } else if (ev.type === "text_delta") {
              accText += ev.content;
              speakerRef.current?.pushDelta(ev.content);
              if (!gotExplicitDeskAction) {
                const autoProp = extractPropFromMarkdown(accText);
                if (autoProp) {
                  const propKey = JSON.stringify(autoProp);
                  if (propKey !== lastAutoPropKey) {
                    lastAutoPropKey = propKey;
                    openPropPanel(autoProp);
                  }
                }
              }
              if (!gotExplicitAnnotation) {
                const autoAnn = extractAnnotationFromMarkdown(accText);
                if (autoAnn) {
                  const annKey = JSON.stringify(autoAnn);
                  if (annKey !== lastAutoAnnKey) {
                    lastAutoAnnKey = annKey;
                    setCodeAnnotation(autoAnn);
                  }
                }
              }
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === aiId ? { ...m, content: m.content + ev.content } : m,
                ),
              }));
            } else if (ev.type === "error") {
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === aiId
                    ? { ...m, content: m.content || `刚刚走神了：${ev.content}`, streaming: false }
                    : m,
                ),
              }));
              showNotice(`回复出错：${ev.content}`);
            } else if (ev.type === "done") {
              speakerRef.current?.flush();
              if (!gotExplicitDeskAction) {
                const autoProp = extractPropFromMarkdown(accText);
                if (autoProp) {
                  const propKey = JSON.stringify(autoProp);
                  if (propKey !== lastAutoPropKey) {
                    lastAutoPropKey = propKey;
                    openPropPanel(autoProp);
                  }
                }
              }
              if (!gotExplicitAnnotation) {
                const autoAnn = extractAnnotationFromMarkdown(accText);
                if (autoAnn) {
                  const annKey = JSON.stringify(autoAnn);
                  if (annKey !== lastAutoAnnKey) {
                    lastAutoAnnKey = annKey;
                    setCodeAnnotation(autoAnn);
                  }
                }
              }
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === aiId ? { ...m, streaming: false } : m,
                ),
              }));
            }
          },
        });
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          const msg = err instanceof Error ? err.message : String(err);
          updateSession(targetId, (s) => ({
            ...s,
            messages: s.messages.map((m) =>
              m.id === aiId ? { ...m, content: m.content || `没连上：${msg}`, streaming: false } : m,
            ),
          }));
          showNotice(msg);
        }
      } finally {
        updateSession(targetId, (s) => ({
          ...s,
          messages: s.messages.map((m) => (m.id === aiId ? { ...m, streaming: false } : m)),
        }));
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [ensureStudent, openPropPanel, showNotice, streaming, updateSession],
  );

  const speakShortLine = useCallback(
    (text: string, mood: VoiceTone) => {
      if (!voiceSettings.enabled || !text.trim()) return;
      const sp = speakerRef.current;
      if (!sp) return;
      sp.stop();
      sp.updateSettings({ ...voiceSettings, tone: mood });
      sp.pushDelta(text);
      sp.flush();
    },
    [voiceSettings],
  );

  const runProactiveCodeCheck = useCallback(
    async (force = false) => {
      const code = codeDraftRef.current.trim();
      if (!backendOnline || streaming || checkingCode) return;
      if (!force) {
        if (subModeRef.current !== "free" || !proactiveRef.current) return;
        if (speaking) return;
        if (code.length < 12) return;
        if (code === lastInspectedCodeRef.current) return;
        if (Date.now() - lastInspectAtRef.current < 25_000) return;
      } else if (!code) {
        showNotice("先在代码框里写两行，小灵才能帮你瞄一眼哦～");
        return;
      }

      inspectAbortRef.current?.abort();
      const ctrl = new AbortController();
      inspectAbortRef.current = ctrl;
      lastInspectedCodeRef.current = code;
      lastInspectAtRef.current = Date.now();
      setCheckingCode(true);

      try {
        const lastAi = [...activeSession.messages].reverse().find((m) => m.role === "assistant");
        const recentCtx = lastAi ? stripPropBlocks(lastAi.content).slice(0, 180) : "";
        const res = await inspectCode({
          code: codeDraftRef.current,
          language: codeLangRef.current,
          task: codeTaskRef.current,
          recentContext: recentCtx,
          signal: ctrl.signal,
        });

        if (ctrl.signal.aborted) return;
        if (res.annotation) setCodeAnnotation(res.annotation);
        if (res.should_nudge && (res.nudge_text || res.hint_text)) {
          setCompanionMood(res.mood || "warm");
          if (res.all_good) {
            setNudge(null);
            const cheer = res.hint_text || res.nudge_text;
            showNotice(cheer);
            if (force) speakShortLine(cheer, "excited");
          } else {
            setNudge({
              text: res.nudge_text || "这行好像有点小状况，要不要给你个小提示？",
              hintText: res.hint_text || res.nudge_text,
              annotation: res.annotation,
              mood: res.mood || "warm",
            });
            if (force) speakShortLine(res.nudge_text || res.hint_text, res.mood || "warm");
          }
        } else if (force) {
          showNotice("目前看起来挺顺的，接着往下写就行～");
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError" && force) {
          showNotice(`看代码失败：${err instanceof Error ? err.message : String(err)}`);
        }
      } finally {
        if (inspectAbortRef.current === ctrl) inspectAbortRef.current = null;
        setCheckingCode(false);
      }
    },
    [activeSession.messages, backendOnline, checkingCode, showNotice, speaking, speakShortLine, streaming],
  );

  const handleEditorActivity = useCallback(
    (kind: "typing" | "delete" | "focus") => {
      setGlance("desk");
      if (glanceTimerRef.current) window.clearTimeout(glanceTimerRef.current);
      glanceTimerRef.current = window.setTimeout(() => setGlance("center"), 3200);

      if (kind !== "focus") {
        inspectAbortRef.current?.abort();
      }
      if (subModeRef.current !== "free" || !proactiveRef.current) return;

      if (kind === "delete") {
        deleteStreakRef.current += 1;
        if (deleteStreakRef.current >= 4) {
          deleteStreakRef.current = 0;
          void runProactiveCodeCheck(false);
        }
      } else if (kind === "typing") {
        deleteStreakRef.current = 0;
      }

      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        void runProactiveCodeCheck(false);
      }, 7500);
    },
    [runProactiveCodeCheck],
  );

  const { listening, interimText, handsFree, toggleMic, toggleHandsFree } =
    useVoiceConversation({
      busy: streaming || speaking,
      onFinalTranscript: (text) => {
        void speakAndStream({ session: activeSession, prompt: text });
      },
      onInterrupt: () => {
        speakerRef.current?.stop();
        if (streaming) abortRef.current?.abort();
      },
      onNotice: showNotice,
      onFallbackFocus: () => textInputRef.current?.focus(),
    });

  const handleSendTyped = () => {
    const trimmed = typedText.trim();
    if (!trimmed || streaming) return;
    setTypedText("");
    void speakAndStream({ session: activeSession, prompt: trimmed });
  };

  const startFromMaterial = (m: UploadedMaterial) => {
    const fresh = createEmptySession(`陪学：${m.filename}`, [m.material_id]);
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    clearDeskProps();
    setShelfOpen(false);
    void speakAndStream({
      session: fresh,
      prompt: `我带来了《${m.filename}》（资料 ID=${m.material_id}）。先用 get_student_message 认识我，再 read_material 读开头。像坐在对面的朋友一样先轻松打招呼开个小玩笑，再引出第 1 个核心点问我一句。`,
      visibleText: `嘿，陪我看看《${m.filename}》吧。`,
      extraMaterialIds: [m.material_id],
      titleIfEmpty: `陪学：${m.filename}`,
    });
  };

  const handleUploadFile = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await uploadMaterial(file);
      setMaterials((prev) => [
        uploaded,
        ...prev.filter((m) => m.material_id !== uploaded.material_id),
      ]);
      showNotice(`收好了《${uploaded.filename}》`);
      startFromMaterial(uploaded);
    } catch (err) {
      showNotice(`上传失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploading(false);
    }
  };

  const handleSubmitInlineCode = (code: string, language: string, title?: string) => {
    if (streaming) return;
    codeDraftRef.current = code;
    codeLangRef.current = language;
    if (title) codeTaskRef.current = title;
    setNudge(null);
    void speakAndStream({
      session: activeSession,
      prompt: `我改好了代码框里的 ${language} 代码${title ? `（${title}）` : ""}，请结合代码行号帮我看看哪里写得好、哪里有坑。若有问题用 annotate_code 圈出最关键的 1 行并反问提示我，别直接贴完答案。`,
      visibleText: `我改好这段 ${language} 代码了，你看看？`,
    });
  };

  const handleSubmitScratchpad = (notes: string, hasDrawing: boolean) => {
    if (streaming) return;
    const text = notes.trim();
    void speakAndStream({
      session: activeSession,
      prompt: `我在草稿纸上写了：\n${text || "（画了手写草图）"}${hasDrawing ? "\n（注：目前还没传草图图像，请先结合文字回应）" : ""}\n帮我看看思路顺不顺，有跳步就反问我。`,
      visibleText: text ? `草稿：${text.slice(0, 80)}` : "我画了草图，帮我理一下思路。",
    });
  };

  const handleAskDiagram = (code: string, title?: string) => {
    if (streaming) return;
    void speakAndStream({
      session: activeSession,
      prompt: `照着这张${title || "示意图"}：\n\`\`\`mermaid\n${code}\n\`\`\`\n用大白话按箭头给我讲一遍，讲完问我一句。`,
      visibleText: `照着这张图，用大白话讲一遍？`,
    });
  };

  const handleAskQuote = (quote: string, filename: string, materialId: number) => {
    if (streaming) return;
    void speakAndStream({
      session: activeSession,
      prompt: `《${filename}》里这句有点绕：\n“${quote}”\n帮我翻译成人话举个例子。`,
      visibleText: `这句没太懂：“${quote.slice(0, 50)}${quote.length > 50 ? "…" : ""}”`,
      extraMaterialIds: [materialId],
    });
  };

  // 当前这一拍展示：只取最新一轮AI口语正文（彻底剥掉代码/草稿/图块，不展示长篇聊天记录！）
  const lastAssistant = [...activeSession.messages].reverse().find((m) => m.role === "assistant");
  const currentSpokenText = lastAssistant?.content
    ? stripPropBlocks(lastAssistant.content)
    : "";
  const activeTools = lastAssistant?.tools ?? [];

  const orbMood: OrbMood = listening
    ? "listening"
    : speaking
      ? "speaking"
      : streaming
        ? "thinking"
        : "idle";

  const captionText = currentSpokenText
    ? currentSpokenText
    : lastAssistant?.streaming
      ? "我想一下怎么跟你唠…"
      : currentStudent
        ? `嗨，${currentStudent.name}，累了也可以先跟我瞎扯两句。`
        : "嗨，坐下来随便聊聊，顺便学点新东西。";

  const isEmpty = activeSession.messages.length === 0;

  return (
    <div className="min-h-screen flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUploadFile(f);
          e.target.value = "";
        }}
      />

      {/* 极简顶栏 */}
      <header className="sticky top-0 z-20 h-[54px] px-5 md:px-7 flex items-center justify-between bg-[#faf8f4]/80 backdrop-blur-md shrink-0">
        <button
          type="button"
          onClick={() => setShelfOpen(true)}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full hover:bg-[#efebe2] text-[13px] font-medium text-[#3b352c]"
        >
          <Library className="w-4 h-4 text-[#1b6fc2]" />
          <span>书架</span>
          <span
            className={`w-1.5 h-1.5 rounded-full ${backendOnline ? "bg-[#26c48c]" : "bg-[#e5a24a]"}`}
          />
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              speakerRef.current?.stop();
              setDemoMode((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-medium transition-colors ${
              demoMode
                ? "bg-[#fff3d6] text-[#9a6412] border border-[#edd096]"
                : "bg-white/85 hover:bg-white border border-[#e7e2d7] text-[#46515e]"
            }`}
            title="切换前端互动原型预览（假数据，不影响真实对话）"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{demoMode ? "真实对话" : "演示预览"}</span>
          </button>

          <button
            type="button"
            onClick={() => setVoiceMenuOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-medium transition-colors ${
              voiceSettings.enabled
                ? "bg-[#e8f4ef] text-[#0b6b4d] hover:bg-[#d8eee5]"
                : "bg-[#f0ece3] text-[#756b5d] hover:bg-[#e5dfd2]"
            }`}
            title="切换音色 / 语速 / 静音"
          >
            {voiceSettings.enabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span>换声音</span>
            <SlidersHorizontal className="w-3 h-3 opacity-70" />
          </button>

          <button
            type="button"
            onClick={() => setShelfOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full pl-1 pr-2.5 py-0.5 bg-white/85 hover:bg-white border border-[#e7e2d7] text-[12.5px] font-medium text-[#2c3846]"
          >
            <span className="w-5 h-5 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[10.5px] font-semibold flex items-center justify-center">
              {currentStudent ? currentStudent.name.slice(0, 1) : "+"}
            </span>
            <span>{currentStudent ? currentStudent.name : "建档"}</span>
          </button>
        </div>
      </header>

      <VoiceSettingsPopover
        open={voiceMenuOpen}
        onClose={() => setVoiceMenuOpen(false)}
        settings={voiceSettings}
        voices={voices}
        onChange={(patch) => {
          setVoiceSettings((prev) => ({ ...prev, ...patch }));
          if (patch.tone) setCompanionMood(patch.tone);
        }}
        onError={showNotice}
      />

      {notice && (
        <div className="fixed top-[62px] left-1/2 -translate-x-1/2 z-30 w-max max-w-[min(560px,calc(100vw-32px))] rounded-2xl bg-white/95 backdrop-blur-sm border border-[#e3ddd0] shadow-md px-4 py-2 text-[12.5px] leading-relaxed text-[#3a3328] text-center whitespace-normal break-words">
          {notice}
        </div>
      )}

      {demoMode ? (
        <DemoStage
          voiceSettings={voiceSettings}
          onNotice={showNotice}
        />
      ) : (
      /* 统一「左小灵贴身陪讲 · 右宽敞书桌」布局，一进来就是稳稳的共学画面 */
      <main
        className="flex-1 w-full"
        style={{
          backgroundImage: `radial-gradient(640px 360px at 18% 28%, ${EMOTION_META[companionMood].ambient}, transparent 70%)`,
        }}
      >
        {/* 精简副顶栏：手把手推导 / 自由书桌 + 实时进度点 */}
        <div className="w-full max-w-[1760px] mx-auto px-4 md:px-6 pt-2 pb-2 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-full bg-[#efeae0] p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => {
                setSubMode("guided");
                setNudge(null);
                if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
              }}
              className={`px-3 py-1 rounded-full font-medium transition-all ${
                subMode === "guided"
                  ? "bg-white text-[#1b6fc2] shadow-[0_2px_8px_-3px_rgba(20,40,60,0.2)]"
                  : "text-[#6b6254] hover:text-[#2a241c]"
              }`}
            >
              手把手推导
            </button>
            <button
              type="button"
              onClick={() => {
                setSubMode("free");
                setNudge(null);
              }}
              className={`px-3 py-1 rounded-full font-medium transition-all ${
                subMode === "free"
                  ? "bg-white text-[#1b6fc2] shadow-[0_2px_8px_-3px_rgba(20,40,60,0.2)]"
                  : "text-[#6b6254] hover:text-[#2a241c]"
              }`}
            >
              自由书桌
            </button>
          </div>

          {subMode === "guided" ? (
            <div className="flex items-center gap-2">
              {Array.from({ length: guideState?.total_steps ?? 5 }).map((_, idx) => {
                const stepNum = idx + 1;
                const current = guideState ? stepNum === guideState.step_index : stepNum === 1;
                const done = guideState
                  ? stepNum < guideState.step_index ||
                    (stepNum === guideState.step_index && guideState.understood)
                  : false;
                return (
                  <span key={stepNum} className="inline-flex items-center gap-1.5">
                    <span
                      className={`rounded-full transition-all duration-300 ${
                        current
                          ? "w-6 h-1.5 bg-[#1b6fc2]"
                          : done
                            ? "w-2 h-2 bg-[#26c48c]"
                            : "w-1.5 h-1.5 bg-[#d5cec0]"
                      }`}
                    />
                    {current && (
                      <span className="text-[12px] font-medium text-[#2c4057]">
                        {guideState
                          ? `${guideState.step_index}/${guideState.total_steps} · ${guideState.step_title}`
                          : "边聊边推 · 一步步讲透"}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          ) : (
            <span className="text-[11.5px] text-[#837766]">
              抓标题拖动 · 右下角缩放 · 写代码停顿或连删会轻声提醒
            </span>
          )}

          <span className="hidden sm:inline-block w-[88px]" aria-hidden />
        </div>

        <div className="w-full max-w-[1760px] mx-auto px-4 md:px-6 pt-2 pb-8 flex flex-col lg:flex-row items-start gap-5 lg:gap-6">
          {/* 左侧：小灵始终在视线平齐的位置陪你 */}
          <aside className="w-full lg:w-[320px] shrink-0 lg:sticky lg:top-[70px] flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="flex items-center gap-3 min-w-0">
                <CompanionOrb
                  mood={orbMood}
                  emotion={companionMood}
                  glance={glance}
                  size="sm"
                  hideText
                  onClick={() => {
                    if (speaking) speakerRef.current?.stop();
                    else toggleMic();
                  }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[14.5px] font-semibold text-[#1d2b3b]">小灵</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium transition-colors duration-300 ${EMOTION_META[companionMood].badge}`}
                    >
                      {EMOTION_META[companionMood].label}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#7c7466] truncate">
                    {activeTools.length > 0 && streaming
                      ? `正在${humanizeToolName(activeTools[activeTools.length - 1].tool_name)}…`
                      : listening
                        ? "我在听…"
                        : checkingCode
                          ? "正瞄着你刚写的代码…"
                          : streaming
                            ? "我想一下怎么讲…"
                            : speaking
                              ? "正在说给你听"
                              : glance === "desk"
                                ? "正瞄着你写的代码"
                                : handsFree
                                  ? "连麦中，说完自动发"
                                  : "就在你手边，随时开口"}
                  </p>
                </div>
              </div>
              {currentSpokenText && (
                <button
                  type="button"
                  onClick={() => {
                    if (speaking) speakerRef.current?.stop();
                    else {
                      speakerRef.current?.stop();
                      speakerRef.current?.pushDelta(currentSpokenText);
                      speakerRef.current?.flush();
                    }
                  }}
                  title={
                    voiceSettings.enabled
                      ? speaking
                        ? "停止朗读"
                        : "重听这句"
                      : "请先在右上角开启声音"
                  }
                  className="w-8 h-8 rounded-full bg-white/90 hover:bg-white border border-[#e6dfd2] text-[#1b6fc2] flex items-center justify-center shrink-0 transition-colors"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* AI 当前这一拍的说话白卡片 */}
            <div className="rounded-3xl bg-white/95 backdrop-blur-sm border border-[#e9e2d5] shadow-[0_14px_38px_-24px_rgba(24,36,52,0.22)] overflow-hidden">
              <div
                className="px-5 py-4 text-[15.5px] leading-[1.78] font-medium text-[#1c2a3a] whitespace-pre-line break-words transition-colors duration-500"
                style={{ borderLeft: `3.5px solid ${EMOTION_META[companionMood].accent}` }}
              >
                {renderInlineCaption(captionText)}
              </div>
              {subMode === "free" && nudge && (
                <div className="px-5 py-3 bg-[#fffaf0] border-t border-[#f0e4cd] space-y-2">
                  <p className="text-[12.5px] text-[#6d4b18] leading-relaxed">{nudge.text}</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCompanionMood(nudge.mood || "calm");
                        if (nudge.annotation) setCodeAnnotation(nudge.annotation);
                        showNotice(nudge.hintText);
                        speakShortLine(nudge.hintText, nudge.mood || "calm");
                        setNudge(null);
                      }}
                      className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-3 py-1 text-[11.5px] font-medium"
                    >
                      给个小提示
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNudge(null);
                        setProactiveEnabled(false);
                        setCompanionMood("warm");
                        showNotice("好咧，已切安静陪写；需要我再点右下「主动提醒」。");
                      }}
                      className="rounded-full bg-[#f3ede1] hover:bg-[#e8e0cf] text-[#6a5d47] px-3 py-1 text-[11.5px]"
                    >
                      先别管我
                    </button>
                  </div>
                </div>
              )}
              {(listening || handsFree) && (
                <div className="px-4 py-2 bg-[#f0f9fb] border-t border-[#d8eef2] flex items-center gap-2 text-[12px] text-[#0f6b79]">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      listening ? "bg-[#0f8b9d] animate-pulse" : "bg-[#26c48c]"
                    }`}
                  />
                  <span className="truncate">
                    {listening
                      ? interimText || "我在听呢，慢慢说…"
                      : speaking
                        ? "小灵说完会自动再听你接话"
                        : "连麦待命中，停一下就会继续听"}
                  </span>
                </div>
              )}
            </div>

            {/* 手把手推导快捷选项与「明白了继续」按钮 */}
            {subMode === "guided" && !isEmpty && (
              <div className="flex flex-wrap items-center gap-2">
                {guideState?.understood ? (
                  <>
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() =>
                        void speakAndStream({
                          session: activeSession,
                          prompt: "这一小步我明白了，接着带我走下一步吧！",
                          visibleText: "这步明白了，继续",
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white text-[13px] font-medium shadow-[0_10px_22px_-10px_rgba(27,111,194,0.65)] transition-all active:scale-[0.98] disabled:opacity-50"
                    >
                      这步明白了，继续
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() =>
                        void speakAndStream({
                          session: activeSession,
                          prompt: "等等，其实我还有点绕，再换个例子讲一遍这一步吧。",
                          visibleText: "再讲一遍",
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#e3ddd0] hover:border-[#1b6fc2] text-[12px] text-[#6d6253]"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      再讲一遍
                    </button>
                  </>
                ) : (
                  <>
                    {(guideState?.quick_choices ?? []).map((choice) => (
                      <button
                        key={choice}
                        type="button"
                        disabled={streaming}
                        onClick={() =>
                          void speakAndStream({
                            session: activeSession,
                            prompt: choice,
                          })
                        }
                        className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#f2f7fd] border border-[#dfd9cc] hover:border-[#1b6fc2] text-[12.5px] font-medium text-[#243446] shadow-[0_3px_10px_-6px_rgba(30,40,50,0.16)] transition-all active:scale-[0.98] disabled:opacity-50"
                      >
                        {choice}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() =>
                        void speakAndStream({
                          session: activeSession,
                          prompt: "我有点绕没听懂，换个更接地气的生活例子再讲一遍吧。",
                          visibleText: "有点绕，换个讲法",
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#fdf6ea] hover:bg-[#faecd3] border border-[#edd9b4] text-[12px] text-[#8a5e18] transition-colors disabled:opacity-50"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      有点绕，换个讲法
                    </button>
                  </>
                )}
              </div>
            )}

            {/* 主交互：开口说话 + 连续连麦 */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMic}
                title={listening ? "点击结束说话" : "点击开口说话（说完自动发）"}
                className={[
                  "flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-full text-[13px] font-medium transition-all shadow-[0_8px_18px_-10px_rgba(27,111,194,0.6)] active:scale-[0.98]",
                  listening
                    ? "bg-[#0f8b9d] text-white ring-4 ring-[#0f8b9d]/20"
                    : "bg-[#1b6fc2] hover:bg-[#145ca3] text-white",
                ].join(" ")}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{listening ? "正在听，点我停" : "开口说话"}</span>
              </button>
              <button
                type="button"
                onClick={toggleHandsFree}
                title={
                  handsFree
                    ? "挂断连麦（关闭自动接麦）"
                    : "开启连麦：说完自动发，小灵说完自动再听"
                }
                className={[
                  "inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-[12.5px] font-medium border transition-all active:scale-[0.98] shrink-0",
                  handsFree
                    ? "bg-[#e6f8f0] border-[#9be2c5] text-[#0c714d]"
                    : "bg-white hover:bg-[#f5f8fc] border-[#dfd9cc] text-[#35404d]",
                ].join(" ")}
              >
                {handsFree ? (
                  <PhoneOff className="w-3.5 h-3.5" />
                ) : (
                  <PhoneCall className="w-3.5 h-3.5 text-[#1b6fc2]" />
                )}
                <span>{handsFree ? "挂断连麦" : "连麦"}</span>
              </button>
            </div>

            {/* 输入栏 */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendTyped();
              }}
              className="w-full flex items-center gap-1.5 rounded-full bg-white border border-[#e2dbd0] pl-4 pr-1.5 py-1.5 shadow-[0_8px_22px_-16px_rgba(24,36,50,0.22)] focus-within:ring-2 focus-within:ring-[#1b6fc2]/22"
            >
              <input
                ref={textInputRef}
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder="不方便说话？直接在这接一句…"
                className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none placeholder:text-[#988f80]"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    speakerRef.current?.stop();
                  }}
                  className="w-8 h-8 rounded-full bg-[#c45443] text-white flex items-center justify-center shrink-0"
                  title="打断"
                >
                  <Square className="w-3 h-3 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!typedText.trim()}
                  className="w-8 h-8 rounded-full bg-[#eef2f6] enabled:bg-[#1b6fc2] enabled:text-white text-[#9aa8b6] flex items-center justify-center shrink-0 transition-colors"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </form>
          </aside>

          {/* 右侧：四种材料均可自由拖动、缩放、最小化停靠 */}
          <section className="flex-1 min-w-0 w-full space-y-3">
            <DeskBoard
              items={orderKinds(Object.keys(openProps) as DeskToolKind[]).map((kind): DeskWindowItem => {
                const prop = openProps[kind]!;
                if (prop.desk_action === "scratchpad") {
                  return {
                    id: kind,
                    label: prop.title || "随手草稿纸",
                    icon: <PenTool className="w-3.5 h-3.5 shrink-0" />,
                    tone: "warm",
                    minW: 260,
                    minH: 200,
                    content: (
                      <InlineScratchBlock
                        prompt={prop.prompt}
                        starterNotes={prop.starter_notes}
                        streaming={streaming}
                        onNotesChange={(val) => {
                          notesDraftRef.current = val;
                        }}
                        onSubmit={handleSubmitScratchpad}
                      />
                    ),
                  };
                }
                if (prop.desk_action === "code_lab") {
                  return {
                    id: kind,
                    label: prop.title || "练习写代码",
                    icon: <Code2 className="w-3.5 h-3.5 shrink-0" />,
                    tone: "dark",
                    minW: 320,
                    minH: 230,
                    content: (
                      <InlineCodeBlock
                        initialCode={prop.starter_code}
                        language={prop.language}
                        task={prop.task}
                        fillHeight
                        streaming={streaming}
                        annotation={codeAnnotation}
                        onCodeChange={(next) => {
                          codeDraftRef.current = next;
                        }}
                        onActivity={handleEditorActivity}
                        onSubmitCode={handleSubmitInlineCode}
                      />
                    ),
                  };
                }
                if (prop.desk_action === "diagram") {
                  return {
                    id: kind,
                    label: prop.title || "随手画的示意图",
                    icon: <GitBranch className="w-3.5 h-3.5 shrink-0" />,
                    tone: "light",
                    minW: 280,
                    minH: 170,
                    content: (
                      <InlineMermaidBlock
                        mermaidCode={prop.mermaid_code}
                        caption={prop.caption}
                        compact
                        streaming={streaming}
                        onAskDiagram={handleAskDiagram}
                      />
                    ),
                  };
                }
                return {
                  id: kind,
                  label: prop.filename ? `《${prop.filename}》` : `资料 #${prop.material_id}`,
                  icon: <FileText className="w-3.5 h-3.5 shrink-0" />,
                  tone: "blue",
                  minW: 260,
                  minH: 180,
                  content: (
                    <InlineRefBlock
                      materialId={prop.material_id}
                      filename={prop.filename}
                      heading={prop.heading}
                      excerpt={prop.excerpt}
                      highlightNote={prop.highlight_note}
                      onAskQuote={handleAskQuote}
                    />
                  ),
                };
              })}
              rects={deskRects}
              railItems={(
                [
                  {
                    kind: "code_lab" as DeskToolKind,
                    label: "代码框",
                    icon: Code2,
                    fallback: {
                      desk_action: "code_lab" as const,
                      title: "练习写代码",
                      language: "python",
                      task: "输入字母或 . 自动弹出函数提示；写完点「写好了，你看看」或按 Ctrl+Enter。",
                      starter_code: "",
                    },
                  },
                  {
                    kind: "scratchpad" as DeskToolKind,
                    label: "草稿纸",
                    icon: PenTool,
                    fallback: {
                      desk_action: "scratchpad" as const,
                      title: "随手草稿纸",
                      prompt: "写推导或切「画草图」涂画，弄完递给小灵看。",
                      starter_notes: "",
                    },
                  },
                  {
                    kind: "diagram" as DeskToolKind,
                    label: "示意图",
                    icon: GitBranch,
                    fallback: {
                      desk_action: "diagram" as const,
                      title: "随手示意图",
                      mermaid_code: "flowchart LR\n  A[\"想法\"] --> B[\"草稿\"] --> C[\"代码\"]",
                      caption: "让小灵画图时会自动更新到这里。",
                    },
                  },
                  {
                    kind: "reference" as DeskToolKind,
                    label: "参考原文",
                    icon: FileText,
                    fallback: {
                      desk_action: "reference" as const,
                      material_id: materials[0]?.material_id ?? 0,
                      filename: materials[0]?.filename ?? "暂未上传资料",
                      excerpt:
                        materials.length === 0
                          ? "先在书架上传一份资料，就能摊在这里对着看。"
                          : undefined,
                    },
                  },
                ]
              ).map(({ kind, label, icon: Icon, fallback }): DeskRailEntry => {
                const isOpen = Boolean(openProps[kind]);
                const isMin = isOpen && Boolean(deskRects[kind]?.minimized);
                return {
                  id: kind,
                  label,
                  icon: <Icon className="w-4 h-4" />,
                  status: isOpen ? (isMin ? "minimized" : "open") : "closed",
                  onClick: () => togglePropPanel(kind, fallback),
                };
              })}
              onTidy={tidyDeskPanels}
              onChangeRects={setDeskRects}
              onCloseItem={(id) => closePropPanel(id as DeskToolKind)}
              onMinimizeItem={(id) => minimizePropPanel(id as DeskToolKind)}
              emptyState={
                <div className="w-full rounded-3xl border border-dashed border-[#dfd7c8] bg-white/50 min-h-[340px] p-8 flex flex-col items-center justify-center text-center gap-4">
                  <div className="space-y-1.5 max-w-[380px]">
                    <p className="text-[14.5px] font-medium text-[#3b3429]">
                      {isEmpty ? "书桌已经铺好啦" : "桌面上暂时空着"}
                    </p>
                    <p className="text-[12.5px] leading-relaxed text-[#827868]">
                      {isEmpty
                        ? "点右侧材料栏随时摊开代码框、草稿纸、示意图或参考原文；拖到哪儿、缩多大都会记住。"
                        : "继续跟左边的小灵聊，或者随时点右侧栏把材料掀回桌面。"}
                    </p>
                  </div>
                  {isEmpty && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#e3ddd2] hover:border-[#1b6fc2] text-[12.5px] text-[#1b6fc2] font-medium"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploading ? "上传中…" : "递份资料开聊"}
                      </button>
                      {materials.slice(0, 3).map((m) => (
                        <button
                          key={m.material_id}
                          type="button"
                          onClick={() => startFromMaterial(m)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#e3ddd2] hover:border-[#1b6fc2] text-[12.5px] text-[#35404d]"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#1b6fc2]" />
                          陪我聊《{m.filename}》
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              }
            />

            {/* 底部仅留轻交互链接（4 种材料已全部停靠在右侧栏） */}
            {(!isEmpty || Boolean(openProps.code_lab)) && (
              <div className="flex flex-wrap items-center justify-end gap-3 px-1 text-[12px] text-[#7a7060]">
                {Boolean(openProps.code_lab) && (
                  <button
                    type="button"
                    disabled={checkingCode || streaming}
                    onClick={() => void runProactiveCodeCheck(true)}
                    className="inline-flex items-center gap-1 text-[#b86f18] hover:underline font-medium disabled:opacity-50"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {checkingCode ? "正瞄代码…" : "看一眼代码"}
                  </button>
                )}
                {subMode === "free" && (
                  <button
                    type="button"
                    onClick={() => {
                      setProactiveEnabled((v) => {
                        const next = !v;
                        if (!next) {
                          setNudge(null);
                          if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
                          inspectAbortRef.current?.abort();
                          showNotice("已切到安静陪写，停笔不再主动提醒。");
                        } else {
                          showNotice("已开启主动提醒，停笔或连删时会轻声瞄一眼代码。");
                        }
                        return next;
                      });
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#1b6fc2]"
                  >
                    {proactiveEnabled ? (
                      <Bell className="w-3.5 h-3.5" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5" />
                    )}
                    {proactiveEnabled ? "主动提醒" : "安静陪写"}
                  </button>
                )}
                {!isEmpty && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void speakAndStream({
                          session: activeSession,
                          prompt: "歇口气，讲个跟刚才话题有关的小笑话或轻松家常吧。",
                          visibleText: "讲个笑话歇口气",
                        })
                      }
                      className="hover:text-[#1b6fc2]"
                    >
                      讲个笑话
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void speakAndStream({
                          session: activeSession,
                          prompt: "给我出个小场景考考我刚才这点，别给答案。",
                          visibleText: "考考我",
                        })
                      }
                      className="hover:text-[#1b6fc2]"
                    >
                      考考我
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecapOpen(true)}
                      className="inline-flex items-center gap-1 hover:text-[#1b6fc2]"
                    >
                      <History className="w-3.5 h-3.5" />
                      看一眼刚才
                    </button>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
      )}

      {/* 默认彻底隐藏的轻量回顾抽屉（仅你主动点「看一眼刚才」才展开） */}
      {recapOpen && (
        <>
          <div
            onClick={() => setRecapOpen(false)}
            className="fixed inset-0 z-40 bg-[#182430]/18 backdrop-blur-[1px]"
          />
          <aside className="fixed inset-y-0 right-0 z-50 w-[min(420px,100vw)] bg-[#faf9f6] border-l border-[#e8e4db] shadow-[-12px_0_32px_-18px_rgba(20,30,40,0.2)] flex flex-col">
            <div className="h-[54px] px-5 border-b border-[#ece7dc] flex items-center justify-between">
              <span className="text-[14px] font-semibold text-[#1f2d3d]">刚才聊了啥</span>
              <button
                type="button"
                onClick={() => setRecapOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#efebe1] text-[#6b6254]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-5">
              {activeSession.messages.map((msg) =>
                msg.role === "user" ? (
                  <div
                    key={msg.id}
                    className="pl-3.5 border-l-2 border-[#d9d0be] text-[13.5px] text-[#6b6152] italic"
                  >
                    {msg.content}
                  </div>
                ) : (
                  <div key={msg.id} className="space-y-1.5">
                    <LivingJournalEntry
                      content={msg.content}
                      streaming={Boolean(msg.streaming)}
                      onSubmitCode={handleSubmitInlineCode}
                      onAskDiagram={handleAskDiagram}
                    />
                  </div>
                ),
              )}
            </div>
          </aside>
        </>
      )}

      <BookShelfDrawer
        open={shelfOpen}
        onClose={() => setShelfOpen(false)}
        sessions={sessions}
        activeSessionId={activeSession.id}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          clearDeskProps();
          setShelfOpen(false);
        }}
        onNewSession={() => {
          const fresh = createEmptySession();
          setSessions((prev) => [fresh, ...prev]);
          setActiveSessionId(fresh.id);
          clearDeskProps();
          setShelfOpen(false);
        }}
        onDeleteSession={(id) => {
          setSessions((prev) => {
            const rest = prev.filter((s) => s.id !== id);
            if (rest.length === 0) {
              const fresh = createEmptySession();
              setActiveSessionId(fresh.id);
              return [fresh];
            }
            if (id === activeSessionId) setActiveSessionId(rest[0].id);
            return rest;
          });
          clearDeskProps();
        }}
        materials={materials}
        uploading={uploading}
        onUploadClick={() => fileInputRef.current?.click()}
        onStartFromMaterial={startFromMaterial}
        onPinMaterial={(m) => {
          setShelfOpen(false);
          openPropPanel({
            desk_action: "reference",
            material_id: m.material_id,
            filename: m.filename,
          });
        }}
        students={students}
        currentStudent={currentStudent}
        backendOnline={backendOnline}
        onSelectStudent={(st) => {
          setCurrentStudent(st);
          showNotice(`好咧，${st.name}，接着聊。`);
        }}
        onCreateStudent={async (name, style) => {
          const created = await createStudent(name, style);
          setStudents((prev) => [created, ...prev]);
          setCurrentStudent(created);
          showNotice(`认识你了，${created.name}～`);
        }}
        onDeleteStudent={async (id) => {
          await deleteStudent(id);
          setStudents((prev) => {
            const next = prev.filter((s) => s.id !== id);
            if (currentStudent?.id === id) setCurrentStudent(next[0] ?? null);
            return next;
          });
        }}
      />
    </div>
  );
}
