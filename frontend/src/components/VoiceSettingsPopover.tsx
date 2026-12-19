import { Play, Volume2, VolumeX, X } from "lucide-react";
import {
  TONE_OPTIONS,
  previewVoice,
  type VoiceOption,
  type VoiceSettings,
} from "../lib/voice";

interface VoiceSettingsPopoverProps {
  open: boolean;
  onClose: () => void;
  settings: VoiceSettings;
  voices: VoiceOption[];
  onChange: (patch: Partial<VoiceSettings>) => void;
  onError?: (message: string) => void;
}

export function VoiceSettingsPopover({
  open,
  onClose,
  settings,
  voices,
  onChange,
  onError,
}: VoiceSettingsPopoverProps) {
  if (!open) return null;

  return (
    <div className="fixed top-[60px] right-5 md:right-7 z-40 w-[min(330px,calc(100vw-32px))] rounded-2xl bg-white border border-[#e7e2d7] shadow-[0_18px_40px_-14px_rgba(20,30,40,0.22)] p-4 space-y-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[13.5px] font-semibold text-[#1f2d3d]">豆包说话声音</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-[#f2efe8] text-[#6b6254]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onChange({ enabled: !settings.enabled })}
        className={`w-full rounded-xl px-3 py-2 text-[12.5px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
          settings.enabled
            ? "bg-[#e8f4ef] text-[#0b6b4d] hover:bg-[#d8eee5]"
            : "bg-[#f2efe8] text-[#6b6254] hover:bg-[#e8e2d6]"
        }`}
      >
        {settings.enabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        {settings.enabled ? "当前：开启朗读（点此静音）" : "当前：已静音（点此开启）"}
      </button>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11.5px] text-[#6b6254]">
          <span>选择豆包音色</span>
          <button
            type="button"
            onClick={() => void previewVoice(settings, onError)}
            className="inline-flex items-center gap-1 text-[#1b6fc2] font-medium hover:underline"
          >
            <Play className="w-3 h-3" />
            试听
          </button>
        </div>

        <select
          value={settings.voiceId}
          disabled={voices.length === 0}
          onChange={(e) => {
            const nextId = e.target.value;
            const next = { ...settings, voiceId: nextId };
            onChange({ voiceId: nextId });
            void previewVoice(next, onError);
          }}
          className="w-full rounded-xl bg-[#faf8f4] border border-[#e3ddd0] px-2.5 py-2 text-[12.5px] text-[#1f2d3d] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/25 disabled:opacity-60"
        >
          {voices.length === 0 ? (
            <option value={settings.voiceId}>正在加载豆包音色…</option>
          ) : (
            voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))
          )}
        </select>
      </div>

      <div className="space-y-1.5">
        <span className="block text-[11.5px] text-[#6b6254]">说话语气</span>
        <div className="flex flex-wrap gap-1.5">
          {TONE_OPTIONS.map((opt) => {
            const active = settings.tone === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  const next = { ...settings, tone: opt.value };
                  onChange({ tone: opt.value });
                  void previewVoice(next, onError);
                }}
                className={`px-2.5 py-1 rounded-full text-[12px] transition-colors border ${
                  active
                    ? "bg-[#1b6fc2] text-white border-[#1b6fc2]"
                    : "bg-[#faf8f4] text-[#4b4338] border-[#e3ddd0] hover:border-[#1b6fc2]/60"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5 pt-0.5">
        <label className="block space-y-1">
          <div className="flex justify-between text-[11.5px] text-[#6b6254]">
            <span>语速</span>
            <span className="font-mono">{settings.rate.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min="0.85"
            max="1.30"
            step="0.05"
            value={settings.rate}
            onChange={(e) => onChange({ rate: Number(e.target.value) })}
            className="w-full accent-[#1b6fc2]"
          />
        </label>
      </div>

      <p className="text-[11px] leading-relaxed text-[#877d6f] bg-[#faf8f4] rounded-xl px-3 py-2">
        已切换为火山引擎豆包语音合成 2.0（Seed-TTS 2.0），支持情绪语气与自然气口停顿。
      </p>
    </div>
  );
}
