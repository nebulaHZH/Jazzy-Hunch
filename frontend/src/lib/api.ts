import type { StreamEvent, Student, UploadedMaterial } from "../types/canvas";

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

export async function updateStudent(
  studentId: number,
  patch: { name?: string; learning_style?: string },
): Promise<Student> {
  const res = await fetch(apiUrl(`/api/students/${studentId}`), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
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

export interface MaterialOutlineResult {
  material_id: number;
  filename: string;
  cards: {
    key: string;
    order: number;
    kind: "concept" | "variable";
    title: string;
    body: string;
    code: string;
    tag: string;
  }[];
  edges: {
    from_key: string;
    to_key: string;
    label: string;
    style: "solid" | "dashed";
  }[];
}

export async function generateMaterialOutline(
  materialId: number,
): Promise<MaterialOutlineResult> {
  const res = await fetch(apiUrl(`/api/materials/${materialId}/outline`), {
    method: "POST",
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as MaterialOutlineResult;
}

export interface CardDetailResult {
  detail: string;
  questions: string[];
}

export async function generateCardDetail(params: {
  title: string;
  body: string;
  code?: string;
  materialId?: number;
}): Promise<CardDetailResult> {
  const res = await fetch(apiUrl("/api/materials/card-detail"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: params.title,
      body: params.body,
      code: params.code ?? "",
      material_id: params.materialId ?? null,
    }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return (await res.json()) as CardDetailResult;
}

function formatShortTime(iso: string): string {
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

export interface StreamChatParams {
  message: string;
  studentId: number;
  materialIds: number[];
  onEvent: (event: StreamEvent) => void;
  signal?: AbortSignal;
}

export async function streamChat({
  message,
  studentId,
  materialIds,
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
      const lines = block.split("\n");
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          onEvent(JSON.parse(raw) as StreamEvent);
        } catch {
          onEvent({ type: "error", content: `无法解析事件数据：${raw}` });
        }
      }
    }
  }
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
      return "查看了资料元信息";
    case "read_material":
      return "翻看了你的笔记正文";
    default:
      return `调用了工具 ${toolName}`;
  }
}
