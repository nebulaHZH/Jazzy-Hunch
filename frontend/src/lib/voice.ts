/**
 * 浏览器原生语音工具（零后端依赖）：
 * - TTS: 支持枚举/优选自然中文语音、切换声音、调语速/音调、试听与按句流式朗读
 * - STT: Web Speech API（仅在 HTTPS 或 localhost 下可用，HTTP 环境友好降级）
 */

export interface VoiceSettings {
  enabled: boolean;
  voiceURI: string;
  rate: number;
  pitch: number;
}

export interface VoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
  isNatural: boolean;
  isLocal: boolean;
}

const NATURAL_PATTERN = /natural|neural|online|xiaoxiao|xiaoyi|yunxi|yunjian|yunxia|yunyang|google/i;

export function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```scratchpad[\s\S]*?```/gi, "，我给你摊了张草稿纸。")
    .replace(/```mermaid[\s\S]*?```/gi, "，图我画在眼前了。")
    .replace(/```[\s\S]*?```/g, "，代码我放你面前了。")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[-*•]\s+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 去除已提取成舞台道具的代码块，保留纯粹适合口语展示的字幕文本 */
export function stripPropBlocks(raw: string): string {
  return raw
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function listChineseVoices(): VoiceOption[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const all = window.speechSynthesis.getVoices();
  const zh = all.filter((v) => v.lang.toLowerCase().startsWith("zh"));
  const list = (zh.length > 0 ? zh : all).map((v) => ({
    voiceURI: v.voiceURI,
    name: v.name,
    lang: v.lang,
    isNatural: NATURAL_PATTERN.test(v.name),
    isLocal: v.localService,
  }));
  list.sort((a, b) => {
    if (a.isNatural !== b.isNatural) return a.isNatural ? -1 : 1;
    const aCN = a.lang.toLowerCase().includes("cn") ? 0 : 1;
    const bCN = b.lang.toLowerCase().includes("cn") ? 0 : 1;
    if (aCN !== bCN) return aCN - bCN;
    return a.name.localeCompare(b.name, "zh-CN");
  });
  return list;
}

export function pickBestDefaultVoiceURI(options: VoiceOption[]): string {
  return options[0]?.voiceURI ?? "";
}

export function previewVoice(settings: VoiceSettings): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance("嗨，用这个声音陪你边聊边学，听着还顺耳吗？");
  utter.lang = "zh-CN";
  utter.rate = settings.rate;
  utter.pitch = settings.pitch;
  if (settings.voiceURI) {
    const found = window.speechSynthesis.getVoices().find((v) => v.voiceURI === settings.voiceURI);
    if (found) utter.voice = found;
  }
  window.speechSynthesis.speak(utter);
}

export class SentenceSpeaker {
  private buffer = "";
  private settings: VoiceSettings = {
    enabled: true,
    voiceURI: "",
    rate: 1.0,
    pitch: 1.0,
  };
  private onSpeakingChange?: (speaking: boolean) => void;
  private activeCount = 0;

  constructor(onSpeakingChange?: (speaking: boolean) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  updateSettings(next: VoiceSettings): void {
    const wasEnabled = this.settings.enabled;
    this.settings = next;
    if (wasEnabled && !next.enabled) this.stop();
  }

  isSupported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  private resolveVoice(): SpeechSynthesisVoice | null {
    if (!this.isSupported()) return null;
    const voices = window.speechSynthesis.getVoices();
    if (this.settings.voiceURI) {
      const exact = voices.find((v) => v.voiceURI === this.settings.voiceURI);
      if (exact) return exact;
    }
    const zh = voices.filter((v) => v.lang.toLowerCase().startsWith("zh"));
    return zh.find((v) => NATURAL_PATTERN.test(v.name)) ?? zh[0] ?? null;
  }

  private enqueue(rawSentence: string): void {
    if (!this.settings.enabled || !this.isSupported()) return;
    const text = cleanForSpeech(rawSentence);
    if (!text || text.length < 2) return;

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "zh-CN";
    utter.rate = this.settings.rate;
    utter.pitch = this.settings.pitch;
    const voice = this.resolveVoice();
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

  pushDelta(delta: string): void {
    if (!this.settings.enabled || !this.isSupported()) return;
    this.buffer += delta;

    // 代码块未闭合时暂缓吐出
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
