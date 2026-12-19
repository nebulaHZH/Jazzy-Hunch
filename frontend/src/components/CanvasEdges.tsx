import type { CanvasEdge, CanvasNode } from "../types/canvas";

interface CanvasEdgesProps {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  nodeHeights: Record<string, number>;
}

function getAnchorPair(
  a: CanvasNode,
  b: CanvasNode,
  heights: Record<string, number>,
): { x1: number; y1: number; x2: number; y2: number; cx1: number; cy1: number; cx2: number; cy2: number } {
  const ha = heights[a.id] ?? 150;
  const hb = heights[b.id] ?? 150;
  const acx = a.x + a.width / 2;
  const acy = a.y + ha / 2;
  const bcx = b.x + b.width / 2;
  const bcy = b.y + hb / 2;
  const dx = bcx - acx;
  const dy = bcy - acy;

  if (Math.abs(dx) >= Math.abs(dy) * 0.9) {
    const goRight = dx >= 0;
    const x1 = goRight ? a.x + a.width : a.x;
    const y1 = acy;
    const x2 = goRight ? b.x : b.x + b.width;
    const y2 = bcy;
    const offset = Math.max(54, Math.abs(x2 - x1) * 0.46);
    return {
      x1,
      y1,
      x2,
      y2,
      cx1: x1 + (goRight ? offset : -offset),
      cy1: y1,
      cx2: x2 - (goRight ? offset : -offset),
      cy2: y2,
    };
  }

  const goDown = dy >= 0;
  const x1 = acx;
  const y1 = goDown ? a.y + ha : a.y;
  const x2 = bcx;
  const y2 = goDown ? b.y : b.y + hb;
  const offset = Math.max(48, Math.abs(y2 - y1) * 0.46);
  return {
    x1,
    y1,
    x2,
    y2,
    cx1: x1,
    cy1: y1 + (goDown ? offset : -offset),
    cx2: x2,
    cy2: y2 - (goDown ? offset : -offset),
  };
}

export function CanvasEdges({ nodes, edges, nodeHeights }: CanvasEdgesProps) {
  const nodeMap = new Map(nodes.filter((n) => !n.archived).map((n) => [n.id, n]));

  return (
    <svg
      className="pointer-events-none overflow-visible absolute inset-0"
      style={{ width: 1, height: 1 }}
    >
      <defs>
        <linearGradient id="mintToBlue" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#26c48c" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#2976c7" stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id="blueToMint" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#2976c7" stopOpacity="0.78" />
          <stop offset="100%" stopColor="#26c48c" stopOpacity="0.72" />
        </linearGradient>
      </defs>

      {edges.map((edge) => {
        const from = nodeMap.get(edge.from);
        const to = nodeMap.get(edge.to);
        if (!from || !to) return null;
        const p = getAnchorPair(from, to, nodeHeights);
        const d = `M ${p.x1} ${p.y1} C ${p.cx1} ${p.cy1}, ${p.cx2} ${p.cy2}, ${p.x2} ${p.y2}`;
        const isFlow = edge.style === "flow";
        const isDashed = edge.style === "dashed";

        return (
          <g key={edge.id}>
            <path
              d={d}
              fill="none"
              stroke={
                isFlow
                  ? "url(#blueToMint)"
                  : isDashed
                    ? "rgba(27, 111, 194, 0.42)"
                    : "url(#mintToBlue)"
              }
              strokeWidth={isFlow ? 2.4 : 2.1}
              strokeLinecap="round"
              strokeDasharray={isFlow ? "8 6" : isDashed ? "6 6" : undefined}
              className={isFlow ? "animate-dash-flow" : undefined}
            />
            <circle cx={p.x1} cy={p.y1} r={3.6} fill={isFlow ? "#2976c7" : "#26c48c"} />
            <circle cx={p.x2} cy={p.y2} r={3.6} fill={isFlow ? "#26c48c" : "#2976c7"} />
          </g>
        );
      })}
    </svg>
  );
}
