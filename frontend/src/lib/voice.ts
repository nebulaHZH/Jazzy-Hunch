/**
 * 浏览器原生语音工具（零后端依赖）：
 * - TTS: 按句子流式朗读老师回复，自动剥离 Markdown / 代码块 / Mermaid
 * - STT: Web Speech API（仅在 HTTPS 或 localhost 下可用，HTTP 环境友好降级）
 */

export function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, "，我把这部分写在下面的手账里了。")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[-*•]\s+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export class SentenceSpeaker {
  private buffer = "";
  private enabled = true;
  private onSpeakingChange?: (speaking: boolean) => void;
  private activeCount = 0;

  constructor(onSpeakingChange?: (speaking: boolean) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  isSupported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  private pickChineseVoice(): SpeechSynthesisVoice | null {
    if (!this.isSupported()) return null;
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(
      (v) =>
        v.lang.toLowerCase().startsWith("zh") &&
        /xiaoxiao|xiaoyi|yunxi|natural|neural|google/i.test(v.name),
    );
    return preferred ?? voices.find((v) => v.lang.toLowerCase().startsWith("zh")) ?? null;
  }

  private enqueue(rawSentence: string): void {
    if (!this.enabled || !this.isSupported()) return;
    const text = cleanForSpeech(rawSentence);
    if (!text || text.length < 2) return;

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "zh-CN";
    utter.rate = 1.04;
    utter.pitch = 1.0;
    const voice = this.pickChineseVoice();
    if (voice) utter.voice = voice;

    utter.onstart = () => {
      this.activeCount += 1;
      this.onSpeakingChange?.(true);
    };
    const done = () => {
      this.activeCount = Math.max(0, this.activeCount - 1);
      if (this.activeCount === 0) this.onSpeakingChange?.(false);
    };
    utter.onend = done;
    utter.onerror = done;

    window.speechSynthesis.speak(utter);
  }

  /** 按句切分流式增量文本（避开代码块内部内容）。 */
  pushDelta(delta: string): void {
    if (!this.enabled || !this.isSupported()) return;
    this.buffer += delta;

    // 代码块未闭合时暂缓吐出，避免把代码符号读出来
    const fenceCount = (this.buffer.match(/```/g) ?? []).length;
    if (fenceCount % 2 === 1) return;

    const match = this.buffer.match(/^([\s\S]*?[。！？；\n])/);
    if (match) {
      const sentence = match[1];
      this.buffer = this.buffer.slice(sentence.length);
      this.enqueue(sentence);
    }
  }

  flush(): void {
    if (this.buffer.trim()) {
      this.enqueue(this.buffer);
    }
    this.buffer = "";
  }

  stop(): void {
    this.buffer = "";
    this.activeCount = 0;
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
    this.onSpeakingChange?.(false);
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionStatus(): {
  available: boolean;
  reason?: string;
} {
  if (typeof window === "undefined") {
    return { available: false, reason: "当前环境不支持语音识别" };
  }
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  if (!win.SpeechRecognition && !win.webkitSpeechRecognition) {
    return { available: false, reason: "当前浏览器不支持语音识别，建议使用 Chrome / Edge" };
  }
  if (!window.isSecureContext) {
    return {
      available: false,
      reason: "当前是 HTTP 页面，浏览器默认拦截麦克风；配好 HTTPS 或在 localhost 打开即可直接说话（朗读已可用）",
    };
  }
  return { available: true };
}

export function createSpeechRecognizer(handlers: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): SpeechRecognitionLike | null {
  const status = getSpeechRecognitionStatus();
  if (!status.available) {
    handlers.onError(status.reason ?? "无法开启语音识别");
    return null;
  }
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  if (!Ctor) return null;

  const recog = new Ctor();
  recog.lang = "zh-CN";
  recog.continuous = false;
  recog.interimResults = true;
  recog.onresult = (e) => {
    let interim = "";
    let finalText = "";
    for (let i = 0; i < e.results.length; i += 1) {
      const res = e.results[i];
      const text = res[0]?.transcript ?? "";
      if (res.isFinal) finalText += text;
      else interim += text;
    }
    if (finalText.trim()) handlers.onTranscript(finalText.trim(), true);
    else if (interim.trim()) handlers.onTranscript(interim.trim(), false);
  };
  recog.onerror = (e) => {
    const msg =
      e.error === "not-allowed"
        ? "麦克风权限被拒绝，请在浏览器地址栏允许后重试"
        : e.error === "no-speech"
          ? "没听到声音，再点一次试试吧"
          : `语音识别中断：${e.error}`;
    handlers.onError(msg);
  };
  recog.onend = () => handlers.onEnd();
  return recog;
}
