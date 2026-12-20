import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  Bell,
  BellOff,
  BookOpen,
  CheckCircle2,
  Code2,
  GitBranch,
  HelpCircle,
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
  GUIDED_STEPS,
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

type DemoSubMode = "guided" | "free";

const PROP_META: { kind: DeskToolKind; label: string; icon: typeof Code2 }[] = [
  { kind: "code_lab", label: "代码框", icon: Code2 },
  { kind: "scratchpad", label: "草稿纸", icon: PenTool },
  { kind: "diagram", label: "示意图", icon: GitBranch },
  { kind: "reference", label: "参考原文", icon: BookOpen },
];

export function DemoStage({ voiceSettings, onExitDemo, onNotice }: DemoStageProps) {
  const [subMode, setSubMode] = useState<DemoSubMode>("guided");

  // ===== 「手把手推导」状态 =====
  const [stepIdx, setStepIdx] = useState(0);
  const [stepUnderstood, setStepUnderstood] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [finishedAll, setFinishedAll] = useState(false);

  const activeStep = GUIDED_STEPS[stepIdx];

  // ===== 共享光球与桌面状态 =====
  const [caption, setCaption] = useState(GUIDED_STEPS[0].prompt);
  const [emotion, setEmotion] = useState<VoiceTone>(GUIDED_STEPS[0].tone);
  const [orbMood, setOrbMood] = useState<OrbMood>("idle");
  const [glance, setGlance] = useState<"center" | "desk">("center");
  const [speaking, setSpeaking] = useState(false);

  const [openProps, setOpenProps] = useState<DeskToolKind[]>(GUIDED_STEPS[0].props);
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
  const subModeRef = useRef(subMode);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  useEffect(() => {
    quietRef.current = quietMode;
  }, [quietMode]);

  useEffect(() => {
    subModeRef.current = subMode;
  }, [subMode]);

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

  const enterGuidedStep = useCallback(
    (idx: number, shouldSpeak = false) => {
      const step = GUIDED_STEPS[idx];
      if (!step) return;
      speakerRef.current?.stop();
      setStepIdx(idx);
      setStepUnderstood(false);
      setFinishedAll(false);
      setNudge(null);
      setCaption(step.prompt);
      setEmotion(step.tone);
      setOpenProps(step.props);
      setAnnotation(step.annotation ?? null);
      if (step.codeStarter !== undefined) {
        setCodeSeed(step.codeStarter);
        setCode(step.codeStarter);
        setResetTick((n) => n + 1);
      }
      if (shouldSpeak) speakWithTone(step.prompt, step.tone);
    },
    [speakWithTone],
  );

  const switchSubMode = (next: DemoSubMode) => {
    speakerRef.current?.stop();
    setSubMode(next);
    setNudge(null);
    lastNudgeKeyRef.current = "";
    deleteStreakRef.current = 0;
    if (next === "guided") {
      setCompletedSteps([]);
      enterGuidedStep(0, false);
    } else {
      setOpenProps(["diagram", "code_lab"]);
      setCodeSeed(DEMO_INITIAL_CODE);
      setCode(DEMO_INITIAL_CODE);
      setNotes(DEMO_INITIAL_NOTES);
      setResetTick((n) => n + 1);
      setAnnotation(null);
      setCaption(DEMO_OPENING.text);
      setEmotion(DEMO_OPENING.tone);
      setQuietMode(false);
    }
  };

  const bringPropOpen = useCallback((kind: DeskToolKind) => {
    setOpenProps((prev) => {
      if (prev.includes(kind)) return prev;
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

  const triggerFreeProactiveCheck = useCallback(
    (force = false) => {
      if (subModeRef.current !== "free") return;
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

      if (subModeRef.current !== "free") return;

      if (kind === "delete") {
        deleteStreakRef.current += 1;
        if (deleteStreakRef.current >= 4 && !quietRef.current) {
          deleteStreakRef.current = 0;
          triggerFreeProactiveCheck(false);
        }
      } else if (kind === "typing") {
        deleteStreakRef.current = 0;
      }

      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (!quietRef.current) {
        idleTimerRef.current = window.setTimeout(() => {
          triggerFreeProactiveCheck(false);
        }, 4200);
      }
    },
    [triggerFreeProactiveCheck],
  );

  const handleGuidedReply = useCallback(
    (rawText: string, overrideCode?: string) => {
      const text = rawText.trim();
      if (!text && overrideCode === undefined) return;
      if (thinking) return;

      setTypedText("");
      setThinking(true);
      speakerRef.current?.stop();

      window.setTimeout(() => {
        const curCode = overrideCode ?? codeRef.current;

        // 随时允许讲笑话/歇口气，绝不推进步骤
        if (/笑话|累|歇口气|摸鱼/.test(text)) {
          const joke =
            "歇一下，乐一个：程序员去买西瓜，老婆说看到番茄就买两个，结果他拎了两个西瓜回来。缓过神咱还在这一步等你。";
          setCaption(joke);
          setEmotion("happy");
          setThinking(false);
          speakWithTone(joke, "happy");
          return;
        }

        // 随时允许喊“没懂/换个讲法”，老师留在本步换类比
        if (/没懂|还是绕|不懂|换个讲法|再讲一遍|有点懵/.test(text)) {
          setStepUnderstood(false);
          setCaption(activeStep.reexplain.text);
          setEmotion(activeStep.reexplain.tone);
          setThinking(false);
          speakWithTone(activeStep.reexplain.text, activeStep.reexplain.tone);
          return;
        }

        // 如果当前步骤已经答通，说“懂了/继续/走”就直接翻到下一步
        if (stepUnderstood && /懂了|继续|下一步|走吧|好了|ok|行/i.test(text)) {
          setThinking(false);
          if (stepIdx < GUIDED_STEPS.length - 1) {
            enterGuidedStep(stepIdx + 1, true);
          } else {
            setFinishedAll(true);
          }
          return;
        }

        const res = activeStep.evaluate(text, curCode);
        setCaption(res.reply);
        setEmotion(res.tone);
        if (res.annotation !== undefined) setAnnotation(res.annotation);
        if (res.nextCode !== undefined) {
          setCodeSeed(res.nextCode);
          setCode(res.nextCode);
          setResetTick((n) => n + 1);
        }

        if (res.understood) {
          setStepUnderstood(true);
          setCompletedSteps((prev) => (prev.includes(stepIdx) ? prev : [...prev, stepIdx]));
          if (stepIdx === GUIDED_STEPS.length - 1) {
            setFinishedAll(true);
          }
        }

        setThinking(false);
        speakWithTone(res.reply, res.tone);
      }, 320);
    },
    [activeStep, enterGuidedStep, speakWithTone, stepIdx, stepUnderstood, thinking],
  );

  const sendFreeText = useCallback(
    (rawText: string) => {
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
        speakWithTone(reply.text, reply.tone);
      }, 320);
    },
    [bringPropOpen, notes, openProps, speakWithTone, thinking],
  );

  const handleSubmit = (text: string) => {
    if (subMode === "guided") handleGuidedReply(text);
    else sendFreeText(text);
  };

  const handleResetDemo = () => {
    speakerRef.current?.stop();
    if (subMode === "guided") {
      setCompletedSteps([]);
      enterGuidedStep(0, false);
    } else {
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
    }
    onNotice("已重置演示。");
  };

  const activeDiagram =
    subMode === "guided" ? (activeStep.diagram ?? DEMO_DIAGRAM) : DEMO_DIAGRAM;
  const activeDiagramCaption =
    subMode === "guided"
      ? activeStep.diagramCaption
      : "对照左图看看：失败后是不是还有重试次数？";
  const activeCodeTask =
    subMode === "guided"
      ? activeStep.codeTask
      : "试试删几下或停笔 4 秒，看小灵怎么轻声提醒并圈行；也可以直接在底栏问“这行对不对”。";

  const contextLabel = useMemo(() => {
    if (subMode === "guided") {
      const names = openProps.map((k) =>
        k === "code_lab"
          ? "代码框"
          : k === "scratchpad"
            ? "草稿纸"
            : k === "diagram"
              ? "示意图"
              : "参考原文",
      );
      return names.length > 0
        ? `当前第 ${stepIdx + 1}/${GUIDED_STEPS.length} 步 · 正看着 ${names.join(" + ")}`
        : `当前第 ${stepIdx + 1}/${GUIDED_STEPS.length} 步 · 先聊通思路再摊纸`;
    }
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
  }, [code, openProps, stepIdx, subMode]);

  const twoCol = openProps.length === 2;

  return (
    <main className="flex-1 w-full max-w-[1180px] mx-auto px-4 md:px-7 py-4 md:py-6 flex flex-col items-center justify-center gap-4">
      {/* 演示模式轻提示 + 两种体验切换 */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="inline-flex rounded-full bg-[#f0ece3] p-0.5 text-[12px]">
          <button
            type="button"
            onClick={() => switchSubMode("guided")}
            className={`px-3 py-1 rounded-full font-medium transition-colors ${
              subMode === "guided"
                ? "bg-white text-[#1b6fc2] shadow-sm"
                : "text-[#6b6254] hover:text-[#2a241c]"
            }`}
          >
            手把手推导（新）
          </button>
          <button
            type="button"
            onClick={() => switchSubMode("free")}
            className={`px-3 py-1 rounded-full font-medium transition-colors ${
              subMode === "free"
                ? "bg-white text-[#1b6fc2] shadow-sm"
                : "text-[#6b6254] hover:text-[#2a241c]"
            }`}
          >
            自由书桌
          </button>
        </div>

        <button
          type="button"
          onClick={onExitDemo}
          className="text-[11.5px] text-[#7c6e58] hover:text-[#1b6fc2] underline px-1"
        >
          切回真实对话
        </button>
      </div>

      {/* 手把手推导：极简 5 圆点进度（不打扰，随时可回看前面任意一步） */}
      {subMode === "guided" && (
        <div className="flex items-center justify-center gap-2.5">
          {GUIDED_STEPS.map((st, idx) => {
            const done = completedSteps.includes(idx);
            const current = idx === stepIdx;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => enterGuidedStep(idx, false)}
                title={`跳到第 ${idx + 1} 步：${st.shortTitle}`}
                className="inline-flex items-center gap-1.5 group cursor-pointer"
              >
                <span
                  className={`rounded-full transition-all duration-300 ${
                    current
                      ? "w-6 h-2 bg-[#1b6fc2]"
                      : done
                        ? "w-2 h-2 bg-[#26c48c]"
                        : "w-2 h-2 bg-[#d8d1c4] group-hover:bg-[#b8af9e]"
                  }`}
                />
                {current && (
                  <span className="text-[11.5px] font-medium text-[#1b6fc2]">
                    {idx + 1}/{GUIDED_STEPS.length} · {st.shortTitle}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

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

      {/* 手把手推导：自然接话小选项 + 明确“明白了再继续”闸门 */}
      {subMode === "guided" && (
        <div className="flex flex-wrap items-center justify-center gap-2 max-w-[700px]">
          {!stepUnderstood && !finishedAll && (
            <>
              {activeStep.quickChoices.map((ch) => (
                <button
                  key={ch.label}
                  type="button"
                  disabled={thinking}
                  onClick={() => handleGuidedReply(ch.value)}
                  className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#f2f7fd] border border-[#dfe4eb] hover:border-[#1b6fc2] text-[12.5px] text-[#263648] transition-colors disabled:opacity-50"
                >
                  {ch.label}
                </button>
              ))}
              <button
                type="button"
                disabled={thinking}
                onClick={() => handleGuidedReply("我还是有点没懂，换个讲法")}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#fdf6ea] hover:bg-[#faecd3] border border-[#edd9b4] text-[12px] text-[#8a5e18]"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                有点绕，换个讲法
              </button>
            </>
          )}

          {stepUnderstood && !finishedAll && (
            <>
              <button
                type="button"
                onClick={() => enterGuidedStep(stepIdx + 1, true)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white text-[13px] font-medium shadow-[0_8px_20px_-10px_rgba(27,111,194,0.6)] transition-all active:scale-95"
              >
                这步明白了，继续下一步
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleGuidedReply("等等，还是有点绕，再讲一遍")}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#e3ddd0] hover:border-[#1b6fc2] text-[12px] text-[#6d6253]"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                等等，再讲一遍
              </button>
            </>
          )}

          {finishedAll && (
            <div className="inline-flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#e6f8f0] text-[#0c714d] text-[12.5px] font-medium">
                <CheckCircle2 className="w-4 h-4" />
                5 步全推通啦
              </span>
              <button
                type="button"
                onClick={() => switchSubMode("free")}
                className="px-3.5 py-1.5 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white text-[12.5px] font-medium"
              >
                去自由书桌再练手
              </button>
              <button
                type="button"
                onClick={handleResetDemo}
                className="px-3 py-1.5 rounded-full bg-white border border-[#e3ddd0] text-[12px] text-[#5e5548] hover:border-[#1b6fc2]"
              >
                重走一遍
              </button>
            </div>
          )}
        </div>
      )}

      {/* 自由书桌：有分寸的主动递台阶条 */}
      {subMode === "free" && nudge && (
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
              setCaption("好咧，我安静陪着。需要我再点下面的「主动提醒」就行。");
            }}
            className="rounded-full bg-[#f4efe4] hover:bg-[#eae2d1] text-[#6a5d47] px-2.5 py-0.5 text-[11.5px]"
          >
            先别管我
          </button>
        </div>
      )}

      {/* 书桌级轻量双栏区域（推导模式会一步步渐进摊开，你也可以随时点桌角标签掀开别的） */}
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
                    title={subMode === "guided" ? `第 ${stepIdx + 1} 步 · ${activeStep.shortTitle}` : "试着补完重试函数"}
                    task={activeCodeTask}
                    streaming={thinking}
                    annotation={annotation}
                    onCodeChange={(next) => {
                      setCode(next);
                      if (subMode === "free") {
                        const check = inspectDemoCode(next);
                        if (check.allGood && annotation?.severity !== "good") {
                          setAnnotation(check.annotation);
                          setNudge(null);
                          setEmotion("excited");
                          setCaption(check.hintText);
                        }
                      }
                    }}
                    onActivity={handleEditorActivity}
                    onSubmitCode={(c) => {
                      if (subMode === "guided") handleGuidedReply("我写好了，你看看", c);
                      else sendFreeText(`帮我看下这段代码：\n${c}`);
                    }}
                    onDismiss={() => toggleProp("code_lab")}
                  />
                </div>
              );
            }
            if (kind === "diagram") {
              return (
                <div key={`${kind}_${subMode}_${stepIdx}`} className="min-w-0 [&>*]:my-0">
                  <InlineMermaidBlock
                    title={subMode === "guided" ? "随推导慢慢长出的图" : "重试流程示意图"}
                    mermaidCode={activeDiagram}
                    caption={activeDiagramCaption}
                    streaming={thinking}
                    onAskDiagram={() => {
                      setEmotion("calm");
                      const msg =
                        subMode === "guided"
                          ? activeStep.reexplain.text
                          : "先试一次，拿到结果就回家；没拿到就看还有没有机会，全用完才返回 None。";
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
                    onSubmit={(text) => handleSubmit(`我刚在草稿纸上写了：${text}`)}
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
                  onAskQuote={(quote) => handleSubmit(`这句什么意思：“${quote}”`)}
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
            <span className="truncate">{contextLabel}</span>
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
            handleSubmit(typedText);
          }}
          className="w-full flex items-center gap-1.5 rounded-full bg-white border border-[#e3ddd2] pl-4 pr-1.5 py-1.5 shadow-[0_4px_16px_-10px_rgba(30,40,50,0.12)] focus-within:ring-2 focus-within:ring-[#1b6fc2]/25"
        >
          <input
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            placeholder={
              subMode === "guided"
                ? "直接用自己的话接一句（或说“没懂”“讲个笑话”）…"
                : "不用点提交，直接问：这行对不对 / 讲个笑话 / 先别管我…"
            }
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

        {/* 桌角小标签 + 模式快捷项 */}
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 pt-1 text-[12px] text-[#7a7060]">
          {PROP_META.map(({ kind, label, icon: Icon }) => {
            const active = openProps.includes(kind);
            return (
              <button
                key={kind}
                type="button"
                onClick={() => toggleProp(kind)}
                className={`inline-flex items-center gap-1 transition-colors ${
                  active ? "text-[#1b6fc2] font-medium" : "hover:text-[#1b6fc2]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
          <span className="text-[#cfc7b8]">|</span>
          {subMode === "free" ? (
            <>
              <button
                type="button"
                onClick={() => triggerFreeProactiveCheck(true)}
                className="inline-flex items-center gap-1 text-[#b86f18] hover:underline font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" />
                模拟卡壳提醒
              </button>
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
                一键改对
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleGuidedReply("讲个笑话")}
              className="hover:text-[#1b6fc2]"
            >
              讲个笑话
            </button>
          )}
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
