import { useState } from "react";
import { Check, Code2, Copy, GitFork } from "lucide-react";

interface MessageContentProps {
  content: string;
  onOpenCode?: (code: string, language: string) => void;
  onOpenDiagram?: (mermaidCode: string) => void;
}

type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "paragraph"; text: string };

function parseBlocks(raw: string): Block[] {
  const normalized = raw.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim().toLowerCase() || "text";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push({ kind: "code", lang, text: codeLines.join("\n") });
      continue;
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (heading) {
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2].trim() });
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "list", ordered: false, items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "list", ordered: true, items });
      continue;
    }

    if (!trimmed) {
      i += 1;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paraLines.join("\n") });
  }

  return blocks;
}

function renderInline(text: string, prefix: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={`${prefix}-c-${idx}`}
          className="mx-0.5 px-1.5 py-0.5 rounded-md bg-[#e8f1fb] text-[#0c4f94] font-mono text-[0.87em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={`${prefix}-b-${idx}`} className="font-semibold text-[#0d1c2b]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={`${prefix}-t-${idx}`}>{part}</span>;
  });
}

function CodeBlock({
  lang,
  code,
  onOpenCode,
  onOpenDiagram,
}: {
  lang: string;
  code: string;
  onOpenCode?: (code: string, language: string) => void;
  onOpenDiagram?: (mermaidCode: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // 忽略剪贴板权限拒绝
    }
  };

  const isMermaid = lang === "mermaid";

  return (
    <div className="my-2.5 rounded-xl overflow-hidden border border-[#24364a] bg-[#162230]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#1d2d3f] text-[11px] text-[#a6bdd4]">
        <span className="font-mono uppercase">{lang || "code"}</span>
        <div className="flex items-center gap-1.5">
          {isMermaid && onOpenDiagram ? (
            <button
              type="button"
              onClick={() => onOpenDiagram(code)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1b6fc2]/30 hover:bg-[#1b6fc2]/50 text-[#dcecff] transition-colors"
            >
              <GitFork className="w-3 h-3" />
              在图解板打开
            </button>
          ) : (
            onOpenCode && (
              <button
                type="button"
                onClick={() => onOpenCode(code, lang === "text" ? "python" : lang)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[#e4effa] transition-colors"
              >
                <Code2 className="w-3 h-3" />
                放进代码板
              </button>
            )
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-white/10 text-[#c9daec] transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-[#45dfa4]" /> : <Copy className="w-3 h-3" />}
            {copied ? "已复制" : "复制"}
          </button>
        </div>
      </div>
      <pre className="p-3.5 text-[12.5px] leading-relaxed text-[#e9f2fb] font-mono overflow-x-auto thin-scroll">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MessageContent({ content, onOpenCode, onOpenDiagram }: MessageContentProps) {
  const blocks = parseBlocks(content);
  return (
    <div className="space-y-2.5 text-[14.5px] leading-[1.78] text-[#1d2d3d] break-words">
      {blocks.map((block, idx) => {
        if (block.kind === "code") {
          return (
            <CodeBlock
              key={idx}
              lang={block.lang}
              code={block.text}
              onOpenCode={onOpenCode}
              onOpenDiagram={onOpenDiagram}
            />
          );
        }
        if (block.kind === "heading") {
          return (
            <h3
              key={idx}
              className={`font-semibold text-[#0d1c2b] pt-1 ${
                block.level === 1 ? "text-[17px]" : "text-[15.5px]"
              }`}
            >
              {renderInline(block.text, `h${idx}`)}
            </h3>
          );
        }
        if (block.kind === "list") {
          const Tag = block.ordered ? "ol" : "ul";
          return (
            <Tag
              key={idx}
              className={`pl-5 space-y-1 ${block.ordered ? "list-decimal" : "list-disc"}`}
            >
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item, `l${idx}_${j}`)}</li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInline(block.text, `p${idx}`)}
          </p>
        );
      })}
    </div>
  );
}
