import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Code2,
  FileText,
  GitBranch,
  History,
  LayoutGrid,
  Library,
  Mic,
  MicOff,
  PenTool,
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
import {
  createStudent,
  deleteStudent,
  humanizeToolName,
  listMaterials,
  listStudents,
  streamChat,
  uploadMaterial,
} from "./lib/api";
import {
  DEFAULT_VOICE_ID,
  SentenceSpeaker,
  TONE_OPTIONS,
  createSpeechRecognizer,
  fetchServerVoices,
  getSpeechRecognitionStatus,
  stripPropBlocks,
  type VoiceOption,
  type VoiceSettings,
  type VoiceTone,
} from "./lib/voice";
import type {
  ChatTurn,
  DeskActionPayload,
  DeskSession,
  DeskToolKind,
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

function buildPersonaPrompt(history: ChatTurn[], userText: string): string {
  const guide = [
    "[相处方式提示：像坐在我对面的老朋友兼私教一样说话，轻松有人情味，可以开个小玩笑、唠句家常；",
    "重要：这是语音陪聊，不是写文章！每次只说 1~2 个短句（总共尽量 25~55 字），只抛一个点、一个小包袱或一个小问题，说完就停下来等我接话；",
    "千万别把“讲笑话+讲道理+追问”全挤在一段里，也别连写好几段，别列长篇大纲。",
    "因为正文会直接语音念出来：口语里不要放表情包/emoji，不要直接写带下划线或反引号的代码名（要提就用大白话称呼，具体代码放代码块里），",
    "多用短句和“，”“。”“？”“……”留出自然停顿和语气起伏，别一口气写长难句或堆满破折号。",
    "需要我动手写代码时直接输出 ```python 代码块；需要画图时输出 ```mermaid 代码块；",
    "需要我在草稿纸上演算/画草图时输出 ```scratchpad 块（正文写题目提示即可）。",
    "系统会自动把它们摆到我眼前，你嘴上不用把代码或草稿内容重复念一遍。]",
  ].join("");

  const recent = history
    .filter((m) => !m.streaming && m.content.trim())
    .slice(-8)
    .map((m) => `${m.role === "user" ? "我" : "你"}：${m.content.trim().slice(0, 260)}`);

  if (recent.length === 0) return `${guide}\n\n${userText}`;
  return `${guide}\n\n刚才聊到：\n${recent.join("\n\n")}\n\n---\n我刚刚说：\n${userText}`;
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

  const openPropPanel = useCallback((payload: DeskActionPayload) => {
    const kind = payload.desk_action;
    const prev = openPropsRef.current;
    const exists = Boolean(prev[kind]);
    const next = { ...prev, [kind]: payload };
    openPropsRef.current = next;
    const ids = orderKinds(Object.keys(next) as DeskToolKind[]);
    setOpenProps(next);
    setDeskRects((prevRects) => {
      if (exists && prevRects[kind]) {
        const maxZ = Math.max(1, ...Object.values(prevRects).map((r) => r.z));
        return {
          ...prevRects,
          [kind]: { ...prevRects[kind], minimized: false, z: maxZ + 1 },
        };
      }
      return arrangeDeskRects(ids);
    });
  }, []);

  const clearDeskProps = useCallback(() => {
    setOpenProps({});
    setDeskRects({});
  }, []);

  const closePropPanel = useCallback((kind: DeskToolKind) => {
    setOpenProps((prev) => {
      const copy = { ...prev };
      delete copy[kind];
      return copy;
    });
    setDeskRects((prev) => {
      const copy = { ...prev };
      delete copy[kind];
      return copy;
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
      if (openProps[kind]) {
        setDeskRects((prev) => {
          const cur = prev[kind];
          if (!cur) return prev;
          const maxZ = Math.max(1, ...Object.values(prev).map((r) => r.z));
          return {
            ...prev,
            [kind]: { ...cur, minimized: !cur.minimized, z: cur.minimized ? maxZ + 1 : cur.z },
          };
        });
      } else {
        openPropPanel(fallbackPayload);
      }
    },
    [openPropPanel, openProps],
  );

  const tidyDeskPanels = useCallback(() => {
    const visible = orderKinds(
      (Object.keys(openProps) as DeskToolKind[]).filter((k) => !deskRects[k]?.minimized),
    );
    if (visible.length === 0) return;
    setDeskRects((prev) => ({ ...prev, ...arrangeDeskRects(visible) }));
  }, [deskRects, openProps]);

  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => loadVoiceSettings());
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [streaming, setStreaming] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [currentStudent, setCurrentStudent] = useState<Student | null>(null);
  const [materials, setMaterials] = useState<UploadedMaterial[]>([]);
  const [backendOnline, setBackendOnline] = useState(false);

  const [typedText, setTypedText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const speakerRef = useRef<SentenceSpeaker | null>(null);
  const recogRef = useRef<ReturnType<typeof createSpeechRecognizer>>(null);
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
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4600);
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
    speaker.updateSettings(voiceSettings);
    speakerRef.current = speaker;
    return () => speaker.stop();
  }, [showNotice]);

  useEffect(() => {
    speakerRef.current?.updateSettings(voiceSettings);
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify(voiceSettings));
    } catch {
      // 忽略
    }
  }, [voiceSettings]);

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

      const fullPrompt = buildPersonaPrompt(opts.session.messages, opts.prompt);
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

      try {
        await streamChat({
          message: fullPrompt,
          studentId: student.id,
          materialIds: mergedMatIds,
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
            } else if (ev.type === "text_delta") {
              accText += ev.content;
              speakerRef.current?.pushDelta(ev.content);
              if (!gotExplicitDeskAction) {
                const autoProp = extractPropFromMarkdown(accText);
                if (autoProp) openPropPanel(autoProp);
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
                if (autoProp) openPropPanel(autoProp);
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
    [ensureStudent, showNotice, streaming, updateSession],
  );

  const toggleMic = () => {
    if (listening) {
      recogRef.current?.stop();
      setListening(false);
      setInterimText("");
      return;
    }

    const status = getSpeechRecognitionStatus();
    if (!status.available) {
      showNotice(status.reason ?? "当前环境暂不支持语音输入，已切到打字");
      textInputRef.current?.focus();
      return;
    }

    speakerRef.current?.stop();
    if (streaming) abortRef.current?.abort();

    const recog = createSpeechRecognizer({
      onTranscript: (text, isFinal) => {
        if (isFinal) {
          setInterimText("");
          setListening(false);
          void speakAndStream({ session: activeSession, prompt: text });
        } else {
          setInterimText(text);
        }
      },
      onError: (msg) => {
        setListening(false);
        setInterimText("");
        showNotice(msg);
      },
      onEnd: () => setListening(false),
    });
    if (!recog) return;
    recogRef.current = recog;
    setListening(true);
    setInterimText("");
    try {
      recog.start();
    } catch {
      setListening(false);
    }
  };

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
    void speakAndStream({
      session: activeSession,
      prompt: `我在代码框里改好了这段 ${language} 代码${title ? `（${title}）` : ""}：\n\`\`\`${language}\n${code}\n\`\`\`\n请用轻松口语点评哪里写得好、哪里有坑；如果有 bug 先反问提示我，别直接贴完答案。`,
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

  const captionText = listening
    ? interimText || "我在听呢，慢慢说…"
    : currentSpokenText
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
        onChange={(patch) => setVoiceSettings((prev) => ({ ...prev, ...patch }))}
        onError={showNotice}
      />

      {notice && (
        <div className="fixed top-[62px] left-1/2 -translate-x-1/2 z-30 max-w-[90vw] rounded-full bg-white border border-[#e3ddd0] shadow-md px-4 py-1.5 text-[12.5px] text-[#3a3328] text-center">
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
          backgroundImage: `radial-gradient(640px 360px at 18% 28%, ${EMOTION_META[voiceSettings.tone].ambient}, transparent 70%)`,
        }}
      >
        <div className="w-full max-w-[1240px] mx-auto px-5 md:px-8 pt-6 pb-8 flex flex-col lg:flex-row items-start gap-6 lg:gap-8">
          {/* 左侧：小灵始终在视线平齐的位置陪你 */}
          <aside className="w-full lg:w-[356px] shrink-0 lg:sticky lg:top-[76px] flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="flex items-center gap-3 min-w-0">
                <CompanionOrb
                  mood={orbMood}
                  emotion={voiceSettings.tone}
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
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${EMOTION_META[voiceSettings.tone].badge}`}
                    >
                      {EMOTION_META[voiceSettings.tone].label}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#7c7466] truncate">
                    {activeTools.length > 0 && streaming
                      ? `正在${humanizeToolName(activeTools[activeTools.length - 1].tool_name)}…`
                      : listening
                        ? "我在听…"
                        : streaming
                          ? "我想一下怎么讲…"
                          : speaking
                            ? "正在说给你听"
                            : "就在你手边，随时开口"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleMic}
                title={listening ? "说完点我" : "开口说话"}
                className={[
                  "w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all shadow-sm active:scale-95",
                  listening
                    ? "bg-[#0f8b9d] text-white"
                    : "bg-[#1b6fc2] hover:bg-[#145ca3] text-white",
                ].join(" ")}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>

            {/* AI 当前这一拍的说话白卡片 */}
            <div className="rounded-3xl bg-white/95 backdrop-blur-sm border border-[#e9e2d5] shadow-[0_14px_38px_-24px_rgba(24,36,52,0.22)] overflow-hidden">
              <div
                className="px-5 py-4 text-[15.5px] leading-[1.78] font-medium text-[#1c2a3a] whitespace-pre-line break-words transition-colors duration-500"
                style={{ borderLeft: `3.5px solid ${EMOTION_META[voiceSettings.tone].accent}` }}
              >
                {renderInlineCaption(captionText)}
              </div>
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
                        ? "递份资料开聊，或者把代码框、草稿纸、示意图摊在桌上随意拖动、缩放和停靠。"
                        : "继续跟左边的小灵聊，或者随时点下面把材料掀回桌面。"}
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
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openPropPanel({
                          desk_action: "code_lab",
                          title: "练习写代码",
                          language: "python",
                          task: "输入字母或 . 自动弹出函数提示；写完点「写好了，你看看」或按 Ctrl+Enter。",
                          starter_code: "",
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#e3ddd2] hover:border-[#1b6fc2] text-[12.5px] text-[#35404d]"
                    >
                      <Code2 className="w-3.5 h-3.5 text-[#1b6fc2]" />
                      打开代码编辑器
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openPropPanel({
                          desk_action: "scratchpad",
                          title: "随手草稿纸",
                          prompt: "写推导或切「画草图」涂画，弄完递给小灵看。",
                          starter_notes: "",
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#e3ddd2] hover:border-[#1b6fc2] text-[12.5px] text-[#35404d]"
                    >
                      <PenTool className="w-3.5 h-3.5 text-[#1b6fc2]" />
                      要张草稿纸
                    </button>
                  </div>
                </div>
              }
            />

            {/* 书桌底部托盘：四种材料状态 + 一键整理 + 轻松交互 */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-1 text-[12px] text-[#7a7060]">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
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
                        excerpt: materials.length === 0 ? "先在书架上传一份资料，就能摊在这里对着看。" : undefined,
                      },
                    },
                  ]
                ).map(({ kind, label, icon: Icon, fallback }) => {
                  const isOpen = Boolean(openProps[kind]);
                  const isMin = isOpen && Boolean(deskRects[kind]?.minimized);
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => togglePropPanel(kind, fallback)}
                      title={isMin ? "点击恢复展开" : isOpen ? "点击缩小到托盘" : "点击摊开到书桌"}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-all border ${
                        isOpen && !isMin
                          ? "bg-[#eaf3fc] border-[#c4def7] text-[#145ca3] font-medium"
                          : isMin
                            ? "bg-[#fff6e3] border-[#eed7a9] text-[#8c6018]"
                            : "bg-white/70 border-[#e5dfd3] hover:border-[#1b6fc2]/50 text-[#5d5446]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                      {isMin && <span className="text-[10px] opacity-85">已缩小</span>}
                    </button>
                  );
                })}

                {(Object.keys(openProps) as DeskToolKind[]).some((k) => !deskRects[k]?.minimized) && (
                  <button
                    type="button"
                    onClick={tidyDeskPanels}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full hover:bg-[#efebe2] text-[#6d6252]"
                    title="把展开的材料自动排成整齐不重叠的布局"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    一键整理
                  </button>
                )}
              </div>

              {!isEmpty && (
                <div className="flex flex-wrap items-center gap-3">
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
                </div>
              )}
            </div>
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
