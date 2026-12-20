import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Bell,
  BellOff,
  BookOpen,
  Code2,
  GitBranch,
  PenTool,
  RotateCcw,
  Sparkles,
  Volume2,
} from "lucide-react";
import {
  DEMO_DIAGRAM,
  DEMO_FIXED_CODE,
  DEMO_INITIAL_CODE,
  DEMO_INITIAL_NOTES,
  DEMO_OPENING,
  DEMO_REF_EXCERPT,
  DEMO_REF_FULL,
  inspectDemoCode,
  respondDemoMessage,
  type LineAnnotation,
} from "../data/demoScript";
import { SentenceSpeaker, type VoiceSettings, type VoiceTone } from "../lib/voice";
import type { DeskToolKind } from "../types/desk";
import { CodeEditorBlock } from "./CodeEditorBlock";
import { CompanionOrb, type OrbMood } from "./CompanionOrb";
import { InlineMermaidBlock, InlineRefBlock, InlineScratchBlock } from "./InlineBlocks";

interface DemoStageProps {
  voiceSettings: VoiceSettings;
  onExitDemo: () => void;
  onNotice: (msg: string) => void;
}

const PROP_META: { kind: DeskToolKind; label: string; icon: typeof Code2 }[] = [
  { kind: "code_lab", label: "代码框", icon: Code2 },
  { kind: "scratchpad", label: "草稿纸", icon: PenTool },
  { kind: "diagram", label: "示意图", icon: GitBranch },
  { kind: "reference", label: "参考原文", icon: BookOpen },
];

