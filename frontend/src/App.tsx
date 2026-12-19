import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookOpen,
  BookText,
  Check,
  ChevronDown,
  Inbox,
  Layers,
  Link2,
  LocateFixed,
  MessageSquarePlus,
  Minus,
  Network,
  Plus,
  ReceiptText,
  Sparkles,
  Spline,
  Upload,
} from "lucide-react";
import { CanvasEdges } from "./components/CanvasEdges";
import { CardDeckView, type DeckFeedback } from "./components/CardDeckView";
import { Drawers } from "./components/Drawers";
import { MarginBookView } from "./components/MarginBookView";
import { NodeCard } from "./components/NodeCard";
import { createDemoBoard, createEmptyBoard } from "./data/initialCanvas";
import {
  createStudent,
  deleteStudent,
  formatBytes,
  listMaterials,
  listStudents,
  streamChat,
  uploadMaterial,
} from "./lib/api";
import type {
  ActiveDrawer,
  CanvasBoard,
  CanvasEdge,
  CanvasNode,
  DockMode,
  MarginAnnotation,
  NodeStatus,
  Student,
  ToolTraceItem,
  UploadedMaterial,
  WorkspaceView,
} from "./types/canvas";

const WORKSPACE_STORAGE_KEY = "jazzy_hunch_workspace_v2";
const LEGACY_STORAGE_KEY = "jazzy_hunch_canvas_v1";

const DEMO_STUDENT: Student = {
  id: 1,
  name: "小明",
  learning_style: "生活类比",
  created_at: "",
};

const NEXT_STATUS: Record<NodeStatus, NodeStatus> = {
  draft: "active",
  active: "mastered",
  mastered: "draft",
};

interface SavedWorkspace {
  boards: CanvasBoard[];
  activeBoardId: string;
  materials: UploadedMaterial[];
}

function normalizeBoard(raw: Partial<CanvasBoard> & Pick<CanvasBoard, "id" | "title">): CanvasBoard {
  return {
    id: raw.id,
    title: raw.title,
    nodes: Array.isArray(raw.nodes) ? raw.nodes : [],
    edges: Array.isArray(raw.edges) ? raw.edges : [],
    annotations: Array.isArray(raw.annotations) ? raw.annotations : [],
    highlights: Array.isArray(raw.highlights) ? raw.highlights : [],
    bookSourceKey:
      typeof raw.bookSourceKey === "string"
        ? raw.bookSourceKey
        : raw.isDemo
          ? "demo"
          : "board",
    deckIndex: typeof raw.deckIndex === "number" ? Math.max(0, raw.deckIndex) : 0,
    pan:
      raw.pan && typeof raw.pan.x === "number" && typeof raw.pan.y === "number"
        ? raw.pan
        : { x: 0, y: 0 },
    zoom: typeof raw.zoom === "number" ? raw.zoom : 1,
    isDemo: raw.isDemo,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

function loadInitialWorkspace(): SavedWorkspace {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        boards?: Partial<CanvasBoard>[];
        activeBoardId?: string;
        materials?: UploadedMaterial[];
      };
      if (Array.isArray(parsed.boards) && parsed.boards.length > 0) {
        const boards = parsed.boards
          .filter(
            (b): b is Partial<CanvasBoard> & Pick<CanvasBoard, "id" | "title"> =>
              typeof b?.id === "string" && typeof b?.title === "string",
          )
          .map(normalizeBoard);
        if (boards.length > 0) {
          const activeBoardId = boards.some((b) => b.id === parsed.activeBoardId)
            ? (parsed.activeBoardId as string)
            : boards[0].id;
          return {
            boards,
            activeBoardId,
            materials: Array.isArray(parsed.materials) ? parsed.materials : [],
          };
        }
      }
    }

    // 兼容迁移旧版单画布本地存档
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        nodes?: CanvasNode[];
        edges?: CanvasEdge[];
        materials?: UploadedMaterial[];
      };
      if (Array.isArray(legacy.nodes) && legacy.nodes.length > 0) {
        const migrated = createEmptyBoard("旧画布");
        migrated.nodes = legacy.nodes;
        migrated.edges = Array.isArray(legacy.edges) ? legacy.edges : [];
        return {
          boards: [migrated],
          activeBoardId: migrated.id,
          materials: Array.isArray(legacy.materials) ? legacy.materials : [],
        };
      }
    }
  } catch {
    // 忽略异常存档，回退至空白画布
  }

  const first = createEmptyBoard("我的第一块画布");
  return {
    boards: [first],
    activeBoardId: first.id,
    materials: [],
  };
}

function getGapDistance(
  a: CanvasNode,
  b: CanvasNode,
  heights: Record<string, number>,
): { gap: number; midX: number; midY: number } {
  const ha = heights[a.id] ?? 140;
  const hb = heights[b.id] ?? 140;
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + ha, b.y + hb));
  const gap = Math.hypot(dx, dy);
  const midX = (a.x + a.width / 2 + (b.x + b.width / 2)) / 2;
  const midY = (a.y + ha / 2 + (b.y + hb / 2)) / 2;
  return { gap, midX, midY };
}

