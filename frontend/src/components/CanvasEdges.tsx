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
): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
} {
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
    const offset = Math.max(48, Math.abs(x2 - x1) * 0.42);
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
  const offset = Math.max(42, Math.abs(y2 - y1) * 0.42);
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

function cubicMidpoint(
  x1: number,
  y1: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  x2: number,
  y2: number,
): { x: number; y: number } {
  return {
    x: 0.125 * x1 + 0.375 * cx1 + 0.375 * cx2 + 0.125 * x2,
    y: 0.125 * y1 + 0.375 * cy1 + 0.375 * cy2 + 0.125 * y2,
  };
}

export function CanvasEdges({ nodes, edges, nodeHeights }: CanvasEdgesProps) {
  const nodeMap = new Map(nodes.filter((n) => !n.archived).map((n) => [n.id, n]));

  return (
    <>
      <svg
        className="pointer-events-none overflow-visible absolute inset-0"
        style={{ width: 1, height: 1 }}
      >
        <defs>
          <marker
            id="arrowBlue"
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" fill="#1b6fc2" fillOpacity="0.82" />
          </marker>
          <marker
            id="arrowMint"
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" fill="#16a976" />
          </marker>
          <marker
            id="arrowSlate"
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 9 5 L 0 9 z" fill="#6d86a0" fillOpacity="0.85" />
          </marker>
        </defs>

        {edges.map((edge) => {
          const from = nodeMap.get(edge.from);
          const to = nodeMap.get(edge.to);
          if (!from || !to) return null;
          const p = getAnchorPair(from, to, nodeHeights);
          const d = `M ${p.x1} ${p.y1} C ${p.cx1} ${p.cy1}, ${p.cx2} ${p.cy2}, ${p.x2} ${p.y2}`;
          const isLit = from.status === "mastered";
          const isFlow = edge.style === "flow";
          const isDashed = edge.style === "dashed";

          const stroke = isLit
            ? "#16a976"
            : isFlow
              ? "#1b6fc2"
              : isDashed
                ? "#7c94ad"
                : "#2b78c5";
          const markerEnd = isLit
            ? "url(#arrowMint)"
            : isFlow || !isDashed
              ? "url(#arrowBlue)"
              : "url(#arrowSlate)";

          return (
            <g key={edge.id}>
              <path
                d={d}
                fill="none"
                stroke={stroke}
                strokeOpacity={isLit ? 0.85 : isDashed ? 0.65 : 0.72}
                strokeWidth={isLit ? 2.4 : isDashed ? 1.8 : 2.1}
                strokeLinecap="round"
                strokeDasharray={isFlow ? "7 6" : isDashed ? "5 5" : undefined}
                markerEnd={markerEnd}
                className={isFlow ? "animate-dash-flow" : undefined}
              />
              <circle cx={p.x1} cy={p.y1} r={3} fill={stroke} fillOpacity={0.7} />
            </g>
          );
        })}
      </svg>

      {/* 有向边中点关系词标签（清楚解释“为什么连在一起”） */}
      {edges.map((edge) => {
        if (!edge.label) return null;
        const from = nodeMap.get(edge.from);
        const to = nodeMap.get(edge.to);
        if (!from || !to) return null;
        const p = getAnchorPair(from, to, nodeHeights);
        const mid = cubicMidpoint(p.x1, p.y1, p.cx1, p.cy1, p.cx2, p.cy2, p.x2, p.y2);
        const isLit = from.status === "mastered";

        return (
          <div
            key={`lbl_${edge.id}`}
            style={{
              left: mid.x,
              top: mid.y,
              transform: "translate(-50%, -50%)",
            }}
            className={`pointer-events-none absolute z-[5] px-2 py-0.5 rounded-full text-[10.5px] font-medium whitespace-nowrap border shadow-xs ${
              isLit
                ? "bg-[#e9fbf3] border-[#9be3c5] text-[#056143]"
                : edge.style === "dashed"
                  ? "bg-white/95 border-[#cbd8e3] text-[#556a80]"
                  : "bg-[#f0f7ff] border-[#bed7f2] text-[#0c4f94]"
            }`}
          >
            {edge.label}
          </div>
        );
      })}
    </>
  );
}
