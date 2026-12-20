/**
 * 语音引擎（仅使用火山引擎豆包 Seed-TTS 2.0）：
 * - TTS 统一走后端 /api/tts，按句预取并顺序播放 MP3（支持语气情绪与真实气口停顿）
 * - STT 走浏览器 Web Speech API（仅在 HTTPS 或 localhost 下可用，HTTP 环境友好提示）
 */

export type VoiceTone = "chat" | "happy" | "warm" | "calm" | "excited";

export interface VoiceToneOption {
  value: VoiceTone;
  label: string;
}

export const TONE_OPTIONS: VoiceToneOption[] = [
  { value: "chat", label: "自然陪聊" },
  { value: "happy", label: "轻松笑意" },
  { value: "warm", label: "温柔慢聊" },
  { value: "calm", label: "沉稳讲解" },
  { value: "excited", label: "惊喜互动" },
];

export interface VoiceSettings {
  enabled: boolean;
  voiceId: string;
  rate: number; // 0.85 ~ 1.30
  tone: VoiceTone;
}

export interface VoiceOption {
  id: string;
  label: string;
  lang: string;
}

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") ?? "";
export const DEFAULT_VOICE_ID = "zh_female_vv_uranus_bigtts";

const EMOJI_RE =
  /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0E\uFE0F\u200D\u20E3]/gu;
const SPEAKABLE_RE = /[\p{L}\p{N}]/u;

export function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```scratchpad[\s\S]*?(?:```|$)/gi, "，我给你摊了张草稿纸。")
    .replace(/```mermaid[\s\S]*?(?:```|$)/gi, "，图我画在眼前了。")
    .replace(/```[\s\S]*?(?:```|$)/g, "，代码我放你面前了。")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(EMOJI_RE, "")
    .replace(/^\s*#+\s*/gm, "")
    .replace(/^\s*>\s*/gm, "")
    .replace(/^\s*[-*•+]\s+/gm, "")
    .replace(/(?:→|=>|->|➔|➜)/g, "，")
    .replace(/(\d)\s*[~～]\s*(\d)/g, "$1到$2")
    .replace(/[~～]+/g, "")
    .replace(/`+/g, "")
    .replace(/\*\*/g, "")
    .replace(/~~/g, "")
    .replace(/\*/g, "")
    .replace(/_+/g, " ")
    .replace(/[—–]{2,}|-{2,}/g, "，")
    .replace(/…+|\.{3,}/g, "……")
    .replace(/(\d)[:：](\d)/g, "$1\u0000$2")
    .replace(/[:：]/g, "，")
    .replace(/\u0000/g, ":")
    .replace(/[<>{}[\]|\\^]/g, "")
    .replace(/(\D)\/(\D)/g, "$1、$2")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*([，。！？；、])\s*/g, "$1")
    .replace(/[，、]{2,}/g, "，")
    .replace(/，+([。！？；])/g, "$1")
    .replace(/([。！？；])，+/g, "$1")
    .replace(/^[，。、；\s]+/, "")
    .replace(/[，、]+$/, "")
    .trim();
}

export function stripPropBlocks(raw: string): string {
  return raw
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function computePauseAfterMs(rawSegment: string): number {
  const isParagraphBreak = rawSegment.endsWith("\n");
  const tail = rawSegment.trimEnd().replace(/[”’」』）)"'\s]+$/, "");
  let ms = 420;
  if (tail.endsWith("？") || tail.endsWith("?")) ms = 520;
  else if (tail.endsWith("！") || tail.endsWith("!")) ms = 460;
  else if (tail.endsWith("……") || tail.endsWith("…")) ms = 560;
  else if (tail.endsWith("，") || tail.endsWith("——") || tail.endsWith("：")) ms = 220;
  if (isParagraphBreak) ms = Math.max(ms, 620);
  return ms;
}

export async function fetchServerVoices(): Promise<VoiceOption[]> {
  const res = await fetch(`${API_BASE}/api/tts/voices`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as VoiceOption[];
}

async function synthesizeServerAudio(
  text: string,
  settings: VoiceSettings,
  signal: AbortSignal,
): Promise<string> {
  const res = await fetch(`${API_BASE}/api/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      voice: settings.voiceId || DEFAULT_VOICE_ID,
      rate: settings.rate,
      tone: settings.tone,
    }),
    signal,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { detail?: string };
      if (data.detail) detail = data.detail;
    } catch {
      // 忽略非 JSON 错误体
    }
    throw new Error(detail);
  }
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
}

