export type NodeKind = "concept" | "note" | "tutor" | "material" | "variable";
export type NodeStatus = "mastered" | "active" | "draft";

export interface Student {
  id: number;
  name: string;
  learning_style: string;
  created_at: string;
}

export interface UploadedMaterial {
  material_id: number;
  filename: string;
  size: number;
  uploadedAt: string;
}

export interface ToolTraceItem {
  tool_call_id: string;
  tool_name: string;
  args?: string | Record<string, unknown>;
  status: "running" | "success" | "retried" | string;
  content?: string;
}

export interface CanvasNode {
  id: string;
  kind: NodeKind;
  title: string;
  body: string;
  code?: string;
  tag?: string;
  status: NodeStatus;
  x: number;
  y: number;
  width: number;
  tilt?: number;
  materialId?: number;
  streaming?: boolean;
  tools?: ToolTraceItem[];
  archived?: boolean;
}

export interface CanvasEdge {
  id: string;
  from: string;
  to: string;
  style: "solid" | "dashed" | "flow";
  label?: string;
}

export type WorkspaceView = "canvas" | "book" | "deck";

export interface MarginHighlight {
  id: string;
  sourceKey: string;
  blockIndex: number;
  text: string;
  color: "blue" | "mint" | "amber";
}

export interface MarginAnnotation {
  id: string;
  sourceKey: string;
  blockIndex: number;
  quote: string;
  kind: "question" | "quiz" | "note";
  title: string;
  body: string;
  streaming?: boolean;
  tools?: ToolTraceItem[];
  pinnedNodeId?: string;
  createdAt: string;
}

export interface CanvasBoard {
  id: string;
  title: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  annotations: MarginAnnotation[];
  highlights: MarginHighlight[];
  bookSourceKey: string;
  deckIndex: number;
  pan: { x: number; y: number };
  zoom: number;
  isDemo?: boolean;
  updatedAt: string;
}

export type StreamEvent =
  | {
      type: "tool_call";
      tool_call_id: string;
      tool_name: string;
      args: string | Record<string, unknown>;
      status: string;
    }
  | {
      type: "tool_result";
      tool_call_id: string;
      tool_name: string;
      status: string;
      content: string;
    }
  | {
      type: "text_delta";
      content: string;
    }
  | {
      type: "done";
    }
  | {
      type: "error";
      content: string;
    };

export type ActiveDrawer =
  | null
  | "canvases"
  | "students"
  | "shelf"
  | "path"
  | "inbox"
  | "receipt";
export type DockMode = "canvas" | "link";
