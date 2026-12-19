import { useState } from "react";
import { BookOpen, Check, FileText, Plus, Trash2, Upload, X } from "lucide-react";
import { formatBytes, formatShortTime } from "../lib/api";
import type { DeskSession, Student, UploadedMaterial } from "../types/desk";

interface BookShelfDrawerProps {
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
  onPinMaterial: (m: UploadedMaterial) => void;
  students: Student[];
  currentStudent: Student | null;
  backendOnline: boolean;
  onSelectStudent: (s: Student) => void;
  onCreateStudent: (name: string, style: string) => Promise<void>;
  onDeleteStudent: (id: number) => Promise<void>;
}

export function BookShelfDrawer({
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
  onPinMaterial,
  students,
  currentStudent,
  backendOnline,
  onSelectStudent,
  onCreateStudent,
  onDeleteStudent,
}: BookShelfDrawerProps) {
  const [name, setName] = useState("");
  const [style, setStyle] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const submitStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onCreateStudent(name.trim(), style.trim());
      setName("");
      setStyle("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-40 bg-[#182430]/18 backdrop-blur-[1px]"
      />
      <aside className="fixed inset-y-0 left-0 z-50 w-[290px] bg-[#faf9f6] border-r border-[#e8e4db] shadow-[12px_0_32px_-18px_rgba(20,30,40,0.2)] flex flex-col">
        <div className="h-[54px] px-5 border-b border-[#ece7dc] flex items-center justify-between">
          <span className="text-[14px] font-semibold text-[#1f2d3d]">书架</span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#efebe1] text-[#6b6254]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-6">
          <section className="space-y-2">
            <button
              type="button"
              onClick={onNewSession}
              className="w-full rounded-xl bg-[#1b6fc2] hover:bg-[#145ca3] text-white py-2 text-[13px] font-medium flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              新开一页手账
            </button>

            <div className="space-y-1 pt-1">
              {sessions.map((s) => {
                const active = s.id === activeSessionId;
                return (
                  <div
                    key={s.id}
                    className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 ${
                      active ? "bg-[#e7f1fb] text-[#0c4f94]" : "hover:bg-[#f0ece2] text-[#35404d]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSession(s.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="text-[13px] font-medium truncate">{s.title}</div>
                      <div className="text-[10.5px] opacity-65">
                        {formatShortTime(s.updatedAt)}
                      </div>
                    </button>
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.id)}
                        className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-[#ffe3de] text-[#b54c3b]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-2 pt-4 border-t border-[#ece7dc]">
            <div className="flex items-center justify-between px-1">
              <span className="text-[12px] font-semibold text-[#6b6254]">
                我的资料 ({materials.length})
              </span>
              <button
                type="button"
                onClick={onUploadClick}
                disabled={uploading}
                className="inline-flex items-center gap-1 text-[11.5px] text-[#1b6fc2] font-medium hover:underline"
              >
                <Upload className="w-3 h-3" />
                {uploading ? "上传中…" : "上传"}
              </button>
            </div>

            {materials.length === 0 ? (
              <p className="text-[12px] text-[#8b8273] px-1">
                上传 .md / .txt / .pdf 后就能陪你边聊边读。
              </p>
            ) : (
              <div className="space-y-2">
                {materials.map((m) => (
                  <div
                    key={m.material_id}
                    className="rounded-xl bg-white border border-[#eae5da] p-2.5 space-y-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-[#1b6fc2] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate text-[#1f2d3d]">
                          {m.filename}
                        </div>
                        <div className="text-[10.5px] text-[#7c7364]">{formatBytes(m.size)}</div>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onStartFromMaterial(m)}
                        className="flex-1 rounded-lg bg-[#e7f1fb] hover:bg-[#1b6fc2] text-[#1b6fc2] hover:text-white py-1 text-[11.5px] font-medium transition-colors"
                      >
                        陪我聊这份
                      </button>
                      <button
                        type="button"
                        onClick={() => onPinMaterial(m)}
                        className="px-2 py-1 rounded-lg border border-[#e3ddd0] text-[#5c5346] hover:bg-[#f6f2ea] text-[11.5px] flex items-center gap-1"
                      >
                        <BookOpen className="w-3 h-3" />
                        夹进来
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2 pt-4 border-t border-[#ece7dc]">
            <div className="text-[12px] font-semibold text-[#6b6254] px-1">我是谁</div>
            {!backendOnline && (
              <div className="rounded-lg bg-[#fff3ec] px-2.5 py-2 text-[11.5px] text-[#8d3e28]">
                后端暂未连接
              </div>
            )}
            <div className="space-y-1">
              {students.map((st) => (
                <div
                  key={st.id}
                  className={`flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 ${
                    currentStudent?.id === st.id ? "bg-[#e7f1fb]" : "bg-white border border-[#ece7dc]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectStudent(st)}
                    className="flex-1 min-w-0 text-left flex items-center gap-2"
                  >
                    <span className="w-6 h-6 rounded-full bg-[#cfe3ff] text-[#0c4f94] text-[11px] font-semibold flex items-center justify-center">
                      {st.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium truncate">{st.name}</div>
                      <div className="text-[10.5px] text-[#756b5d] truncate">
                        {st.learning_style || "未填偏好"}
                      </div>
                    </div>
                  </button>
                  {currentStudent?.id === st.id && <Check className="w-3.5 h-3.5 text-[#1b6fc2]" />}
                  {backendOnline && (
                    <button
                      type="button"
                      onClick={() => void onDeleteStudent(st.id)}
                      className="p-1 rounded hover:bg-[#ffe3de] text-[#b54c3b]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {backendOnline && (
              <form onSubmit={submitStudent} className="space-y-1.5 pt-1">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="昵称"
                  className="w-full rounded-lg bg-white border border-[#e3ddd0] px-2.5 py-1.5 text-[12px] focus:outline-none"
                />
                <input
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  placeholder="背景/偏好（如：爱听段子、程序员）"
                  className="w-full rounded-lg bg-white border border-[#e3ddd0] px-2.5 py-1.5 text-[12px] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!name.trim() || busy}
                  className="w-full rounded-lg bg-[#efeae0] hover:bg-[#1b6fc2] text-[#3d3528] hover:text-white py-1.5 text-[12px] font-medium transition-colors"
                >
                  {busy ? "创建中…" : "+ 新增档案"}
                </button>
              </form>
            )}
          </section>
        </div>
      </aside>
    </>
  );
}