export async function previewVoice(
  settings: VoiceSettings,
  onError?: (message: string) => void,
): Promise<void> {
  stopPreview();
  const sample = "嗨！用豆包这个声音陪你边聊边学，听着语气和情绪还对味儿吗？";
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
  } catch (err) {
    if (controller.signal.aborted) return;
    onError?.(`试听失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

interface QueuedClip {
  text: string;
  pauseAfterMs: number;
  objectUrlPromise: Promise<string>;
}

export class SentenceSpeaker {
  private buffer = "";
  private settings: VoiceSettings = {
    enabled: true,
    voiceId: DEFAULT_VOICE_ID,
    rate: 1.0,
    tone: "chat",
  };
  private onSpeakingChange?: (speaking: boolean) => void;
  private onError?: (message: string) => void;
  private queue: QueuedClip[] = [];
  private playing = false;
  private currentAudio: HTMLAudioElement | null = null;
  private currentUrl: string | null = null;
  private pauseCancel: (() => void) | null = null;
  private sessionAbort = new AbortController();
  private generation = 0;

  constructor(
    onSpeakingChange?: (speaking: boolean) => void,
    onError?: (message: string) => void,
  ) {
    this.onSpeakingChange = onSpeakingChange;
    this.onError = onError;
  }

  updateSettings(next: VoiceSettings): void {
    const wasEnabled = this.settings.enabled;
    this.settings = next;
    if (wasEnabled && !next.enabled) this.stop();
  }

  private sleepMs(ms: number, gen: number): Promise<void> {
    if (ms <= 0 || gen !== this.generation || !this.settings.enabled) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let cancel: () => void = () => {};
      const finish = () => {
        if (this.pauseCancel === cancel) this.pauseCancel = null;
        resolve();
      };
      const timer = window.setTimeout(finish, ms);
      cancel = () => {
        window.clearTimeout(timer);
        finish();
      };
      this.pauseCancel = cancel;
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
        let url: string | null = null;
        try {
          url = await clip.objectUrlPromise;
        } catch (err) {
          if (gen === this.generation && (err as Error).name !== "AbortError") {
            this.onError?.(`语音播放失败：${err instanceof Error ? err.message : String(err)}`);
          }
          continue;
        }

        if (gen !== this.generation || !this.settings.enabled) {
          URL.revokeObjectURL(url);
          break;
        }
        await this.playUrl(url, gen);

        if (gen === this.generation && this.settings.enabled && this.queue.length > 0) {
          await this.sleepMs(clip.pauseAfterMs, gen);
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
    if (!text || text.length < 2 || !SPEAKABLE_RE.test(text)) return;

    const pauseAfterMs = computePauseAfterMs(rawSentence);
    const signal = this.sessionAbort.signal;
    const settingsSnapshot: VoiceSettings = { ...this.settings };
    const objectUrlPromise = synthesizeServerAudio(text, settingsSnapshot, signal);

    this.queue.push({ text, pauseAfterMs, objectUrlPromise });
    void this.pump(this.generation);
  }

  pushDelta(delta: string): void {
    if (!this.settings.enabled) return;
    this.buffer += delta;

    // 代码块未闭合时暂缓切句
    const fenceCount = (this.buffer.match(/```/g) ?? []).length;
    if (fenceCount % 2 === 1) return;

    // 按句号/问号/叹号/分号/换行切分（连同紧跟的右引号/右括号一起收走）
    const sentenceRe = /^([\s\S]*?(?:[。！？；][”’」』）)"']*|\n))/;
    let match = this.buffer.match(sentenceRe);
    while (match) {
      const sentence = match[1];
      this.buffer = this.buffer.slice(sentence.length);
      this.enqueue(sentence);
      match = this.buffer.match(sentenceRe);
    }

    // 超长无句号片段（>= 100 字）才在逗号/破折号处轻切，兼顾语调完整与首包速度
    if (this.buffer.length >= 100) {
      const softIdx = Math.max(
        this.buffer.lastIndexOf("，", 85),
        this.buffer.lastIndexOf("——", 85),
        this.buffer.lastIndexOf("：", 85),
      );
      if (softIdx >= 24) {
        const cutEnd = this.buffer.startsWith("——", softIdx) ? softIdx + 2 : softIdx + 1;
        const chunk = this.buffer.slice(0, cutEnd);
        this.buffer = this.buffer.slice(cutEnd);
        this.enqueue(chunk);
      }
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
    this.pauseCancel?.();
    this.pauseCancel = null;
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
  abort?: () => void;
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
      reason: "当前是 HTTP 页面，浏览器默认拦截麦克风；配好 HTTPS 或在 localhost 打开即可直接说话（豆包语音朗读已可用）",
    };
  }
  return { available: true };
}

export function createSpeechRecognizer(handlers: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (message: string, code?: string) => void;
  onEnd: () => void;
}): SpeechRecognitionLike | null {
  const status = getSpeechRecognitionStatus();
  if (!status.available) {
    handlers.onError(status.reason ?? "无法开启语音识别", "unavailable");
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
  let sentFinal = false;

  recog.onresult = (e) => {
    if (sentFinal) return;
    let interim = "";
    let finalText = "";
    for (let i = 0; i < e.results.length; i += 1) {
      const res = e.results[i];
      const text = res[0]?.transcript ?? "";
      if (res.isFinal) finalText += text;
      else interim += text;
    }
    if (finalText.trim()) {
      sentFinal = true;
      handlers.onTranscript(finalText.trim(), true);
    } else if (interim.trim()) {
      handlers.onTranscript(interim.trim(), false);
    }
  };
  recog.onerror = (e) => {
    if (e.error === "aborted") return;
    const msg =
      e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "麦克风权限被拒绝，请在浏览器地址栏允许后重试"
        : e.error === "audio-capture"
          ? "未检测到可用麦克风，请检查系统输入设备"
          : e.error === "network"
            ? "浏览器语音识别服务连不上（Chrome 在国内易超时，可换 Edge 或后续接入豆包/百炼 ASR）"
            : e.error === "no-speech"
              ? "没听到声音，再点一次试试吧"
              : `语音识别中断：${e.error}`;
    handlers.onError(msg, e.error);
  };
  recog.onend = () => handlers.onEnd();
  return recog;
}
