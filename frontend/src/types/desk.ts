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

export type DeskToolKind = "code_lab" | "scratchpad" | "diagram" | "reference";

export interface CodeLabPayload {
  desk_action: "code_lab";
  title: string;
  language: string;
  task: string;
  starter_code: string;
  hints?: string;
}

export interface ScratchpadPayload {
  desk_action: "scratchpad";
  title: string;
  prompt: string;
  starter_notes?: string;
}

export interface DiagramPayload {
  desk_action: "diagram";
  title: string;
  mermaid_code: string;
  caption?: string;
}

export interface ReferencePayload {
  desk_action: "reference";
  material_id: number;
  filename?: string;
  heading?: string;
  excerpt?: string;
  highlight_note?: string;
}

export type DeskActionPayload =
  | CodeLabPayload
  | ScratchpadPayload
  | DiagramPayload
  | ReferencePayload;

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  displayLabel?: string;
  streaming?: boolean;
  tools?: ToolTraceItem[];
  deskActions?: DeskActionPayload[];
  createdAt: string;
}

export interface DeskSession {
  id: string;
  title: string;
  materialIds: number[];
  messages: ChatTurn[];
  codeLab: CodeLabPayload & { code: string };
  scratchpad: ScratchpadPayload & { notes: string };
  diagram: DiagramPayload;
  reference: ReferencePayload;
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
      type: "desk_action";
      tool_call_id: string;
      tool_name: string;
      status: string;
      payload: DeskActionPayload;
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
