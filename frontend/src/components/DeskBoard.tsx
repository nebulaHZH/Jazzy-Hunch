import { useCallback, useEffect, useRef, useState } from "react";
import { GripVertical, LayoutGrid, Minus, X } from "lucide-react";

export interface DeskRect {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized?: boolean;
}

export interface DeskWindowItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  tone?: "light" | "warm" | "blue" | "dark";
  minW?: number;
  minH?: number;
  content: React.ReactNode;
}

export interface DeskRailEntry {
  id: string;
  label: string;
  icon: React.ReactNode;
  status: "open" | "minimized" | "closed";
  onClick: () => void;
}

/** 按当前可见数量自动排布不重叠的桌面布局（仅用于「一键整理」显式触发） */
export function arrangeDeskRects(ids: string[], boardW = 720): Record<string, DeskRect> {
  const pad = 12;
  const gap = 14;
  const usableW = Math.max(460, boardW - pad * 2);
  const out: Record<string, DeskRect> = {};

  if (ids.length === 1) {
    const id = ids[0];
    out[id] = { x: pad, y: pad, w: usableW, h: id === "diagram" ? 240 : 380, z: 1, minimized: false };
    return out;
  }

  if (ids.length === 2) {
    const [first, second] = ids;
    if (boardW >= 1040) {
      const colW = Math.floor((usableW - gap) / 2);
      const h = ids.includes("code_lab") ? 420 : 340;
      out[first] = { x: pad, y: pad, w: colW, h, z: 1, minimized: false };
      out[second] = { x: pad + colW + gap, y: pad, w: colW, h, z: 2, minimized: false };
      return out;
    }
    const h1 = first === "diagram" ? 226 : first === "reference" ? 240 : 270;
    const h2 = second === "code_lab" ? 336 : 290;
    out[first] = { x: pad, y: pad, w: usableW, h: h1, z: 1, minimized: false };
    out[second] = { x: pad, y: pad + h1 + gap, w: usableW, h: h2, z: 2, minimized: false };
    return out;
  }

  const colW = Math.floor((usableW - gap) / 2);
  const row0H = ids.slice(0, 2).includes("code_lab") ? 300 : 265;
  ids.forEach((id, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const isLastOdd = ids.length === 3 && idx === 2;
    const w = isLastOdd ? usableW : colW;
    const x = pad + (isLastOdd ? 0 : col * (colW + gap));
    const y = row === 0 ? pad : pad + row0H + gap;
    const h = row === 0 ? row0H : id === "code_lab" ? 310 : 265;
    out[id] = { x, y, w, h, z: idx + 1, minimized: false };
  });
  return out;
}

/**
 * 仅确保单个目标窗口存在并置顶，绝不覆盖其他已有窗口的拖拽位置与缩放尺寸。
 */
export function ensureWindowRect(
  prevRects: Record<string, DeskRect>,
  id: string,
  boardW = 720,
): Record<string, DeskRect> {
  const maxZ = Object.values(prevRects).reduce((m, r) => Math.max(m, r.z), 0);
  const existing = prevRects[id];
  if (existing) {
    return {
      ...prevRects,
      [id]: { ...existing, minimized: false, z: maxZ + 1 },
    };
  }

  const pad = 12;
  const usableW = Math.max(460, boardW - pad * 2);
  const defaults: Record<string, { x: number; y: number; w: number; h: number }> = {
    diagram: { x: pad, y: pad, w: Math.min(usableW, 690), h: 226 },
    code_lab: { x: pad, y: 252, w: Math.min(usableW, 690), h: 336 },
    scratchpad: { x: Math.max(pad, boardW - 352), y: pad + 12, w: Math.min(340, usableW), h: 320 },
    reference: { x: Math.max(pad, boardW - 362), y: 252, w: Math.min(350, usableW), h: 290 },
  };
  const base = defaults[id] ?? { x: pad + 20, y: pad + 20, w: Math.min(usableW, 500), h: 280 };
  const clampedW = Math.min(base.w, usableW);
  const clampedX = Math.max(pad, Math.min(boardW - clampedW - pad, base.x));

  return {
    ...prevRects,
    [id]: {
      x: clampedX,
      y: base.y,
      w: clampedW,
      h: base.h,
      z: maxZ + 1,
      minimized: false,
    },
  };
}

/**
 * 切换一组目标可见窗口时保留所有历史坐标与尺寸（仅新建未出现过的窗口）。
 */
