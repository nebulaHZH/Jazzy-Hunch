import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  FileText,
  Library,
  Mic,
  MicOff,
  PenTool,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BookShelfDrawer } from "./components/BookShelfDrawer";
import { CompanionOrb, type OrbMood } from "./components/CompanionOrb";
import {
  InlineCodeBlock,
  InlineMermaidBlock,
  InlineRefBlock,
  InlineScratchBlock,
  LivingJournalEntry,
} from "./components/InlineBlocks";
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
  SentenceSpeaker,
  cleanForSpeech,
  createSpeechRecognizer,
  getSpeechRecognitionStatus,
} from "./lib/voice";
import type {
  ChatTurn,
  DeskActionPayload,
  DeskSession,
  Student,
  ToolTraceItem,
  UploadedMaterial,
} from "./types/desk";

const STORAGE_KEY = "jazzy_hunch_voice_journal_v1";

function createEmptySession(title = "今天的手账", materialIds: number[] = []): DeskSession {
  return {
    id: `j_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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
    const raw = localStorage.getItem(STORAGE_KEY);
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

function nowTime(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function extractLastSentence(raw: string): string {
  const clean = cleanForSpeech(raw);
  if (!clean) return "";
  const parts = clean.split(/(?<=[。！？；])/).map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1]?.slice(0, 72) ?? clean.slice(-72);
}

function buildPersonaPrompt(history: ChatTurn[], userText: string): string {
  const personaGuide = [
    "[相处方式提示：像坐在我对面的老朋友兼私教一样说话，有烟火气、会开个小玩笑或唠句家常；",
    "每次尽量说短一点（2~4句，方便我听语音），别甩长篇清单；讲到要写代码/画图时直接给我可改的代码块或 ```mermaid 图；讲完顺嘴问我一句或接个梗。]",
  ].join("");

  const recent = history
    .filter((m) => !m.streaming && m.content.trim())
    .slice(-10)
    .map((m) => `${m.role === "user" ? "我" : "你"}：${m.content.trim().slice(0, 700)}`);

  if (recent.length === 0) return `${personaGuide}\n\n${userText}`;
  return `${personaGuide}\n\n刚才聊到：\n${recent.join("\n\n")}\n\n---\n我刚刚说：\n${userText}`;
}