function nowLabel(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

export default function App() {
  const initialWorkspace = useMemo(() => loadInitialWorkspace(), []);
  const [boards, setBoards] = useState<CanvasBoard[]>(initialWorkspace.boards);
  const [activeBoardId, setActiveBoardId] = useState<string>(initialWorkspace.activeBoardId);
  const [materials, setMaterials] = useState<UploadedMaterial[]>(initialWorkspace.materials);
  const [nodeHeights, setNodeHeights] = useState<Record<string, number>>({});

  const [view, setView] = useState<WorkspaceView>("canvas");
  const [deckFeedbackMap, setDeckFeedbackMap] = useState<Record<string, DeckFeedback>>({});

  const [students, setStudents] = useState<Student[]>([]);
  const [currentStudent, setCurrentStudent] = useState<Student | null>(null);
  const [backendOnline, setBackendOnline] = useState(false);

  const panDrag = useRef<{ startX: number; startY: number; ox: number; oy: number } | null>(null);
  const [dockMode, setDockMode] = useState<DockMode>("canvas");
  const [linkSourceId, setLinkSourceId] = useState<string | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>(null);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [recentTools, setRecentTools] = useState<ToolTraceItem[]>([]);

  const [quickAskOpen, setQuickAskOpen] = useState(false);
  const [quickAskText, setQuickAskText] = useState("");
  const [emptyPromptText, setEmptyPromptText] = useState("");

  const [uploading, setUploading] = useState(false);
  const [fileDragOver, setFileDragOver] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "error" | "ok" } | null>(null);

  const dropInputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === activeBoardId) ?? boards[0],
    [boards, activeBoardId],
  );
  const nodes = activeBoard.nodes;
  const edges = activeBoard.edges;
  const pan = activeBoard.pan;
  const zoom = activeBoard.zoom;

  const showToast = useCallback((text: string, tone: "info" | "error" | "ok" = "info") => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const updateBoard = useCallback(
    (boardId: string, updater: (board: CanvasBoard) => CanvasBoard) => {
      setBoards((prev) => prev.map((b) => (b.id === boardId ? updater(b) : b)));
    },
    [],
  );

  // 延迟保存多画布工作区到 localStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const payload: SavedWorkspace = { boards, activeBoardId, materials };
        localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // 忽略存储空间不足
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [boards, activeBoardId, materials]);

  // 同步后端学生列表与资料库列表
  const syncBackend = useCallback(async () => {
    try {
      const list = await listStudents();
      setBackendOnline(true);
      setStudents(list);
      setCurrentStudent((prev) => {
        if (list.length === 0) return null;
        return list.find((s) => s.id === prev?.id) ?? list[0];
      });
    } catch {
      setBackendOnline(false);
      setStudents([DEMO_STUDENT]);
      setCurrentStudent((prev) => prev ?? DEMO_STUDENT);
      return;
    }

    try {
      const serverMaterials = await listMaterials();
      setMaterials(serverMaterials);
    } catch {
      // 保留本地已有列表，避免旧版后端未实现 GET /api/materials 时清空界面
    }
  }, []);

  useEffect(() => {
    void syncBackend();
  }, [syncBackend]);

  // 提问前确认已创建真实学生档案
  const ensureStudentReady = useCallback((): Student | null => {
    if (backendOnline && !currentStudent) {
      setActiveDrawer("students");
      showToast("请先在右上角创建你的学生档案，再向小灵提问", "info");
      return null;
    }
    return currentStudent ?? DEMO_STUDENT;
  }, [backendOnline, currentStudent, showToast]);

  // 复用统一的 SSE 流式消费器（画布卡片、旁注书批注、卡牌台教练共用）
  const runAgentStream = useCallback(
    async (params: {
      prompt: string;
      student: Student;
      materialIds?: number[];
      onToolCall: (item: ToolTraceItem) => void;
      onToolResult: (toolCallId: string, status: string, content: string) => void;
      onTextDelta: (delta: string) => void;
      onFail: (message: string) => void;
      onFinish: () => void;
    }) => {
      if (!backendOnline) {
        params.onFail("当前未连接到后端服务，请确认 FastAPI 后端已启动后刷新页面再试。");
        params.onFinish();
        return;
      }

      try {
        await streamChat({
          message: params.prompt,
          studentId: params.student.id,
          materialIds: params.materialIds ?? [],
          onEvent: (ev) => {
            if (ev.type === "tool_call") {
              const item: ToolTraceItem = {
                tool_call_id: ev.tool_call_id,
                tool_name: ev.tool_name,
                args: ev.args,
                status: "running",
              };
              setRecentTools((prev) => [item, ...prev.slice(0, 11)]);
              params.onToolCall(item);
            } else if (ev.type === "tool_result") {
              setRecentTools((prev) =>
                prev.map((t) =>
                  t.tool_call_id === ev.tool_call_id
                    ? { ...t, status: ev.status, content: ev.content }
                    : t,
                ),
              );
              params.onToolResult(ev.tool_call_id, ev.status, ev.content);
            } else if (ev.type === "text_delta") {
              params.onTextDelta(ev.content);
            } else if (ev.type === "error") {
              params.onFail(`调用出错：${ev.content}`);
              showToast(`对话出错：${ev.content}`, "error");
            } else if (ev.type === "done") {
              params.onFinish();
            }
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        params.onFail(`连接后端失败：${msg}`);
        showToast(msg, "error");
      } finally {
        params.onFinish();
      }
    },
    [backendOnline, showToast],
  );

  // 画布增删改切
  const handleSelectBoard = useCallback((id: string) => {
    setActiveBoardId(id);
    setLinkSourceId(null);
    setDockMode("canvas");
  }, []);

  const handleCreateBoard = useCallback(
    (title?: string) => {
      const boardTitle = title?.trim() || `新画布 ${boards.length + 1}`;
      const next = createEmptyBoard(boardTitle);
      setBoards((prev) => [next, ...prev]);
      setActiveBoardId(next.id);
      setActiveDrawer(null);
      setDockMode("canvas");
      setLinkSourceId(null);
      setView("canvas");
      showToast(`已新建空白画布「${next.title}」`, "ok");
    },
    [boards.length, showToast],
  );

  const handleRenameBoard = useCallback((id: string, title: string) => {
    setBoards((prev) =>
      prev.map((b) =>
        b.id === id ? { ...b, title, updatedAt: new Date().toISOString() } : b,
      ),
    );
  }, []);

  const handleDeleteBoard = useCallback(
    (id: string) => {
      setBoards((prev) => {
        const remaining = prev.filter((b) => b.id !== id);
        if (remaining.length === 0) {
          const fresh = createEmptyBoard("我的第一块画布");
          setActiveBoardId(fresh.id);
          return [fresh];
        }
        if (id === activeBoardId) {
          setActiveBoardId(remaining[0].id);
        }
        return remaining;
      });
      showToast("已删除画布", "info");
    },
    [activeBoardId, showToast],
  );

  const handleOpenDemoBoard = useCallback(() => {
    const existing = boards.find((b) => b.isDemo);
    if (existing) {
      setActiveBoardId(existing.id);
      showToast("已切换到「Python 闭包岛」示例画布", "info");
      return;
    }
    const demo = createDemoBoard();
    setBoards((prev) => [...prev, demo]);
    setActiveBoardId(demo.id);
    setDockMode("canvas");
    setLinkSourceId(null);
    showToast("已载入示例画布，可在「画布 / 旁注书 / 卡牌台」间切换体验", "ok");
  }, [boards, showToast]);

  const handleMeasure = useCallback((id: string, height: number) => {
    setNodeHeights((prev) => (prev[id] === height ? prev : { ...prev, [id]: height }));
  }, []);

  const handleMove = useCallback(
    (id: string, x: number, y: number) => {
      setDraggingNodeId(id);
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handleDragEnd = useCallback(() => {
    setDraggingNodeId(null);
  }, []);

  const visibleNodes = useMemo(() => nodes.filter((n) => !n.archived), [nodes]);
  const archivedCount = useMemo(() => nodes.filter((n) => n.archived).length, [nodes]);
  const routeNodes = useMemo(
    () => visibleNodes.filter((n) => n.kind !== "tutor"),
    [visibleNodes],
  );
  const masteredCount = useMemo(
    () => routeNodes.filter((n) => n.status === "mastered").length,
    [routeNodes],
  );

  // 计算磁吸配对：拖动时吸附最近卡片；静止时仅在示例画布展示 lambda ↔ 循环变量 i
  const magnetPair = useMemo(() => {
    const candidates = visibleNodes.filter((n) => n.kind !== "tutor");
    let best: { a: CanvasNode; b: CanvasNode; gap: number; midX: number; midY: number } | null = null;

    const pairsToCheck: [CanvasNode, CanvasNode][] = [];
    if (draggingNodeId) {
      const dragging = candidates.find((n) => n.id === draggingNodeId);
      if (dragging) {
        for (const other of candidates) {
          if (other.id !== dragging.id) pairsToCheck.push([dragging, other]);
        }
      }
    } else if (activeBoard.isDemo) {
      const lambdaNode = candidates.find((n) => n.id === "node_lambda");
      const loopNode = candidates.find((n) => n.id === "node_loop_i");
      if (lambdaNode && loopNode) {
        pairsToCheck.push([lambdaNode, loopNode]);
      }
    }

    for (const [a, b] of pairsToCheck) {
      const alreadyLinked = edges.some(
        (e) => (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id),
      );
      if (alreadyLinked) continue;
      const metric = getGapDistance(a, b, nodeHeights);
      const threshold = draggingNodeId ? 150 : 280;
      if (metric.gap <= threshold && (!best || metric.gap < best.gap)) {
        best = { a, b, ...metric };
      }
    }
    return best;
  }, [visibleNodes, edges, draggingNodeId, nodeHeights, activeBoard.isDemo]);

  // 画布：生成并流式填充回应节点
  const spawnTutorStream = useCallback(
    async (
      sourceIds: string[],
      title: string,
      prompt: string,
      anchorX: number,
      anchorY: number,
      materialIds: number[] = [],
    ) => {
      const student = ensureStudentReady();
      if (!student) return;

      const targetBoardId = activeBoard.id;
      const newId = `tutor_${Date.now()}`;
      const newNode: CanvasNode = {
        id: newId,
        kind: "tutor",
        title,
        body: "",
        status: "active",
        x: Math.round(anchorX),
        y: Math.round(anchorY),
        width: 344,
        streaming: true,
        tools: [],
      };
      const newEdges: CanvasEdge[] = sourceIds.map((srcId, i) => ({
        id: `e_${srcId}_${newId}_${i}`,
        from: srcId,
        to: newId,
        style: "flow",
      }));

      updateBoard(targetBoardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: [...b.nodes, newNode],
        edges: [...b.edges, ...newEdges],
      }));

      await runAgentStream({
        prompt,
        student,
        materialIds,
        onToolCall: (item) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            nodes: b.nodes.map((n) =>
              n.id === newId ? { ...n, tools: [...(n.tools ?? []), item] } : n,
            ),
          })),
        onToolResult: (toolCallId, status, content) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            nodes: b.nodes.map((n) =>
              n.id === newId
                ? {
                    ...n,
                    tools: (n.tools ?? []).map((t) =>
                      t.tool_call_id === toolCallId ? { ...t, status, content } : t,
                    ),
                  }
                : n,
            ),
          })),
        onTextDelta: (delta) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            nodes: b.nodes.map((n) => (n.id === newId ? { ...n, body: n.body + delta } : n)),
          })),
        onFail: (message) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            nodes: b.nodes.map((n) =>
              n.id === newId ? { ...n, body: n.body || message, streaming: false } : n,
            ),
          })),
        onFinish: () =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            nodes: b.nodes.map((n) => (n.id === newId ? { ...n, streaming: false } : n)),
          })),
      });
    },
    [activeBoard.id, ensureStudentReady, runAgentStream, updateBoard],
  );

  // 旁注书：生成或追问页边批注
  const streamMarginAnnotation = useCallback(
    async (params: {
      sourceKey: string;
      blockIndex: number;
      quote: string;
      kind: "question" | "quiz";
      title: string;
      prompt: string;
      materialId?: number;
    }) => {
      const student = ensureStudentReady();
      if (!student) return;

      const targetBoardId = activeBoard.id;
      const annId = `ann_${Date.now()}`;
      const newAnn: MarginAnnotation = {
        id: annId,
        sourceKey: params.sourceKey,
        blockIndex: params.blockIndex,
        quote: params.quote,
        kind: params.kind,
        title: params.title,
        body: "",
        streaming: true,
        tools: [],
        createdAt: nowLabel(),
      };

      updateBoard(targetBoardId, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        annotations: [newAnn, ...b.annotations],
      }));

      await runAgentStream({
        prompt: params.prompt,
        student,
        materialIds: params.materialId !== undefined ? [params.materialId] : [],
        onToolCall: (item) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            annotations: b.annotations.map((a) =>
              a.id === annId ? { ...a, tools: [...(a.tools ?? []), item] } : a,
            ),
          })),
        onToolResult: (toolCallId, status, content) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            annotations: b.annotations.map((a) =>
              a.id === annId
                ? {
                    ...a,
                    tools: (a.tools ?? []).map((t) =>
                      t.tool_call_id === toolCallId ? { ...t, status, content } : t,
                    ),
                  }
                : a,
            ),
          })),
        onTextDelta: (delta) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            annotations: b.annotations.map((a) =>
              a.id === annId ? { ...a, body: a.body + delta } : a,
            ),
          })),
        onFail: (message) =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            annotations: b.annotations.map((a) =>
              a.id === annId ? { ...a, body: a.body || message, streaming: false } : a,
            ),
          })),
        onFinish: () =>
          updateBoard(targetBoardId, (b) => ({
            ...b,
            annotations: b.annotations.map((a) =>
              a.id === annId ? { ...a, streaming: false } : a,
            ),
          })),
      });
    },
    [activeBoard.id, ensureStudentReady, runAgentStream, updateBoard],
  );

  const handleAskMargin = useCallback(
    (params: {
      sourceKey: string;
      blockIndex: number;
      quote: string;
      kind: "question" | "quiz";
      materialId?: number;
    }) => {
      const prompt =
        params.kind === "quiz"
          ? `围绕下面这段原文，给我出一道能检验是否真懂的小题（先只出题和一点点提示，不要直接给答案）：\n\n“${params.quote}”`
          : `请用生活类比帮我把下面这段话讲透，并点出最容易踩的坑：\n\n“${params.quote}”`;
      void streamMarginAnnotation({
        ...params,
        title: params.kind === "quiz" ? "随堂小测" : "小灵旁注",
        prompt,
      });
    },
    [streamMarginAnnotation],
  );

  const handleReplyAnnotation = useCallback(
    (ann: MarginAnnotation, replyText: string, materialId?: number) => {
      const prompt = [
        `刚才的原文摘录是：“${ann.quote}”`,
        `之前的批注是：${ann.body}`,
        `现在学生的回答/追问是：${replyText}`,
        `请给出鼓励且精准的反馈，并指出还差哪一小步。`,
      ].join("\n\n");
      void streamMarginAnnotation({
        sourceKey: ann.sourceKey,
        blockIndex: ann.blockIndex,
        quote: ann.quote,
        kind: "question",
        title: "批改与追问",
        prompt,
        materialId,
      });
    },
    [streamMarginAnnotation],
  );

  const handleAddHighlight = useCallback(
    (sourceKey: string, blockIndex: number, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      updateBoard(activeBoard.id, (b) => {
        if (
          b.highlights.some(
            (h) => h.sourceKey === sourceKey && h.blockIndex === blockIndex && h.text === clean,
          )
        ) {
          return b;
        }
        return {
          ...b,
          highlights: [
            ...b.highlights,
            {
              id: `hl_${Date.now()}`,
              sourceKey,
              blockIndex,
              text: clean,
              color: "blue",
            },
          ],
        };
      });
      showToast("已涂上高光", "ok");
    },
    [activeBoard.id, showToast, updateBoard],
  );

  const handleRemoveHighlight = useCallback(
    (id: string) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        highlights: b.highlights.filter((h) => h.id !== id),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        annotations: b.annotations.filter((a) => a.id !== id),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handlePinToCanvas = useCallback(
    (payload: {
      title: string;
      body: string;
      code?: string;
      annotationId?: string;
      materialId?: number;
    }) => {
      const newId = `pin_${Date.now()}`;
      const count = activeBoard.nodes.length;
      const node: CanvasNode = {
        id: newId,
        kind: payload.annotationId ? "concept" : "note",
        title: payload.title,
        body: payload.body,
        code: payload.code,
        tag: payload.annotationId ? "来自旁注书" : "原文摘录",
        status: "active",
        x: Math.round(120 + (count % 4) * 56),
        y: Math.round(120 + (count % 3) * 64),
        width: 280,
        materialId: payload.materialId,
      };
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: [...b.nodes, node],
        annotations: payload.annotationId
          ? b.annotations.map((a) =>
              a.id === payload.annotationId ? { ...a, pinnedNodeId: newId } : a,
            )
          : b.annotations,
      }));
      showToast("已钉回当前画布，切到「画布」或「卡牌台」即可使用", "ok");
    },
    [activeBoard.id, activeBoard.nodes.length, showToast, updateBoard],
  );

  // 卡牌台：再讲浅一点 / 费曼交卷批改
  const handleRequestCardCoach = useCallback(
    async (node: CanvasNode, mode: "simplify" | "check", answerText?: string) => {
      const student = ensureStudentReady();
      if (!student) return;

      const cardId = node.id;
      const prompt =
        mode === "simplify"
          ? `我在学知识卡「${node.title}」（内容：${node.body}${node.code ? `\n代码：\n${node.code}` : ""}），感觉还是有点抽象。请用更简单有趣的生活比喻重新讲一遍，控制在 150 字左右。`
          : `围绕知识卡「${node.title}」（内容：${node.body}），我用自己的话复述如下：\n\n“${answerText}”\n\n请像温暖的私教一样批改：我讲对了什么？哪里漏了或容易误解？`;
      const promptLabel = mode === "simplify" ? "更浅显的类比" : "小灵批改反馈";

      setDeckFeedbackMap((prev) => ({
        ...prev,
        [cardId]: { body: "", streaming: true, tools: [], promptLabel },
      }));

      await runAgentStream({
        prompt,
        student,
        materialIds: node.materialId !== undefined ? [node.materialId] : [],
        onToolCall: (item) =>
          setDeckFeedbackMap((prev) => {
            const cur = prev[cardId];
            if (!cur) return prev;
            return { ...prev, [cardId]: { ...cur, tools: [...cur.tools, item] } };
          }),
        onToolResult: (toolCallId, status, content) =>
          setDeckFeedbackMap((prev) => {
            const cur = prev[cardId];
            if (!cur) return prev;
            return {
              ...prev,
              [cardId]: {
                ...cur,
                tools: cur.tools.map((t) =>
                  t.tool_call_id === toolCallId ? { ...t, status, content } : t,
                ),
              },
            };
          }),
        onTextDelta: (delta) =>
          setDeckFeedbackMap((prev) => {
            const cur = prev[cardId];
            if (!cur) return prev;
            return { ...prev, [cardId]: { ...cur, body: cur.body + delta } };
          }),
        onFail: (message) =>
          setDeckFeedbackMap((prev) => {
            const cur = prev[cardId];
            if (!cur) return prev;
            return {
              ...prev,
              [cardId]: { ...cur, body: cur.body || message, streaming: false },
            };
          }),
        onFinish: () =>
          setDeckFeedbackMap((prev) => {
            const cur = prev[cardId];
            if (!cur) return prev;
            return { ...prev, [cardId]: { ...cur, streaming: false } };
          }),
      });
    },
    [ensureStudentReady, runAgentStream],
  );

  const handleCombineAsk = useCallback(
    (a: CanvasNode, b: CanvasNode, midX: number, midY: number) => {
      if (!ensureStudentReady()) return;
      const prompt = [
        `请用轻松生动的生活类比，帮我搞懂下面这两张知识卡片之间的关系：`,
        `【卡片1：${a.title}】${a.body}${a.code ? `\n代码：\n${a.code}` : ""}`,
        `【卡片2：${b.title}】${b.body}${b.code ? `\n代码：\n${b.code}` : ""}`,
        `最后给我一个小问题检验我有没有真懂。`,
      ].join("\n\n");

      const matIds = [a.materialId, b.materialId].filter((id): id is number => id !== undefined);
      updateBoard(activeBoard.id, (board) => ({
        ...board,
        edges: [
          ...board.edges,
          { id: `e_pair_${a.id}_${b.id}_${Date.now()}`, from: a.id, to: b.id, style: "solid" },
        ],
      }));
      const targetX = midX - 172;
      const targetY = midY + 95;
      void spawnTutorStream(
        [a.id, b.id],
        `${a.title} × ${b.title}`,
        prompt,
        targetX,
        targetY,
        matIds,
      );
      const screenBottom = (targetY + 250) * zoom + pan.y;
      const safeLimit = window.innerHeight - 96;
      if (screenBottom > safeLimit) {
        updateBoard(activeBoard.id, (board) => ({
          ...board,
          pan: { ...board.pan, y: Math.round(board.pan.y - (screenBottom - safeLimit)) },
        }));
      }
    },
    [activeBoard.id, ensureStudentReady, pan.y, spawnTutorStream, updateBoard, zoom],
  );

  const handleAskFromNode = useCallback(
    (node: CanvasNode, userReply: string) => {
      const prompt = [
        `围绕卡片「${node.title}」（内容：${node.body}），学生的回应/提问是：`,
        userReply,
        `请像有温度的真人私教一样回应，并用费曼追问检验理解。`,
      ].join("\n\n");
      const matIds = node.materialId !== undefined ? [node.materialId] : [];
      void spawnTutorStream(
        [node.id],
        "小灵追问",
        prompt,
        node.x + node.width + 72,
        node.y + 18,
        matIds,
      );
    },
    [spawnTutorStream],
  );

  const handleFreeAsk = useCallback(
    (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      if (!ensureStudentReady()) return;

      const offset = (visibleNodes.length % 4) * 28;
      const centerX = (window.innerWidth / 2 - pan.x) / zoom - 172 + offset;
      const centerY = (window.innerHeight / 2 - pan.y) / zoom - 120 + offset;
      const shortTitle = trimmed.length > 14 ? `${trimmed.slice(0, 14)}…` : trimmed;
      void spawnTutorStream([], shortTitle, trimmed, centerX, centerY, []);
      setQuickAskText("");
      setEmptyPromptText("");
      setQuickAskOpen(false);
      setView("canvas");
    },
    [ensureStudentReady, pan.x, pan.y, spawnTutorStream, visibleNodes.length, zoom],
  );

  const handleLinkClick = useCallback(
    (id: string) => {
      if (!linkSourceId) {
        setLinkSourceId(id);
        showToast("已选中起点卡片，请再点选另一张卡片建立连接", "info");
        return;
      }
      if (linkSourceId === id) {
        setLinkSourceId(null);
        return;
      }
      const a = nodes.find((n) => n.id === linkSourceId);
      const b = nodes.find((n) => n.id === id);
      setLinkSourceId(null);
      setDockMode("canvas");
      if (!a || !b) return;
      const metric = getGapDistance(a, b, nodeHeights);
      handleCombineAsk(a, b, metric.midX, metric.midY);
    },
    [linkSourceId, nodes, nodeHeights, handleCombineAsk, showToast],
  );

  const handleCreateCard = useCallback(() => {
    const noteCount = nodes.filter((n) => n.id.startsWith("note_")).length;
    const x = Math.round((window.innerWidth / 2 - pan.x) / zoom - 120 + (noteCount % 3) * 32);
    const y = Math.round((window.innerHeight / 2 - pan.y) / zoom - 90 + (noteCount % 2) * 28);
    const card: CanvasNode = {
      id: `note_${Date.now()}`,
      kind: "note",
      title: "新的灵感便签",
      body: "双击这里写下你的笔记、疑问或类比…",
      status: "draft",
      x,
      y,
      width: 240,
      tilt: (noteCount % 2 === 0 ? -1 : 1) * 1.2,
    };
    const nextDeckIdx = routeNodes.length;
    updateBoard(activeBoard.id, (b) => ({
      ...b,
      updatedAt: new Date().toISOString(),
      nodes: [...b.nodes, card],
      deckIndex: view === "deck" ? nextDeckIdx : b.deckIndex,
    }));
    showToast(
      view === "deck" ? "已新建卡片并切到这张卡" : "已新建便签卡，双击即可编辑",
      "ok",
    );
  }, [activeBoard.id, nodes, pan.x, pan.y, routeNodes.length, showToast, updateBoard, view, zoom]);

  const handleSpawnMaterialNode = useCallback(
    (m: UploadedMaterial, worldX?: number, worldY?: number) => {
      const x =
        worldX !== undefined
          ? Math.round(worldX - 135)
          : Math.round((window.innerWidth / 2 - pan.x) / zoom - 135);
      const y =
        worldY !== undefined
          ? Math.round(worldY - 65)
          : Math.round((window.innerHeight / 2 - pan.y) / zoom - 65);
      const node: CanvasNode = {
        id: `mat_${m.material_id}_${Date.now()}`,
        kind: "material",
        title: m.filename,
        body: `已入库资料（${formatBytes(m.size)}）。点下方按钮让小灵梳理要点，或在「旁注书」精读批注。`,
        tag: m.filename.split(".").pop()?.toUpperCase() || "FILE",
        status: "active",
        x,
        y,
        width: 270,
        materialId: m.material_id,
      };
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: [...b.nodes, node],
        bookSourceKey: `mat:${m.material_id}`,
      }));
      setActiveDrawer(null);
      showToast(`已在「${activeBoard.title}」生成「${m.filename}」节点`, "ok");
    },
    [activeBoard.id, activeBoard.title, pan.x, pan.y, showToast, updateBoard, zoom],
  );

  const handleUploadFile = useCallback(
    async (file: File, dropX?: number, dropY?: number) => {
      setUploading(true);
      try {
        const uploaded = await uploadMaterial(file);
        setMaterials((prev) => [
          uploaded,
          ...prev.filter((m) => m.material_id !== uploaded.material_id),
        ]);
        handleSpawnMaterialNode(uploaded, dropX, dropY);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`上传失败：${msg}`, "error");
      } finally {
        setUploading(false);
      }
    },
    [handleSpawnMaterialNode, showToast],
  );

  const handleCreateStudent = useCallback(
    async (name: string, learningStyle: string) => {
      try {
        const created = await createStudent(name, learningStyle);
        setStudents((prev) => [created, ...prev]);
        setCurrentStudent(created);
        showToast(`已创建并切换至「${created.name}」`, "ok");
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), "error");
      }
    },
    [showToast],
  );

  const handleDeleteStudent = useCallback(
    async (id: number) => {
      try {
        await deleteStudent(id);
        setStudents((prev) => {
          const next = prev.filter((s) => s.id !== id);
          if (currentStudent?.id === id) setCurrentStudent(next[0] ?? null);
          return next;
        });
        showToast("已删除学生记录", "ok");
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), "error");
      }
    },
    [currentStudent?.id, showToast],
  );

  const handleSetNodeStatus = useCallback(
    (id: string, status: NodeStatus) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        nodes: b.nodes.map((n) => (n.id === id ? { ...n, status } : n)),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handleCycleStatus = useCallback(
    (id: string) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        nodes: b.nodes.map((n) => (n.id === id ? { ...n, status: NEXT_STATUS[n.status] } : n)),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handleUpdateNode = useCallback(
    (id: string, patch: Partial<CanvasNode>) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handleArchiveNode = useCallback(
    (id: string) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        nodes: b.nodes.map((n) => (n.id === id ? { ...n, archived: true } : n)),
      }));
      showToast("已收入收集盒，可随时放回画布", "info");
    },
    [activeBoard.id, showToast, updateBoard],
  );

  const handleRestoreNode = useCallback(
    (id: string) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        nodes: b.nodes.map((n) => (n.id === id ? { ...n, archived: false } : n)),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handleDeleteNode = useCallback(
    (id: string) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: b.nodes.filter((n) => n.id !== id),
        edges: b.edges.filter((e) => e.from !== id && e.to !== id),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  const handleFocusNode = useCallback(
    (node: CanvasNode) => {
      const h = nodeHeights[node.id] ?? 160;
      setView("canvas");
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        pan: {
          x: Math.round(window.innerWidth / 2 - (node.x + node.width / 2) * b.zoom),
          y: Math.round(window.innerHeight / 2 - (node.y + h / 2) * b.zoom),
        },
      }));
    },
    [activeBoard.id, nodeHeights, updateBoard],
  );

  const handleCenterView = useCallback(() => {
    updateBoard(activeBoard.id, (b) => ({
      ...b,
      pan: { x: 0, y: 0 },
      zoom: 1,
    }));
    showToast("已回到画布中心", "info");
  }, [activeBoard.id, showToast, updateBoard]);

  const handleZoomBy = useCallback(
    (delta: number) => {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        zoom: Math.max(0.6, Math.min(1.5, Number((b.zoom + delta).toFixed(2)))),
      }));
    },
    [activeBoard.id, updateBoard],
  );

  // 背景拖拽平移与 Ctrl+滚轮缩放
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (activeDrawer === "students" || activeDrawer === "receipt" || activeDrawer === "canvases") {
      setActiveDrawer(null);
    }
    panDrag.current = { startX: e.clientX, startY: e.clientY, ox: pan.x, oy: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panDrag.current) return;
    const nextPan = {
      x: panDrag.current.ox + (e.clientX - panDrag.current.startX),
      y: panDrag.current.oy + (e.clientY - panDrag.current.startY),
    };
    updateBoard(activeBoard.id, (b) => ({ ...b, pan: nextPan }));
  };

  const handleCanvasPointerUp = () => {
    panDrag.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (view !== "canvas") return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        zoom: Math.max(0.6, Math.min(1.5, Number((b.zoom - e.deltaY * 0.0012).toFixed(2)))),
      }));
    } else {
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        pan: { x: b.pan.x - e.deltaX * 0.6, y: b.pan.y - e.deltaY * 0.6 },
      }));
    }
  };

  const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setFileDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const worldX = (e.clientX - pan.x) / zoom;
    const worldY = (e.clientY - pan.y) / zoom;
    void handleUploadFile(file, worldX, worldY);
  };

  const dotStep = Math.max(16, 28 * zoom);
  const needsStudentSetup = backendOnline && !currentStudent;

  return (
    <div
      className="relative w-screen h-screen overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setFileDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setFileDragOver(false);
      }}
      onDrop={handleFileDrop}
      onWheel={handleWheel}
    >
      {/* 隐藏文件选择框 */}
      <input
        ref={dropInputRef}
        type="file"
        accept=".md,.markdown,.txt,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleUploadFile(file);
          e.target.value = "";
        }}
      />

      {/* 随平移与缩放流动的点阵底纹 */}
      <div
        className="pointer-events-none absolute inset-0 canvas-dots"
        style={{
          backgroundSize: `${view === "canvas" ? dotStep : 28}px ${view === "canvas" ? dotStep : 28}px`,
          backgroundPosition: view === "canvas" ? `${pan.x}px ${pan.y}px` : "0px 0px",
          opacity: view === "canvas" ? 1 : 0.45,
        }}
      />

      {/* 柔和水雾氛围光晕 */}
      <div className="pointer-events-none fixed -top-28 left-1/4 w-[520px] h-[520px] rounded-full bg-[#b9dcff]/45 blur-3xl" />
      <div className="pointer-events-none fixed top-1/3 right-[10%] w-[460px] h-[460px] rounded-full bg-[#9bf2d2]/28 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-24 left-1/3 w-[520px] h-[520px] rounded-full bg-[#d4e8ff]/55 blur-3xl" />

      {/* 视图 1：无边知识画布 */}
      {view === "canvas" && (
        <>
          <div
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className="absolute inset-0 cursor-grab active:cursor-grabbing"
          >
            <div
              className="relative w-full h-full origin-top-left"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              <CanvasEdges nodes={nodes} edges={edges} nodeHeights={nodeHeights} />

              {visibleNodes.map((node) => (
                <NodeCard
                  key={node.id}
                  node={node}
                  zoom={zoom}
                  isHero={node.id === "node_closure"}
                  isMagnetTarget={
                    magnetPair !== null &&
                    (magnetPair.a.id === node.id || magnetPair.b.id === node.id)
                  }
                  isLinkMode={dockMode === "link"}
                  isLinkSelected={linkSourceId === node.id}
                  onMove={handleMove}
                  onDragEnd={handleDragEnd}
                  onMeasure={handleMeasure}
                  onCycleStatus={handleCycleStatus}
                  onUpdate={handleUpdateNode}
                  onArchive={handleArchiveNode}
                  onDelete={handleDeleteNode}
                  onAskFromNode={handleAskFromNode}
                  onLinkClick={handleLinkClick}
                />
              ))}

              {/* 磁吸连线提问触发气泡 */}
              {magnetPair && dockMode !== "link" && (
                <div
                  style={{
                    left: magnetPair.midX,
                    top: magnetPair.midY,
                    transform: "translate(-50%, -50%)",
                  }}
                  className="absolute z-30 flex flex-col items-center pointer-events-none"
                >
                  <div className="w-12 h-12 rounded-full border-2 border-dashed border-[#1b6fc2]/65 bg-[#d9ebff]/45 flex items-center justify-center animate-pulse-soft backdrop-blur-sm">
                    <Link2 className="w-5 h-5 text-[#1b6fc2]" />
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCombineAsk(
                        magnetPair.a,
                        magnetPair.b,
                        magnetPair.midX,
                        magnetPair.midY,
                      );
                    }}
                    className="pointer-events-auto mt-2 glass-card-hero rounded-full px-3.5 py-1.5 text-[12px] font-medium text-[#1b6fc2] hover:bg-[#1b6fc2] hover:text-white transition-all whitespace-nowrap active:scale-95"
                  >
                    点一下问小灵：这俩有啥关系？
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 空白画布引导卡 */}
          {visibleNodes.length === 0 && (
            <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center px-6">
              <div className="pointer-events-auto glass-card-hero rounded-3xl p-7 w-full max-w-[470px] text-center space-y-5">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e5f2ff] text-[#1b6fc2] text-[12px] font-medium">
                    <Sparkles className="w-3.5 h-3.5" />
                    {activeBoard.title}
                  </div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-[#0b1d2d]">
                    开始这块新画布
                  </h1>
                  <p className="text-[13.5px] text-[#4b5d70]">
                    画布摆关系 · 旁注书精读批注 · 卡牌台专注闯关
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleFreeAsk(emptyPromptText);
                  }}
                  className="flex items-center gap-2 rounded-full bg-white/90 border border-[#c7d6e4] pl-4 pr-1.5 py-1.5 focus-within:ring-2 focus-within:ring-[#1b6fc2]/35 transition-shadow"
                >
                  <input
                    type="text"
                    value={emptyPromptText}
                    onChange={(e) => setEmptyPromptText(e.target.value)}
                    placeholder="问小灵一个问题，回答会变成画布卡片…"
                    className="flex-1 min-w-0 bg-transparent border-none text-[13.5px] text-[#0b1d2d] placeholder:text-[#6f8295] focus:outline-none select-text"
                  />
                  <button
                    type="submit"
                    disabled={!emptyPromptText.trim()}
                    className="w-8 h-8 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#b5c9de] text-white flex items-center justify-center shrink-0 transition-colors"
                    title="发送给小灵"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                </form>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveDrawer("students")}
                    className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium flex items-center gap-1.5 transition-colors ${
                      needsStudentSetup
                        ? "bg-[#1b6fc2] text-white hover:bg-[#145ca3]"
                        : "bg-[#e3f5ee] text-[#056143] hover:bg-[#d1efe3]"
                    }`}
                  >
                    {!needsStudentSetup && <Check className="w-3.5 h-3.5" />}
                    <span>
                      {needsStudentSetup
                        ? "1. 先建档"
                        : `已选：${currentStudent?.name ?? DEMO_STUDENT.name}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => dropInputRef.current?.click()}
                    disabled={uploading}
                    className="rounded-full px-3.5 py-1.5 bg-white/85 hover:bg-white border border-[#cbd8e3] text-[12.5px] font-medium text-[#1b6fc2] flex items-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploading ? "上传中…" : "上传笔记"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCreateCard}
                    className="rounded-full px-3.5 py-1.5 bg-white/85 hover:bg-white border border-[#cbd8e3] text-[12.5px] font-medium text-[#2c3f52] flex items-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>写便签</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleOpenDemoBoard}
                  className="text-[12px] text-[#5c7185] hover:text-[#1b6fc2] transition-colors"
                >
                  想一次体验三种模式？打开「Python 闭包岛」示例 →
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* 视图 2：活页旁注书 */}
      {view === "book" && (
        <MarginBookView
          board={activeBoard}
          materials={materials}
          uploading={uploading}
          onChangeSource={(bookSourceKey) =>
            updateBoard(activeBoard.id, (b) => ({ ...b, bookSourceKey }))
          }
          onUploadClick={() => dropInputRef.current?.click()}
          onAskMargin={handleAskMargin}
          onReplyAnnotation={handleReplyAnnotation}
          onAddHighlight={handleAddHighlight}
          onRemoveHighlight={handleRemoveHighlight}
          onPinToCanvas={handlePinToCanvas}
          onDeleteAnnotation={handleDeleteAnnotation}
        />
      )}

      {/* 视图 3：闯关卡牌台 */}
      {view === "deck" && (
        <CardDeckView
          board={activeBoard}
          feedbackMap={deckFeedbackMap}
          onChangeDeckIndex={(deckIndex) =>
            updateBoard(activeBoard.id, (b) => ({ ...b, deckIndex }))
          }
          onSetNodeStatus={handleSetNodeStatus}
          onRequestCardCoach={handleRequestCardCoach}
          onCreateCard={handleCreateCard}
          onGoToBook={() => setView("book")}
          onOpenDemoBoard={handleOpenDemoBoard}
        />
      )}

      {/* 顶部左：画布切换器 + 新建画布按钮（三种模式共享） */}
      <div className="fixed top-5 left-7 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveDrawer((d) => (d === "canvases" ? null : "canvases"))}
          className="glass-pill rounded-full pl-3.5 pr-3 py-2 flex items-center gap-2 hover:bg-white/95 transition-colors max-w-[290px]"
          title={
            backendOnline
              ? "后端已连接 · 点击切换或管理画布"
              : "后端暂未连接 · 点击切换或管理画布"
          }
        >
          <span
            onClick={(e) => {
              if (!backendOnline) {
                e.stopPropagation();
                void syncBackend();
              }
            }}
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              backendOnline ? "bg-[#26c48c]" : "bg-[#e5a24a] animate-pulse-soft"
            }`}
          />
          <span className="text-[14.5px] font-semibold tracking-tight text-[#0b1d2d] truncate">
            {activeBoard.title}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#5c7185] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => handleCreateBoard()}
          title="新建空白画布"
          className="glass-pill rounded-full w-9 h-9 flex items-center justify-center text-[#1b6fc2] hover:bg-[#1b6fc2] hover:text-white transition-colors"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* 顶部右：学生档案 / 画布缩放 / 工具线索回执（仅产生记录后显示） */}
      <div className="fixed top-5 right-7 z-30 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveDrawer((d) => (d === "students" ? null : "students"))}
            className={`glass-pill rounded-full pl-1.5 pr-3 py-1 flex items-center gap-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              needsStudentSetup
                ? "text-[#1b6fc2] ring-1 ring-[#1b6fc2]/35 bg-[#eef6ff]/90 hover:bg-white"
                : "text-[#0b1d2d] hover:bg-white/95"
            }`}
          >
            <span className="w-6 h-6 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[11px] font-semibold flex items-center justify-center">
              {currentStudent ? currentStudent.name.slice(0, 1) || "学" : "+"}
            </span>
            <span>{currentStudent ? currentStudent.name : "点击建档"}</span>
          </button>

          {view === "canvas" && (
            <div className="glass-pill rounded-full px-2 py-1 flex items-center gap-1 text-[12px] text-[#3a4d60]">
              <button
                type="button"
                onClick={() => handleZoomBy(-0.1)}
                className="p-1 rounded-full hover:bg-[#dce9f6]"
                title="缩小"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="min-w-[40px] text-center font-medium text-[#0b1d2d]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => handleZoomBy(0.1)}
                className="p-1 rounded-full hover:bg-[#dce9f6]"
                title="放大"
              >
                <Plus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleCenterView}
                className="p-1 rounded-full hover:bg-[#dce9f6]"
                title="回到画布中心"
              >
                <LocateFixed className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {recentTools.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveDrawer((d) => (d === "receipt" ? null : "receipt"))}
            className="glass-pill rounded-full px-3.5 py-1.5 flex items-center gap-1.5 text-[12px] text-[#3d4f60] hover:text-[#0b1d2d] transition-colors whitespace-nowrap"
          >
            <ReceiptText className="w-3.5 h-3.5 text-[#0c8e67]" />
            <span>最近翻阅 {recentTools.length} 条线索</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* 连线模式提示横幅 */}
      {view === "canvas" && dockMode === "link" && (
        <div className="fixed top-[68px] left-1/2 -translate-x-1/2 z-30 glass-card-hero rounded-full px-4 py-1.5 text-[12.5px] font-medium text-[#1b6fc2] flex items-center gap-2 whitespace-nowrap">
          <Link2 className="w-3.5 h-3.5" />
          <span>
            {linkSourceId
              ? "已选好第一张卡，点击第二张卡让小灵连线对比！"
              : "连线提问模式：依次点击两张卡片（再次点击按钮退出）"}
          </span>
        </div>
      )}

      {/* 全屏拖拽文件浮层 */}
      {fileDragOver && (
        <div className="pointer-events-none fixed inset-4 z-50 rounded-3xl border-2 border-dashed border-[#1b6fc2] bg-[#e6f2ff]/65 backdrop-blur-md flex flex-col items-center justify-center gap-2 text-[#0c4f94]">
          <Upload className="w-10 h-10" />
          <span className="text-[18px] font-semibold">
            松手上传，立刻加入「{activeBoard.title}」
          </span>
          <span className="text-[13px] opacity-80">支持 .md / .txt / .pdf</span>
        </div>
      )}

      {/* 浮动快速提问条 */}
      {quickAskOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleFreeAsk(quickAskText);
          }}
          className="fixed bottom-[82px] left-1/2 -translate-x-1/2 z-40 glass-card-hero rounded-full pl-4 pr-1.5 py-1.5 w-[min(460px,calc(100vw-32px))] flex items-center gap-2"
        >
          <input
            autoFocus
            type="text"
            value={quickAskText}
            onChange={(e) => setQuickAskText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuickAskOpen(false);
            }}
            placeholder={`在「${activeBoard.title}」里问小灵…`}
            className="flex-1 min-w-0 bg-transparent border-none text-[13.5px] text-[#0b1d2d] placeholder:text-[#6f8295] focus:outline-none select-text"
          />
          <button
            type="submit"
            disabled={!quickAskText.trim()}
            className="w-8 h-8 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#b5c9de] text-white flex items-center justify-center shrink-0 transition-colors"
            title="发送给小灵"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* 浮动抽屉 */}
      <Drawers
        activeDrawer={activeDrawer}
        onClose={() => setActiveDrawer(null)}
        backendOnline={backendOnline}
        boards={boards}
        activeBoardId={activeBoard.id}
        onSelectBoard={handleSelectBoard}
        onCreateBoard={handleCreateBoard}
        onRenameBoard={handleRenameBoard}
        onDeleteBoard={handleDeleteBoard}
        onOpenDemoBoard={handleOpenDemoBoard}
        students={students}
        currentStudent={currentStudent}
        onSelectStudent={(st) => {
          setCurrentStudent(st);
          setActiveDrawer(null);
          showToast(`已切换至「${st.name}」`, "ok");
        }}
        onCreateStudent={handleCreateStudent}
        onDeleteStudent={handleDeleteStudent}
        materials={materials}
        uploading={uploading}
        onUploadFile={(file) => handleUploadFile(file)}
        onSpawnMaterialNode={(m) => handleSpawnMaterialNode(m)}
        nodes={nodes}
        onFocusNode={handleFocusNode}
        onRestoreNode={handleRestoreNode}
        onDeleteNode={handleDeleteNode}
        recentTools={recentTools}
      />

      {/* 轻提示 Toast */}
      {toast && (
        <div
          className={[
            "fixed bottom-[82px] right-7 z-50 glass-card-hero rounded-full px-4 py-2 text-[12.5px] font-medium whitespace-nowrap",
            toast.tone === "error"
              ? "text-[#a33d2e] bg-[#fff2ef]/90"
              : toast.tone === "ok"
                ? "text-[#056143] bg-[#ebfcf4]/90"
                : "text-[#0c4f94]",
          ].join(" ")}
        >
          {toast.text}
        </div>
      )}

      {/* 底部居中统一 Dock：三模式切换 + 极简上下文动作 */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-24px)]">
        <div className="glass-pill rounded-full px-2 py-1.5 flex items-center gap-1 overflow-x-auto">
          {/* 三模式切换 */}
          <div className="flex items-center gap-0.5 bg-[#e9f1f9]/85 rounded-full p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setView("canvas");
                setActiveDrawer(null);
              }}
              className={`rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap transition-all ${
                view === "canvas"
                  ? "bg-[#1b6fc2] text-white shadow-sm"
                  : "text-[#3a4d60] hover:text-[#0b1d2d]"
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>画布</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setView("book");
                setDockMode("canvas");
                setQuickAskOpen(false);
                setActiveDrawer(null);
              }}
              className={`rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap transition-all ${
                view === "book"
                  ? "bg-[#1b6fc2] text-white shadow-sm"
                  : "text-[#3a4d60] hover:text-[#0b1d2d]"
              }`}
            >
              <BookText className="w-3.5 h-3.5" />
              <span>旁注书</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setView("deck");
                setDockMode("canvas");
                setQuickAskOpen(false);
                setActiveDrawer(null);
              }}
              className={`rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap transition-all ${
                view === "deck"
                  ? "bg-[#1b6fc2] text-white shadow-sm"
                  : "text-[#3a4d60] hover:text-[#0b1d2d]"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>
                卡牌台{routeNodes.length > 0 ? ` (${masteredCount}/${routeNodes.length})` : ""}
              </span>
            </button>
          </div>

          <div className="w-px h-4 bg-[#c1d0de] mx-1 shrink-0" />

          {/* 上下文动作 */}
          {view === "canvas" && (
            <>
              <button
                type="button"
                onClick={handleCreateCard}
                className="rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[#3a4d60] hover:bg-[#dce9f6]/70 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新便签</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveDrawer(null);
                  setQuickAskOpen((v) => !v);
                }}
                className={`rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap shrink-0 ${
                  quickAskOpen
                    ? "bg-[#1b6fc2] text-white"
                    : "bg-[#e7f1fb] text-[#1b6fc2] hover:bg-[#d7e8fb]"
                }`}
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>问小灵</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveDrawer(null);
                  setQuickAskOpen(false);
                  setLinkSourceId(null);
                  setDockMode((m) => (m === "link" ? "canvas" : "link"));
                }}
                className={`rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap shrink-0 ${
                  dockMode === "link"
                    ? "bg-[#1b6fc2] text-white"
                    : "text-[#3a4d60] hover:bg-[#dce9f6]/70"
                }`}
              >
                <Spline className="w-3.5 h-3.5" />
                <span>连线</span>
              </button>
            </>
          )}

          {view === "deck" && (
            <button
              type="button"
              onClick={handleCreateCard}
              className="rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[#3a4d60] hover:bg-[#dce9f6]/70 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新卡片</span>
            </button>
          )}

          {view === "book" && (
            <button
              type="button"
              onClick={() => dropInputRef.current?.click()}
              disabled={uploading}
              className="rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[#1b6fc2] hover:bg-[#e7f1fb] whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? "上传中…" : "传原文"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setQuickAskOpen(false);
              setActiveDrawer((d) => (d === "shelf" ? null : "shelf"));
            }}
            className={`rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap shrink-0 ${
              activeDrawer === "shelf"
                ? "bg-[#1b6fc2] text-white"
                : "text-[#3a4d60] hover:bg-[#dce9f6]/70"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>资料库 ({materials.length})</span>
          </button>

          {view === "canvas" && (
            <button
              type="button"
              onClick={() => {
                setQuickAskOpen(false);
                setActiveDrawer((d) => (d === "inbox" ? null : "inbox"));
              }}
              className={`rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap shrink-0 ${
                activeDrawer === "inbox"
                  ? "bg-[#1b6fc2] text-white"
                  : "text-[#3a4d60] hover:bg-[#dce9f6]/70"
              }`}
            >
              <Inbox className="w-3.5 h-3.5" />
              <span>收集盒 ({archivedCount})</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
