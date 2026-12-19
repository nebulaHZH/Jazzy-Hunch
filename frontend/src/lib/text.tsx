import type { MarginHighlight } from "../types/canvas";

/**
 * 去除 Markdown 标记并按自然边界截取标题，避免截出半个反引号或单词。
 */
export function extractPlainTitle(raw: string, maxLen = 14): string {
  const plain = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) return "旁注摘录";
  if (plain.length <= maxLen) return plain;

  const slice = plain.slice(0, maxLen);
  const punctIdx = Math.max(
    slice.lastIndexOf("："),
    slice.lastIndexOf("，"),
    slice.lastIndexOf("。"),
    slice.lastIndexOf("；"),
    slice.lastIndexOf(" "),
  );
  const trimmed = punctIdx >= 6 ? slice.slice(0, punctIdx) : slice;
  return `${trimmed.replace(/[，。：；、\s`]+$/, "")}…`;
}

/**
 * 将行内 `代码` 与 **加粗** 渲染为简洁 JSX（无 dangerouslySetInnerHTML）。
 */
export function renderInlineMarkdown(
  text: string,
  highlights: MarginHighlight[] = [],
  keyPrefix = "md",
): React.ReactNode[] {
  const renderTokens = (chunk: string, prefix: string): React.ReactNode[] => {
    const parts = chunk.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={`${prefix}-c-${idx}`}
            className="mx-0.5 px-1.5 py-0.5 rounded-md bg-[#e7f1fb] text-[#0c4f94] font-mono text-[0.88em]"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={`${prefix}-b-${idx}`} className="font-semibold text-[#0b1d2d]">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <span key={`${prefix}-t-${idx}`}>{part}</span>;
    });
  };

  const phrases = highlights
    .map((h) => h.text.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  if (phrases.length === 0) return renderTokens(text, keyPrefix);

  const escaped = phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "g");
  const segments = text.split(regex);

  return segments.map((seg, idx) => {
    const matched = highlights.find((h) => h.text === seg);
    if (!matched) {
      return <span key={`${keyPrefix}-s-${idx}`}>{renderTokens(seg, `${keyPrefix}s${idx}`)}</span>;
    }
    const tone =
      matched.color === "mint"
        ? "bg-[#d8f7ea] border-b-2 border-[#26c48c] text-[#056143]"
        : matched.color === "amber"
          ? "bg-[#fff1dc] border-b-2 border-[#e5a24a] text-[#7a4b12]"
          : "bg-[#d9ebff] border-b-2 border-[#1b6fc2]/60 text-[#0c4f94]";
    return (
      <mark key={`${keyPrefix}-h-${idx}`} className={`rounded-xs px-0.5 ${tone}`}>
        {renderTokens(seg, `${keyPrefix}h${idx}`)}
      </mark>
    );
  });
}