export default function App() {
  const initial = useMemo(() => loadSessions(), []);
  const [sessions, setSessions] = useState<DeskSession[]>(initial.sessions);
  const [activeSessionId, setActiveSessionId] = useState(initial.activeId);

  const [shelfOpen, setShelfOpen] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [streaming, setStreaming] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [currentStudent, setCurrentStudent] = useState<Student | null>(null);
  const [materials, setMaterials] = useState<UploadedMaterial[]>([]);
  const [backendOnline, setBackendOnline] = useState(false);

  const [typedText, setTypedText] = useState("");
  const [topicDraft, setTopicDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const speakerRef = useRef<SentenceSpeaker | null>(null);
  const recogRef = useRef<ReturnType<typeof createSpeechRecognizer>>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const journalEndRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    const speaker = new SentenceSpeaker((isSpeaking) => setSpeaking(isSpeaking));
    speaker.setEnabled(voiceEnabled);
    speakerRef.current = speaker;
    return () => speaker.stop();
  }, []);

  useEffect(() => {
    speakerRef.current?.setEnabled(voiceEnabled);
  }, [voiceEnabled]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const sanitized = sessions.map((s) => ({
          ...s,
          messages: s.messages.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
        }));
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ sessions: sanitized, activeId: activeSessionId }),
        );
      } catch {
        // 忽略存储空间不足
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

  // 自动滚动到手账最新段落
  useEffect(() => {
    journalEndRef.current?.scrollIntoView({ behavior: streaming ? "auto" : "smooth", block: "end" });
  }, [activeSession.messages.length, streaming]);

  const ensureStudent = useCallback((): Student | null => {
    if (!backendOnline) {
      showNotice("后端服务暂未连接，请先确认后端已启动。");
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
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === aiId
                    ? { ...m, deskActions: [...(m.deskActions ?? []), ev.payload] }
                    : m,
                ),
              }));
            } else if (ev.type === "text_delta") {
              speakerRef.current?.pushDelta(ev.content);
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
                    ? { ...m, content: m.content || `刚刚走神出错了：${ev.content}`, streaming: false }
                    : m,
                ),
              }));
              showNotice(`回复出错：${ev.content}`);
            } else if (ev.type === "done") {
              speakerRef.current?.flush();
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

  // 点击麦克风开口说话
  const toggleMic = () => {
    if (listening) {
      recogRef.current?.stop();
      setListening(false);
      setInterimText("");
      return;
    }

    const status = getSpeechRecognitionStatus();
    if (!status.available) {
      showNotice(status.reason ?? "当前环境暂不支持语音输入，已切到文字输入");
      textInputRef.current?.focus();
      return;
    }

    // 开口时自动打断老师朗读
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
      onEnd: () => {
        setListening(false);
      },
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

  // 在当前手账里临时摊一张草稿纸（不需要切任何侧边栏）
  const dropInlineScratchpad = () => {
    const action: DeskActionPayload = {
      desk_action: "scratchpad",
      title: "随手草稿纸",
      prompt: "写推导或切「画草图」随便涂写，弄完递给小灵看。",
      starter_notes: "",
    };
    updateSession(activeSession.id, (s) => {
      if (s.messages.length === 0) {
        return {
          ...s,
          messages: [
            {
              id: `note_${Date.now()}`,
              role: "assistant",
              content: "来，草稿纸摊你面前了，边算边唠。",
              deskActions: [action],
              createdAt: nowTime(),
            },
          ],
        };
      }
      const last = s.messages[s.messages.length - 1];
      return {
        ...s,
        messages: s.messages.map((m) =>
          m.id === last.id ? { ...m, deskActions: [...(m.deskActions ?? []), action] } : m,
        ),
      };
    });
    window.setTimeout(
      () => journalEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }),
      80,
    );
  };

  const pinMaterialInline = (m: UploadedMaterial) => {
    const action: DeskActionPayload = {
      desk_action: "reference",
      material_id: m.material_id,
      filename: m.filename,
    };
    setShelfOpen(false);
    updateSession(activeSession.id, (s) => {
      const matIds = Array.from(new Set([...s.materialIds, m.material_id]));
      if (s.messages.length === 0) {
        return {
          ...s,
          materialIds: matIds,
          messages: [
            {
              id: `ref_${Date.now()}`,
              role: "assistant",
              content: `我把《${m.filename}》夹在手账里了，看到哪句不顺随时划给我。`,
              deskActions: [action],
              createdAt: nowTime(),
            },
          ],
        };
      }
      const last = s.messages[s.messages.length - 1];
      return {
        ...s,
        materialIds: matIds,
        messages: s.messages.map((msg) =>
          msg.id === last.id ? { ...msg, deskActions: [...(msg.deskActions ?? []), action] } : msg,
        ),
      };
    });
  };

  const startFromMaterial = (m: UploadedMaterial) => {
    const fresh = createEmptySession(`陪学：${m.filename}`, [m.material_id]);
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setShelfOpen(false);
    void speakAndStream({
      session: fresh,
      prompt: `我带来了《${m.filename}》（资料 ID=${m.material_id}）。先用 get_student_message 看看我是谁，再 read_material 读一点开头。别列干瘪大纲，先像老朋友一样轻松打个招呼、聊句家常或开个小玩笑，再自然引出第 1 个好玩的核心点问我一句。`,
      visibleText: `嘿，陪我一起看看《${m.filename}》吧。`,
      extraMaterialIds: [m.material_id],
      titleIfEmpty: `陪学：${m.filename}`,
    });
  };

  const startFromTopic = (raw: string) => {
    const topic = raw.trim();
    if (!topic) return;
    setTopicDraft("");
    void speakAndStream({
      session: activeSession,
      prompt: `我想随便聊聊并学会「${topic}」，先像朋友一样开场接话（可以来个接地气的比喻或小段子），顺嘴问我一句基础到哪了。`,
      visibleText: `今天想跟你聊聊「${topic}」。`,
      titleIfEmpty: topic.slice(0, 16),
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
      prompt: `我在手账的代码框里改好了这段 ${language} 代码${title ? `（${title}）` : ""}：\n\`\`\`${language}\n${code}\n\`\`\`\n请用轻松口语帮我顺一遍哪里写得棒、哪里有坑；如果有 bug 先打个比方提示我，别直接贴完标准答案。`,
      visibleText: `我刚在手账上改好了这段 ${language} 代码，你帮我看看？`,
    });
  };

  const handleSubmitScratchpad = (notes: string, hasDrawing: boolean) => {
    if (streaming) return;
    const text = notes.trim();
    void speakAndStream({
      session: activeSession,
      prompt: `我在草稿纸上写了：\n${text || "（画了手写草图）"}${hasDrawing ? "\n（注：目前还没传草图图像，请先结合我的文字聊）" : ""}\n帮我看看思路顺不顺，有跳步就反问我。`,
      visibleText: text ? `草稿上写了：${text.slice(0, 90)}${text.length > 90 ? "…" : ""}` : "我在草稿纸上画了几笔，帮我理一下思路。",
    });
  };

  const handleAskDiagram = (code: string, title?: string) => {
    if (streaming) return;
    void speakAndStream({
      session: activeSession,
      prompt: `照着这张${title || "示意图"}：\n\`\`\`mermaid\n${code}\n\`\`\`\n用大白话按箭头给我讲一遍，顺手问我一句看没看懂。`,
      visibleText: `照着这张图，用大白话给我讲一遍？`,
    });
  };

  const handleAskQuote = (quote: string, filename: string, materialId: number) => {
    if (streaming) return;
    void speakAndStream({
      session: activeSession,
      prompt: `《${filename}》里这句有点绕：\n“${quote}”\n帮我翻译成人话举个例子。`,
      visibleText: `《${filename}》这句没太懂：“${quote.slice(0, 60)}${quote.length > 60 ? "…" : ""}”`,
      extraMaterialIds: [materialId],
    });
  };

  const handleRemoveDeskAction = (msgId: string, actionIndex: number) => {
    updateSession(activeSession.id, (s) => ({
      ...s,
      messages: s.messages.map((m) =>
        m.id === msgId
          ? { ...m, deskActions: (m.deskActions ?? []).filter((_, i) => i !== actionIndex) }
          : m,
      ),
    }));
  };

  // 计算陪伴球当前表情与实时字幕
  const lastAssistant = [...activeSession.messages].reverse().find((m) => m.role === "assistant");
  const orbMood: OrbMood = listening
    ? "listening"
    : speaking
      ? "speaking"
      : streaming
        ? "thinking"
        : "idle";

  const liveCaption = listening
    ? interimText || "我在听呢，慢慢说…"
    : lastAssistant?.content
      ? extractLastSentence(lastAssistant.content)
      : lastAssistant?.streaming
        ? "让我想想怎么跟你唠…"
        : currentStudent
          ? `嗨，${currentStudent.name}，累了也可以先跟我瞎扯两句。`
          : "嗨，坐下来随便聊聊，顺便学点新东西。";

  const isEmpty = activeSession.messages.length === 0;

  return (
    <div className="min-h-screen h-screen overflow-y-auto thin-scroll flex flex-col">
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

      {/* 极简顶部导航（几乎隐形） */}
      <header className="sticky top-0 z-20 h-[54px] px-5 md:px-7 flex items-center justify-between bg-[#faf8f4]/80 backdrop-blur-md shrink-0">
        <button
          type="button"
          onClick={() => setShelfOpen(true)}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full hover:bg-[#efebe2] text-[13px] font-medium text-[#3b352c] transition-colors"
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
            onClick={() => setVoiceEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-medium transition-colors ${
              voiceEnabled
                ? "bg-[#e8f4ef] text-[#0b6b4d] hover:bg-[#d8eee5]"
                : "bg-[#f0ece3] text-[#756b5d] hover:bg-[#e5dfd2]"
            }`}
            title={voiceEnabled ? "关闭老师朗读" : "开启老师朗读"}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{voiceEnabled ? "声音开" : "静音"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShelfOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full pl-1 pr-2.5 py-0.5 bg-white/80 hover:bg-white border border-[#e7e2d7] text-[12.5px] font-medium text-[#2c3846]"
          >
            <span className="w-5 h-5 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[10.5px] font-semibold flex items-center justify-center">
              {currentStudent ? currentStudent.name.slice(0, 1) : "+"}
            </span>
            <span>{currentStudent ? currentStudent.name : "建档"}</span>
          </button>
        </div>
      </header>

      {/* 温和提示条 */}
      {notice && (
        <div className="fixed top-[62px] left-1/2 -translate-x-1/2 z-30 max-w-[90vw] rounded-full bg-white border border-[#e3ddd0] shadow-md px-4 py-1.5 text-[12.5px] text-[#3a3328] text-center">
          {notice}
        </div>
      )}

      {/* 上半区：面对面陪伴光球 + 实时大字幕 + 语音/文字双通道 */}
      <section className="px-5 pt-6 pb-7 flex flex-col items-center gap-5 shrink-0">
        <CompanionOrb
          mood={orbMood}
          caption={liveCaption}
          onClick={() => {
            if (speaking) speakerRef.current?.stop();
            else toggleMic();
          }}
        />

        {/* 主交互条：大麦克风按钮 + 轻巧键盘接话框 */}
        <div className="w-full max-w-[600px] flex flex-col sm:flex-row items-center gap-2.5">
          <button
            type="button"
            onClick={toggleMic}
            className={[
              "rounded-full px-5 py-2.5 text-[13.5px] font-medium flex items-center gap-2 shrink-0 transition-all shadow-sm active:scale-95",
              listening
                ? "bg-[#0f8b9d] text-white shadow-[0_8px_22px_-8px_rgba(15,139,157,0.65)]"
                : "bg-[#1b6fc2] hover:bg-[#145ca3] text-white shadow-[0_8px_22px_-8px_rgba(27,111,194,0.45)]",
            ].join(" ")}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {listening ? "说完点我" : "开口说话"}
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendTyped();
            }}
            className="w-full flex-1 flex items-center gap-1.5 rounded-full bg-white/95 border border-[#e3ddd2] pl-4 pr-1.5 py-1.5 shadow-[0_4px_16px_-10px_rgba(30,40,50,0.12)] focus-within:ring-2 focus-within:ring-[#1b6fc2]/25"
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
                title="发送"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </form>
        </div>

        {/* 轻巧的生活化动作（没有侧边切换栏） */}
        {!isEmpty && (
          <div className="flex flex-wrap items-center justify-center gap-3 text-[12px] text-[#7a7164]">
            <button
              type="button"
              onClick={dropInlineScratchpad}
              className="inline-flex items-center gap-1 hover:text-[#1b6fc2] transition-colors"
            >
              <PenTool className="w-3.5 h-3.5" />
              摊张草稿纸
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 hover:text-[#1b6fc2] transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              递份资料
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() =>
                void speakAndStream({
                  session: activeSession,
                  prompt: "歇口气，顺着刚才的话题跟我讲个轻松的小笑话或生活段子吧，讲完再拉回来。",
                  visibleText: "歇口气，给我讲个相关的小段子？",
                })
              }
              className="hover:text-[#1b6fc2] transition-colors"
            >
              讲个笑话
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() =>
                void speakAndStream({
                  session: activeSession,
                  prompt: "考考我刚才这点到底懂没懂，用 1 个接地气的场景问我，别给答案。",
                  visibleText: "考考我刚才这点？",
                })
              }
              className="hover:text-[#1b6fc2] transition-colors"
            >
              考考我
            </button>
          </div>
        )}
      </section>

      {/* 下半区：现场长出来的「活手账」（无气泡、无侧边栏切换） */}
      <main className="flex-1 w-full max-w-[740px] mx-auto px-6 pb-20">
        {isEmpty ? (
          <div className="mt-4 pt-8 border-t border-dashed border-[#e5dfd2] flex flex-col items-center gap-4 text-center">
            <p className="text-[13px] text-[#83796a]">
              这里没有聊天室气泡，也不是硬邦邦的思维导图——你一开口，这页活手账就会顺着我们的聊天自然长出来。
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                startFromTopic(topicDraft);
              }}
              className="w-full max-w-[440px] flex items-center gap-2 rounded-full bg-white/80 border border-[#e7e1d5] pl-4 pr-1.5 py-1.5"
            >
              <input
                value={topicDraft}
                onChange={(e) => setTopicDraft(e.target.value)}
                placeholder="想聊点啥？比如：Agent 怎么不乱调工具"
                className="flex-1 min-w-0 bg-transparent text-[13px] focus:outline-none placeholder:text-[#a2998b]"
              />
              <button
                type="submit"
                disabled={!topicDraft.trim() || streaming}
                className="px-3.5 py-1 rounded-full bg-[#243447] hover:bg-[#1b6fc2] disabled:bg-[#c5bfb4] text-white text-[12px] font-medium shrink-0 transition-colors"
              >
                聊聊看
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#e3ddd2] hover:border-[#1b6fc2] text-[12.5px] text-[#1b6fc2] font-medium transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? "上传中…" : "递份资料开聊"}
              </button>
              {materials.slice(0, 3).map((m) => (
                <button
                  key={m.material_id}
                  type="button"
                  onClick={() => startFromMaterial(m)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#e3ddd2] hover:border-[#1b6fc2] text-[12.5px] text-[#35404d] transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-[#1b6fc2]" />
                  陪我聊《{m.filename}》
                </button>
              ))}
            </div>
          </div>
        ) : (
          <article className="mt-2 pt-7 border-t border-dashed border-[#e2dcd0] space-y-6">
            {activeSession.messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div
                    key={msg.id}
                    className="pl-4 border-l-2 border-[#d9d0be] text-[14px] leading-relaxed text-[#6b6152] italic"
                  >
                    {msg.content}
                  </div>
                );
              }

              return (
                <section key={msg.id} className="space-y-2">
                  {/* 轻声记录老师刚翻了什么（一行极简小字，不抢戏） */}
                  {msg.tools && msg.tools.length > 0 && (
                    <div className="text-[11px] text-[#8d8578] flex items-center gap-1.5">
                      <BookOpen className="w-3 h-3" />
                      <span>
                        {msg.tools
                          .map((t) => humanizeToolName(t.tool_name))
                          .filter((v, i, arr) => arr.indexOf(v) === i)
                          .join(" · ")}
                      </span>
                    </div>
                  )}

                  {msg.content && (
                    <LivingJournalEntry
                      content={msg.content}
                      streaming={Boolean(msg.streaming)}
                      onSubmitCode={handleSubmitInlineCode}
                      onAskDiagram={handleAskDiagram}
                    />
                  )}
                  {msg.streaming && !msg.content && (
                    <p className="text-[14px] text-[#8d8578]">正在往手账上写…</p>
                  )}

                  {/* 内联工具块（原地长在手账这一段下面） */}
                  {msg.deskActions?.map((act, idx) => {
                    if (act.desk_action === "code_lab") {
                      return (
                        <InlineCodeBlock
                          key={idx}
                          initialCode={act.starter_code}
                          language={act.language}
                          title={act.title}
                          task={act.task}
                          streaming={streaming}
                          onSubmitCode={handleSubmitInlineCode}
                          onDismiss={() => handleRemoveDeskAction(msg.id, idx)}
                        />
                      );
                    }
                    if (act.desk_action === "scratchpad") {
                      return (
                        <InlineScratchBlock
                          key={idx}
                          title={act.title}
                          prompt={act.prompt}
                          starterNotes={act.starter_notes}
                          streaming={streaming}
                          onSubmit={handleSubmitScratchpad}
                          onDismiss={() => handleRemoveDeskAction(msg.id, idx)}
                        />
                      );
                    }
                    if (act.desk_action === "diagram") {
                      return (
                        <InlineMermaidBlock
                          key={idx}
                          title={act.title}
                          mermaidCode={act.mermaid_code}
                          caption={act.caption}
                          streaming={streaming}
                          onAskDiagram={handleAskDiagram}
                        />
                      );
                    }
                    if (act.desk_action === "reference") {
                      return (
                        <InlineRefBlock
                          key={idx}
                          materialId={act.material_id}
                          filename={act.filename}
                          heading={act.heading}
                          excerpt={act.excerpt}
                          highlightNote={act.highlight_note}
                          onAskQuote={handleAskQuote}
                          onDismiss={() => handleRemoveDeskAction(msg.id, idx)}
                        />
                      );
                    }
                    return null;
                  })}
                </section>
              );
            })}
            <div ref={journalEndRef} />
          </article>
        )}
      </main>

      <BookShelfDrawer
        open={shelfOpen}
        onClose={() => setShelfOpen(false)}
        sessions={sessions}
        activeSessionId={activeSession.id}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          setShelfOpen(false);
        }}
        onNewSession={() => {
          const fresh = createEmptySession();
          setSessions((prev) => [fresh, ...prev]);
          setActiveSessionId(fresh.id);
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
        }}
        materials={materials}
        uploading={uploading}
        onUploadClick={() => fileInputRef.current?.click()}
        onStartFromMaterial={startFromMaterial}
        onPinMaterial={pinMaterialInline}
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
