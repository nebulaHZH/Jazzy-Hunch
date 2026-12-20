import type { VoiceTone } from "../lib/voice";

export type OrbMood = "idle" | "listening" | "thinking" | "speaking";

interface CompanionOrbProps {
  mood: OrbMood;
  caption?: string;
  emotion?: VoiceTone;
  glance?: "center" | "desk";
  size?: "sm" | "lg";
  hideText?: boolean;
  showEmotionBadge?: boolean;
  onClick?: () => void;
}

const MOOD_LABEL: Record<OrbMood, string> = {
  idle: "就在你对面，随时开口",
  listening: "我在听…",
  thinking: "我想一下怎么讲更有意思…",
  speaking: "小灵正在讲",
};

export const EMOTION_META: Record<
  VoiceTone,
  {
    label: string;
    halo: string;
    glow: string;
    badge: string;
    accent: string;
    ambient: string;
  }
> = {
  chat: {
    label: "自然陪聊",
    halo: "bg-[#cfe3f7]/45",
    glow: "from-[#92c1f0] to-[#98e3ca]",
    badge: "bg-[#eef4fa] text-[#3f6488]",
    accent: "#4c91d4",
    ambient: "rgba(130, 185, 235, 0.14)",
  },
  happy: {
    label: "轻松笑意",
    halo: "bg-[#fde2b0]/55",
    glow: "from-[#f7c56b] to-[#f79d7c]",
    badge: "bg-[#fff4de] text-[#9b5b13]",
    accent: "#e2a23b",
    ambient: "rgba(245, 196, 110, 0.15)",
  },
  warm: {
    label: "温柔慢聊",
    halo: "bg-[#fbd7cf]/55",
    glow: "from-[#f3a89a] to-[#f7cf9c]",
    badge: "bg-[#fdeee9] text-[#9c4c3e]",
    accent: "#dd8d7a",
    ambient: "rgba(242, 174, 154, 0.15)",
  },
  calm: {
    label: "沉稳讲解",
    halo: "bg-[#c6e5e8]/55",
    glow: "from-[#5da9c4] to-[#7bd2c4]",
    badge: "bg-[#e7f5f5] text-[#1f6a73]",
    accent: "#3d93a8",
    ambient: "rgba(110, 194, 200, 0.14)",
  },
  excited: {
    label: "惊喜互动",
    halo: "bg-[#b8f0d8]/60",
    glow: "from-[#2eb6e6] to-[#36d499]",
    badge: "bg-[#e5f8f0] text-[#0c714d]",
    accent: "#28b485",
    ambient: "rgba(74, 208, 158, 0.15)",
  },
};

export function renderInlineCaption(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|`[^`\n]+$|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.length > 1) {
      const inner = part.endsWith("`") ? part.slice(1, -1) : part.slice(1);
      if (!inner) return null;
      return (
        <code
          key={`c-${idx}`}
          className="mx-0.5 px-1.5 py-0.5 rounded-md bg-[#eaf2fa] text-[#145388] font-mono text-[0.86em] font-normal break-all"
        >
          {inner}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={`b-${idx}`} className="font-semibold text-[#0f1d2b]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={`t-${idx}`}>{part.replace(/`/g, "")}</span>;
  });
}

