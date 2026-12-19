import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Code2,
  FileText,
  GitFork,
  PanelLeft,
  Paperclip,
  PenTool,
  Sparkles,
  Square,
  Upload,
  X,
} from "lucide-react";
import { DeskPanels } from "./components/DeskPanels";
import { MessageContent } from "./components/MessageContent";
import { SideDrawer } from "./components/SideDrawer";
import {
  createStudent,
  deleteStudent,
  deskToolLabel,
  humanizeToolName,
  listMaterials,
  listStudents,
  streamChat,
  uploadMaterial,
} from "./lib/api";
import type {
  ChatTurn,
  DeskActionPayload,
  DeskSession,
  DeskToolKind,
  Student,
  ToolTraceItem,
  UploadedMaterial,
} from "./types/desk";

const STORAGE_KEY = "jazzy_hunch_tutor_desk_v1";

function createEmptySession(title = "新课堂", materialIds: number[] = []): DeskSession {
  return {
    id: `sess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    materialIds,
    messages: [],
    codeLab: {
      desk_action: "code_lab",
      title: "代码练习板",
      language: "python",
      task: "在这里亲手写代码或改 bug，写完点「交给老师判断」，老师会逐行推演并追问你。",
      starter_code: "",
      code: "",
    },
    scratchpad: {
      desk_action: "scratchpad",
      title: "草稿演算纸",
      prompt: "写推导步骤或切换手写涂鸦画流程，完成后点「给老师看」。",
      notes: "",
    },
    diagram: {
      desk_action: "diagram",
      title: "图解板",
      mermaid_code: "",
      caption: "",
    },
    reference: {
      desk_action: "reference",
      material_id: materialIds[0] ?? 0,
    },
    updatedAt: new Date().toISOString(),
  };
}

function loadSessions(): { sessions: DeskSession[]; activeId: string } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        sessions?: DeskSession[];
        activeId?: string;
      };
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
  const first = createEmptySession("新的学习会话");
  return { sessions: [first], activeId: first.id };
}

function nowTime(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function buildContextPrompt(history: ChatTurn[], userPrompt: string): string {
  const recent = history
    .filter((m) => !m.streaming && m.content.trim())
    .slice(-10)
    .map((m) => `${m.role === "user" ? "学生" : "老师"}：${m.content.trim().slice(0, 800)}`);

  if (recent.length === 0) return userPrompt;
  return `以下是最近的课堂对话上下文，请自然衔接、不要重复自我介绍：\n${recent.join("\n\n")}\n\n---\n学生本次回应：\n${userPrompt}`;
}

export default function App() {
  const initial = useMemo(() => loadSessions(), []);
  const [sessions, setSessions] = useState<DeskSession[]>(initial.sessions);
  const [activeSessionId, setActiveSessionId] = useState<string>(initial.activeId);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deskOpen, setDeskOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<DeskToolKind>("code_lab");

  const [students, setStudents] = useState<Student[]>([]);
  const [currentStudent, setCurrentStudent] = useState<Student | null>(null);
  const [materials, setMaterials] = useState<UploadedMaterial[]>([]);
  const [backendOnline, setBackendOnline] = useState(false);

  const [inputText, setInputText] = useState("");
  const [topicText, setTopicText] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<{ text: string; tone: "info" | "error" | "ok" } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | null>(null);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0],
    [sessions, activeSessionId],
  );

  const showToast = useCallback((text: string, tone: "info" | "error" | "ok" = "info") => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const updateSession = useCallback(
    (sessionId: string, updater: (s: DeskSession) => DeskSession) => {
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? updater(s) : s)));
    },
    [],
  );

  // 自动保存到 localStorage（后端接上 chat_messages 后可直接改为接口读取）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        // 不持久化 streaming 状态，防止刷新后永远卡在加载态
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

  // 自动滚到最新消息
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: streaming ? "auto" : "smooth" });
  }, [activeSession.messages.length, streaming]);

  // 同步后端学生与资料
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
      const mats = await listMaterials();
      setMaterials(mats);
    } catch {
      // 保留本地已有列表
    }
  }, []);

  useEffect(() => {
    void syncBackend();
  }, [syncBackend]);

  const applyDeskAction = useCallback(
    (sessionId: string, payload: DeskActionPayload) => {
      updateSession(sessionId, (s) => {
        if (payload.desk_action === "code_lab") {
          return { ...s, codeLab: { ...payload, code: payload.starter_code ?? "" } };
        }
        if (payload.desk_action === "scratchpad") {
          return { ...s, scratchpad: { ...payload, notes: payload.starter_notes ?? "" } };
        }
        if (payload.desk_action === "diagram") {
          return { ...s, diagram: payload };
        }
        if (payload.desk_action === "reference") {
          return { ...s, reference: payload };
        }
        return s;
      });
      setActiveTool(payload.desk_action);
      setDeskOpen(true);
    },
    [updateSession],
  );

  const ensureStudentReady = useCallback((): Student | null => {
    if (!backendOnline) {
      showToast("后端服务暂未连接，请确认后端已启动后再发消息", "error");
      return null;
    }
    if (!currentStudent) {
      setDrawerOpen(true);
      showToast("先在左侧「学习者档案」建一个昵称再开课吧", "info");
      return null;
    }
    return currentStudent;
  }, [backendOnline, currentStudent, showToast]);

  // 核心发送流程（复用现有 POST /talk/message SSE）
  const sendTurn = useCallback(
    async (opts: {
      session: DeskSession;
      prompt: string;
      visibleText?: string;
      hideUserBubble?: boolean;
      extraMaterialIds?: number[];
      titleIfEmpty?: string;
    }) => {
      const student = ensureStudentReady();
      if (!student || streaming) return;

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
      const assistantId = `a_${Date.now() + 1}`;
      const assistantTurn: ChatTurn = {
        id: assistantId,
        role: "assistant",
        content: "",
        streaming: true,
        tools: [],
        deskActions: [],
        createdAt: nowTime(),
      };

      const prevMessages = opts.session.messages;
      const fullPrompt = buildContextPrompt(prevMessages, opts.prompt);

      updateSession(targetId, (s) => ({
        ...s,
        title:
          opts.titleIfEmpty && s.messages.length === 0
            ? opts.titleIfEmpty
            : s.messages.length === 0 && !opts.hideUserBubble
              ? (opts.visibleText ?? opts.prompt).slice(0, 18)
              : s.title,
        materialIds: mergedMatIds,
        updatedAt: new Date().toISOString(),
        messages: opts.hideUserBubble
          ? [...s.messages, assistantTurn]
          : [...s.messages, userTurn, assistantTurn],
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
                  m.id === assistantId ? { ...m, tools: [...(m.tools ?? []), item] } : m,
                ),
              }));
            } else if (ev.type === "tool_result") {
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantId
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
              applyDeskAction(targetId, ev.payload);
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantId
                    ? { ...m, deskActions: [...(m.deskActions ?? []), ev.payload] }
                    : m,
                ),
              }));
            } else if (ev.type === "text_delta") {
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantId ? { ...m, content: m.content + ev.content } : m,
                ),
              }));
            } else if (ev.type === "error") {
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content || `调用出错：${ev.content}`, streaming: false }
                    : m,
                ),
              }));
              showToast(`回复出错：${ev.content}`, "error");
            } else if (ev.type === "done") {
              updateSession(targetId, (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantId ? { ...m, streaming: false } : m,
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
              m.id === assistantId
                ? { ...m, content: m.content || `连接失败：${msg}`, streaming: false }
                : m,
            ),
          }));
          showToast(msg, "error");
        }
      } finally {
        updateSession(targetId, (s) => ({
          ...s,
          messages: s.messages.map((m) =>
            m.id === assistantId ? { ...m, streaming: false } : m,
          ),
        }));
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [applyDeskAction, ensureStudentReady, showToast, streaming, updateSession],
  );

  // 主动开课（基于上传资料或主题）
  const startLessonFromMaterial = useCallback(
    (m: UploadedMaterial) => {
      const fresh = createEmptySession(`学习：${m.filename}`, [m.material_id]);
      setSessions((prev) => [fresh, ...prev]);
      setActiveSessionId(fresh.id);
      setDrawerOpen(false);
      setActiveTool("reference");
      setDeskOpen(true);

      const prompt = [
        `我刚带了参考资料《${m.filename}》（资料 ID=${m.material_id}），请像坐在我身边的真人私教一样直接开始带我学。`,
        `1. 先调用 get_student_message 了解我的背景，再调用 read_material 读取资料开头。`,
        `2. 不要甩一长串大纲或知识点列表！简短打个招呼、摸底一句我的当前基础，然后直接从第 1 个最关键概念开讲（2~4 段短话），结尾抛出 1 个具体问题或小任务等我回答。`,
      ].join("\n");

      void sendTurn({
        session: fresh,
        prompt,
        visibleText: `老师，我想跟着《${m.filename}》从头学一遍。`,
        extraMaterialIds: [m.material_id],
        titleIfEmpty: `学习：${m.filename}`,
      });
    },
    [sendTurn],
  );

  const startLessonFromTopic = useCallback(
    (topic: string) => {
      const clean = topic.trim();
      if (!clean) return;
      const target =
        activeSession.messages.length === 0 ? activeSession : createEmptySession(clean);
      if (target.id !== activeSession.id) {
        setSessions((prev) => [target, ...prev]);
        setActiveSessionId(target.id);
      }
      setTopicText("");

      const prompt = [
        `我想学「${clean}」，请像坐在我身边的真人私教一样一问一答带我学：`,
        `先了解我的背景，不要一口气罗列长篇大纲，先用生活类比或小场景讲第 1 个核心点，结尾抛 1 个让我思考或动手的问题。`,
      ].join("\n");

      void sendTurn({
        session: target,
        prompt,
        visibleText: `老师，我想从零搞懂「${clean}」，带我一问一答学吧。`,
        titleIfEmpty: clean.slice(0, 18),
      });
    },
    [activeSession, sendTurn],
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      setUploading(true);
      try {
        const uploaded = await uploadMaterial(file);
        setMaterials((prev) => [
          uploaded,
          ...prev.filter((m) => m.material_id !== uploaded.material_id),
        ]);
        showToast(`已上传《${uploaded.filename}》`, "ok");
        if (activeSession.messages.length === 0) {
          startLessonFromMaterial(uploaded);
        } else {
          updateSession(activeSession.id, (s) => ({
            ...s,
            materialIds: Array.from(new Set([...s.materialIds, uploaded.material_id])),
            reference: { ...s.reference, material_id: uploaded.material_id, filename: uploaded.filename },
          }));
          setActiveTool("reference");
          setDeskOpen(true);
        }
      } catch (err) {
        showToast(`上传失败：${err instanceof Error ? err.message : String(err)}`, "error");
      } finally {
        setUploading(false);
      }
    },
    [activeSession.id, activeSession.messages.length, showToast, startLessonFromMaterial, updateSession],
  );

  const handleSendInput = () => {
    const trimmed = inputText.trim();
    if (!trimmed || streaming) return;
    setInputText("");
    void sendTurn({ session: activeSession, prompt: trimmed });
  };

  const handleSubmitCode = () => {
    const lab = activeSession.codeLab;
    if (!lab.code.trim() || streaming) return;
    const prompt = [
      `我在右侧代码板里写了下面的 ${lab.language} 代码（练习：${lab.title} / 要求：${lab.task}）：`,
      `\`\`\`${lab.language}\n${lab.code}\n\`\`\``,
      `请像严格耐心的私教一样帮我逐行推演执行过程，构造 1~2 个边界输入检查有没有 bug 或遗漏；有问题先别直接把答案贴出来，指出现象并反问我怎么改！`,
    ].join("\n\n");
    void sendTurn({
      session: activeSession,
      prompt,
      visibleText: `我写好了「${lab.title}」的代码，请帮我检查：\n\`\`\`${lab.language}\n${lab.code}\n\`\`\``,
    });
  };

  const handleSubmitScratchpad = (hasDrawing: boolean) => {
    const pad = activeSession.scratchpad;
    const notes = pad.notes.trim();
    const prompt = [
      `我在右侧草稿纸「${pad.title}」上写了这些演算/思路：`,
      notes || "（我在画板上画了手写草图，正准备用文字描述。）",
      hasDrawing ? "（注：草稿纸上还有我的手写草图，目前文本接口暂未传图像，请先根据我的文字步骤追问确认。）" : "",
      `请帮我看看推理有没有跳步或误解，先针对卡点反问我。`,
    ]
      .filter(Boolean)
      .join("\n\n");

    void sendTurn({
      session: activeSession,
      prompt,
      visibleText: notes
        ? `这是我的草稿演算：\n${notes}`
        : `我刚在草稿纸画了草图，帮我一起理一下思路吧。`,
    });
  };

  const handleAskDiagram = () => {
    const d = activeSession.diagram;
    if (!d.mermaid_code.trim() || streaming) return;
    void sendTurn({
      session: activeSession,
      prompt: `我看着右侧图解板「${d.title}」里的这张图：\n\`\`\`mermaid\n${d.mermaid_code}\n\`\`\`\n请用生活化的语言带我按箭头一步步走一遍，并问我一个检查理解的小问题。`,
      visibleText: `这张「${d.title}」图，能带我按箭头一步步讲清楚吗？`,
    });
  };

  const handleAskReferenceQuote = (quote: string, filename: string, materialId: number) => {
    if (streaming) return;
    void sendTurn({
      session: activeSession,
      prompt: `我在《${filename}》里看到这段话没完全吃透：\n“${quote}”\n请结合上下文用通俗例子讲明白，再抛一个小问题考考我。`,
      visibleText: `《${filename}》里这句没懂：“${quote.slice(0, 80)}${quote.length > 80 ? "…" : ""}”`,
      extraMaterialIds: [materialId],
    });
  };

  const handleOpenCodeFromMsg = (code: string, language: string) => {
    updateSession(activeSession.id, (s) => ({
      ...s,
      codeLab: {
        desk_action: "code_lab",
        title: "改一改这段代码",
        language,
        task: "修改或补全这段代码，然后点「交给老师判断」。",
        starter_code: code,
        code,
      },
    }));
    setActiveTool("code_lab");
    setDeskOpen(true);
  };

  const handleOpenDiagramFromMsg = (mermaidCode: string) => {
    updateSession(activeSession.id, (s) => ({
      ...s,
      diagram: {
        desk_action: "diagram",
        title: "课堂图解",
        mermaid_code: mermaidCode,
        caption: "",
      },
    }));
    setActiveTool("diagram");
    setDeskOpen(true);
  };

  const handleNewSession = () => {
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setDrawerOpen(false);
    setDeskOpen(false);
  };

  const handleDeleteSession = (id: string) => {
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
  };

  const handleCreateStudent = async (name: string, style: string) => {
    try {
      const created = await createStudent(name, style);
      setStudents((prev) => [created, ...prev]);
      setCurrentStudent(created);
      showToast(`已创建并切换至「${created.name}」`, "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const handleDeleteStudent = async (id: number) => {
    try {
      await deleteStudent(id);
      setStudents((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (currentStudent?.id === id) setCurrentStudent(next[0] ?? null);
        return next;
      });
      showToast("已删除学生", "ok");
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const attachedMaterials = useMemo(
    () =>
      activeSession.materialIds
        .map((id) => materials.find((m) => m.material_id === id))
        .filter((m): m is UploadedMaterial => Boolean(m)),
    [activeSession.materialIds, materials],
  );

  const isEmpty = activeSession.messages.length === 0;

  return (
    <div className="w-screen h-screen flex overflow-hidden bg-[#f5f7fb]">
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

      {/* 左侧可收起抽屉：会话 / 资料库 / 学生档案 */}
      <SideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        sessions={sessions}
        activeSessionId={activeSession.id}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          setDrawerOpen(false);
        }}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        materials={materials}
        uploading={uploading}
        onUploadClick={() => fileInputRef.current?.click()}
        onStartFromMaterial={startLessonFromMaterial}
        onReadMaterial={(m) => {
          updateSession(activeSession.id, (s) => ({
            ...s,
            reference: { ...s.reference, material_id: m.material_id, filename: m.filename },
          }));
          setActiveTool("reference");
          setDeskOpen(true);
          setDrawerOpen(false);
        }}
        students={students}
        currentStudent={currentStudent}
        backendOnline={backendOnline}
        onSelectStudent={(st) => {
          setCurrentStudent(st);
          showToast(`已切换至「${st.name}」`, "ok");
        }}
        onCreateStudent={handleCreateStudent}
        onDeleteStudent={handleDeleteStudent}
      />

      {/* 主区域：左/中 1v1 对话 + 右按需摊开的桌面工具 */}
      <div className="flex-1 min-w-0 flex h-full">
        {/* 中间私教对话列 */}
        <main className="flex-1 min-w-0 flex flex-col h-full">
          {/* 极简顶栏 */}
          <header className="h-[52px] px-4 md:px-5 border-b border-[#e4eaf2] bg-white/85 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen((v) => !v)}
                className="p-1.5 rounded-lg hover:bg-[#edf3f9] text-[#455668]"
                title="打开课堂与资料栏"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  backendOnline ? "bg-[#26c48c]" : "bg-[#e5a24a]"
                }`}
                title={backendOnline ? "后端已连接" : "后端未连接"}
              />
              <span className="text-[14px] font-semibold text-[#172330] truncate">
                {activeSession.title}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* 轻量桌面工具快捷键 */}
              <div className="hidden sm:flex items-center gap-1 mr-1">
                {(
                  [
                    { kind: "code_lab", label: "代码板", Icon: Code2 },
                    { kind: "scratchpad", label: "草稿纸", Icon: PenTool },
                    { kind: "diagram", label: "图解", Icon: GitFork },
                    { kind: "reference", label: "原文", Icon: BookOpen },
                  ] as {
                    kind: DeskToolKind;
                    label: string;
                    Icon: React.ComponentType<{ className?: string }>;
                  }[]
                ).map(({ kind, label, Icon }) => {
                  const isOpenHere = deskOpen && activeTool === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        if (isOpenHere) {
                          setDeskOpen(false);
                        } else {
                          setActiveTool(kind);
                          setDeskOpen(true);
                        }
                      }}
                      className={`px-2 py-1 rounded-lg text-[12px] font-medium flex items-center gap-1 transition-colors ${
                        isOpenHere
                          ? "bg-[#e7f1fb] text-[#1b6fc2]"
                          : "text-[#58687a] hover:bg-[#eff4fa] hover:text-[#172330]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">{label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="rounded-full pl-1 pr-2.5 py-0.5 bg-[#f0f5fb] hover:bg-[#e3edf9] flex items-center gap-1.5 text-[12px] font-medium text-[#172330]"
              >
                <span className="w-5 h-5 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[10.5px] font-semibold flex items-center justify-center">
                  {currentStudent ? currentStudent.name.slice(0, 1) : "+"}
                </span>
                <span>{currentStudent ? currentStudent.name : "建档"}</span>
              </button>
            </div>
          </header>

          {/* 对话主体 / 开场引导 */}
          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto thin-scroll">
            {isEmpty ? (
              <div className="h-full flex flex-col items-center justify-center px-5 py-10">
                <div className="w-full max-w-[540px] space-y-6">
                  <div className="text-center space-y-2">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#1b6fc2] to-[#34d09a] text-white flex items-center justify-center mx-auto shadow-sm">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <h1 className="text-[22px] font-semibold tracking-tight text-[#172330]">
                      嗨{currentStudent ? `，${currentStudent.name}` : ""}，坐下来一起学吧
                    </h1>
                    <p className="text-[13.5px] text-[#556779]">
                      一问一答、答错追问；要写代码开代码板，要演算摊草稿纸，要画图直接画出来。
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-[#e3e9f2] shadow-[0_8px_30px_-14px_rgba(18,42,66,0.12)] p-5 space-y-4">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        startLessonFromTopic(topicText);
                      }}
                      className="flex items-center gap-2 rounded-xl bg-[#f5f8fc] border border-[#dce4ef] pl-3.5 pr-1.5 py-1.5 focus-within:ring-2 focus-within:ring-[#1b6fc2]/30"
                    >
                      <input
                        value={topicText}
                        onChange={(e) => setTopicText(e.target.value)}
                        placeholder="输入想学的主题，比如：手写 Agent 工具循环 / Python 闭包"
                        className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!topicText.trim() || streaming}
                        className="px-3.5 py-1.5 rounded-lg bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#a9c5e2] text-white text-[12.5px] font-medium shrink-0"
                      >
                        直接开讲
                      </button>
                    </form>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={uploading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#eef6ff] hover:bg-[#ddeeff] text-[#1b6fc2] text-[12.5px] font-medium transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploading ? "上传中…" : "上传资料并开课 (.md/.txt/.pdf)"}
                      </button>

                      {materials.slice(0, 3).map((m) => (
                        <button
                          key={m.material_id}
                          type="button"
                          onClick={() => startLessonFromMaterial(m)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f4f7fb] hover:bg-[#e7f1fb] border border-[#e0e8f2] text-[#223446] text-[12.5px] transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#1b6fc2]" />
                          接着学《{m.filename}》
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="max-w-[760px] mx-auto px-5 py-6 space-y-6">
                {activeSession.messages.map((msg) => {
                  const isUser = msg.role === "user";
                  const toolsOpen = Boolean(expandedTools[msg.id]);

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                    >
                      {isUser ? (
                        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#1b6fc2] text-white px-4 py-2.5 text-[14px] leading-relaxed shadow-xs">
                          <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                        </div>
                      ) : (
                        <div className="w-full space-y-2.5">
                          <div className="flex items-center gap-2 text-[12px] text-[#5c6d80]">
                            <span className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#1b6fc2] to-[#34d09a] text-white flex items-center justify-center shrink-0">
                              <Sparkles className="w-3 h-3" />
                            </span>
                            <span className="font-semibold text-[#172330]">小灵老师</span>
                            <span>{msg.createdAt}</span>
                          </div>

                          {/* 折叠工具回执 */}
                          {msg.tools && msg.tools.length > 0 && (
                            <div className="pl-8">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTools((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                                }
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#e9f5ef] hover:bg-[#dbf0e5] px-2.5 py-1 text-[11.5px] text-[#0b684c]"
                              >
                                <span>
                                  {msg.tools.some((t) => t.status === "running")
                                    ? `正在${humanizeToolName(msg.tools[msg.tools.length - 1].tool_name)}…`
                                    : `${humanizeToolName(msg.tools[msg.tools.length - 1].tool_name)}（共 ${msg.tools.length} 步）`}
                                </span>
                                {toolsOpen ? (
                                  <ChevronUp className="w-3 h-3" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" />
                                )}
                              </button>
                              {toolsOpen && (
                                <div className="mt-1.5 space-y-1 rounded-xl bg-white border border-[#e3e9f2] p-2.5 text-[11.5px] text-[#4b5d70]">
                                  {msg.tools.map((t) => (
                                    <div key={t.tool_call_id} className="break-all">
                                      <span className="font-mono text-[#1b6fc2]">{t.tool_name}</span>
                                      {t.content && <span className="ml-1.5">{t.content}</span>}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 老师自动摊开的桌面工具快捷回跳 */}
                          {msg.deskActions && msg.deskActions.length > 0 && (
                            <div className="pl-8 flex flex-wrap gap-1.5">
                              {msg.deskActions.map((act, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => applyDeskAction(activeSession.id, act)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#eef6ff] hover:bg-[#dcebff] border border-[#c7def7] px-2.5 py-1 text-[12px] font-medium text-[#0c4f94]"
                                >
                                  已摊开{deskToolLabel(act.desk_action)}：
                                  {act.desk_action === "reference"
                                    ? act.filename || `资料#${act.material_id}`
                                    : act.title}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* 正文 */}
                          <div className="pl-8">
                            {msg.content ? (
                              <MessageContent
                                content={msg.content}
                                onOpenCode={handleOpenCodeFromMsg}
                                onOpenDiagram={handleOpenDiagramFromMsg}
                              />
                            ) : msg.streaming ? (
                              <span className="text-[13.5px] text-[#6d7e90]">正在组织思路…</span>
                            ) : null}
                            {msg.streaming && (
                              <span className="inline-block w-1.5 h-4 ml-1 bg-[#1b6fc2]/75 align-middle animate-pulse" />
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 底部输入栏 */}
          <div className="px-4 md:px-6 pb-4 pt-2 border-t border-[#e8edf5] bg-white/85 backdrop-blur-md shrink-0">
            <div className="max-w-[760px] mx-auto space-y-2">
              {/* 附带资料与轻提示快捷语 */}
              <div className="flex flex-wrap items-center gap-1.5">
                {attachedMaterials.map((m) => (
                  <span
                    key={m.material_id}
                    className="inline-flex items-center gap-1 rounded-full bg-[#eef5ff] px-2.5 py-0.5 text-[11.5px] text-[#0c4f94]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        updateSession(activeSession.id, (s) => ({
                          ...s,
                          reference: {
                            ...s.reference,
                            material_id: m.material_id,
                            filename: m.filename,
                          },
                        }));
                        setActiveTool("reference");
                        setDeskOpen(true);
                      }}
                      className="inline-flex items-center gap-1 hover:underline"
                    >
                      <FileText className="w-3 h-3" />
                      {m.filename}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSession(activeSession.id, (s) => ({
                          ...s,
                          materialIds: s.materialIds.filter((id) => id !== m.material_id),
                        }))
                      }
                      className="opacity-60 hover:opacity-100"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}

                {!isEmpty && !streaming && (
                  <>
                    {[
                      { label: "讲浅一点", text: "这里我还是有点绕，换个更生活的例子讲浅一点？" },
                      { label: "考考我", text: "出 1 个具体场景题考考我，先别给答案！" },
                      { label: "给我出代码题", text: "给我出一个小代码练习，写明要求和骨架代码，我在代码板里写。" },
                      { label: "画张图讲", text: "用 mermaid 代码画一张简洁的流程图帮我理顺这一步。" },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() =>
                          void sendTurn({ session: activeSession, prompt: chip.text })
                        }
                        className="rounded-full bg-[#f3f6fa] hover:bg-[#e7f1fb] text-[#4b5d70] hover:text-[#1b6fc2] px-2.5 py-0.5 text-[11.5px] transition-colors"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </>
                )}
              </div>

              <div className="flex items-end gap-2 rounded-2xl bg-[#f6f8fc] border border-[#dce4ef] px-3 py-2 focus-within:ring-2 focus-within:ring-[#1b6fc2]/30">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="p-1.5 rounded-lg text-[#5c6d80] hover:bg-[#e6eef7] hover:text-[#1b6fc2] shrink-0"
                  title="上传参考资料 (.md/.txt/.pdf)"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendInput();
                    }
                  }}
                  rows={1}
                  placeholder="回答老师的问题，或者随时插话追问…（Enter 发送，Shift+Enter 换行）"
                  className="flex-1 min-w-0 max-h-[140px] bg-transparent text-[14px] leading-relaxed focus:outline-none resize-none"
                />
                {streaming ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="w-8 h-8 rounded-full bg-[#c45443] hover:bg-[#aa4233] text-white flex items-center justify-center shrink-0"
                    title="停止生成"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendInput}
                    disabled={!inputText.trim()}
                    className="w-8 h-8 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#b5cbe2] text-white flex items-center justify-center shrink-0"
                    title="发送"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>

        {/* 右侧按需摊开的桌面工具面板 */}
        {deskOpen && (
          <div className="fixed inset-y-0 right-0 z-40 w-[min(520px,100vw)] lg:static lg:w-[46%] lg:min-w-[380px] lg:max-w-[660px] h-full shrink-0">
            <DeskPanels
              activeTool={activeTool}
              onSelectTool={setActiveTool}
              onClose={() => setDeskOpen(false)}
              codeLab={activeSession.codeLab}
              onChangeCode={(patch) =>
                updateSession(activeSession.id, (s) => ({
                  ...s,
                  codeLab: { ...s.codeLab, ...patch },
                }))
              }
              onSubmitCode={handleSubmitCode}
              scratchpad={activeSession.scratchpad}
              onChangeScratchpad={(patch) =>
                updateSession(activeSession.id, (s) => ({
                  ...s,
                  scratchpad: { ...s.scratchpad, ...patch },
                }))
              }
              onSubmitScratchpad={handleSubmitScratchpad}
              diagram={activeSession.diagram}
              onChangeDiagram={(patch) =>
                updateSession(activeSession.id, (s) => ({
                  ...s,
                  diagram: { ...s.diagram, ...patch },
                }))
              }
              onAskDiagram={handleAskDiagram}
              reference={activeSession.reference}
              onChangeReference={(patch) =>
                updateSession(activeSession.id, (s) => ({
                  ...s,
                  reference: { ...s.reference, ...patch },
                }))
              }
              onAskReferenceQuote={handleAskReferenceQuote}
              materials={materials}
              uploading={uploading}
              onUploadClick={() => fileInputRef.current?.click()}
              streaming={streaming}
            />
          </div>
        )}
      </div>

      {/* 轻提示 Toast */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full px-4 py-1.5 text-[12.5px] font-medium shadow-md border ${
            toast.tone === "error"
              ? "bg-[#fff2ef] border-[#f2c8be] text-[#a33d2e]"
              : toast.tone === "ok"
                ? "bg-[#ecfcf5] border-[#b4e8cf] text-[#056143]"
                : "bg-white border-[#dce5f0] text-[#0c4f94]"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
