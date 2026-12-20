import type {
  CodeInspectResult,
  DeskActionPayload,
  DeskSubMode,
  StreamEvent,
  Student,
  UploadedMaterial,
} from "../types/desk";

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") ?? "";

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: string };
    if (data.detail) return data.detail;
  } catch {
    // 忽略非 JSON 错误体
  }
  return `请求失败（HTTP ${res.status}）`;
}

export async function listStudents(): Promise<Student[]> {
  const res = await fetch(apiUrl("/api/students"));
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as Student[];
}

export async function createStudent(name: string, learningStyle: string): Promise<Student> {
  const res = await fetch(apiUrl("/api/students"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, learning_style: learningStyle }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as Student;
}

export async function deleteStudent(studentId: number): Promise<void> {
  const res = await fetch(apiUrl(`/api/students/${studentId}`), {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
}

export async function listMaterials(): Promise<UploadedMaterial[]> {
  const res = await fetch(apiUrl("/api/materials"));
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const items = (await res.json()) as {
    material_id: number;
    filename: string;
    size: number;
    created_at: string;
  }[];
  return items.map((item) => ({
    material_id: item.material_id,
    filename: item.filename,
    size: item.size,
    uploadedAt: formatShortTime(item.created_at),
  }));
}

export interface MaterialContentResult {
  material_id: number;
  filename: string;
  size: number;
  content: string;
  truncated: boolean;
}

export async function getMaterialContent(materialId: number): Promise<MaterialContentResult> {
  const res = await fetch(apiUrl(`/api/materials/${materialId}/content`));
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MaterialContentResult;
}

export async function uploadMaterial(file: File): Promise<UploadedMaterial> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(apiUrl("/api/materials/file"), {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const data = (await res.json()) as {
    material_id: number;
    filename: string;
    size: number;
  };
  return {
    ...data,
    uploadedAt: formatShortTime(new Date().toISOString()),
  };
}

function tryExtractDeskAction(raw: unknown): DeskActionPayload | null {
  if (!raw) return null;
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      try {
        obj = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  if (!obj) return null;
  const kind = obj.desk_action;
  if (kind === "code_lab" || kind === "scratchpad" || kind === "diagram" || kind === "reference") {
    return obj as unknown as DeskActionPayload;
  }
  return null;
}

export interface ChatHistoryPayload {
  role: "user" | "assistant";
  content: string;
}

export interface StreamChatParams {
  message: string;
  studentId: number;
  materialIds: number[];
  mode?: DeskSubMode;
  history?: ChatHistoryPayload[];
  currentCode?: string;
  currentCodeLanguage?: string;
  currentCodeTask?: string;
  currentNotes?: string;
  onEvent: (event: StreamEvent) => void;
  signal?: AbortSignal;
}

export async function streamChat({
  message,
  studentId,
  materialIds,
  mode,
  history,
  currentCode,
  currentCodeLanguage,
  currentCodeTask,
  currentNotes,
  onEvent,
  signal,
}: StreamChatParams): Promise<void> {
  const res = await fetch(apiUrl("/talk/message"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      student_id: studentId,
      material_ids: materialIds,
      mode: mode ?? null,
      history: history ?? [],
      current_code: currentCode ?? "",
      current_code_language: currentCodeLanguage ?? "python",
      current_code_task: currentCodeTask ?? "",
      current_notes: currentNotes ?? "",
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  if (!res.body) {
    throw new Error("服务端未返回可读的流式响应");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

    let sepIndex = buffer.indexOf("\n\n");
    while (sepIndex !== -1) {
      const block = buffer.slice(0, sepIndex).trim();
      buffer = buffer.slice(sepIndex + 2);
      sepIndex = buffer.indexOf("\n\n");

      if (!block) continue;
      for (const line of block.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as StreamEvent;
          onEvent(parsed);
          // 兼容后端直接通过 tool_result 返回 desk_action JSON 的写法
          if (parsed.type === "tool_result") {
            const deskPayload = tryExtractDeskAction(parsed.content);
            if (deskPayload) {
              onEvent({
                type: "desk_action",
                tool_call_id: parsed.tool_call_id,
                tool_name: parsed.tool_name,
                status: parsed.status,
                payload: deskPayload,
              });
            }
          }
        } catch {
          onEvent({ type: "error", content: `无法解析事件数据：${raw}` });
        }
      }
    }
  }
}

export async function inspectCode(params: {
  code: string;
  language: string;
  task?: string;
  recentContext?: string;
  signal?: AbortSignal;
}): Promise<CodeInspectResult> {
  const res = await fetch(apiUrl("/talk/inspect-code"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: params.code,
      language: params.language,
      task: params.task ?? "",
      recent_context: params.recentContext ?? "",
    }),
    signal: params.signal,
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as CodeInspectResult;
}

export function formatShortTime(iso: string): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 16);
  return dt.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function humanizeToolName(toolName: string): string {
  switch (toolName) {
    case "get_student_message":
      return "确认了你的学习偏好";
    case "get_material_info":
      return "查看了资料信息";
    case "read_material":
      return "翻看了参考资料正文";
    case "open_code_lab":
      return "摊开了代码练习板";
    case "open_scratchpad":
      return "摊开了草稿演算纸";
    case "open_diagram":
      return "画了一张图解";
    case "open_reference":
      return "翻开了对应原文";
    case "annotate_code":
      return "圈出了代码关键行";
    case "set_guide_state":
      return "同步了推导进度";
    case "update_lesson_progress":
      return "更新了学习进度";
    default:
      return `调用了工具 ${toolName}`;
  }
}

export function deskToolLabel(kind: DeskActionPayload["desk_action"]): string {
  switch (kind) {
    case "code_lab":
      return "代码板";
    case "scratchpad":
      return "草稿纸";
    case "diagram":
      return "图解板";
    case "reference":
      return "原文书";
  }
}
