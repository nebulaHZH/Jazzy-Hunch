import { useCallback, useEffect, useRef, useState } from "react";
import { createSpeechRecognizer, getSpeechRecognitionStatus } from "../lib/voice";

interface UseVoiceConversationOptions {
  /** 当前 AI 是否正在思考、流式输出或播放语音（期间暂停收音以防回声自触发） */
  busy: boolean;
  /** 识别到完整一句话时触发 */
  onFinalTranscript: (text: string) => void;
  /** 开口说话或开启连麦时打断 AI 当前播报/流式回复 */
  onInterrupt: () => void;
  /** 提示用户（权限拒绝、HTTP 限制、网络错误等） */
  onNotice: (msg: string) => void;
  /** 不可用时回退聚焦输入框 */
  onFallbackFocus?: () => void;
}

const FATAL_ERRORS = new Set([
  "not-allowed",
  "service-not-allowed",
  "audio-capture",
  "network",
  "unavailable",
]);

/**
 * 语音交流控制器：
 * - 单次点击「开口说话」：立即打断 AI 播报并收音，说完自动发送
 * - 「连麦」连续对话：开启后持续保持接听（沉默思考/写代码不会自动挂麦），
 *   仅在 AI 思考或播报期间短暂避让回声，结束后自动重新开麦，直到手动点「挂断连麦」
 *   或遇到权限/设备/网络等硬性错误。
 */
