export type OrbMood = "idle" | "listening" | "thinking" | "speaking";

interface CompanionOrbProps {
  mood: OrbMood;
  caption: string;
  onClick?: () => void;
}

const MOOD_LABEL: Record<OrbMood, string> = {
  idle: "就在你对面，随时开口",
  listening: "我在听…",
  thinking: "我想一下怎么讲更有意思…",
  speaking: "小灵正在讲",
};

export function CompanionOrb({ mood, caption, onClick }: CompanionOrbProps) {
  return (
    <div className="flex flex-col items-center text-center gap-4">
      <button
        type="button"
        onClick={onClick}
        title={MOOD_LABEL[mood]}
        className="relative w-24 h-24 rounded-full flex items-center justify-center focus:outline-none cursor-pointer group"
      >
        {/* 声波光晕环 */}
        <span
          className={[
            "absolute inset-0 rounded-full transition-all duration-500",
            mood === "listening"
              ? "bg-[#22b8cf]/25 scale-125 animate-orb-ripple"
              : mood === "speaking"
                ? "bg-[#26c48c]/22 scale-115 animate-orb-ripple"
                : mood === "thinking"
                  ? "bg-[#1b6fc2]/18 scale-110 animate-pulse"
                  : "bg-[#cfe3f7]/40 scale-100 group-hover:scale-108",
          ].join(" ")}
        />
        <span
          className={[
            "absolute inset-2 rounded-full blur-md opacity-70 transition-colors duration-500",
            mood === "listening"
              ? "bg-gradient-to-tr from-[#1b9aaa] to-[#6be0cf]"
              : mood === "speaking"
                ? "bg-gradient-to-tr from-[#1b6fc2] to-[#34d09a]"
                : mood === "thinking"
                  ? "bg-gradient-to-tr from-[#3b82f6] to-[#81c7f5]"
                  : "bg-gradient-to-tr from-[#92c1f0] to-[#98e3ca]",
          ].join(" ")}
        />

        {/* 核心磨砂声波球 */}
        <span
          className={[
            "relative w-[68px] h-[68px] rounded-full flex items-center justify-center shadow-[0_12px_28px_-10px_rgba(27,111,194,0.35)] border border-white/80 transition-transform duration-300",
            mood === "speaking"
              ? "bg-gradient-to-tr from-[#1b6fc2] via-[#2ea2d4] to-[#39d49d] animate-orb-speak"
              : mood === "listening"
                ? "bg-gradient-to-tr from-[#0f8b9d] to-[#43d9c5] scale-105"
                : mood === "thinking"
                  ? "bg-gradient-to-tr from-[#286fb8] to-[#7cb8ef] animate-orb-breathe"
                  : "bg-gradient-to-tr from-[#e8f3ff] via-[#f7fbff] to-[#e4f9f1] animate-orb-breathe",
          ].join(" ")}
        >
          {/* 极简呼吸小眼神 */}
          <span
            className={[
              "flex items-center gap-2.5 transition-transform duration-300",
              mood === "thinking" ? "translate-x-1 -translate-y-0.5" : "",
            ].join(" ")}
          >
            <span
              className={[
                "w-2 rounded-full transition-all duration-200",
                mood === "idle" ? "h-2 bg-[#1c3d5e]" : "bg-white",
                mood === "speaking" ? "h-3.5 animate-eye-talk" : mood === "listening" ? "h-2.5" : "h-2",
              ].join(" ")}
            />
            <span
              className={[
                "w-2 rounded-full transition-all duration-200",
                mood === "idle" ? "h-2 bg-[#1c3d5e]" : "bg-white",
                mood === "speaking"
                  ? "h-3.5 animate-eye-talk [animation-delay:120ms]"
                  : mood === "listening"
                    ? "h-2.5"
                    : "h-2",
              ].join(" ")}
            />
          </span>
        </span>
      </button>

      <div className="max-w-[600px] min-h-[52px] px-4 flex flex-col items-center justify-center gap-1">
        <p className="text-[11.5px] tracking-wide text-[#758697]">{MOOD_LABEL[mood]}</p>
        {caption && (
          <p className="text-[17px] md:text-[18.5px] leading-[1.6] font-medium text-[#1b2938] tracking-tight">
            {caption}
          </p>
        )}
      </div>
    </div>
  );
}
