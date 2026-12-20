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
  Mic,
  MicOff,
  PenTool,
  PhoneCall,
  PhoneOff,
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
import { useVoiceConversation } from "../hooks/useVoiceConversation";
import type { DeskToolKind } from "../types/desk";
import { CodeEditorBlock } from "./CodeEditorBlock";
import { CompanionOrb, EMOTION_META, renderInlineCaption, type OrbMood } from "./CompanionOrb";
import {
  DeskBoard,
  arrangeDeskRects,
  ensureWindowRect,
  syncWindowRects,
  type DeskRailEntry,
  type DeskRect,
  type DeskWindowItem,
} from "./DeskBoard";
import { InlineMermaidBlock, InlineRefBlock, InlineScratchBlock } from "./InlineBlocks";

interface DemoStageProps {
  voiceSettings: VoiceSettings;
  onNotice: (msg: string) => void;
}

type DemoSubMode = "guided" | "free";

const PROP_META: {
  kind: DeskToolKind;
  label: string;
  icon: typeof Code2;
  tone: DeskWindowItem["tone"];
  minW: number;
  minH: number;
}[] = [
  { kind: "code_lab", label: "代码框", icon: Code2, tone: "dark", minW: 320, minH: 230 },
  { kind: "scratchpad", label: "草稿纸", icon: PenTool, tone: "warm", minW: 260, minH: 200 },
  { kind: "diagram", label: "示意图", icon: GitBranch, tone: "light", minW: 280, minH: 170 },
  { kind: "reference", label: "参考原文", icon: BookOpen, tone: "blue", minW: 260, minH: 180 },
];

const DEFAULT_ORDER: DeskToolKind[] = ["diagram", "code_lab", "scratchpad", "reference"];

function orderedIds(ids: DeskToolKind[]): DeskToolKind[] {
  return [...ids].sort((a, b) => DEFAULT_ORDER.indexOf(a) - DEFAULT_ORDER.indexOf(b));
}

