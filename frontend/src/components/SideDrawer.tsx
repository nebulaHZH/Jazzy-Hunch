import { useState } from "react";
import {
  BookOpen,
  Check,
  FileText,
  MessageSquare,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { formatBytes, formatShortTime } from "../lib/api";
import type { DeskSession, Student, UploadedMaterial } from "../types/desk";

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  sessions: DeskSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  materials: UploadedMaterial[];
  uploading: boolean;
  onUploadClick: () => void;
  onStartFromMaterial: (m: UploadedMaterial) => void;
  onReadMaterial: (m: UploadedMaterial) => void;
  students: Student[];
  currentStudent: Student | null;
  backendOnline: boolean;
  onSelectStudent: (s: Student) => void;
  onCreateStudent: (name: string, style: string) => Promise<void>;
  onDeleteStudent: (id: number) => Promise<void>;
}

export function SideDrawer({
  open,
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  materials,
  uploading,
  onUploadClick,
  onStartFromMaterial,
  onReadMaterial,
  students,
  currentStudent,
  backendOnline,
  onSelectStudent,
  onCreateStudent,
  onDeleteStudent,
}: SideDrawerProps) {
  const [newName, setNewName] = useState("");
  const [newStyle, setNewStyle] = useState("");
  const [creating, setCreating] = useState(false);

  if (!open) return null;

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      await onCreateStudent(newName.trim(), newStyle.trim());
      setNewName("");
      setNewStyle("");
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-40 bg-[#172330]/18 backdrop-blur-[1px] lg:hidden"
      />
      <aside className="fixed lg:static inset-y-0 left-0 z-50 w-[280px] h-full bg-[#fafcff] border-r border-[#e3e9f2] flex flex-col shrink-0">
        <div className="h-[52px] px-4 border-b border-[#e6ecf4] flex items-center justify-between shrink-0">
          <span className="text-[14px] font-semibold text-[#172330]">课堂与资料</span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#edf3f9] text-[#5c6d80]"
            title="收起"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-5">
          {/* 会话列表 */}
          <section className="space-y-2">
            <button
              type="button"
              onClick={onNewSession}
              className="w-full rounded-xl bg-[#1b6fc2] hover:bg-[#145ca3] text-white py-2 px-3 text-[13px] font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              新开一节课
            </button>

            <div className="space-y-1 pt-1">
              {sessions.map((s) => {
                const active = s.id === activeSessionId;
                return (
                  <div
                    key={s.id}
                    className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 transition-colors ${
                      active ? "bg-[#e7f1fb] text-[#0c4f94]" : "hover:bg-[#eff4fa] text-[#334659]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSession(s.id)}
                      className="flex-1 min-w-0 flex items-start gap-2 text-left"
                    >
                      <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-75" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium truncate">{s.title}</div>
                        <div className="text-[10.5px] opacity-65">
                          {s.messages.length} 条对话 · {formatShortTime(s.updatedAt)}
                        </div>
                      </div>
                    </button>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.id)}
                        className="p-1 rounded-md opacity-0 group-hover:opacity-100 hover:bg-[#ffe3de] text-[#b54c3b]"
                        title="删除会话"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 资料库 */}
          <section className="space-y-2 pt-3 border-t border-[#e8edf5]">
            <div className="flex items-center justify-between px-1">
              <span className="text-[12px] font-semibold text-[#556779]">
                参考资料 ({materials.length})
              </span>
              <button
                type="button"
                onClick={onUploadClick}
                disabled={uploading}
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#1b6fc2] hover:underline"
              >
                <Upload className="w-3 h-3" />
                {uploading ? "上传中…" : "上传"}
              </button>
            </div>

            {materials.length === 0 ? (
              <p className="px-2 text-[12px] text-[#738496]">
                支持 `.md / .txt / .pdf`，上传后老师会直接带着你学。
              </p>
            ) : (
              <div className="space-y-1.5">
                {materials.map((m) => (
                  <div
                    key={m.material_id}
                    className="rounded-xl bg-white border border-[#e5ecf4] p-2.5 space-y-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-[#1b6fc2] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[#172330] truncate">
                          {m.filename}
                        </div>
                        <div className="text-[10.5px] text-[#6d7e90]">
                          {formatBytes(m.size)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onStartFromMaterial(m)}
                        className="flex-1 rounded-lg bg-[#e7f1fb] hover:bg-[#1b6fc2] text-[#1b6fc2] hover:text-white py-1 text-[11.5px] font-medium transition-colors"
                      >
                        带我学这份
                      </button>
                      <button
                        type="button"
                        onClick={() => onReadMaterial(m)}
                        className="px-2 py-1 rounded-lg border border-[#d6e0ec] text-[#455668] hover:bg-[#f2f6fb] text-[11.5px] flex items-center gap-1"
                        title="在右侧翻开原文"
                      >
                        <BookOpen className="w-3 h-3" />
                        看原文
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 学生档案 */}
          <section className="space-y-2 pt-3 border-t border-[#e8edf5]">
            <div className="px-1 text-[12px] font-semibold text-[#556779]">学习者档案</div>
            {!backendOnline && (
              <div className="rounded-lg bg-[#fff3ec] px-2.5 py-2 text-[11.5px] text-[#8d3e28]">
                后端暂未连接，当前无法同步真实学生档案。
              </div>
            )}
            <div className="space-y-1">
              {students.map((st) => {
                const active = currentStudent?.id === st.id;
                return (
                  <div
                    key={st.id}
                    className={`flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 ${
                      active ? "bg-[#e7f1fb]" : "bg-white border border-[#e9eff6]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectStudent(st)}
                      className="flex-1 min-w-0 text-left flex items-center gap-2"
                    >
                      <span className="w-6 h-6 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[11px] font-semibold flex items-center justify-center shrink-0">
                        {st.name.slice(0, 1)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{st.name}</div>
                        <div className="text-[10.5px] text-[#607387] truncate">
                          {st.learning_style || "未填写背景"}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {active && <Check className="w-3.5 h-3.5 text-[#1b6fc2]" />}
                      {backendOnline && (
                        <button
                          type="button"
                          onClick={() => void onDeleteStudent(st.id)}
                          className="p-1 rounded hover:bg-[#ffe3de] text-[#b54c3b]"
                          title="删除"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {backendOnline && (
              <form onSubmit={handleAddStudent} className="space-y-1.5 pt-1">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="昵称"
                  className="w-full rounded-lg bg-white border border-[#d6e0ec] px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/30"
                />
                <input
                  value={newStyle}
                  onChange={(e) => setNewStyle(e.target.value)}
                  placeholder="背景/偏好（如：程序员、喜欢生活类比）"
                  className="w-full rounded-lg bg-white border border-[#d6e0ec] px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/30"
                />
                <button
                  type="submit"
                  disabled={!newName.trim() || creating}
                  className="w-full rounded-lg bg-[#edf4fc] hover:bg-[#1b6fc2] text-[#1b6fc2] hover:text-white disabled:opacity-50 py-1.5 text-[12px] font-medium transition-colors"
                >
                  {creating ? "创建中…" : "+ 新增学生"}
                </button>
              </form>
            )}
          </section>
        </div>
      </aside>
    </>
  );
}
