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
  Plus,
  ReceiptText,
  Sparkles,
  Spline,
  Upload,
} from "lucide-react";
import { CanvasEdges } from "./components/CanvasEdges";
import { Drawers } from "./components/Drawers";
import { FocusCardOverlay, type FocusFeedback } from "./components/FocusCardOverlay";
import { MarginBookDrawer } from "./components/MarginBookDrawer";
import { NodeCard } from "./components/NodeCard";
import { createDemoBoard, createEmptyBoard } from "./data/initialCanvas";
import {
  createStudent,
  deleteStudent,
  formatBytes,
  generateCardDetail,
  generateMaterialOutline,
  listMaterials,
  listStudents,
  streamChat,
  uploadMaterial,
} from "./lib/api";
import {
  computeOutlinePositions,
  computePanToReveal,
  estimateNodeHeight,
  findOpenSlot,
} from "./lib/layout";
import { extractPlainTitle } from "./lib/text";
import type {
  ActiveDrawer,
  CanvasBoard,
  CanvasEdge,
  CanvasNode,
  DockMode,
  NodeStatus,
  Student,
  ToolTraceItem,
  UploadedMaterial,
} from "./types/canvas";

const WORKSPACE_STORAGE_KEY = "jazzy_hunch_workspace_v3";
const PREV_STORAGE_KEY = "jazzy_hunch_workspace_v2";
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
    highlights: Array.isArray(raw.highlights) ? raw.highlights : [],
    bookSourceKey:
      typeof raw.bookSourceKey === "string"
        ? raw.bookSourceKey
        : raw.isDemo
          ? "demo"
          : "board",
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
    for (const key of [WORKSPACE_STORAGE_KEY, PREV_STORAGE_KEY]) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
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
    // 忽略异常存档
  }

  const first = createEmptyBoard("我的第一块画布");
  return { boards: [first], activeBoardId: first.id, materials: [] };
}

function getGapDistance(
  a: CanvasNode,
  b: CanvasNode,
  heights: Record<string, number>,
): { gap: number; midX: number; midY: number } {
  const ha = heights[a.id] ?? estimateNodeHeight(a);
  const hb = heights[b.id] ?? estimateNodeHeight(b);
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + ha, b.y + hb));
  return {
    gap: Math.hypot(dx, dy),
    midX: (a.x + a.width / 2 + (b.x + b.width / 2)) / 2,
    midY: (a.y + ha / 2 + (b.y + hb / 2)) / 2,
  };
}