export function useVoiceConversation({
  busy,
  onFinalTranscript,
  onInterrupt,
  onNotice,
  onFallbackFocus,
}: UseVoiceConversationOptions) {
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [handsFree, setHandsFree] = useState(false);

  const recogRef = useRef<ReturnType<typeof createSpeechRecognizer>>(null);
  const resumeTimerRef = useRef<number | null>(null);
  const turnSentAtRef = useRef(0);
  const lastStartAtRef = useRef(0);
  const fastFailStreakRef = useRef(0);
  const lastEndWasBusyRef = useRef(false);
  const handsFreeRef = useRef(false);
  const listeningRef = useRef(false);
  const busyRef = useRef(busy);
  const callbacksRef = useRef({
    onFinalTranscript,
    onInterrupt,
    onNotice,
    onFallbackFocus,
  });

  callbacksRef.current = {
    onFinalTranscript,
    onInterrupt,
    onNotice,
    onFallbackFocus,
  };
  handsFreeRef.current = handsFree;
  listeningRef.current = listening;
  busyRef.current = busy;

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const stopRecognizer = useCallback(() => {
    clearResumeTimer();
    const r = recogRef.current;
    recogRef.current = null;
    if (r) {
      try {
        if (r.abort) r.abort();
        else r.stop();
      } catch {
        // 忽略重复停止异常
      }
    }
    listeningRef.current = false;
    setListening(false);
    setInterimText("");
  }, [clearResumeTimer]);

  const startListening = useCallback(
    (interruptFirst: boolean): boolean => {
      const status = getSpeechRecognitionStatus();
      if (!status.available) {
        handsFreeRef.current = false;
        setHandsFree(false);
        stopRecognizer();
        callbacksRef.current.onNotice(
          status.reason ?? "当前环境暂不支持语音输入，已切到打字",
        );
        callbacksRef.current.onFallbackFocus?.();
        return false;
      }

      if (interruptFirst) {
        callbacksRef.current.onInterrupt();
      }
      stopRecognizer();

      let hadError = false;
      let gotTranscript = false;
      lastStartAtRef.current = Date.now();
      const recog = createSpeechRecognizer({
        onTranscript: (text, isFinal) => {
          gotTranscript = true;
          fastFailStreakRef.current = 0;
          if (isFinal) {
            turnSentAtRef.current = Date.now();
            setInterimText("");
            listeningRef.current = false;
            setListening(false);
            recogRef.current = null;
            callbacksRef.current.onFinalTranscript(text);
          } else {
            setInterimText(text);
          }
        },
        onError: (msg, code) => {
          hadError = true;
          const elapsed = Date.now() - lastStartAtRef.current;
          recogRef.current = null;
          listeningRef.current = false;
          setListening(false);
          setInterimText("");

          if (code && FATAL_ERRORS.has(code)) {
            handsFreeRef.current = false;
            setHandsFree(false);
            callbacksRef.current.onNotice(msg);
            callbacksRef.current.onFallbackFocus?.();
            return;
          }

          if (code === "no-speech" && handsFreeRef.current) {
            // 连麦模式下沉默思考/看代码不挂麦，静默等待 effect 自动续听
            lastEndWasBusyRef.current = false;
            if (elapsed < 600) fastFailStreakRef.current += 1;
            else fastFailStreakRef.current = 0;
            if (fastFailStreakRef.current >= 5) {
              fastFailStreakRef.current = 0;
              handsFreeRef.current = false;
              setHandsFree(false);
              callbacksRef.current.onNotice("语音识别持续秒断，先帮你暂停连麦；可检查麦克风或重开。");
            }
            return;
          }

          callbacksRef.current.onNotice(msg);
        },
        onEnd: () => {
          const hadRecog = recogRef.current !== null;
          const elapsed = Date.now() - lastStartAtRef.current;
          recogRef.current = null;
          listeningRef.current = false;
          setListening(false);
          setInterimText("");
          if (hadRecog && !gotTranscript && !hadError && handsFreeRef.current && !busyRef.current) {
            lastEndWasBusyRef.current = false;
            if (elapsed < 600) fastFailStreakRef.current += 1;
            else fastFailStreakRef.current = 0;
            if (fastFailStreakRef.current >= 5) {
              fastFailStreakRef.current = 0;
              handsFreeRef.current = false;
              setHandsFree(false);
              callbacksRef.current.onNotice("语音识别持续秒断，先帮你暂停连麦；可检查麦克风或重开。");
            }
          }
        },
      });

      if (!recog) return false;
      recogRef.current = recog;
      listeningRef.current = true;
      setListening(true);
      setInterimText("");
      try {
        recog.start();
        return true;
      } catch {
        recogRef.current = null;
        listeningRef.current = false;
        setListening(false);
        return false;
      }
    },
    [stopRecognizer],
  );

  // 连麦模式下：AI 播报结束后避让 700ms 续听；平时静默结束后 350ms 自动无缝续听
  useEffect(() => {
    if (busy) {
      lastEndWasBusyRef.current = true;
      clearResumeTimer();
      return;
    }
    if (!handsFree || listening) {
      clearResumeTimer();
      return;
    }

    const sinceSent = Date.now() - turnSentAtRef.current;
    const minWaitAfterSend = sinceSent < 1200 ? 1200 - sinceSent : 0;
    const baseDelay = lastEndWasBusyRef.current
      ? 700
      : fastFailStreakRef.current > 0
        ? 1200
        : 350;
    const delay = Math.max(baseDelay, minWaitAfterSend);

    clearResumeTimer();
    resumeTimerRef.current = window.setTimeout(() => {
      resumeTimerRef.current = null;
      if (handsFreeRef.current && !busyRef.current && !listeningRef.current) {
        lastEndWasBusyRef.current = false;
        startListening(false);
      }
    }, delay);

    return clearResumeTimer;
  }, [busy, clearResumeTimer, handsFree, listening, startListening]);

  // 组件卸载时彻底释放麦克风和定时器
  useEffect(() => {
    return () => {
      handsFreeRef.current = false;
      stopRecognizer();
    };
  }, [stopRecognizer]);

  const toggleMic = useCallback(() => {
    if (listeningRef.current) {
      handsFreeRef.current = false;
      setHandsFree(false);
      fastFailStreakRef.current = 0;
      stopRecognizer();
      return;
    }
    fastFailStreakRef.current = 0;
    startListening(true);
  }, [startListening, stopRecognizer]);

  const toggleHandsFree = useCallback(() => {
    if (handsFreeRef.current) {
      handsFreeRef.current = false;
      setHandsFree(false);
      fastFailStreakRef.current = 0;
      stopRecognizer();
      callbacksRef.current.onNotice("已挂断连麦，随时可以再点「连麦」。");
      return;
    }

    const status = getSpeechRecognitionStatus();
    if (!status.available) {
      callbacksRef.current.onNotice(
        status.reason ?? "当前环境暂不支持语音输入，已切到打字",
      );
      callbacksRef.current.onFallbackFocus?.();
      return;
    }

    fastFailStreakRef.current = 0;
    lastEndWasBusyRef.current = false;
    handsFreeRef.current = true;
    setHandsFree(true);
    if (!startListening(true)) {
      handsFreeRef.current = false;
      setHandsFree(false);
    } else {
      callbacksRef.current.onNotice("已开启连麦：会一直保持接听，直到你点「挂断连麦」。");
    }
  }, [startListening, stopRecognizer]);

  return {
    listening,
    interimText,
    handsFree,
    toggleMic,
    toggleHandsFree,
    stopVoice: stopRecognizer,
  };
}