export function syncWindowRects(
  prevRects: Record<string, DeskRect>,
  targetIds: string[],
  boardW = 720,
): Record<string, DeskRect> {
  let next: Record<string, DeskRect> = { ...prevRects };
  for (const id of Object.keys(next)) {
    if (!targetIds.includes(id)) {
      next[id] = { ...next[id], minimized: true };
    }
  }
  for (const id of targetIds) {
    next = ensureWindowRect(next, id, boardW);
  }
  return next;
}

const TONE_STYLES: Record<
  NonNullable<DeskWindowItem["tone"]>,
  { shell: string; bar: string; grip: string; title: string; btn: string; corner: string }
> = {
  light: {
    shell: "bg-white border-[#e2dcd0] shadow-[0_14px_34px_-18px_rgba(24,36,52,0.22)]",
    bar: "bg-[#faf8f4] border-b border-[#ece6da]",
    grip: "text-[#9c9282]",
    title: "text-[#2c3a49]",
    btn: "text-[#7a7060] hover:bg-[#eee8dc] hover:text-[#1f2d3d]",
    corner: "border-[#c4bdb0]",
  },
  warm: {
    shell: "bg-[#fffdf6] border-[#e8dec7] shadow-[0_14px_34px_-18px_rgba(92,70,30,0.22)]",
    bar: "bg-[#faf3e2] border-b border-[#ede3cb]",
    grip: "text-[#a49272]",
    title: "text-[#3f3524]",
    btn: "text-[#7d6c50] hover:bg-[#efe5cd] hover:text-[#3f3524]",
    corner: "border-[#cbbba0]",
  },
  blue: {
    shell: "bg-[#f7fafe] border-[#d3e1f0] shadow-[0_14px_34px_-18px_rgba(21,79,138,0.2)]",
    bar: "bg-[#edf4fc] border-b border-[#dbe7f4]",
    grip: "text-[#7b98b8]",
    title: "text-[#154f8a]",
    btn: "text-[#5a7694] hover:bg-[#dce9f7] hover:text-[#154f8a]",
    corner: "border-[#9fb8d4]",
  },
  dark: {
    shell: "bg-[#162230] border-[#2a3b4f] shadow-[0_16px_38px_-16px_rgba(10,18,28,0.48)]",
    bar: "bg-[#1d2d40] border-b border-[#283c52]",
    grip: "text-[#6f8ba8]",
    title: "text-[#dce9f5]",
    btn: "text-[#8faac5] hover:bg-white/10 hover:text-white",
    corner: "border-[#5d7a98]",
  },
};

type DragState = {
  id: string;
  mode: "move" | "resize";
  startPageX: number;
  startPageY: number;
  orig: DeskRect;
  minW: number;
  minH: number;
  boardW: number;
};

interface DeskBoardProps {
  items: DeskWindowItem[];
  rects: Record<string, DeskRect>;
  railItems: DeskRailEntry[];
  onTidy?: (boardW?: number) => void;
  onChangeRects: (updater: (prev: Record<string, DeskRect>) => Record<string, DeskRect>) => void;
  onCloseItem: (id: string) => void;
  onMinimizeItem: (id: string) => void;
  emptyState?: React.ReactNode;
}

/**
 * 自由书桌 + 右侧材料停靠栏：
 * - 4 种材料默认停靠在右侧栏，点击展开/收起时完整保留各自拖拽位置与缩放尺寸
 * - 桌面端按住抓手拖动、右下角缩放、点击置顶；窄屏自动退化为纵向排布
 */
