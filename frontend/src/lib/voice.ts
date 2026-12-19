/**
 * 语音引擎：
 * - 默认走后端 /api/tts（edge-tts 中文神经网络音色，自然断句与停顿），按句预取并顺序播放 MP3
 * - 备选/离线降级走浏览器 speechSynthesis
 * - STT 走 Web Speech API（仅在 HTTPS 或 localhost 下可用，HTTP 环境友好提示）
 */

export interface VoiceSettings {
  enabled: boolean;
  voiceURI: string; // "edge:<voiceId>" 表示后端 edge-tts，其他为浏览器本地 voiceURI
  rate: number; // 0.85 ~ 1.30
  pitch: number; // 0.85 ~ 1.15
}

export interface VoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
  source: "server" | "browser";
  isNatural: boolean;
}

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") ?? "";
const NATURAL_PATTERN = /natural|neural|online|xiaoxiao|xiaoyi|yunxi|yunjian|yunxia|yunyang|google/i;
export const DEFAULT_SERVER_VOICE_URI = "edge:zh-CN-XiaoxiaoNeural";

export function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```scratchpad[\s\S]*?```/gi, "，我给你摊了张草稿纸。")
    .replace(/```mermaid[\s\S]*?```/gi, "，图我画在眼前了。")
    .replace(/```[\s\S]*?```/gi, "，代码我放你面前了。")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[-*•]\s+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripPropBlocks(raw: string): string {
  return raw
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toEdgeRate(rate: number): string {
  const pct = Math.round((rate - 1) * 100);
  const clamped = Math.max(-30, Math.min(40, pct));
  return `${clamped >= 0 ? "+" : ""}${clamped}%`;
}

function toEdgePitch(pitch: number): string {
  const hz = Math.round((pitch - 1) * 100);
  const clamped = Math.max(-25, Math.min(25, hz));
  return `${clamped >= 0 ? "+" : ""}${clamped}Hz`;
}

export async function fetchServerVoices(): Promise<VoiceOption[]> {
  const res = await fetch(`${API_BASE}/api/tts/voices`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const items = (await res.json()) as { id: string; label: string; lang: string }[];
  return items.map((item) => ({
    voiceURI: `edge:${item.id}`,
    name: item.label,
    lang: item.lang || "zh-CN",
    source: "server",
    isNatural: true,
  }));
}

export function listBrowserVoices(): VoiceOption[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const all = window.speechSynthesis.getVoices();
  const zh = all.filter((v) => v.lang.toLowerCase().startsWith("zh"));
  const list = (zh.length > 0 ? zh : all).map((v) => ({
    voiceURI: v.voiceURI,
    name: v.name,
    lang: v.lang,
    source: "browser" as const,
    isNatural: NATURAL_PATTERN.test(v.name),
  }));
  list.sort((a, b) => {
    if (a.isNatural !== b.isNatural) return a.isNatural ? -1 : 1;
    return a.name.localeCompare(b.name, "zh-CN");
  });
  return list;
}

async function synthesizeServerAudio(
  text: string,
  settings: VoiceSettings,
  signal: AbortSignal,
): Promise<string> {
  const voiceId = settings.voiceURI.startsWith("edge:")
    ? settings.voiceURI.slice(5)
    : "zh-CN-XiaoxiaoNeural";
  const res = await fetch(`${API_BASE}/api/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      voice: voiceId,
      rate: toEdgeRate(settings.rate),
      pitch: toEdgePitch(settings.pitch),
    }),
    signal,
  });
  if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

let previewAudio: HTMLAudioElement | null = null;
let previewAbort: AbortController | null = null;
let previewUrl: string | null = null;

export function stopPreview(): void {
  previewAbort?.abort();
  previewAbort = null;
  if (previewAudio) {
    previewAudio.pause();
    previewAudio = null;
  }
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function previewVoice(settings: VoiceSettings): Promise<void> {
  stopPreview();
  const sample = "嗨！用这个声音陪你边聊边学，听着断句和语气还顺耳吗？";

  if (settings.voiceURI.startsWith("edge:")) {
    const controller = new AbortController();
    previewAbort = controller;
    try {
      const url = await synthesizeServerAudio(sample, settings, controller.signal);
      if (controller.signal.aborted) {
        URL.revokeObjectURL(url);
        return;
      }
      previewUrl = url;
      const audio = new Audio(url);
      previewAudio = audio;
      audio.onended = () => stopPreview();
      audio.onerror = () => stopPreview();
      await audio.play();
      return;
    } catch {
      if (controller.signal.aborted) return;
      // 后端异常时降级浏览器试听
    }
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    const utter = new SpeechSynthesisUtterance(sample);
    utter.lang = "zh-CN";
    utter.rate = settings.rate;
    utter.pitch = settings.pitch;
    const found = window.speechSynthesis.getVoices().find((v) => v.voiceURI === settings.voiceURI);
    if (found) utter.voice = found;
    window.speechSynthesis.speak(utter);
  }
}

interface QueuedClip {
  text: string;
  objectUrlPromise: Promise<string | null> | null;
}

export class SentenceSpeaker {
  private buffer = "";
  private settings: VoiceSettings = {
    enabled: true,
    voiceURI: DEFAULT_SERVER_VOICE_URI,
    rate: 1.0,
    pitch: 1.0,
  };
  private onSpeakingChange?: (speaking: boolean) => void;
  private queue: QueuedClip[] = [];
  private playing = false;
  private currentAudio: HTMLAudioElement | null = null;
  private currentUrl: string | null = null;
  private sessionAbort = new AbortController();
  private generation = 0;

  constructor(onSpeakingChange?: (speaking: boolean) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  updateSettings(next: VoiceSettings): void {
    const wasEnabled = this.settings.enabled;
    this.settings = next;
    if (wasEnabled && !next.enabled) this.stop();
  }

  private speakBrowserFallback(text: string, gen: number): Promise<void> {
    return new Promise((resolve) => {
      if (
        gen !== this.generation ||
        !this.settings.enabled ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        resolve();
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "zh-CN";
      utter.rate = this.settings.rate;
      utter.pitch = this.settings.pitch;
      const zh = window.speechSynthesis
        .getVoices()
        .find((v) => v.lang.toLowerCase().startsWith("zh"));
      const target =
        window.speechSynthesis.getVoices().find((v) => v.voiceURI === this.settings.voiceURI) ??
        zh;
      if (target) utter.voice = target;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
  }

  private playUrl(url: string, gen: number): Promise<void> {
    return new Promise((resolve) => {
      if (gen !== this.generation || !this.settings.enabled) {
        URL.revokeObjectURL(url);
        resolve();
        return;
      }
      this.currentUrl = url;
      const audio = new Audio(url);
      this.currentAudio = audio;
      const done = () => {
        if (this.currentUrl === url) {
          URL.revokeObjectURL(url);
          this.currentUrl = null;
        }
        if (this.currentAudio === audio) {
          this.currentAudio = null;
        }
        resolve();
      };
      audio.onended = done;
      audio.onerror = done;
      audio.play().catch(done);
    });
  }

  private async pump(gen: number): Promise<void> {
    if (this.playing) return;
    this.playing = true;
    this.onSpeakingChange?.(true);

    try {
      while (this.queue.length > 0 && gen === this.generation && this.settings.enabled) {
        const clip = this.queue.shift()!;
        if (clip.objectUrlPromise) {
          const url = await clip.objectUrlPromise;
          if (gen !== this.generation || !this.settings.enabled) {
            if (url) URL.revokeObjectURL(url);
            break;
          }
          if (url) {
            await this.playUrl(url, gen);
          } else {
            await this.speakBrowserFallback(clip.text, gen);
          }
        } else {
          await this.speakBrowserFallback(clip.text, gen);
        }
      }
    } finally {
      if (gen === this.generation) {
        this.playing = false;
        this.onSpeakingChange?.(false);
      }
    }
  }

  private enqueue(rawSentence: string): void {
    if (!this.settings.enabled) return;
    const text = cleanForSpeech(rawSentence);
    if (!text || text.length < 2) return;

    const useServer = this.settings.voiceURI.startsWith("edge:");
    const signal = this.sessionAbort.signal;
    const settingsSnapshot = { ...this.settings };
    const objectUrlPromise = useServer
      ? synthesizeServerAudio(text, settingsSnapshot, signal).catch(() => null)
      : null;

    this.queue.push({ text, objectUrlPromise });
    void this.pump(this.generation);
  }

  pushDelta(delta: string): void {
    if (!this.settings.enabled) return;
    this.buffer += delta;

    // 代码块未闭合时暂缓切句
    const fenceCount = (this.buffer.match(/```/g) ?? []).length;
    if (fenceCount % 2 === 1) return;

    // 按句号/问号/叹号/换行切分，避免一句过长让首包等太久
    let match = this.buffer.match(/^([\s\S]*?[。！？；\n])/);
    while (match) {
      const sentence = match[1];
      this.buffer = this.buffer.slice(sentence.length);
      this.enqueue(sentence);
      match = this.buffer.match(/^([\s\S]*?[。！？；\n])/);
    }
  }

  flush(): void {
    if (this.buffer.trim()) {
      this.enqueue(this.buffer);
    }
    this.buffer = "";
  }

  stop(): void {
    this.generation += 1;
    this.buffer = "";
    this.queue = [];
    this.sessionAbort.abort();
    this.sessionAbort = new AbortController();
    stopPreview();
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio = null;
    }
    if (this.currentUrl) {
      URL.revokeObjectURL(this.currentUrl);
      this.currentUrl = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.playing = false;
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
      reason: "当前是 HTTP 页面，浏览器默认拦截麦克风；配好 HTTPS 或在 localhost 打开即可直接说话（神经网络朗读已可用）",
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
