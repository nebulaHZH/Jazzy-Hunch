import type { CanvasNode } from "../types/canvas";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DEFAULT_GAP = 32;

function overlaps(a: Rect, b: Rect, gap: number): boolean {
  return !(
    a.x + a.w + gap <= b.x ||
    b.x + b.w + gap <= a.x ||
    a.y + a.h + gap <= b.y ||
    b.y + b.h + gap <= a.y
  );
}

function getOccupiedRects(nodes: CanvasNode[], heights: Record<string, number>): Rect[] {
  return nodes
    .filter((n) => !n.archived)
    .map((n) => ({
      x: n.x,
      y: n.y,
      w: n.width,
      h: heights[n.id] ?? estimateNodeHeight(n),
    }));
}

export function estimateNodeHeight(node: Partial<CanvasNode>): number {
  const bodyLen = (node.body ?? "").length;
  const lines = Math.max(2, Math.ceil(bodyLen / 18));
  const codeLines = node.code ? node.code.split("\n").length : 0;
  return 96 + lines * 22 + (codeLines ? codeLines * 20 + 28 : 0);
}

/**
 * 从偏好位置出发，向周围搜索第一个不与现有卡片重叠的空位。
 */
export function findOpenSlot(params: {
  nodes: CanvasNode[];
  heights: Record<string, number>;
  width: number;
  height: number;
  preferredX: number;
  preferredY: number;
  gap?: number;
  minX?: number;
  minY?: number;
}): { x: number; y: number } {
  const gap = params.gap ?? DEFAULT_GAP;
  const occupied = getOccupiedRects(params.nodes, params.heights);
  const minX = params.minX ?? -2000;
  const minY = params.minY ?? 72;

  const isFree = (x: number, y: number) => {
    if (x < minX || y < minY) return false;
    const candidate: Rect = { x, y, w: params.width, h: params.height };
    return occupied.every((rect) => !overlaps(candidate, rect, gap));
  };

  const baseX = Math.max(minX, Math.round(params.preferredX));
  const baseY = Math.max(minY, Math.round(params.preferredY));
  if (isFree(baseX, baseY)) return { x: baseX, y: baseY };

  // 优先向右、向下扩散寻找邻近空位，保持阅读动线连贯
  const stepX = params.width + gap;
  const stepY = Math.max(160, params.height + gap);

  for (let ring = 1; ring <= 10; ring++) {
    const candidates: [number, number][] = [];
    for (let dx = 0; dx <= ring; dx++) {
      candidates.push([baseX + dx * stepX, baseY + (ring - dx) * stepY]);
      if (ring - dx > 0) {
        candidates.push([baseX + dx * stepX, baseY - (ring - dx) * stepY]);
      }
    }
    for (let dx = 1; dx <= ring; dx++) {
      candidates.push([baseX - dx * stepX, baseY + (ring - dx) * stepY]);
    }
    for (const [cx, cy] of candidates) {
      if (isFree(cx, cy)) return { x: Math.round(cx), y: Math.round(cy) };
    }
  }

  // 极端拥挤时稳妥落到所有现有卡片最右侧
  const maxRight = occupied.reduce((m, r) => Math.max(m, r.x + r.w), baseX);
  return { x: Math.round(maxRight + gap * 1.5), y: baseY };
}

/**
 * 计算将某个卡片平稳移入可见区所需的新 pan（避开左侧打开的旁注书与上下悬浮栏）。
 */
export function computePanToReveal(params: {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
  pan: { x: number; y: number };
  leftInset: number;
}): { x: number; y: number } {
  const { x, y, width, height, zoom, pan, leftInset } = params;
  const pad = 40;
  const minScreenX = leftInset + pad;
  const maxScreenX = window.innerWidth - pad;
  const minScreenY = 82;
  const maxScreenY = window.innerHeight - 96;

  let nextX = pan.x;
  let nextY = pan.y;

  const left = x * zoom + pan.x;
  const right = (x + width) * zoom + pan.x;
  const top = y * zoom + pan.y;
  const bottom = (y + height) * zoom + pan.y;

  if (right > maxScreenX) nextX -= right - maxScreenX;
  if (left + (nextX - pan.x) < minScreenX) nextX += minScreenX - (left + (nextX - pan.x));
  if (bottom > maxScreenY) nextY -= bottom - maxScreenY;
  if (top + (nextY - pan.y) < minScreenY) nextY += minScreenY - (top + (nextY - pan.y));

  return { x: Math.round(nextX), y: Math.round(nextY) };
}

/**
 * 为 AI 拆解出的 4~6 张骨架卡片计算干净、无重叠的横向星形布局。
 */
export function computeOutlinePositions(params: {
  existingNodes: CanvasNode[];
  heights: Record<string, number>;
  cards: { kind: "concept" | "variable" | "tutor"; body: string; code?: string }[];
  anchorX: number;
  anchorY: number;
}): { x: number; y: number }[] {
  const occupied = getOccupiedRects(params.existingNodes, params.heights);
  // 若已有卡片，把整组骨架放到当前右侧空白区域，确保零碰撞
  const startX =
    occupied.length > 0
      ? Math.max(params.anchorX, Math.max(...occupied.map((r) => r.x + r.w)) + 64)
      : params.anchorX;
  const startY = Math.max(96, params.anchorY);

  const slots: { x: number; y: number }[] = [
    { x: startX, y: startY + 20 },
    { x: startX + 350, y: startY },
    { x: startX + 350, y: startY + 230 },
    { x: startX + 700, y: startY + 18 },
    { x: startX + 700, y: startY + 250 },
    { x: startX + 350, y: startY + 460 },
  ];

  // tutor 卡优先摆到最右侧视觉收尾位置
  const placed: CanvasNode[] = [...params.existingNodes];
  return params.cards.map((card, idx) => {
    const isTutor = card.kind === "tutor";
    const slot = slots[Math.min(idx, slots.length - 1)];
    const preferredX = isTutor ? startX + 700 : slot.x;
    const preferredY = isTutor ? startY + 120 : slot.y;
    const width = isTutor ? 320 : 284;
    const height = estimateNodeHeight({ body: card.body, code: card.code });
    const pos = findOpenSlot({
      nodes: placed,
      heights: params.heights,
      width,
      height,
      preferredX,
      preferredY,
      gap: 32,
      minY: 88,
    });
    placed.push({
      id: `_tmp_${idx}`,
      kind: card.kind,
      title: "",
      body: card.body,
      code: card.code,
      status: "active",
      x: pos.x,
      y: pos.y,
      width,
    });
    return pos;
  });
}
