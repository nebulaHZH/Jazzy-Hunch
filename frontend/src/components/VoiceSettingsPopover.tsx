import { Play, Volume2, VolumeX, X } from "lucide-react";
import { previewVoice, type VoiceOption, type VoiceSettings } from "../lib/voice";

interface VoiceSettingsPopoverProps {
  open: boolean;
  onClose: () => void;
  settings: VoiceSettings;
  voices: VoiceOption[];
  onChange: (patch: Partial<VoiceSettings>) => void;
}

export function VoiceSettingsPopover({
  open,
  onClose,
  settings,
  voices,
  onChange,
}: VoiceSettingsPopoverProps) {
  if (!open) return null;

  const serverVoices = voices.filter((v) => v.source === "server");
  const browserVoices = voices.filter((v) => v.source === "browser");

  return (
    <div className="fixed top-[60px] right-5 md:right-7 z-40 w-[min(330px,calc(100vw-32px))] rounded-2xl bg-white border border-[#e7e2d7] shadow-[0_18px_40px_-14px_rgba(20,30,40,0.22)] p-4 space-y-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[13.5px] font-semibold text-[#1f2d3d]">说话声音设置</span>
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
          <span>选择音色</span>
          <button
            type="button"
            onClick={() => void previewVoice(settings)}
            className="inline-flex items-center gap-1 text-[#1b6fc2] font-medium hover:underline"
          >
            <Play className="w-3 h-3" />
            试听
          </button>
        </div>

        <select
          value={settings.voiceURI}
          onChange={(e) => {
            const nextURI = e.target.value;
            const next = { ...settings, voiceURI: nextURI };
            onChange({ voiceURI: nextURI });
            void previewVoice(next);
          }}
          className="w-full rounded-xl bg-[#faf8f4] border border-[#e3ddd0] px-2.5 py-2 text-[12.5px] text-[#1f2d3d] focus:outline-none focus:ring-2 focus:ring-[#1b6fc2]/25"
        >
          {serverVoices.length > 0 && (
            <optgroup label="神经网络人声（推荐 · 自然断句）">
              {serverVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name}
                </option>
              ))}
            </optgroup>
          )}
          {browserVoices.length > 0 && (
            <optgroup label="本地浏览器语音（备选）">
              {browserVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.isNatural ? "★ " : ""}
                  {v.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>

      <div className="space-y-2.5 pt-1">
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

        <label className="block space-y-1">
          <div className="flex justify-between text-[11.5px] text-[#6b6254]">
            <span>音调</span>
            <span className="font-mono">{settings.pitch.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min="0.85"
            max="1.15"
            step="0.05"
            value={settings.pitch}
            onChange={(e) => onChange({ pitch: Number(e.target.value) })}
            className="w-full accent-[#1b6fc2]"
          />
        </label>
      </div>

      <p className="text-[11px] leading-relaxed text-[#877d6f] bg-[#faf8f4] rounded-xl px-3 py-2">
        {serverVoices.length > 0
          ? "已接入后端 edge-tts 神经网络音色（含东北话/陕西话），免费且断句自然；网络波动时自动回落浏览器语音。"
          : "暂未拉取到后端神经网络音色，当前使用浏览器本地语音。"}
      </p>
    </div>
  );
}