export function CompanionOrb({
  mood,
  caption = "",
  emotion = "chat",
  glance = "center",
  size = "lg",
  hideText = false,
  showEmotionBadge = false,
  onClick,
}: CompanionOrbProps) {
  const meta = EMOTION_META[emotion];
  const isSmiling = mood === "idle" && (emotion === "happy" || emotion === "excited");
  const isSoft = mood === "idle" && emotion === "warm";
  const isSm = size === "sm";

  return (
    <div className="flex flex-col items-center text-center gap-3.5 shrink-0">
      <button
        type="button"
        onClick={onClick}
        title={MOOD_LABEL[mood]}
        className={`relative rounded-full flex items-center justify-center focus:outline-none cursor-pointer group ${
          isSm ? "w-14 h-14" : "w-24 h-24"
        }`}
      >
        {/* 声波光晕环 */}
        <span
          className={[
            "pointer-events-none absolute inset-0 rounded-full transition-all duration-500",
            mood === "listening"
              ? "bg-[#22b8cf]/25 scale-125 animate-orb-ripple"
              : mood === "speaking"
                ? `${meta.halo} scale-115 animate-orb-ripple`
                : mood === "thinking"
                  ? "bg-[#1b6fc2]/18 scale-110 animate-pulse"
                  : `${meta.halo} scale-100 group-hover:scale-108`,
          ].join(" ")}
        />
        <span
          className={[
            "pointer-events-none absolute rounded-full blur-md opacity-70 bg-gradient-to-tr transition-all duration-500",
            isSm ? "inset-1" : "inset-2",
            mood === "listening"
              ? "from-[#1b9aaa] to-[#6be0cf]"
              : mood === "thinking"
                ? "from-[#3b82f6] to-[#81c7f5]"
                : meta.glow,
          ].join(" ")}
        />

        {/* 核心磨砂声波球 */}
        <span
          className={[
            "relative rounded-full flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(27,111,194,0.35)] border border-white/85 transition-all duration-500",
            isSm ? "w-[44px] h-[44px]" : "w-[68px] h-[68px]",
            mood === "speaking"
              ? "bg-gradient-to-tr from-[#1b6fc2] via-[#2ea2d4] to-[#39d49d] animate-orb-speak"
              : mood === "listening"
                ? "bg-gradient-to-tr from-[#0f8b9d] to-[#43d9c5] scale-105"
                : mood === "thinking"
                  ? "bg-gradient-to-tr from-[#286fb8] to-[#7cb8ef] animate-orb-breathe"
                  : emotion === "happy"
                    ? "bg-gradient-to-tr from-[#fff7e6] via-[#fffdf7] to-[#ffe9da] animate-orb-breathe"
                    : emotion === "warm"
                      ? "bg-gradient-to-tr from-[#fff2ee] via-[#fffcfa] to-[#ffeedd] animate-orb-breathe"
                      : emotion === "excited"
                        ? "bg-gradient-to-tr from-[#e6fbf3] via-[#f7fffc] to-[#dff0ff] animate-orb-breathe"
                        : "bg-gradient-to-tr from-[#e8f3ff] via-[#f7fbff] to-[#e4f9f1] animate-orb-breathe",
          ].join(" ")}
        >
          {/* 极简呼吸小眼神 */}
          <span
            className={[
              "flex items-center transition-transform duration-500",
              isSm ? "gap-1.5" : "gap-2.5",
              mood === "thinking"
                ? "translate-x-1 -translate-y-0.5"
                : glance === "desk"
                  ? "translate-x-1 translate-y-1"
                  : "",
            ].join(" ")}
          >
            <span
              className={[
                "rounded-full transition-all duration-300",
                mood === "idle" ? "bg-[#1c3d5e]" : "bg-white",
                isSm
                  ? mood === "speaking"
                    ? "w-1.5 h-2.5 animate-eye-talk"
                    : isSmiling
                      ? "w-2 h-1 rounded-t-full translate-y-0.5"
                      : "w-1.5 h-1.5"
                  : mood === "speaking"
                    ? "w-2 h-3.5 animate-eye-talk"
                    : mood === "listening"
                      ? "w-2 h-2.5"
                      : isSmiling
                        ? "w-2.5 h-1.5 rounded-t-full translate-y-0.5"
                        : isSoft
                          ? "w-2 h-1.5 opacity-85"
                          : "w-2 h-2",
              ].join(" ")}
            />
            <span
              className={[
                "rounded-full transition-all duration-300",
                mood === "idle" ? "bg-[#1c3d5e]" : "bg-white",
                isSm
                  ? mood === "speaking"
                    ? "w-1.5 h-2.5 animate-eye-talk [animation-delay:120ms]"
                    : isSmiling
                      ? "w-2 h-1 rounded-t-full translate-y-0.5"
                      : "w-1.5 h-1.5"
                  : mood === "speaking"
                    ? "w-2 h-3.5 animate-eye-talk [animation-delay:120ms]"
                    : mood === "listening"
                      ? "w-2 h-2.5"
                      : isSmiling
                        ? "w-2.5 h-1.5 rounded-t-full translate-y-0.5"
                        : isSoft
                          ? "w-2 h-1.5 opacity-85"
                          : "w-2 h-2",
              ].join(" ")}
            />
          </span>
        </span>
      </button>

      {!hideText && (
        <div className="max-w-[660px] min-h-[58px] px-4 pt-0.5 flex flex-col items-center justify-center gap-2">
          <div className="flex items-center justify-center gap-2">
            <p className="text-[11.5px] leading-normal tracking-wide text-[#758697]">
              {MOOD_LABEL[mood]}
            </p>
            {showEmotionBadge && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium transition-colors duration-300 ${meta.badge}`}
              >
                {meta.label}
              </span>
            )}
          </div>
          {caption && (
            <p className="text-[16.5px] md:text-[18px] leading-[1.72] font-medium text-[#1b2938] tracking-tight whitespace-pre-line break-words">
              {renderInlineCaption(caption)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
