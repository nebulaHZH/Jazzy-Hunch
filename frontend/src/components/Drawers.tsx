import { useRef, useState } from "react";
import {
  Check,
  FileText,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { formatBytes, humanizeToolName } from "../lib/api";
import type {
  ActiveDrawer,
  CanvasBoard,
  CanvasNode,
  Student,
  ToolTraceItem,
  UploadedMaterial,
} from "../types/canvas";

interface DrawersProps {
  activeDrawer: ActiveDrawer;
  onClose: () => void;
  backendOnline: boolean;
  boards: CanvasBoard[];
  activeBoardId: string;
  onSelectBoard: (id: string) => void;
  onCreateBoard: (title?: string) => void;
  onRenameBoard: (id: string, title: string) => void;
  onDeleteBoard: (id: string) => void;
  onOpenDemoBoard: () => void;
  students: Student[];
  currentStudent: Student | null;
  onSelectStudent: (student: Student) => void;
  onCreateStudent: (name: string, learningStyle: string) => Promise<void>;
  onDeleteStudent: (id: number) => Promise<void>;
  materials: UploadedMaterial[];
  uploading: boolean;
  onUploadFile: (file: File) => Promise<void>;
  onSpawnMaterialNode: (m: UploadedMaterial) => void;
  nodes: CanvasNode[];
  onFocusNode: (node: CanvasNode) => void;
  onRestoreNode: (id: string) => void;
  onDeleteNode: (id: string) => void;
  recentTools: ToolTraceItem[];
}

function formatBoardTime(iso: string): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function Drawers({
  activeDrawer,
  onClose,
  backendOnline,
  boards,
  activeBoardId,
  onSelectBoard,
  onCreateBoard,
  onRenameBoard,
  onDeleteBoard,
  onOpenDemoBoard,
  students,
  currentStudent,
  onSelectStudent,
  onCreateStudent,
  onDeleteStudent,
  materials,
  uploading,
  onUploadFile,
  onSpawnMaterialNode,
  nodes,
  onFocusNode,
  onRestoreNode,
  onDeleteNode,
  recentTools,
}: DrawersProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState("");
  const [newStyle, setNewStyle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [newBoardTitle, setNewBoardTitle] = useState("");
  const [editingBoardId, setEditingBoardId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!activeDrawer) return null;

  const archivedNodes = nodes.filter((n) => n.archived);
  const routeNodes = nodes.filter((n) => !n.archived && n.kind !== "tutor");
  const masteredCount = routeNodes.filter((n) => n.status === "mastered").length;

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreateStudent(newName.trim(), newStyle.trim());
      setNewName("");
      setNewStyle("");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateBoardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateBoard(newBoardTitle.trim() || undefined);
    setNewBoardTitle("");
  };

  const commitRename = (id: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) onRenameBoard(id, trimmed);
    setEditingBoardId(null);
  };

  const positionClass =
    activeDrawer === "canvases"
      ? "top-[68px] left-7 w-[348px]"
      : activeDrawer === "students" || activeDrawer === "receipt"
        ? "top-[68px] right-7 w-[340px]"
        : "bottom-[82px] left-1/2 -translate-x-1/2 w-[420px]";

  return (
    <div
      data-scroll-lock
      className={`fixed z-40 glass-card-hero rounded-2xl p-5 max-w-[calc(100vw-32px)] max-h-[70vh] flex flex-col ${positionClass}`}
    >
      <div className="flex items-center justify-between mb-3.5 shrink-0">
        <h3 className="text-[15px] font-semibold text-[#0b1d2d]">
          {activeDrawer === "canvases" && `我的画布 (${boards.length})`}
          {activeDrawer === "students" && "学习者档案"}
          {activeDrawer === "shelf" && `资料库 (${materials.length})`}
          {activeDrawer === "path" && `学习路线 (${masteredCount}/${routeNodes.length})`}
          {activeDrawer === "inbox" && `收集盒 (${archivedNodes.length})`}
          {activeDrawer === "receipt" && "最近线索回执"}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-full hover:bg-[#dce9f6] text-[#4b5c6e] transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="overflow-y-auto thin-scroll pr-1 space-y-2.5">
        {/* 多画布切换与管理 */}
        {activeDrawer === "canvases" && (
          <>
            <form onSubmit={handleCreateBoardSubmit} className="flex items-center gap-2">
              <input
                value={newBoardTitle}
                onChange={(e) => setNewBoardTitle(e.target.value)}
                placeholder="新画布主题（如：线性代数）"
                className="flex-1 min-w-0 rounded-xl bg-white/85 border border-[#cbd8e3] px-3 py-1.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/35 select-text"
              />
              <button
                type="submit"
                className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-3.5 py-1.5 text-[12.5px] font-medium flex items-center gap-1 shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                新建
              </button>
            </form>

            <div className="space-y-1.5 pt-1">
              {boards.map((b) => {
                const isActive = b.id === activeBoardId;
                const isEditing = editingBoardId === b.id;
                const isConfirming = confirmDeleteId === b.id;
                const visibleCount = b.nodes.filter((n) => !n.archived).length;

                return (
                  <div
                    key={b.id}
                    className={`rounded-xl px-3 py-2.5 border transition-colors ${
                      isActive
                        ? "bg-[#e3f0ff]/85 border-[#9bc3ee]"
                        : "bg-white/70 border-white hover:bg-white/95"
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          autoFocus
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitRename(b.id);
                            } else if (e.key === "Escape") {
                              setEditingBoardId(null);
                            }
                          }}
                          className="flex-1 min-w-0 rounded-lg bg-white border border-[#9bc3ee] px-2.5 py-1 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/35 select-text"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(b.id)}
                          className="px-2.5 py-1 rounded-full bg-[#1b6fc2] text-white text-[11.5px] font-medium"
                        >
                          保存
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectBoard(b.id);
                            onClose();
                          }}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              isActive
                                ? "bg-[#1b6fc2] text-white"
                                : "bg-[#e7f1fb] text-[#1b6fc2]"
                            }`}
                          >
                            <Layers className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[13px] font-medium text-[#0b1d2d] truncate">
                                {b.title}
                              </span>
                              {b.isDemo && (
                                <span className="px-1.5 py-0.5 rounded-full bg-[#edf2f7] text-[#556779] text-[10px] shrink-0">
                                  示例
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#607387]">
                              {visibleCount} 张卡片
                              {b.updatedAt ? ` · ${formatBoardTime(b.updatedAt)}` : ""}
                            </div>
                          </div>
                        </button>

                        {isConfirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteBoard(b.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-0.5 rounded-full bg-[#c45443] text-white text-[11px]"
                            >
                              删除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-0.5 rounded-full bg-white text-[#4b5c6e] text-[11px] border border-[#cbd8e3]"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setEditingBoardId(b.id);
                                setEditingTitle(b.title);
                              }}
                              className="p-1.5 rounded-full hover:bg-[#dce9f6] text-[#4b5c6e]"
                              title="重命名画布"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(b.id)}
                              className="p-1.5 rounded-full hover:bg-[#ffe3de] text-[#b54c3b]"
                              title="删除画布"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[#d8e3ee] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpenDemoBoard();
                  onClose();
                }}
                className="w-full rounded-full bg-white/80 hover:bg-white border border-[#cbd8e3] text-[#1b6fc2] py-1.5 px-3 text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                打开「Python 闭包岛」示例画布
              </button>
            </div>
            <p className="text-[11px] text-[#6b7e91] text-center">
              画布内容自动保存在当前浏览器本地
            </p>
          </>
        )}

        {/* 学生管理 */}
        {activeDrawer === "students" && (
          <>
            {!backendOnline && (
              <div className="rounded-xl bg-[#fff3ec] border border-[#f2cfc0] px-3 py-2 text-[12px] text-[#8d3e28]">
                后端暂未连接，当前使用本地演示档案「小明」。连接后端后可创建并同步真实学生数据。
              </div>
            )}

            {students.length === 0 && backendOnline ? (
              <p className="text-[12.5px] text-[#5c7185] bg-white/65 rounded-xl px-3 py-2.5 border border-white">
                还没有学生档案。填一个昵称后，小灵就能记住你的学习风格并开始对话。
              </p>
            ) : (
              <div className="space-y-1.5">
                {students.map((st) => {
                  const active = currentStudent?.id === st.id;
                  return (
                    <div
                      key={st.id}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 border transition-colors ${
                        active
                          ? "bg-[#e3f0ff]/85 border-[#9bc3ee]"
                          : "bg-white/70 border-white hover:bg-white/95"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectStudent(st)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        <span className="w-7 h-7 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[12px] font-semibold flex items-center justify-center shrink-0">
                          {st.name.slice(0, 1) || "学"}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium text-[#0b1d2d] truncate">
                            {st.name}
                            <span className="ml-1.5 text-[11px] text-[#6b7e91]">#{st.id}</span>
                          </div>
                          <div className="text-[11.5px] text-[#556779] truncate">
                            {st.learning_style || "未填写学习偏好"}
                          </div>
                        </div>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        {active && <Check className="w-4 h-4 text-[#1b6fc2]" />}
                        {backendOnline && (
                          <button
                            type="button"
                            onClick={() => onDeleteStudent(st.id)}
                            className="p-1 rounded-full hover:bg-[#ffe3de] text-[#b54c3b]"
                            title="删除学生"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {backendOnline && (
              <form
                onSubmit={handleAddStudent}
                className="pt-2 border-t border-[#d8e3ee] space-y-2"
              >
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="新学生昵称"
                  className="w-full rounded-xl bg-white/85 border border-[#cbd8e3] px-3 py-1.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/35 select-text"
                />
                <input
                  value={newStyle}
                  onChange={(e) => setNewStyle(e.target.value)}
                  placeholder="学习偏好（如：喜欢生活类比、画图）"
                  className="w-full rounded-xl bg-white/85 border border-[#cbd8e3] px-3 py-1.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/35 select-text"
                />
                <button
                  type="submit"
                  disabled={!newName.trim() || submitting}
                  className="w-full rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] disabled:bg-[#b5c9de] text-white py-1.5 text-[13px] font-medium flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  {submitting ? "创建中…" : "新增学生"}
                </button>
              </form>
            )}
          </>
        )}

        {/* 资料库 */}
        {activeDrawer === "shelf" && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onUploadFile(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="w-full rounded-2xl border-2 border-dashed border-[#9cc0e6] hover:border-[#1b6fc2] bg-white/55 hover:bg-white/80 py-4 px-4 flex flex-col items-center gap-1.5 text-[#1b6fc2] transition-colors"
            >
              <Upload className="w-5 h-5" />
              <span className="text-[13px] font-medium">
                {uploading ? "上传中…" : "上传 .md / .txt / .pdf 到资料库"}
              </span>
              <span className="text-[11.5px] text-[#5c7185]">
                也可以直接把文件拖到当前画布任意位置
              </span>
            </button>

            {materials.length === 0 ? (
              <p className="text-center text-[12.5px] text-[#66798c] py-4">
                还没有上传资料。上传后会同步到服务端，并可放到任意画布中。
              </p>
            ) : (
              <div className="space-y-1.5 pt-1">
                {materials.map((m) => (
                  <div
                    key={m.material_id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/75 border border-white px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-[#1b6fc2] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[#0b1d2d] truncate">
                          {m.filename}
                        </div>
                        <div className="text-[11px] text-[#607387]">
                          #{m.material_id} · {formatBytes(m.size)}
                          {m.uploadedAt ? ` · ${m.uploadedAt}` : ""}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSpawnMaterialNode(m)}
                      className="px-2.5 py-1 rounded-full bg-[#e3f0ff] hover:bg-[#1b6fc2] text-[#1b6fc2] hover:text-white text-[11.5px] font-medium shrink-0 transition-colors"
                    >
                      放到画布
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* 学习路线 */}
        {activeDrawer === "path" && (
          <>
            {routeNodes.length === 0 ? (
              <p className="text-center text-[12.5px] text-[#66798c] py-5">
                当前画布还没有知识点卡片。新建便签或上传笔记后，会在这里汇总掌握进度。
              </p>
            ) : (
              <>
                <div className="w-full h-2 rounded-full bg-[#dce7f2] overflow-hidden mb-2">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#26c48c] to-[#1b6fc2] transition-all duration-300"
                    style={{
                      width: `${(masteredCount / routeNodes.length) * 100}%`,
                    }}
                  />
                </div>
                {routeNodes.map((n, idx) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      onFocusNode(n);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-xl bg-white/75 hover:bg-white border border-white px-3 py-2 text-left transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 ${
                          n.status === "mastered"
                            ? "bg-[#c7f5df] text-[#056143]"
                            : n.status === "active"
                              ? "bg-[#d9ebff] text-[#0c4f94]"
                              : "bg-[#edf2f7] text-[#556779]"
                        }`}
                      >
                        {n.status === "mastered" ? "✓" : idx + 1}
                      </span>
                      <span className="text-[13px] font-medium text-[#0b1d2d] truncate">
                        {n.title}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#5c7185] shrink-0">
                      {n.status === "mastered"
                        ? "已掌握"
                        : n.status === "active"
                          ? "学习中"
                          : "待探索"}
                    </span>
                  </button>
                ))}
              </>
            )}
          </>
        )}

        {/* 收集盒 */}
        {activeDrawer === "inbox" && (
          <>
            {archivedNodes.length === 0 ? (
              <p className="text-center text-[12.5px] text-[#66798c] py-5">
                收集盒空空如也。鼠标悬停在卡片上点击归档图标，可以暂时收起不常用卡片。
              </p>
            ) : (
              archivedNodes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white/75 border border-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#0b1d2d] truncate">{n.title}</div>
                    <div className="text-[11.5px] text-[#5f7285] truncate">{n.body}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRestoreNode(n.id)}
                      className="p-1.5 rounded-full hover:bg-[#d9ebff] text-[#1b6fc2]"
                      title="放回画布"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteNode(n.id)}
                      className="p-1.5 rounded-full hover:bg-[#ffe3de] text-[#b54c3b]"
                      title="彻底删除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {/* 最近工具翻阅回执 */}
        {activeDrawer === "receipt" && (
          <>
            {recentTools.length === 0 ? (
              <p className="text-[12.5px] text-[#66798c] py-3">
                还没有工具调用记录。向小灵提问后会在这里显示参考过的资料线索。
              </p>
            ) : (
              recentTools.map((t) => (
                <div
                  key={t.tool_call_id}
                  className="rounded-xl bg-white/80 border border-[#d6e4f0] px-3 py-2 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#0b1d2d]">
                      <Sparkles className="w-3.5 h-3.5 text-[#0c8e67]" />
                      {humanizeToolName(t.tool_name)}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#5c7185]">{t.tool_name}</span>
                  </div>
                  {t.content && (
                    <p className="text-[#4a5d70] text-[11.5px] line-clamp-3 break-all select-text">
                      {t.content}
                    </p>
                  )}
                </div>
              ))
            )}
          </>
        )}
      </div>
    </div>
  );
}