export function DeskBoard({
  items,
  rects,
  railItems,
  onTidy,
  onChangeRects,
  onCloseItem,
  onMinimizeItem,
  emptyState,
}: DeskBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true,
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const bringToFront = useCallback(
    (id: string) => {
      onChangeRects((prev) => {
        const cur = prev[id];
        if (!cur) return prev;
        let maxZ = 1;
        for (const r of Object.values(prev)) {
          if (r.z > maxZ) maxZ = r.z;
        }
        if (cur.z === maxZ && maxZ > 1) return prev;
        return { ...prev, [id]: { ...cur, z: maxZ + 1 } };
      });
    },
    [onChangeRects],
  );

  const startPointer = (
    e: React.PointerEvent<HTMLElement>,
    item: DeskWindowItem,
    mode: "move" | "resize",
  ) => {
    if (!isDesktop) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = rects[item.id];
    const boardW = boardRef.current?.clientWidth || 720;
    if (!rect) return;

    bringToFront(item.id);
    dragRef.current = {
      id: item.id,
      mode,
      startPageX: e.pageX,
      startPageY: e.pageY,
      orig: { ...rect },
      minW: item.minW ?? 260,
      minH: item.minH ?? 170,
      boardW,
    };
    setDraggingId(item.id);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const movePointer = (e: React.PointerEvent<HTMLElement>) => {
    const st = dragRef.current;
    if (!st) return;
    if (st.mode === "move") {
      if (e.clientY > window.innerHeight - 56) {
        window.scrollBy(0, 14);
      } else if (e.clientY < 80) {
        window.scrollBy(0, -14);
      }
    }
    const dx = e.clientX + window.scrollX - st.startPageX;
    const dy = e.clientY + window.scrollY - st.startPageY;

    onChangeRects((prev) => {
      const cur = prev[st.id];
      if (!cur) return prev;
      if (st.mode === "move") {
        const maxX = Math.max(0, st.boardW - Math.min(cur.w, 160));
        const nextX = Math.max(0, Math.min(maxX, Math.round(st.orig.x + dx)));
        const nextY = Math.max(0, Math.round(st.orig.y + dy));
        return { ...prev, [st.id]: { ...cur, x: nextX, y: nextY } };
      }
      const maxW = Math.max(st.minW, st.boardW - st.orig.x);
      const nextW = Math.max(st.minW, Math.min(maxW, Math.round(st.orig.w + dx)));
      const nextH = Math.max(st.minH, Math.round(st.orig.h + dy));
      return { ...prev, [st.id]: { ...cur, w: nextW, h: nextH } };
    });
  };

  const endPointer = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDraggingId(null);
  };

  const visibleItems = items.filter((item) => !rects[item.id]?.minimized);
  const bottomSlack = draggingId ? 160 : 120;
  const boardHeight = visibleItems.reduce((acc, item) => {
    const r = rects[item.id];
    if (!r) return acc;
    return Math.max(acc, r.y + r.h + bottomSlack);
  }, 600);

  const rightRail = (
    <nav
      aria-label="书桌材料停靠栏"
      className="flex md:flex-col items-stretch gap-1.5 p-1.5 rounded-2xl bg-white/85 backdrop-blur-sm border border-[#e6dfd2] shadow-[0_10px_28px_-20px_rgba(24,36,52,0.22)] shrink-0 md:w-[76px] md:sticky md:top-[72px] self-start overflow-x-auto"
    >
      {railItems.map((entry) => {
        const isOpen = entry.status === "open";
        const isMin = entry.status === "minimized";
        return (
          <button
            key={entry.id}
            type="button"
            onClick={entry.onClick}
            title={
              isMin
                ? `展开${entry.label}（保留原位置与大小）`
                : isOpen
                  ? `缩回右侧（保留当前位置与大小）`
                  : `摊开${entry.label}`
            }
            className={`relative flex flex-col items-center justify-center gap-1 px-2.5 py-2.5 rounded-xl text-[11px] font-medium transition-all border shrink-0 md:shrink ${
              isOpen
                ? "bg-[#eaf3fc] border-[#c4def7] text-[#145ca3]"
                : isMin
                  ? "bg-[#fff6e3] border-[#eed7a9] text-[#8c6018]"
                  : "bg-transparent border-transparent text-[#5f5648] hover:bg-[#f4efe5]"
            }`}
          >
            {entry.icon}
            <span className="leading-none whitespace-nowrap">{entry.label}</span>
            {isOpen && (
              <span
                aria-hidden
                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#1b6fc2]"
              />
            )}
            {isMin && (
              <span
                aria-hidden
                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#d9952b]"
              />
            )}
          </button>
        );
      })}

      {onTidy && visibleItems.length > 0 && (
        <>
          <span className="hidden md:block h-px bg-[#ece5d8] mx-1.5 my-0.5" aria-hidden />
          <button
            type="button"
            onClick={() => onTidy(boardRef.current?.clientWidth || 720)}
            title="把当前展开的材料重新整齐排布"
            className="flex flex-col items-center justify-center gap-1 px-2.5 py-2 rounded-xl text-[10.5px] text-[#7a7060] hover:bg-[#f4efe5] hover:text-[#1f2d3d] transition-colors shrink-0 md:shrink"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="leading-none whitespace-nowrap">整理</span>
          </button>
        </>
      )}
    </nav>
  );

  const renderCanvas = () => {
    if (visibleItems.length === 0) {
      return (
        <div className="flex-1 min-w-0 min-h-[340px] flex items-center justify-center">
          {emptyState}
        </div>
      );
    }

    if (!isDesktop) {
      return (
        <div className="flex-1 min-w-0 space-y-3.5">
          {visibleItems.map((item) => {
            const theme = TONE_STYLES[item.tone ?? "light"];
            return (
              <div
                key={item.id}
                className={`rounded-2xl border overflow-hidden flex flex-col ${theme.shell}`}
              >
                <div className={`h-9 px-3 flex items-center justify-between gap-2 ${theme.bar}`}>
                  <div
                    className={`flex items-center gap-1.5 text-[12px] font-medium min-w-0 ${theme.title}`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onMinimizeItem(item.id)}
                      title="缩回停靠栏"
                      className={`p-1 rounded-md transition-colors ${theme.btn}`}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onCloseItem(item.id)}
                      title="关闭"
                      className={`p-1 rounded-md transition-colors ${theme.btn}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-auto thin-scroll [&>*]:my-0 [&>*]:border-0 [&>*]:rounded-none [&>*]:shadow-none">
                  {item.content}
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <div
        ref={boardRef}
        style={{ height: `${boardHeight}px`, minHeight: "calc(100vh - 150px)" }}
        className="relative flex-1 min-w-0 rounded-3xl border border-dashed border-[#e5dfd2]/80 bg-[#faf8f4]/40 transition-[height] duration-150"
      >
        {visibleItems.map((item) => {
          const r = rects[item.id] ?? { x: 12, y: 12, w: 520, h: 280, z: 1 };
          const theme = TONE_STYLES[item.tone ?? "light"];
          const isDragging = draggingId === item.id;

          return (
            <div
              key={item.id}
              onPointerDown={() => bringToFront(item.id)}
              style={{
                left: `${r.x}px`,
                top: `${r.y}px`,
                width: `${r.w}px`,
                height: `${r.h}px`,
                zIndex: r.z,
              }}
              className={`absolute rounded-2xl border overflow-hidden flex flex-col ${theme.shell} ${
                isDragging
                  ? "ring-2 ring-[#1b6fc2]/40 select-none"
                  : "transition-[box-shadow] duration-150"
              }`}
            >
              {/* 顶部拖拽抓手栏 */}
              <div
                onPointerDown={(e) => startPointer(e, item, "move")}
                onPointerMove={movePointer}
                onPointerUp={endPointer}
                onPointerCancel={endPointer}
                title="按住拖动位置 · 点右侧缩小或关闭"
                className={`h-8 px-2.5 flex items-center justify-between gap-2 shrink-0 cursor-grab active:cursor-grabbing select-none ${theme.bar}`}
              >
                <div
                  className={`flex items-center gap-1.5 text-[12px] font-medium min-w-0 ${theme.title}`}
                >
                  <GripVertical className={`w-3.5 h-3.5 shrink-0 ${theme.grip}`} />
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onMinimizeItem(item.id)}
                    title="缩回右侧（保留位置与大小）"
                    className={`p-1 rounded-md transition-colors ${theme.btn}`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloseItem(item.id)}
                    title="关闭"
                    className={`p-1 rounded-md transition-colors ${theme.btn}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* 内容区（独立滚动，不影响拖拽） */}
              <div className="flex-1 min-h-0 overflow-auto thin-scroll [&>*]:my-0 [&>*]:border-0 [&>*]:rounded-none [&>*]:shadow-none">
                {item.content}
              </div>

              {/* 右下角自由缩放手柄 */}
              <div
                onPointerDown={(e) => startPointer(e, item, "resize")}
                onPointerMove={movePointer}
                onPointerUp={endPointer}
                onPointerCancel={endPointer}
                title="按住拖动调整大小"
                className="absolute right-0 bottom-0 w-5 h-5 cursor-nwse-resize touch-none flex items-end justify-end p-1 group"
              >
                <span
                  className={`w-2.5 h-2.5 border-r-2 border-b-2 rounded-br-[2px] opacity-60 group-hover:opacity-100 transition-opacity ${theme.corner}`}
                />
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="w-full flex flex-col-reverse md:flex-row items-stretch md:items-start gap-3">
      {renderCanvas()}
      {rightRail}
    </div>
  );
}