export function DemoStage({ voiceSettings, onNotice }: DemoStageProps) {
  const [subMode, setSubMode] = useState<DemoSubMode>("guided");

  // ===== 「手把手推导」状态 =====
  const [stepIdx, setStepIdx] = useState(0);
  const [stepUnderstood, setStepUnderstood] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [finishedAll, setFinishedAll] = useState(false);

  const activeStep = GUIDED_STEPS[stepIdx];

  // ===== 共享光球与自由书桌状态（支持 4 种材料同时展开、拖动、缩放、最小化） =====
  const [caption, setCaption] = useState(GUIDED_STEPS[0].prompt);
  const [emotion, setEmotion] = useState<VoiceTone>(GUIDED_STEPS[0].tone);
  const [orbMood, setOrbMood] = useState<OrbMood>("idle");
  const [glance, setGlance] = useState<"center" | "desk">("center");
  const [speaking, setSpeaking] = useState(false);

  const [openProps, setOpenProps] = useState<DeskToolKind[]>(GUIDED_STEPS[0].props);
  const openPropsRef = useRef(openProps);
  openPropsRef.current = openProps;
  const [rects, setRects] = useState<Record<string, DeskRect>>(() =>
    arrangeDeskRects(orderedIds(GUIDED_STEPS[0].props)),
  );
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
  const textInputRef = useRef<HTMLInputElement>(null);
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

  const setDeskPropsAndLayout = useCallback((nextProps: DeskToolKind[]) => {
    const ordered = orderedIds(nextProps);
    openPropsRef.current = ordered;
    setOpenProps(ordered);
    // 切换步骤或模式时保留所有已拖拽/缩放过的坐标与尺寸
    setRects((prev) => syncWindowRects(prev, ordered));
  }, []);

  const bringPropOpen = useCallback((kind: DeskToolKind) => {
    const prev = openPropsRef.current;
    const exists = prev.includes(kind);
    const next = exists ? prev : orderedIds([...prev, kind]);
    openPropsRef.current = next;
    if (!exists) setOpenProps(next);
    setRects((prevRects) => ensureWindowRect(prevRects, kind));
  }, []);

  const toggleProp = useCallback(
    (kind: DeskToolKind) => {
      if (openProps.includes(kind) && !rects[kind]?.minimized) {
        setRects((prevRects) => {
          const cur = prevRects[kind];
          if (!cur) return prevRects;
          return { ...prevRects, [kind]: { ...cur, minimized: true } };
        });
        return;
      }
      bringPropOpen(kind);
    },
    [bringPropOpen, openProps, rects],
  );

  const closeProp = useCallback((kind: DeskToolKind) => {
    setOpenProps((prev) => {
      const next = prev.filter((k) => k !== kind);
      openPropsRef.current = next;
      return next;
    });
    // 保留该材料的坐标与尺寸，下次点击仍回到原位置
    setRects((prev) => {
      const cur = prev[kind];
      if (!cur) return prev;
      return { ...prev, [kind]: { ...cur, minimized: true } };
    });
  }, []);

  const minimizeProp = useCallback((kind: DeskToolKind) => {
    setRects((prev) => {
      const cur = prev[kind];
      if (!cur) return prev;
      return { ...prev, [kind]: { ...cur, minimized: true } };
    });
  }, []);

  const tidyDesk = useCallback(
    (boardW?: number) => {
      const visible = orderedIds(openProps.filter((k) => !rects[k]?.minimized));
      if (visible.length === 0) return;
      setRects((prev) => ({ ...prev, ...arrangeDeskRects(visible, boardW) }));
    },
    [openProps, rects],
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
      setDeskPropsAndLayout(step.props);
      setAnnotation(step.annotation ?? null);
      if (step.codeStarter !== undefined) {
        setCodeSeed(step.codeStarter);
        setCode(step.codeStarter);
        setResetTick((n) => n + 1);
      }
      if (shouldSpeak) speakWithTone(step.prompt, step.tone);
    },
    [setDeskPropsAndLayout, speakWithTone],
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
      setDeskPropsAndLayout(["diagram", "code_lab"]);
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

        if (/笑话|累|歇口气|摸鱼/.test(text)) {
          const joke =
            "歇一下，乐一个：程序员去买西瓜，老婆说看到番茄就买两个，结果他拎了两个西瓜回来。缓过神咱还在这一步等你。";
          setCaption(joke);
          setEmotion("happy");
          setThinking(false);
          speakWithTone(joke, "happy");
          return;
        }

        if (/没懂|还是绕|不懂|换个讲法|再讲一遍|有点懵/.test(text)) {
          setStepUnderstood(false);
          setCaption(activeStep.reexplain.text);
          setEmotion(activeStep.reexplain.tone);
          setThinking(false);
          speakWithTone(activeStep.reexplain.text, activeStep.reexplain.tone);
          return;
        }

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
      }, 300);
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
      }, 300);
    },
    [bringPropOpen, notes, openProps, speakWithTone, thinking],
  );

  const handleSubmit = (text: string) => {
    if (subMode === "guided") handleGuidedReply(text);
    else sendFreeText(text);
  };

  const { listening, interimText, handsFree, toggleMic, toggleHandsFree } =
    useVoiceConversation({
      busy: thinking || speaking,
      onFinalTranscript: (text) => handleSubmit(text),
      onInterrupt: () => speakerRef.current?.stop(),
      onNotice,
      onFallbackFocus: () => textInputRef.current?.focus(),
    });

  const handleResetDemo = () => {
    speakerRef.current?.stop();
    if (subMode === "guided") {
      setCompletedSteps([]);
      enterGuidedStep(0, false);
      setRects(arrangeDeskRects(orderedIds(GUIDED_STEPS[0].props)));
    } else {
      setDeskPropsAndLayout(["diagram", "code_lab"]);
      setRects(arrangeDeskRects(["diagram", "code_lab"]));
      setCodeSeed(DEMO_INITIAL_CODE);
      setCode(DEMO_INITIAL_CODE);
      setNotes(DEMO_INITIAL_NOTES);
      setResetTick((n) => n + 1);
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
      : "对照箭头看看：失败后是不是还有重试次数？";
  const activeCodeTask =
    subMode === "guided"
      ? activeStep.codeTask
      : "按顶部可自由拖动、右下角调大小；删几下或停笔 4 秒会轻声提醒并圈行。";

  const contextLabel = useMemo(() => {
    const visible = openProps.filter((k) => !rects[k]?.minimized);
    const names = visible.map((k) => {
      if (k === "code_lab") {
        const check = inspectDemoCode(code);
        return subMode === "free" && check.annotation && !check.allGood
          ? `代码框（第 ${check.annotation.line} 行）`
          : "代码框";
      }
      if (k === "scratchpad") return "草稿纸";
      if (k === "diagram") return "示意图";
      return "参考原文";
    });
    return names.length > 0 ? `正看着：${names.join(" · ")}` : "先聊通思路，随时摊开材料";
  }, [code, openProps, rects, subMode]);

  const meta = EMOTION_META[emotion];

  const deskItems: DeskWindowItem[] = useMemo(
    () =>
      openProps.map((kind) => {
        const pm = PROP_META.find((p) => p.kind === kind)!;
        const Icon = pm.icon;
        if (kind === "diagram") {
          return {
            id: kind,
            label: subMode === "guided" ? "随推导长出来的流程图" : "重试流程示意图",
            icon: <Icon className="w-3.5 h-3.5 shrink-0" />,
            tone: pm.tone,
            minW: pm.minW,
            minH: pm.minH,
            content: (
              <InlineMermaidBlock
                key={`${kind}_${subMode}_${stepIdx}`}
                mermaidCode={activeDiagram}
                caption={activeDiagramCaption}
                compact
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
              />
            ),
          };
        }
        if (kind === "code_lab") {
          return {
            id: kind,
            label:
              subMode === "guided"
                ? `第 ${stepIdx + 1} 步 · ${activeStep.shortTitle}`
                : "试着补完重试函数",
            icon: <Icon className="w-3.5 h-3.5 shrink-0" />,
            tone: pm.tone,
            minW: pm.minW,
            minH: pm.minH,
            content: (
              <CodeEditorBlock
                key={`${kind}_${resetTick}`}
                initialCode={codeSeed}
                language="python"
                task={activeCodeTask}
                fillHeight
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
              />
            ),
          };
        }
        if (kind === "scratchpad") {
          return {
            id: kind,
            label: "随手草稿纸",
            icon: <Icon className="w-3.5 h-3.5 shrink-0" />,
            tone: pm.tone,
            minW: pm.minW,
            minH: pm.minH,
            content: (
              <InlineScratchBlock
                key={`${kind}_${resetTick}`}
                prompt="写步骤或切到「画草图」画箭头，写完直接左边问小灵。"
                starterNotes={notes}
                streaming={thinking}
                onNotesChange={setNotes}
                onSubmit={(text) => handleSubmit(`我刚在草稿纸上写了：${text}`)}
              />
            ),
          };
        }
        return {
          id: kind,
          label: "learn.md（演示节选）",
          icon: <Icon className="w-3.5 h-3.5 shrink-0" />,
          tone: pm.tone,
          minW: pm.minW,
          minH: pm.minH,
          content: (
            <InlineRefBlock
              materialId={0}
              filename="learn.md（演示节选）"
              heading="工具执行与重试"
              excerpt={DEMO_REF_EXCERPT}
              highlightNote="重点：return None 的缩进决定了是不是“试完才放弃”。"
              staticContent={DEMO_REF_FULL}
              onAskQuote={(quote) => handleSubmit(`这句什么意思：“${quote}”`)}
            />
          ),
        };
      }),
    [
      activeCodeTask,
      activeDiagram,
      activeDiagramCaption,
      activeStep.reexplain.text,
      activeStep.shortTitle,
      annotation,
      codeSeed,
      handleEditorActivity,
      handleGuidedReply,
      handleSubmit,
      notes,
      openProps,
      resetTick,
      sendFreeText,
      speakWithTone,
      stepIdx,
      subMode,
      thinking,
    ],
  );

  const railItems: DeskRailEntry[] = useMemo(
    () =>
      PROP_META.map(({ kind, label, icon: Icon }) => {
        const isOpen = openProps.includes(kind);
        const isMin = isOpen && Boolean(rects[kind]?.minimized);
        return {
          id: kind,
          label,
          icon: <Icon className="w-4 h-4" />,
          status: isOpen ? (isMin ? "minimized" : "open") : "closed",
          onClick: () => toggleProp(kind),
        };
      }),
    [openProps, rects, toggleProp],
  );

  return (
    <main
      className="relative flex-1 w-full flex flex-col overflow-x-clip"
      style={{
        backgroundImage: `radial-gradient(640px 360px at 18% 28%, ${meta.ambient}, transparent 70%)`,
      }}
    >
      {/* 精简一行副顶栏：模式切换 + 轻进度点 */}
      <div className="w-full max-w-[1760px] mx-auto px-4 md:px-6 pt-2 pb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-[#efeae0] p-0.5 text-[12px]">
          <button
            type="button"
            onClick={() => switchSubMode("guided")}
            className={`px-3 py-1 rounded-full font-medium transition-all ${
              subMode === "guided"
                ? "bg-white text-[#1b6fc2] shadow-[0_2px_8px_-3px_rgba(20,40,60,0.2)]"
                : "text-[#6b6254] hover:text-[#2a241c]"
            }`}
          >
            手把手推导
          </button>
          <button
            type="button"
            onClick={() => switchSubMode("free")}
            className={`px-3 py-1 rounded-full font-medium transition-all ${
              subMode === "free"
                ? "bg-white text-[#1b6fc2] shadow-[0_2px_8px_-3px_rgba(20,40,60,0.2)]"
                : "text-[#6b6254] hover:text-[#2a241c]"
            }`}
          >
            自由书桌
          </button>
        </div>

        {subMode === "guided" ? (
          <div className="flex items-center gap-2">
            {GUIDED_STEPS.map((st, idx) => {
              const done = completedSteps.includes(idx);
              const current = idx === stepIdx;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => enterGuidedStep(idx, false)}
                  title={`第 ${idx + 1} 步：${st.shortTitle}`}
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span
                    className={`rounded-full transition-all duration-300 ${
                      current
                        ? "w-6 h-1.5 bg-[#1b6fc2]"
                        : done
                          ? "w-2 h-2 bg-[#26c48c]"
                          : "w-1.5 h-1.5 bg-[#d5cec0] hover:bg-[#b8af9e]"
                    }`}
                  />
                  {current && (
                    <span className="text-[12px] font-medium text-[#2c4057]">
                      {idx + 1}/{GUIDED_STEPS.length} · {st.shortTitle}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="text-[11.5px] text-[#837766]">
            抓标题拖动 · 右下角缩放 · 点“—”缩回右侧材料栏
          </span>
        )}

        <span className="hidden sm:inline-block w-[88px]" aria-hidden />
      </div>

      {/* 始终固定「左小灵贴身陪讲 · 右自由拖动书桌」 */}
      <div className="flex-1 w-full max-w-[1760px] mx-auto px-4 md:px-6 pt-1 pb-6 flex flex-col lg:flex-row items-start gap-5 lg:gap-6">
        {/* 左侧：小灵就在你手边说话 */}
        <aside className="w-full lg:w-[320px] shrink-0 lg:sticky lg:top-[70px] flex flex-col gap-4 lg:pt-2">
          <div className="flex items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-3 min-w-0">
              <CompanionOrb
                mood={listening ? "listening" : orbMood}
                emotion={emotion}
                glance={glance}
                size="sm"
                hideText
                onClick={() => {
                  if (speaking) speakerRef.current?.stop();
                  else toggleMic();
                }}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[14.5px] font-semibold text-[#1d2b3b]">小灵</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium transition-colors duration-300 ${meta.badge}`}
                  >
                    {meta.label}
                  </span>
                </div>
                <p className="text-[11.5px] text-[#7c7466] truncate">
                  {listening
                    ? "我在听…"
                    : thinking
                      ? "我想一下怎么讲…"
                      : speaking
                        ? "正在说给你听"
                        : handsFree
                          ? "连麦中，说完自动发"
                          : glance === "desk"
                            ? "正瞄着你写的代码"
                            : "就在你手边，随时开口"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => speakWithTone(caption, emotion)}
              title={voiceSettings.enabled ? "按当前情绪用豆包重听" : "请先在右上角开启声音"}
              className="w-8 h-8 rounded-full bg-white/90 hover:bg-white border border-[#e6dfd2] text-[#1b6fc2] flex items-center justify-center shrink-0 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-3xl bg-white/95 backdrop-blur-sm border border-[#e9e2d5] shadow-[0_14px_38px_-24px_rgba(24,36,52,0.22)] overflow-hidden">
            <div
              className="px-5 py-4 text-[15.5px] leading-[1.78] font-medium text-[#1c2a3a] whitespace-pre-line break-words transition-colors duration-500"
              style={{ borderLeft: `3.5px solid ${meta.accent}` }}
            >
              {renderInlineCaption(caption)}
            </div>

            {(listening || handsFree) && (
              <div className="px-4 py-2 bg-[#f0f9fb] border-t border-[#d8eef2] flex items-center gap-2 text-[12px] text-[#0f6b79]">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    listening ? "bg-[#0f8b9d] animate-pulse" : "bg-[#26c48c]"
                  }`}
                />
                <span className="truncate">
                  {listening
                    ? interimText || "我在听呢，慢慢说…"
                    : speaking
                      ? "小灵说完会自动再听你接话"
                      : "连麦待命中，停一下就会继续听"}
                </span>
              </div>
            )}

            {subMode === "free" && nudge && (
              <div className="px-5 py-3 bg-[#fffaf0] border-t border-[#f0e4cd] space-y-2">
                <p className="text-[12.5px] text-[#6d4b18] leading-relaxed">{nudge.text}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCaption(nudge.hintText);
                      setEmotion("calm");
                      setAnnotation(nudge.ann);
                      speakWithTone(nudge.hintText, "calm");
                      setNudge(null);
                    }}
                    className="rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white px-3 py-1 text-[11.5px] font-medium"
                  >
                    给个小提示
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNudge(null);
                      setQuietMode(true);
                      setEmotion("warm");
                      setCaption("好咧，我安静陪着。需要我再点右边「主动提醒」就行。");
                    }}
                    className="rounded-full bg-[#f3ede1] hover:bg-[#e8e0cf] text-[#6a5d47] px-3 py-1 text-[11.5px]"
                  >
                    先别管我
                  </button>
                </div>
              </div>
            )}
          </div>

          {subMode === "guided" && (
            <div className="flex flex-wrap items-center gap-2">
              {!stepUnderstood && !finishedAll && (
                <>
                  {activeStep.quickChoices.map((ch) => (
                    <button
                      key={ch.label}
                      type="button"
                      disabled={thinking}
                      onClick={() => handleGuidedReply(ch.value)}
                      className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#f2f7fd] border border-[#dfd9cc] hover:border-[#1b6fc2] text-[12.5px] font-medium text-[#243446] shadow-[0_3px_10px_-6px_rgba(30,40,50,0.16)] transition-all active:scale-[0.98] disabled:opacity-50"
                    >
                      {ch.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={thinking}
                    onClick={() => handleGuidedReply("我还是有点没懂，换个讲法")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#fdf6ea] hover:bg-[#faecd3] border border-[#edd9b4] text-[12px] text-[#8a5e18] transition-colors"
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white text-[13px] font-medium shadow-[0_10px_22px_-10px_rgba(27,111,194,0.65)] transition-all active:scale-[0.98]"
                  >
                    这步明白了，继续
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGuidedReply("等等，还是有点绕，再讲一遍")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#e3ddd0] hover:border-[#1b6fc2] text-[12px] text-[#6d6253]"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    再讲一遍
                  </button>
                </>
              )}

              {finishedAll && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#e6f8f0] text-[#0c714d] text-[12.5px] font-medium">
                    <CheckCircle2 className="w-4 h-4" />
                    5 步全推通啦
                  </span>
                  <button
                    type="button"
                    onClick={() => switchSubMode("free")}
                    className="px-3.5 py-1.5 rounded-full bg-[#1b6fc2] hover:bg-[#145ca3] text-white text-[12.5px] font-medium"
                  >
                    去自由书桌练手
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

          <div className="w-full space-y-2">
            {/* 主交互：开口说话 + 连续连麦 */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMic}
                title={listening ? "点击结束说话" : "点击开口说话（说完自动发）"}
                className={[
                  "flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-full text-[13px] font-medium transition-all shadow-[0_8px_18px_-10px_rgba(27,111,194,0.6)] active:scale-[0.98]",
                  listening
                    ? "bg-[#0f8b9d] text-white ring-4 ring-[#0f8b9d]/20"
                    : "bg-[#1b6fc2] hover:bg-[#145ca3] text-white",
                ].join(" ")}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{listening ? "正在听，点我停" : "开口说话"}</span>
              </button>
              <button
                type="button"
                onClick={toggleHandsFree}
                title={
                  handsFree
                    ? "挂断连麦（关闭自动接麦）"
                    : "开启连麦：说完自动发，小灵说完自动再听"
                }
                className={[
                  "inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-[12.5px] font-medium border transition-all active:scale-[0.98] shrink-0",
                  handsFree
                    ? "bg-[#e6f8f0] border-[#9be2c5] text-[#0c714d]"
                    : "bg-white hover:bg-[#f5f8fc] border-[#dfd9cc] text-[#35404d]",
                ].join(" ")}
              >
                {handsFree ? (
                  <PhoneOff className="w-3.5 h-3.5" />
                ) : (
                  <PhoneCall className="w-3.5 h-3.5 text-[#1b6fc2]" />
                )}
                <span>{handsFree ? "挂断连麦" : "连麦"}</span>
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmit(typedText);
              }}
              className="w-full flex items-center gap-1.5 rounded-full bg-white border border-[#e2dbd0] pl-4 pr-1.5 py-1.5 shadow-[0_8px_22px_-16px_rgba(24,36,50,0.22)] focus-within:ring-2 focus-within:ring-[#1b6fc2]/22"
            >
              <input
                ref={textInputRef}
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder={
                  subMode === "guided"
                    ? "不方便说话？用文字接一句…"
                    : "直接问：这行对不对 / 先别管我…"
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
            <div className="flex items-center px-3 text-[11px] text-[#78808a]">
              <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                <span className="w-1.5 h-1.5 rounded-full bg-[#26c48c] shrink-0" />
                <span className="truncate">{contextLabel}</span>
              </span>
            </div>
          </div>
        </aside>

        {/* 右侧：四种材料停靠在右侧栏，展开后可自由拖动、缩放、层叠并记住位置 */}
        <section className="flex-1 min-w-0 w-full space-y-3">
          <DeskBoard
            items={deskItems}
            rects={rects}
            railItems={railItems}
            onTidy={tidyDesk}
            onChangeRects={setRects}
            onCloseItem={(id) => closeProp(id as DeskToolKind)}
            onMinimizeItem={(id) => minimizeProp(id as DeskToolKind)}
            emptyState={
              <div className="w-full rounded-3xl border border-dashed border-[#dfd7c8] bg-white/50 min-h-[340px] p-8 flex flex-col items-center justify-center text-center gap-4">
                <div className="space-y-1.5 max-w-[380px]">
                  <p className="text-[14.5px] font-medium text-[#3b3429]">自由书桌先给你留着</p>
                  <p className="text-[12.5px] leading-relaxed text-[#827868]">
                    先和左边的小灵聊通这一小步，或者点<strong>右侧材料栏</strong>
                    把代码框、草稿纸、示意图或参考原文摊开；拖到哪儿、缩多大都会记住。
                  </p>
                </div>
              </div>
            }
          />

          {/* 底部仅留轻操作（4 种材料已全部停靠在右侧栏） */}
          <div className="flex flex-wrap items-center justify-end gap-3 px-1 text-[12px] text-[#7a7060]">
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
                  {quietMode ? (
                    <BellOff className="w-3.5 h-3.5" />
                  ) : (
                    <Bell className="w-3.5 h-3.5" />
                  )}
                  {quietMode ? "安静陪写" : "主动提醒"}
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
                讲个笑话歇口气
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
        </section>
      </div>
    </main>
  );
}
