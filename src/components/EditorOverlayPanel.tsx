import type { OverlayLayout, VideoOverlayMode } from "../types";
import { useI18n } from "../i18n";
import { sliderFillStyle } from "./AccentSlider";

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}

function SliderRow({ label, value, min, max, step, display, onChange }: SliderRowProps) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between text-[11px] text-slate-300">
        <span>{label}</span>
        <span className="font-mono font-semibold text-slate-100">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={sliderFillStyle(value, min, max)}
        className="ikoch-slider w-full"
      />
    </label>
  );
}

const cardCls =
  "space-y-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]";
const titleCls =
  "text-[11px] font-bold uppercase tracking-wider text-slate-400";
const segBtn = (active: boolean) =>
  `flex-1 rounded-lg px-1 py-1.5 text-[11px] font-semibold transition ${
    active
      ? "bg-[var(--accent)] text-white"
      : "bg-white/[0.05] text-slate-400 hover:text-white"
  }`;

export interface OverlayPanelProps {
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  mode: VideoOverlayMode;
  onModeChange: (m: VideoOverlayMode) => void;
  layout: OverlayLayout;
  onLayoutChange: (l: OverlayLayout) => void;
  hasEvents: boolean;
}

export function OverlayPanel({
  enabled,
  onEnabledChange,
  mode,
  onModeChange,
  layout,
  onLayoutChange,
  hasEvents,
}: OverlayPanelProps) {
  const { t } = useI18n();
  const patch = (p: Partial<OverlayLayout>) =>
    onLayoutChange({ ...layout, ...p });
  const presets: { label: string; x: number; y: number }[] = [
    { label: t.editor.overlayPosBottomLeft, x: 2, y: 98 },
    { label: t.editor.overlayPosBottomCenter, x: 50, y: 98 },
    { label: t.editor.overlayPosBottomRight, x: 98, y: 98 },
    { label: t.editor.overlayPosTopLeft, x: 2, y: 2 },
    { label: t.editor.overlayPosTopRight, x: 98, y: 2 },
  ];
  const modes: { label: string; value: VideoOverlayMode }[] = [
    { label: t.editor.overlayModeKeyboard, value: "keyboard" },
    { label: t.editor.overlayModeMouse, value: "mouse" },
    { label: t.editor.overlayModeBoth, value: "keyboard_mouse" },
  ];

  return (
    <div className={cardCls}>
      <div className={titleCls}>{t.editor.overlayTitle}</div>
      <label className="flex cursor-pointer items-center justify-between text-xs text-slate-200">
        <span>{t.editor.overlayEnable}</span>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onEnabledChange(e.target.checked)}
          className="h-4 w-4 accent-[#E11D48]"
        />
      </label>
      {!hasEvents && (
        <p className="rounded-lg bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-200/90 ring-1 ring-amber-500/20">
          {t.editor.overlayNoEvents}
        </p>
      )}
      <div className="flex gap-1.5">
        {modes.map((m) => (
          <button
            key={m.value}
            type="button"
            onClick={() => onModeChange(m.value)}
            className={segBtn(mode === m.value)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <SliderRow
        label={t.editor.overlaySize}
        value={layout.scale}
        min={0.4}
        max={2}
        step={0.05}
        display={`${Math.round(layout.scale * 100)}%`}
        onChange={(v) => patch({ scale: v })}
      />
      <SliderRow
        label={t.editor.overlayOpacity}
        value={layout.opacity}
        min={0.1}
        max={1}
        step={0.05}
        display={`${Math.round(layout.opacity * 100)}%`}
        onChange={(v) => patch({ opacity: v })}
      />
      <div>
        <div className="mb-1.5 text-[11px] text-slate-300">
          {t.editor.overlayPosition}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => patch({ x_percent: p.x, y_percent: p.y })}
              className={`${segBtn(
                layout.x_percent === p.x && layout.y_percent === p.y
              )} min-w-[30%]`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <SliderRow
        label={t.editor.overlayPosX}
        value={layout.x_percent}
        min={0}
        max={100}
        step={1}
        display={`${Math.round(layout.x_percent)}%`}
        onChange={(v) => patch({ x_percent: v })}
      />
      <SliderRow
        label={t.editor.overlayPosY}
        value={layout.y_percent}
        min={0}
        max={100}
        step={1}
        display={`${Math.round(layout.y_percent)}%`}
        onChange={(v) => patch({ y_percent: v })}
      />
    </div>
  );
}

export interface EffectsPanelProps {
  fadeInSec: number;
  fadeOutSec: number;
  onFadeInChange: (v: number) => void;
  onFadeOutChange: (v: number) => void;
}

export function EffectsPanel({
  fadeInSec,
  fadeOutSec,
  onFadeInChange,
  onFadeOutChange,
}: EffectsPanelProps) {
  const { t } = useI18n();
  return (
    <div className={cardCls}>
      <div className={titleCls}>{t.editor.effectsTitle}</div>
      <SliderRow
        label={t.editor.fadeInLabel}
        value={fadeInSec}
        min={0}
        max={3}
        step={0.1}
        display={`${fadeInSec.toFixed(1)}${t.secShort}`}
        onChange={onFadeInChange}
      />
      <SliderRow
        label={t.editor.fadeOutLabel}
        value={fadeOutSec}
        min={0}
        max={3}
        step={0.1}
        display={`${fadeOutSec.toFixed(1)}${t.secShort}`}
        onChange={onFadeOutChange}
      />
      <p className="text-[11px] leading-snug text-slate-500">{t.editor.fadeHintLabel}</p>
    </div>
  );
}