export default function App() {
  const initialWorkspace = useMemo(() => loadInitialWorkspace(), []);
  const [boards, setBoards] = useState<CanvasBoard[]>(initialWorkspace.boards);
  const [activeBoardId, setActiveBoardId] = useState<string>(initialWorkspace.activeBoardId);
  const [materials, setMaterials] = useState<UploadedMaterial[]>(initialWorkspace.materials);
  const [nodeHeights, setNodeHeights] = useState<Record<string, number>>({});

  const [bookOpen, setBookOpen] = useState(false);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [focusFeedbackMap, setFocusFeedbackMap] = useState<Record<string, FocusFeedback>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [detailErrorMap, setDetailErrorMap] = useState<Record<string, string>>({});
  const [outliningMaterialId, setOutliningMaterialId] = useState<number | null>(null);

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

  const rootRef = useRef<HTMLDivElement>(null);
  const dropInputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === activeBoardId) ?? boards[0],
    [boards, activeBoardId],
  );
  const activeBoardRef = useRef<CanvasBoard>(activeBoard);
  activeBoardRef.current = activeBoard;
  const nodes = activeBoard.nodes;
  const edges = activeBoard.edges;
  const pan = activeBoard.pan;
  const zoom = activeBoard.zoom;
  const leftInset = bookOpen ? Math.min(480, window.innerWidth - 40) : 0;

  const showToast = useCallback((text: string, tone: "info" | "error" | "ok" = "info") => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const updateBoard = useCallback(
    (boardId: string, updater: (board: CanvasBoard) => CanvasBoard) => {
      setBoards((prev) => prev.map((b) => (b.id === boardId ? updater(b) : b)));
    },
    [],
  );

  // 延迟保存多画布工作区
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

  // 同步后端学生与资料库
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
      // 保留本地已有列表
    }
  }, []);

  useEffect(() => {
    void syncBackend();
  }, [syncBackend]);

  const ensureStudentReady = useCallback((): Student | null => {
    if (backendOnline && !currentStudent) {
      setActiveDrawer("students");
      showToast("请先在右上角创建你的学生档案，再向小灵提问", "info");
      return null;
    }
    return currentStudent ?? DEMO_STUDENT;
  }, [backendOnline, currentStudent, showToast]);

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

  // 多画布切换与管理
  const handleSelectBoard = useCallback((id: string) => {
    setActiveBoardId(id);
    setLinkSourceId(null);
    setDockMode("canvas");
    setFocusedNodeId(null);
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
      setFocusedNodeId(null);
      showToast(`已新建主题画布「${next.title}」`, "ok");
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
        if (id === activeBoardId) setActiveBoardId(remaining[0].id);
        return remaining;
      });
      setFocusedNodeId(null);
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
    showToast("已载入示例画布：点「阅读原文」边读边贴，点卡片右上角可专注闯关", "ok");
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

  // 磁吸连线配对
  const magnetPair = useMemo(() => {
    const candidates = visibleNodes.filter((n) => n.kind !== "tutor");
    let best: { a: CanvasNode; b: CanvasNode; gap: number; midX: number; midY: number } | null = null;
    const pairs: [CanvasNode, CanvasNode][] = [];

    if (draggingNodeId) {
      const dragging = candidates.find((n) => n.id === draggingNodeId);
      if (dragging) {
        for (const other of candidates) {
          if (other.id !== dragging.id) pairs.push([dragging, other]);
        }
      }
    } else if (activeBoard.isDemo) {
      const lambdaNode = candidates.find((n) => n.id === "node_lambda");
      const loopNode = candidates.find((n) => n.id === "node_loop_i");
      if (lambdaNode && loopNode) pairs.push([lambdaNode, loopNode]);
    }

    for (const [a, b] of pairs) {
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

  // 自动避让并平滑移入可见区的新建回应卡
  const spawnTutorStream = useCallback(
    async (params: {
      sourceIds: string[];
      title: string;
      prompt: string;
      preferredX: number;
      preferredY: number;
      materialIds?: number[];
      sourceKey?: string;
      sourceBlockIndex?: number;
    }) => {
      const student = ensureStudentReady();
      if (!student) return;

      const targetBoardId = activeBoard.id;
      const newId = `tutor_${Date.now()}`;
      const width = 336;
      const estHeight = 210;
      const slot = findOpenSlot({
        nodes: activeBoard.nodes,
        heights: nodeHeights,
        width,
        height: estHeight,
        preferredX: params.preferredX,
        preferredY: params.preferredY,
        minY: 88,
      });

      const newNode: CanvasNode = {
        id: newId,
        kind: "tutor",
        title: params.title,
        body: "",
        status: "active",
        x: slot.x,
        y: slot.y,
        width,
        sourceKey: params.sourceKey,
        sourceBlockIndex: params.sourceBlockIndex,
        streaming: true,
        tools: [],
      };
      const newEdges: CanvasEdge[] = params.sourceIds.map((srcId, i) => ({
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
        pan: computePanToReveal({
          x: slot.x,
          y: slot.y,
          width,
          height: estHeight,
          zoom: b.zoom,
          pan: b.pan,
          leftInset,
        }),
      }));

      await runAgentStream({
        prompt: params.prompt,
        student,
        materialIds: params.materialIds,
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
    [activeBoard.id, activeBoard.nodes, ensureStudentReady, leftInset, nodeHeights, runAgentStream, updateBoard],
  );

  // 从左侧「活页旁注书」直接把摘录 / 讲解 / 出题落到右侧画布空位
  const handleSpawnFromBook = useCallback(
    (params: {
      sourceKey: string;
      blockIndex: number;
      quote: string;
      action: "ask" | "quiz" | "pin";
      title?: string;
      code?: string;
      materialId?: number;
    }) => {
      const preferredX = (leftInset + 48 - pan.x) / zoom;
      const preferredY = (112 - pan.y) / zoom;
      const matNode =
        params.materialId !== undefined
          ? activeBoard.nodes.find((n) => !n.archived && n.materialId === params.materialId)
          : undefined;

      if (params.action === "pin") {
        const width = 286;
        const body = params.quote.trim();
        const estHeight = estimateNodeHeight({ body, code: params.code });
        const slot = findOpenSlot({
          nodes: activeBoard.nodes,
          heights: nodeHeights,
          width,
          height: estHeight,
          preferredX,
          preferredY,
          minY: 88,
        });
        const newId = `pin_${Date.now()}`;
        const node: CanvasNode = {
          id: newId,
          kind: "note",
          title: params.title || extractPlainTitle(body, 14),
          body,
          code: params.code,
          tag: "旁注摘录",
          status: "active",
          x: slot.x,
          y: slot.y,
          width,
          materialId: params.materialId,
          sourceKey: params.sourceKey,
          sourceBlockIndex: params.blockIndex,
        };
        updateBoard(activeBoard.id, (b) => ({
          ...b,
          updatedAt: new Date().toISOString(),
          nodes: [...b.nodes, node],
          edges: matNode
            ? [
                ...b.edges,
                {
                  id: `e_${matNode.id}_${newId}`,
                  from: matNode.id,
                  to: newId,
                  style: "dashed",
                },
              ]
            : b.edges,
          pan: computePanToReveal({
            x: slot.x,
            y: slot.y,
            width,
            height: estHeight,
            zoom: b.zoom,
            pan: b.pan,
            leftInset,
          }),
        }));
        showToast("已贴到画布空白处", "ok");
        return;
      }

      const shortTitle =
        params.action === "quiz"
          ? `随堂小测 · ${extractPlainTitle(params.quote, 8)}`
          : `讲解 · ${extractPlainTitle(params.quote, 10)}`;
      const prompt =
        params.action === "quiz"
          ? `围绕下面这段原文，给我出一道能检验是否真懂的小题（先只出题和一点点提示，不要直接给答案）：\n\n“${params.quote}”`
          : `请用生活类比把下面这段话讲透，并点出最容易踩的坑（控制在 160 字内）：\n\n“${params.quote}”`;

      void spawnTutorStream({
        sourceIds: matNode ? [matNode.id] : [],
        title: shortTitle,
        prompt,
        preferredX,
        preferredY,
        materialIds: params.materialId !== undefined ? [params.materialId] : [],
        sourceKey: params.sourceKey,
        sourceBlockIndex: params.blockIndex,
      });
    },
    [activeBoard.id, activeBoard.nodes, leftInset, nodeHeights, pan.x, pan.y, showToast, spawnTutorStream, updateBoard, zoom],
  );

  // AI 拆解资料为 4~5 张按顺序编号、带关系词箭头的学习地图（重拆时替换旧骨架，杜绝重复）
  const handleOutlineMaterial = useCallback(
    async (materialId: number, anchorNode?: CanvasNode) => {
      if (outliningMaterialId === materialId) return;
      const targetBoardId = activeBoard.id;
      setOutliningMaterialId(materialId);
      showToast("小灵正在梳理 4~5 张有序学习地图…", "info");

      try {
        const outline = await generateMaterialOutline(materialId);
        if (outline.cards.length === 0) {
          showToast("未能从资料中提取出有效要点", "error");
          return;
        }

        const stamp = Date.now();
        const prefix = `sk_${materialId}_`;

        updateBoard(targetBoardId, (b) => {
          // 移除该资料之前生成的旧骨架卡及其边，保留手动便签和资料卡
          const removedIds = new Set(
            b.nodes.filter((n) => n.id.startsWith(prefix)).map((n) => n.id),
          );
          const keptNodes = b.nodes.filter((n) => !removedIds.has(n.id));
          const keptEdges = b.edges.filter(
            (e) => !removedIds.has(e.from) && !removedIds.has(e.to),
          );

          const matNode =
            anchorNode ?? keptNodes.find((n) => !n.archived && n.materialId === materialId);
          const anchorX = matNode
            ? matNode.x + matNode.width + 72
            : Math.round((leftInset + 56 - b.pan.x) / b.zoom);
          const anchorY = matNode ? matNode.y : Math.round((108 - b.pan.y) / b.zoom);

          const positions = computeOutlinePositions({
            existingNodes: keptNodes,
            heights: nodeHeights,
            cards: outline.cards,
            anchorX,
            anchorY,
          });
          const keyToId = new Map<string, string>();
          const newNodes: CanvasNode[] = outline.cards.map((card, idx) => {
            const id = `${prefix}${stamp}_${idx}`;
            keyToId.set(card.key, id);
            return {
              id,
              kind: card.kind,
              order: card.order || idx + 1,
              title: extractPlainTitle(card.title, 16),
              body: card.body,
              code: card.code || undefined,
              tag: card.tag || (card.kind === "variable" ? "延伸" : "主线"),
              status: "draft",
              x: positions[idx].x,
              y: positions[idx].y,
              width: 280,
              materialId,
              sourceKey: `mat:${materialId}`,
            };
          });

          const newEdges: CanvasEdge[] = [];
          if (matNode && newNodes[0]) {
            newEdges.push({
              id: `e_${matNode.id}_${newNodes[0].id}`,
              from: matNode.id,
              to: newNodes[0].id,
              label: "从这开始",
              style: "solid",
            });
          }
          for (const edge of outline.edges) {
            const from = keyToId.get(edge.from_key);
            const to = keyToId.get(edge.to_key);
            if (!from || !to) continue;
            newEdges.push({
              id: `e_${from}_${to}_${stamp}`,
              from,
              to,
              label: edge.label || "下一步",
              style: edge.style,
            });
          }

          const first = newNodes[0];
          return {
            ...b,
            updatedAt: new Date().toISOString(),
            nodes: [...keptNodes, ...newNodes],
            edges: [...keptEdges, ...newEdges],
            pan: first
              ? computePanToReveal({
                  x: first.x,
                  y: first.y,
                  width: 680,
                  height: 360,
                  zoom: b.zoom,
                  pan: b.pan,
                  leftInset,
                })
              : b.pan,
          };
        });

        showToast(
          `已生成 ${outline.cards.length} 张有序知识卡，点击任意一张查看详解与检验题`,
          "ok",
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`自动拆骨架失败：${msg}`, "error");
      } finally {
        setOutliningMaterialId(null);
      }
    },
    [activeBoard.id, leftInset, nodeHeights, outliningMaterialId, showToast, updateBoard],
  );

  // 点击卡片弹出时，自动生成并缓存详细讲解与 1~2 个检验问题
  const handleLoadCardDetail = useCallback(
    async (node: CanvasNode, force = false) => {
      if (!force && node.detail && node.questions && node.questions.length > 0) return;
      const targetBoardId = activeBoard.id;
      setLoadingDetailId(node.id);
      setDetailErrorMap((prev) => {
        if (!prev[node.id]) return prev;
        const next = { ...prev };
        delete next[node.id];
        return next;
      });

      try {
        const res = await generateCardDetail({
          title: node.title,
          body: node.body,
          code: node.code,
          materialId: node.materialId,
        });
        updateBoard(targetBoardId, (b) => ({
          ...b,
          updatedAt: new Date().toISOString(),
          nodes: b.nodes.map((n) =>
            n.id === node.id
              ? { ...n, detail: res.detail, questions: res.questions }
              : n,
          ),
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setDetailErrorMap((prev) => ({ ...prev, [node.id]: msg }));
      } finally {
        setLoadingDetailId((cur) => (cur === node.id ? null : cur));
      }
    },
    [activeBoard.id, updateBoard],
  );

  // 专注闯关大卡：再讲浅一点 / 费曼交卷批改
  const handleRequestCardCoach = useCallback(
    async (node: CanvasNode, mode: "simplify" | "check", answerText?: string) => {
      const student = ensureStudentReady();
      if (!student) return;

      const cardId = node.id;
      const prompt =
        mode === "simplify"
          ? `我在学知识卡「${node.title}」（内容：${node.body}${node.code ? `\n代码：\n${node.code}` : ""}），感觉还是有点抽象。请用更简单有趣的生活比喻重新讲一遍，控制在 150 字左右。`
          : `围绕知识卡「${node.title}」（内容：${node.body}），我用自己的话复述如下：\n\n“${answerText}”\n\n请像温暖的私教一样批改：我讲对了什么？哪里漏了或容易误解？`;

      setFocusFeedbackMap((prev) => ({
        ...prev,
        [cardId]: {
          body: "",
          streaming: true,
          tools: [],
          promptLabel: mode === "simplify" ? "更浅显的类比" : "小灵批改反馈",
        },
      }));

      await runAgentStream({
        prompt,
        student,
        materialIds: node.materialId !== undefined ? [node.materialId] : [],
        onToolCall: (item) =>
          setFocusFeedbackMap((prev) => {
            const cur = prev[cardId];
            return cur ? { ...prev, [cardId]: { ...cur, tools: [...cur.tools, item] } } : prev;
          }),
        onToolResult: (toolCallId, status, content) =>
          setFocusFeedbackMap((prev) => {
            const cur = prev[cardId];
            return cur
              ? {
                  ...prev,
                  [cardId]: {
                    ...cur,
                    tools: cur.tools.map((t) =>
                      t.tool_call_id === toolCallId ? { ...t, status, content } : t,
                    ),
                  },
                }
              : prev;
          }),
        onTextDelta: (delta) =>
          setFocusFeedbackMap((prev) => {
            const cur = prev[cardId];
            return cur ? { ...prev, [cardId]: { ...cur, body: cur.body + delta } } : prev;
          }),
        onFail: (message) =>
          setFocusFeedbackMap((prev) => {
            const cur = prev[cardId];
            return cur
              ? { ...prev, [cardId]: { ...cur, body: cur.body || message, streaming: false } }
              : prev;
          }),
        onFinish: () =>
          setFocusFeedbackMap((prev) => {
            const cur = prev[cardId];
            return cur ? { ...prev, [cardId]: { ...cur, streaming: false } } : prev;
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
      void spawnTutorStream({
        sourceIds: [a.id, b.id],
        title: `${a.title} × ${b.title}`,
        prompt,
        preferredX: midX - 168,
        preferredY: midY + 95,
        materialIds: matIds,
      });
    },
    [activeBoard.id, ensureStudentReady, spawnTutorStream, updateBoard],
  );

  const handleAskFromNode = useCallback(
    (node: CanvasNode, userReply: string) => {
      const prompt = [
        `围绕卡片「${node.title}」（内容：${node.body}），学生的回应/提问是：`,
        userReply,
        `请像有温度的真人私教一样回应，并用费曼追问检验理解。`,
      ].join("\n\n");
      void spawnTutorStream({
        sourceIds: [node.id],
        title: "小灵追问",
        prompt,
        preferredX: node.x + node.width + 64,
        preferredY: node.y,
        materialIds: node.materialId !== undefined ? [node.materialId] : [],
      });
    },
    [spawnTutorStream],
  );

  const handleFreeAsk = useCallback(
    (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      if (!ensureStudentReady()) return;

      const centerX = ((window.innerWidth + leftInset) / 2 - pan.x) / zoom - 168;
      const centerY = (window.innerHeight / 2 - pan.y) / zoom - 110;
      void spawnTutorStream({
        sourceIds: [],
        title: extractPlainTitle(trimmed, 14),
        prompt: trimmed,
        preferredX: centerX,
        preferredY: centerY,
      });
      setQuickAskText("");
      setEmptyPromptText("");
      setQuickAskOpen(false);
    },
    [ensureStudentReady, leftInset, pan.x, pan.y, spawnTutorStream, zoom],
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
    const preferredX = ((window.innerWidth + leftInset) / 2 - pan.x) / zoom - 120;
    const preferredY = (window.innerHeight / 2 - pan.y) / zoom - 90;
    const slot = findOpenSlot({
      nodes: activeBoard.nodes,
      heights: nodeHeights,
      width: 244,
      height: 150,
      preferredX,
      preferredY,
      minY: 88,
    });
    const noteCount = nodes.filter((n) => n.id.startsWith("note_")).length;
    const card: CanvasNode = {
      id: `note_${Date.now()}`,
      kind: "note",
      title: "新的灵感便签",
      body: "双击这里写下你的笔记、疑问或类比…",
      status: "draft",
      x: slot.x,
      y: slot.y,
      width: 244,
      tilt: (noteCount % 2 === 0 ? -1 : 1) * 1.1,
    };
    updateBoard(activeBoard.id, (b) => ({
      ...b,
      updatedAt: new Date().toISOString(),
      nodes: [...b.nodes, card],
      pan: computePanToReveal({
        x: slot.x,
        y: slot.y,
        width: 244,
        height: 150,
        zoom: b.zoom,
        pan: b.pan,
        leftInset,
      }),
    }));
    showToast("已新建便签卡，双击即可编辑", "ok");
  }, [activeBoard.id, activeBoard.nodes, leftInset, nodeHeights, nodes, pan.x, pan.y, showToast, updateBoard, zoom]);

  const handleSpawnMaterialNode = useCallback(
    (m: UploadedMaterial, worldX?: number, worldY?: number): CanvasNode => {
      const preferredX =
        worldX !== undefined ? worldX - 135 : (leftInset + 48 - pan.x) / zoom;
      const preferredY =
        worldY !== undefined ? worldY - 65 : (104 - pan.y) / zoom;
      const slot = findOpenSlot({
        nodes: activeBoard.nodes,
        heights: nodeHeights,
        width: 280,
        height: 168,
        preferredX,
        preferredY,
        minY: 88,
      });
      const node: CanvasNode = {
        id: `mat_${m.material_id}_${Date.now()}`,
        kind: "material",
        title: m.filename,
        body: `已入库资料（${formatBytes(m.size)}）。可在左侧阅读原文划词批注，或让小灵一键拆出知识骨架。`,
        tag: m.filename.split(".").pop()?.toUpperCase() || "FILE",
        status: "active",
        x: slot.x,
        y: slot.y,
        width: 280,
        materialId: m.material_id,
      };
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        updatedAt: new Date().toISOString(),
        nodes: [...b.nodes, node],
        bookSourceKey: `mat:${m.material_id}`,
        pan: computePanToReveal({
          x: slot.x,
          y: slot.y,
          width: 280,
          height: 168,
          zoom: b.zoom,
          pan: b.pan,
          leftInset,
        }),
      }));
      setActiveDrawer(null);
      setBookOpen(true);
      return node;
    },
    [activeBoard.id, activeBoard.nodes, leftInset, nodeHeights, pan.x, pan.y, updateBoard, zoom],
  );

  // 上传文件：落地资料卡 + 自动展开左侧原文 + 自动让 AI 搭好初稿骨架
  const handleUploadFile = useCallback(
    async (file: File, dropX?: number, dropY?: number) => {
      setUploading(true);
      try {
        const uploaded = await uploadMaterial(file);
        setMaterials((prev) => [
          uploaded,
          ...prev.filter((m) => m.material_id !== uploaded.material_id),
        ]);
        const anchorNode = handleSpawnMaterialNode(uploaded, dropX, dropY);
        showToast(`已上传「${uploaded.filename}」，正在自动展开原文并生成骨架…`, "ok");
        void handleOutlineMaterial(uploaded.material_id, anchorNode);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showToast(`上传失败：${msg}`, "error");
      } finally {
        setUploading(false);
      }
    },
    [handleOutlineMaterial, handleSpawnMaterialNode, showToast],
  );

  const handleOpenMaterialInBook = useCallback(
    (materialId: number) => {
      updateBoard(activeBoard.id, (b) => ({ ...b, bookSourceKey: `mat:${materialId}` }));
      setBookOpen(true);
    },
    [activeBoard.id, updateBoard],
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
            { id: `hl_${Date.now()}`, sourceKey, blockIndex, text: clean, color: "blue" },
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

  const handleFocusNodePan = useCallback(
    (node: CanvasNode) => {
      const h = nodeHeights[node.id] ?? estimateNodeHeight(node);
      updateBoard(activeBoard.id, (b) => ({
        ...b,
        pan: {
          x: Math.round((window.innerWidth + leftInset) / 2 - (node.x + node.width / 2) * b.zoom),
          y: Math.round(window.innerHeight / 2 - (node.y + h / 2) * b.zoom),
        },
      }));
    },
    [activeBoard.id, leftInset, nodeHeights, updateBoard],
  );

  const handleStartDeck = useCallback(() => {
    if (routeNodes.length === 0) {
      showToast("画布还没有可闯关的知识卡，先上传笔记或写张便签吧", "info");
      return;
    }
    const nextPending = routeNodes.find((n) => n.status !== "mastered") ?? routeNodes[0];
    setFocusedNodeId(nextPending.id);
  }, [routeNodes, showToast]);

  const handleCenterView = useCallback(() => {
    updateBoard(activeBoard.id, (b) => ({ ...b, pan: { x: 0, y: 0 }, zoom: 1 }));
    showToast("已回到画布中心", "info");
  }, [activeBoard.id, showToast, updateBoard]);

  const handleZoomBy = useCallback(
    (delta: number) => {
      updateBoard(activeBoard.id, (b) => {
        const nextZoom = Math.max(0.45, Math.min(1.8, Number((b.zoom + delta).toFixed(2))));
        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;
        const worldX = (cx - b.pan.x) / b.zoom;
        const worldY = (cy - b.pan.y) / b.zoom;
        return {
          ...b,
          zoom: nextZoom,
          pan: { x: Math.round(cx - worldX * nextZoom), y: Math.round(cy - worldY * nextZoom) },
        };
      });
    },
    [activeBoard.id, updateBoard],
  );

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

  // 使用原生非 passive wheel 监听：彻底阻止 Ctrl+滚轮/触控板捏合放大整个浏览器，并隔离抽屉内滚动
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      const inScrollablePanel = Boolean(
        target?.closest("[data-scroll-lock], pre, textarea"),
      );

      // 在旁注书、抽屉、弹窗、代码块内：放行自身滚动，绝不拖动背景画布；但仍拦截 Ctrl+滚轮防止整页缩放
      if (inScrollablePanel) {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
        }
        return;
      }

      e.preventDefault();
      const board = activeBoardRef.current;

      if (e.ctrlKey || e.metaKey) {
        const nextZoom = Math.max(
          0.45,
          Math.min(1.8, Number((board.zoom * Math.exp(-e.deltaY * 0.002)).toFixed(3))),
        );
        if (nextZoom === board.zoom) return;
        // 以鼠标当前位置为锚点缩放，画面不飞跑
        const worldX = (e.clientX - board.pan.x) / board.zoom;
        const worldY = (e.clientY - board.pan.y) / board.zoom;
        const nextPan = {
          x: Math.round(e.clientX - worldX * nextZoom),
          y: Math.round(e.clientY - worldY * nextZoom),
        };
        updateBoard(board.id, (b) => ({ ...b, zoom: nextZoom, pan: nextPan }));
      } else {
        const dx = e.deltaMode === 1 ? e.deltaX * 28 : e.deltaX;
        const dy = e.deltaMode === 1 ? e.deltaY * 28 : e.deltaY;
        updateBoard(board.id, (b) => ({
          ...b,
          pan: { x: Math.round(b.pan.x - dx), y: Math.round(b.pan.y - dy) },
        }));
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [updateBoard]);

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
      ref={rootRef}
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
    >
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

      {/* 点阵底纹与氛围光晕 */}
      <div
        className="pointer-events-none absolute inset-0 canvas-dots"
        style={{
          backgroundSize: `${dotStep}px ${dotStep}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      />
      <div className="pointer-events-none fixed -top-28 left-1/4 w-[520px] h-[520px] rounded-full bg-[#b9dcff]/45 blur-3xl" />
      <div className="pointer-events-none fixed top-1/3 right-[10%] w-[460px] h-[460px] rounded-full bg-[#9bf2d2]/28 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-24 left-1/3 w-[520px] h-[520px] rounded-full bg-[#d4e8ff]/55 blur-3xl" />

      {/* 唯一主舞台：无边知识画布 */}
      <div
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        className="absolute inset-0 cursor-grab active:cursor-grabbing"
      >
        <div
          className="relative w-full h-full origin-top-left"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        >
          <CanvasEdges nodes={nodes} edges={edges} nodeHeights={nodeHeights} />

          {visibleNodes.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              zoom={zoom}
              isHero={node.id === "node_closure"}
              isOutlining={node.materialId !== undefined && outliningMaterialId === node.materialId}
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
              onFocusCard={(n) => setFocusedNodeId(n.id)}
              onOpenMaterial={handleOpenMaterialInBook}
              onOutlineMaterial={(id, anchor) => void handleOutlineMaterial(id, anchor)}
            />
          ))}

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
                  handleCombineAsk(magnetPair.a, magnetPair.b, magnetPair.midX, magnetPair.midY);
                }}
                className="pointer-events-auto mt-2 glass-card-hero rounded-full px-3.5 py-1.5 text-[12px] font-medium text-[#1b6fc2] hover:bg-[#1b6fc2] hover:text-white transition-all whitespace-nowrap active:scale-95"
              >
                点一下问小灵：这俩有啥关系？
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 空白主题画布引导卡 */}
      {visibleNodes.length === 0 && !bookOpen && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center px-6">
          <div className="pointer-events-auto glass-card-hero rounded-3xl p-7 w-full max-w-[470px] text-center space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e5f2ff] text-[#1b6fc2] text-[12px] font-medium">
                <Sparkles className="w-3.5 h-3.5" />
                {activeBoard.title}
              </div>
              <h1 className="text-[22px] font-semibold tracking-tight text-[#0b1d2d]">
                开始这个学习主题
              </h1>
              <p className="text-[13.5px] text-[#4b5d70]">
                上传笔记自动拆出骨架 · 左侧展开旁注 · 点任意卡片放大闯关
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleFreeAsk(emptyPromptText);
              }}
              className="flex items-center gap-2 rounded-full bg-white border border-[#c7d6e4] pl-4 pr-1.5 py-1.5 focus-within:ring-2 focus-within:ring-[#1b6fc2]/35"
            >
              <input
                type="text"
                value={emptyPromptText}
                onChange={(e) => setEmptyPromptText(e.target.value)}
                placeholder="问小灵一个问题，回答直接落在画布上…"
                className="flex-1 min-w-0 bg-transparent border-none text-[13.5px] text-[#0b1d2d] placeholder:text-[#6f8295] focus:outline-none select-text"
              />
              <button
                type="submit"
                disabled={!emptyPromptText.trim()}
                className="w-8 h-8 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#b5c9de] text-white flex items-center justify-center shrink-0"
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
                className="rounded-full px-3.5 py-1.5 bg-white hover:bg-[#edf5ff] border border-[#cbd8e3] text-[12.5px] font-medium text-[#1b6fc2] flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? "上传中…" : "上传笔记（自动拆骨架）"}</span>
              </button>

              <button
                type="button"
                onClick={handleCreateCard}
                className="rounded-full px-3.5 py-1.5 bg-white hover:bg-[#f4f8fc] border border-[#cbd8e3] text-[12.5px] font-medium text-[#2c3f52] flex items-center gap-1.5"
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
              先看效果？打开「Python 闭包岛」示例 →
            </button>
          </div>
        </div>
      )}

      {/* 左侧活页旁注书抽屉（与画布共存） */}
      <MarginBookDrawer
        open={bookOpen}
        board={activeBoard}
        materials={materials}
        uploading={uploading}
        outliningMaterialId={outliningMaterialId}
        onClose={() => setBookOpen(false)}
        onChangeSource={(bookSourceKey) =>
          updateBoard(activeBoard.id, (b) => ({ ...b, bookSourceKey }))
        }
        onUploadClick={() => dropInputRef.current?.click()}
        onOutlineMaterial={(id) => void handleOutlineMaterial(id)}
        onSpawnFromBook={handleSpawnFromBook}
        onAddHighlight={handleAddHighlight}
        onRemoveHighlight={handleRemoveHighlight}
        onFocusNode={handleFocusNodePan}
      />

      {/* 专注闯关大卡覆盖层（点任意卡片弹出详解与 1~2 个检验问题） */}
      <FocusCardOverlay
        board={activeBoard}
        focusedNodeId={focusedNodeId}
        feedbackMap={focusFeedbackMap}
        loadingDetailId={loadingDetailId}
        detailErrorMap={detailErrorMap}
        onClose={() => setFocusedNodeId(null)}
        onSelectNodeId={setFocusedNodeId}
        onSetNodeStatus={handleSetNodeStatus}
        onLoadCardDetail={(node, force) => void handleLoadCardDetail(node, force)}
        onRequestCardCoach={handleRequestCardCoach}
      />

      {/* 右下角极简线条图例（只在画布有连线时轻声提示） */}
      {edges.length > 0 && visibleNodes.length > 0 && (
        <div className="pointer-events-none hidden lg:flex fixed bottom-5 right-6 z-20 glass-pill rounded-full px-3 py-1.5 items-center gap-3 text-[11px] text-[#4b5f73]">
          <span className="inline-flex items-center gap-1">
            <span className="w-4 h-0.5 bg-[#2b78c5] rounded-full" />
            主线顺序
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-4 border-t-2 border-dashed border-[#7c94ad]" />
            补充/避坑
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-4 h-0.5 bg-[#16a976] rounded-full" />
            已掌握
          </span>
        </div>
      )}

      {/* 顶部左：主题画布切换器 + 新建 */}
      <div className="fixed top-5 left-7 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveDrawer((d) => (d === "canvases" ? null : "canvases"))}
          className="glass-pill rounded-full pl-3.5 pr-3 py-2 flex items-center gap-2 hover:bg-white transition-colors max-w-[290px]"
          title={backendOnline ? "后端已连接 · 点击切换主题画布" : "后端暂未连接 · 点击切换主题画布"}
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
          title="新建主题画布"
          className="glass-pill rounded-full w-9 h-9 flex items-center justify-center text-[#1b6fc2] hover:bg-[#1b6fc2] hover:text-white transition-colors"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* 顶部右：学生建档 / 缩放与回中心 / 线索回执 */}
      <div className="fixed top-5 right-7 z-30 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveDrawer((d) => (d === "students" ? null : "students"))}
            className={`glass-pill rounded-full pl-1.5 pr-3 py-1 flex items-center gap-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              needsStudentSetup
                ? "text-[#1b6fc2] ring-1 ring-[#1b6fc2]/35 bg-[#eef6ff] hover:bg-white"
                : "text-[#0b1d2d] hover:bg-white"
            }`}
          >
            <span className="w-6 h-6 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[11px] font-semibold flex items-center justify-center">
              {currentStudent ? currentStudent.name.slice(0, 1) || "学" : "+"}
            </span>
            <span>{currentStudent ? currentStudent.name : "点击建档"}</span>
          </button>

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
        </div>

        {recentTools.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveDrawer((d) => (d === "receipt" ? null : "receipt"))}
            className="glass-pill rounded-full px-3.5 py-1.5 flex items-center gap-1.5 text-[12px] text-[#3d4f60] hover:text-[#0b1d2d] whitespace-nowrap"
          >
            <ReceiptText className="w-3.5 h-3.5 text-[#0c8e67]" />
            <span>最近翻阅 {recentTools.length} 条线索</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* 连线模式提示横幅 */}
      {dockMode === "link" && (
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
        <div className="pointer-events-none fixed inset-4 z-50 rounded-3xl border-2 border-dashed border-[#1b6fc2] bg-[#e6f2ff]/70 backdrop-blur-md flex flex-col items-center justify-center gap-2 text-[#0c4f94]">
          <Upload className="w-10 h-10" />
          <span className="text-[18px] font-semibold">
            松手上传到「{activeBoard.title}」
          </span>
          <span className="text-[13px] opacity-85">
            自动展开左侧原文，并让小灵拆出知识骨架卡（支持 .md / .txt / .pdf）
          </span>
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
            className="w-8 h-8 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#b5c9de] text-white flex items-center justify-center shrink-0"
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
        onFocusNode={handleFocusNodePan}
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
              ? "text-[#a33d2e] bg-[#fff2ef]"
              : toast.tone === "ok"
                ? "text-[#056143] bg-[#ebfcf4]"
                : "text-[#0c4f94]",
          ].join(" ")}
        >
          {toast.text}
        </div>
      )}

      {/* 底部居中极简工具栏（无生硬 Tab，围绕同一张画布自然协同） */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-24px)]">
        <div className="glass-pill rounded-full px-2 py-1.5 flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setBookOpen((v) => !v)}
            className={`rounded-full px-3.5 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap shrink-0 transition-all ${
              bookOpen
                ? "bg-[#1b6fc2] text-white shadow-sm"
                : "text-[#2c3f52] hover:bg-[#e7f1fb] hover:text-[#1b6fc2]"
            }`}
          >
            <BookText className="w-3.5 h-3.5" />
            <span>{bookOpen ? "收起原文" : "阅读原文"}</span>
          </button>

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

          <div className="w-px h-4 bg-[#c1d0de] mx-1 shrink-0" />

          <button
            type="button"
            onClick={handleStartDeck}
            className="rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[#0c694d] hover:bg-[#d8f7ea] whitespace-nowrap shrink-0 transition-colors"
            title="一次专注闯关 1 张知识卡（也可悬停卡片右上角点放大图标）"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>
              闯关{routeNodes.length > 0 ? ` (${masteredCount}/${routeNodes.length})` : ""}
            </span>
          </button>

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
        </div>
      </div>
    </div>
  );
}