export function DemoStage({ voiceSettings, onExitDemo, onNotice }: DemoStageProps) {
  const [caption, setCaption] = useState(DEMO_OPENING.text);
  const [emotion, setEmotion] = useState<VoiceTone>(DEMO_OPENING.tone);
  const [orbMood, setOrbMood] = useState<OrbMood>("idle");
  const [glance, setGlance] = useState<"center" | "desk">("center");
  const [speaking, setSpeaking] = useState(false);

  const [openProps, setOpenProps] = useState<DeskToolKind[]>(["diagram", "code_lab"]);
  const [codeSeed, setCodeSeed] = useState(DEMO_INITIAL_CODE);
  const [code, setCode] = useState(DEMO_INITIAL_CODE);
  const [notes, setNotes] = useState(DEMO_INITIAL_NOTES);
  const [resetTick, setResetTick] = useState(0);
  const [annotation, setAnnotation] = useState<LineAnnotation | null>(null);

  const [quietMode, setQuietMode] = useState(false);
  const [nudge, setNudge] = useState<{ text: string; hintText: string; ann: LineAnnotation } | null>(
    null,
  );
  const [typedText, setTypedText] = useState("");
  const [thinking, setThinking] = useState(false);

  const speakerRef = useRef<SentenceSpeaker | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const glanceTimerRef = useRef<number | null>(null);
  const deleteStreakRef = useRef(0);
  const lastNudgeKeyRef = useRef("");
  const codeRef = useRef(code);
  const quietRef = useRef(quietMode);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  useEffect(() => {
    quietRef.current = quietMode;
  }, [quietMode]);

  useEffect(() => {
    const sp = new SentenceSpeaker((s) => setSpeaking(s));
    speakerRef.current = sp;
    return () => {
      sp.stop();
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (glanceTimerRef.current) window.clearTimeout(glanceTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setOrbMood(thinking ? "thinking" : speaking ? "speaking" : "idle");
  }, [thinking, speaking]);

  const speakWithTone = useCallback(
    (text: string, tone: VoiceTone) => {
      const sp = speakerRef.current;
      if (!sp || !voiceSettings.enabled) return;
      sp.stop();
      sp.updateSettings({ ...voiceSettings, tone });
      sp.pushDelta(text);
      sp.flush();
    },
    [voiceSettings],
  );

  const bringPropOpen = useCallback((kind: DeskToolKind) => {
    setOpenProps((prev) => {
      if (prev.includes(kind)) return prev;
      // 像真书桌一样最多同屏摊开 2 件，超过就把最早那件收成桌角小签
      const next = [...prev, kind];
      return next.length > 2 ? next.slice(next.length - 2) : next;
    });
  }, []);

  const toggleProp = (kind: DeskToolKind) => {
    setOpenProps((prev) => {
      if (prev.includes(kind)) return prev.filter((k) => k !== kind);
      const next = [...prev, kind];
      return next.length > 2 ? next.slice(next.length - 2) : next;
    });
  };

  const triggerProactiveCheck = useCallback(
    (force = false) => {
      if (!force && quietRef.current) return;
      const result = inspectDemoCode(codeRef.current);
      if (!result.annotation) return;

      if (result.allGood) {
        const goodKey = `good:${result.annotation.line}`;
        if (!force && lastNudgeKeyRef.current === goodKey) return;
        lastNudgeKeyRef.current = goodKey;
        setAnnotation(result.annotation);
        setNudge(null);
        setEmotion("excited");
        setCaption(result.hintText);
        if (force) speakWithTone(result.hintText, "excited");
        return;
      }

      const key = `${result.annotation.severity}:${result.annotation.line}:${result.annotation.message}`;
      if (!force && lastNudgeKeyRef.current === key) return;
      lastNudgeKeyRef.current = key;

      setAnnotation(result.annotation);
      setNudge({
        text: result.nudgeText,
        hintText: result.hintText,
        ann: result.annotation,
      });
      setEmotion("warm");
    },
    [speakWithTone],
  );

  const handleEditorActivity = useCallback(
    (kind: "typing" | "delete" | "focus") => {
      setGlance("desk");
      if (glanceTimerRef.current) window.clearTimeout(glanceTimerRef.current);
      glanceTimerRef.current = window.setTimeout(() => setGlance("center"), 3200);

      if (kind === "delete") {
        deleteStreakRef.current += 1;
        if (deleteStreakRef.current >= 4 && !quietRef.current) {
          deleteStreakRef.current = 0;
          triggerProactiveCheck(false);
        }
      } else if (kind === "typing") {
        deleteStreakRef.current = 0;
      }

      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (!quietRef.current) {
        idleTimerRef.current = window.setTimeout(() => {
          triggerProactiveCheck(false);
        }, 4200);
      }
    },
    [triggerProactiveCheck],
  );

  const sendDemoText = useCallback(
    (rawText: string, speak = true) => {
      const text = rawText.trim();
      if (!text || thinking) return;

      setTypedText("");
      setNudge(null);
      setThinking(true);
      speakerRef.current?.stop();

      window.setTimeout(() => {
        const reply = respondDemoMessage(text, {
          code: codeRef.current,
          notes,
          openProps,
        });
        setCaption(reply.text);
        setEmotion(reply.tone);
        if (reply.annotation !== undefined) setAnnotation(reply.annotation);
        if (reply.openProp) bringPropOpen(reply.openProp);
        if (reply.setQuiet) setQuietMode(true);
        setThinking(false);
        if (speak) speakWithTone(reply.text, reply.tone);
      }, 360);
    },
    [bringPropOpen, notes, openProps, speakWithTone, thinking],
  );

  const handleResetDemo = () => {
    speakerRef.current?.stop();
    setCodeSeed(DEMO_INITIAL_CODE);
    setCode(DEMO_INITIAL_CODE);
    setNotes(DEMO_INITIAL_NOTES);
    setResetTick((n) => n + 1);
    setOpenProps(["diagram", "code_lab"]);
    setAnnotation(null);
    setNudge(null);
    setQuietMode(false);
    setEmotion(DEMO_OPENING.tone);
    setCaption(DEMO_OPENING.text);
    lastNudgeKeyRef.current = "";
    deleteStreakRef.current = 0;
    onNotice("已重置演示书桌。");
  };

  const contextLabel = useMemo(() => {
    const names = openProps.map((k) => {
      if (k === "code_lab") {
        const check = inspectDemoCode(code);
        return check.annotation && !check.allGood
          ? `代码框（可疑第 ${check.annotation.line} 行）`
          : "代码框";
      }
      if (k === "scratchpad") return "草稿纸";
      if (k === "diagram") return "示意图";
      return "参考原文";
    });
    return names.length > 0 ? names.join(" · ") : "桌面暂空";
  }, [code, openProps]);

  const twoCol = openProps.length === 2;

  return (
    <main className="flex-1 w-full max-w-[1180px] mx-auto px-4 md:px-7 py-4 md:py-6 flex flex-col items-center justify-center gap-4">
      {/* 演示模式轻提示条 */}
      <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full bg-[#fff8e8] border border-[#f0dfb8] px-3.5 py-1 text-[11.5px] text-[#7c5a1a]">
        <Sparkles className="w-3.5 h-3.5 text-[#c78b24]" />
        <span>互动原型预览（本地假数据，不调 LLM、不改真实会话）</span>
        <button
          type="button"
          onClick={onExitDemo}
          className="ml-1 underline font-medium text-[#1b6fc2] hover:text-[#145ca3]"
        >
          切回真实对话
        </button>
      </div>

      {/* 光球 + 自动情绪 + 偷瞄眼神 */}
      <CompanionOrb
        mood={orbMood}
        caption={caption}
        emotion={emotion}
        glance={glance}
        showEmotionBadge
        onClick={() => {
          if (speaking) speakerRef.current?.stop();
          else speakWithTone(caption, emotion);
        }}
      />

      {/* 有分寸的主动递台阶条（不弹窗打断打字，把选择权留给你） */}
      {nudge && (
        <div className="inline-flex flex-wrap items-center justify-center gap-2.5 rounded-full bg-white border border-[#efd9b8] shadow-[0_8px_24px_-12px_rgba(160,100,20,0.22)] px-4 py-1.5 text-[12.5px] text-[#52391c]">
          <span>{nudge.text}</span>
          <button
            type="button"
            onClick={() => {
              setCaption(nudge.hintText);
              setEmotion("calm");
              setAnnotation(nudge.ann);
              speakWithTone(nudge.hintText, "calm");
              setNudge(null);
            }}
            className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-2.5 py-0.5 text-[11.5px] font-medium"
          >
            给个小提示
          </button>
          <button
            type="button"
            onClick={() => {
              setNudge(null);
              setQuietMode(true);
              setEmotion("warm");
              setCaption("好咧，我安静陪着。需要我再点右上角的「主动提醒」就行。");
            }}
            className="rounded-full bg-[#f4efe4] hover:bg-[#eae2d1] text-[#6a5d47] px-2.5 py-0.5 text-[11.5px]"
          >
            先别管我
          </button>
        </div>
      )}

      {/* 桌角小标签：最多同屏摊开 2 件，其余折叠在桌角随时掀开 */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {PROP_META.map(({ kind, label, icon: Icon }) => {
          const active = openProps.includes(kind);
          return (
            <button
              key={kind}
              type="button"
              onClick={() => toggleProp(kind)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] border transition-all ${
                active
                  ? "bg-[#1b6fc2] text-white border-[#1b6fc2] shadow-[0_6px_16px_-10px_rgba(27,111,194,0.65)]"
                  : "bg-white/90 text-[#52493d] border-[#e4ddd0] hover:border-[#1b6fc2]/60"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
              {active && <span className="text-[10px] opacity-80">已摊开</span>}
            </button>
          );
        })}
      </div>

      {/* 书桌级轻量双栏区域 */}
      {openProps.length > 0 && (
        <div
          className={`w-full grid gap-4 items-start ${
            twoCol ? "grid-cols-1 lg:grid-cols-2" : "max-w-[780px] grid-cols-1"
          }`}
        >
          {openProps.map((kind) => {
            if (kind === "code_lab") {
              return (
                <div key={`${kind}_${resetTick}`} className="min-w-0 [&>*]:my-0">
                  <CodeEditorBlock
                    initialCode={codeSeed}
                    language="python"
                    title="试着补完重试函数"
                    task="试试删几下或停笔 4 秒，看小灵怎么轻声提醒并圈行；也可以直接在底栏问“这行对不对”。"
                    streaming={thinking}
                    annotation={annotation}
                    onCodeChange={(next) => {
                      setCode(next);
                      const check = inspectDemoCode(next);
                      if (check.allGood && annotation?.severity !== "good") {
                        setAnnotation(check.annotation);
                        setNudge(null);
                        setEmotion("excited");
                        setCaption(check.hintText);
                      }
                    }}
                    onActivity={handleEditorActivity}
                    onSubmitCode={(c) => sendDemoText(`帮我看下这段代码：\n${c}`)}
                    onDismiss={() => toggleProp("code_lab")}
                  />
                </div>
              );
            }
            if (kind === "diagram") {
              return (
                <div key={kind} className="min-w-0 [&>*]:my-0">
                  <InlineMermaidBlock
                    title="重试流程示意图"
                    mermaidCode={DEMO_DIAGRAM}
                    caption="对照左图看看：失败后是不是还有重试次数？"
                    streaming={thinking}
                    onAskDiagram={() => {
                      setEmotion("calm");
                      const msg = "先试一次，拿到结果就回家；没拿到就看还有没有机会，全用完才返回 None。";
                      setCaption(msg);
                      speakWithTone(msg, "calm");
                    }}
                    onDismiss={() => toggleProp("diagram")}
                  />
                </div>
              );
            }
            if (kind === "scratchpad") {
              return (
                <div key={`${kind}_${resetTick}`} className="min-w-0 [&>*]:my-0">
                  <InlineScratchBlock
                    title="随手草稿纸"
                    prompt="写步骤或切到「画草图」画箭头，写完直接底栏问小灵也行。"
                    starterNotes={notes}
                    streaming={thinking}
                    onNotesChange={setNotes}
                    onSubmit={(text) => sendDemoText(`我刚在草稿纸上写了：${text}`)}
                    onDismiss={() => toggleProp("scratchpad")}
                  />
                </div>
              );
            }
            return (
              <div key={kind} className="min-w-0 [&>*]:my-0">
                <InlineRefBlock
                  materialId={0}
                  filename="learn.md（演示节选）"
                  heading="工具执行与重试"
                  excerpt={DEMO_REF_EXCERPT}
                  highlightNote="重点：return None 的缩进决定了是不是“试完才放弃”。"
                  staticContent={DEMO_REF_FULL}
                  onAskQuote={(quote) => sendDemoText(`这句什么意思：“${quote}”`)}
                  onDismiss={() => toggleProp("reference")}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* 隐式桌面上下文 + 底部对话输入 */}
      <div className="w-full max-w-[660px] space-y-2 pt-1">
        <div className="flex items-center justify-between px-3 text-[11.5px] text-[#6d7d8e]">
          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-[#26c48c] shrink-0" />
            <span className="truncate">小灵正看着：{contextLabel}</span>
          </span>
          <button
            type="button"
            onClick={() => speakWithTone(caption, emotion)}
            className="inline-flex items-center gap-1 text-[#1b6fc2] hover:underline shrink-0"
            title={voiceSettings.enabled ? "按当前情绪用豆包朗读这句话" : "请先在右上角开启声音"}
          >
            <Volume2 className="w-3.5 h-3.5" />
            听当前语气
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendDemoText(typedText);
          }}
          className="w-full flex items-center gap-1.5 rounded-full bg-white border border-[#e3ddd2] pl-4 pr-1.5 py-1.5 shadow-[0_4px_16px_-10px_rgba(30,40,50,0.12)] focus-within:ring-2 focus-within:ring-[#1b6fc2]/25"
        >
          <input
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            placeholder="不用点提交，直接问：这行对不对 / 讲个笑话 / 先别管我…"
            className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none placeholder:text-[#988f80]"
          />
          <button
            type="submit"
            disabled={!typedText.trim() || thinking}
            className="w-8 h-8 rounded-full bg-[#eef2f6] enabled:bg-[#1b6fc2] enabled:text-white text-[#9aa8b6] flex items-center justify-center shrink-0 transition-colors"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </form>

        {/* 快捷演示按钮 */}
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 pt-1 text-[12px] text-[#7a7060]">
          <button
            type="button"
            onClick={() => triggerProactiveCheck(true)}
            className="inline-flex items-center gap-1 text-[#b86f18] hover:underline font-medium"
          >
            <Sparkles className="w-3.5 h-3.5" />
            模拟卡壳提醒
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={() => {
              const next = !quietMode;
              setQuietMode(next);
              if (next) {
                setNudge(null);
                setEmotion("warm");
                setCaption("切到安静陪写啦，你专心琢磨，需要再喊我。");
              } else {
                setEmotion("chat");
                setCaption("回到主动提醒模式，卡住超过几秒我就轻声点你一下。");
              }
            }}
            className="inline-flex items-center gap-1 hover:text-[#1b6fc2]"
          >
            {quietMode ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            {quietMode ? "安静陪写中" : "主动提醒中"}
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={() => sendDemoText("讲个笑话")}
            className="hover:text-[#1b6fc2]"
          >
            讲个笑话
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={() => {
              bringPropOpen("code_lab");
              setCodeSeed(DEMO_FIXED_CODE);
              setCode(DEMO_FIXED_CODE);
              const check = inspectDemoCode(DEMO_FIXED_CODE);
              setAnnotation(check.annotation);
              setNudge(null);
              setEmotion("excited");
              setCaption(check.hintText);
              speakWithTone(check.hintText, "excited");
            }}
            className="hover:text-[#0b7a55]"
          >
            一键改对看效果
          </button>
          <span>·</span>
          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex items-center gap-1 hover:text-[#1b6fc2]"
          >
            <RotateCcw className="w-3 h-3" />
            重置
          </button>
        </div>
      </div>
    </main>
  );
}
