import type {
  ColorFilterPreset,
  OverlayLayout,
  SegmentTransition,
  VideoOverlayMode,
} from "../types";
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
      <span className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
        <span>{label}</span>
        <span className="font-mono tabular-nums font-semibold text-zinc-100">{display}</span>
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
  "space-y-3 rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]";
const titleCls =
  "text-xs font-semibold text-zinc-200";
const segBtn = (active: boolean) =>
  `flex-1 rounded-lg px-2 py-2 text-[11px] font-semibold transition-colors ${
    active
      ? "bg-[rgb(var(--accent-rgb)/0.16)] text-[var(--accent-hover)] ring-1 ring-[rgb(var(--accent-rgb)/0.45)]"
      : "bg-white/[0.04] text-zinc-400 ring-1 ring-white/[0.06] hover:bg-white/[0.08] hover:text-zinc-100"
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
      <label className="flex cursor-pointer items-center justify-between text-xs text-zinc-200">
        <span>{t.editor.overlayEnable}</span>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onEnabledChange(e.target.checked)}
          className="h-4 w-4 accent-[var(--accent)]"
        />
      </label>
      {!hasEvents && (
        <p className="rounded-lg bg-white/[0.04] px-3 py-2 text-[11px] leading-snug text-zinc-300 ring-1 ring-white/[0.08]">
          {t.editor.overlayNoEvents}
        </p>
      )}
      <div className="flex gap-2">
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
        <div className="mb-2 text-[11px] text-zinc-300">
          {t.editor.overlayPosition}
        </div>
        <div className="flex flex-wrap gap-2">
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

export type TextEffectPosition = "top" | "center" | "bottom";

export interface TextEffectState {
  text: string;
  position: TextEffectPosition;
  size: number;
  color: string;
  startSec: string;
  endSec: string;
}

export interface EffectsPanelProps {
  fadeInSec: number;
  fadeOutSec: number;
  onFadeInChange: (v: number) => void;
  onFadeOutChange: (v: number) => void;
  textEffect: TextEffectState;
  onTextEffectChange: (v: TextEffectState) => void;
  colorFilter: ColorFilterPreset;
  onColorFilterChange: (v: ColorFilterPreset) => void;
  transition: SegmentTransition;
  onTransitionChange: (v: SegmentTransition) => void;
}

const inputCls =
  "w-full rounded-lg bg-white/[0.04] px-3 py-2 text-xs tabular-nums text-zinc-100 outline-none ring-1 ring-white/[0.08] placeholder:text-zinc-500 focus:ring-[var(--accent)]";

export function EffectsPanel({
  fadeInSec,
  fadeOutSec,
  onFadeInChange,
  onFadeOutChange,
  textEffect,
  onTextEffectChange,
  colorFilter,
  onColorFilterChange,
  transition,
  onTransitionChange,
}: EffectsPanelProps) {
  const { t } = useI18n();
  const patchText = (p: Partial<TextEffectState>) =>
    onTextEffectChange({ ...textEffect, ...p });
  const positions: { label: string; value: TextEffectPosition }[] = [
    { label: t.editor.textPosTop, value: "top" },
    { label: t.editor.textPosCenter, value: "center" },
    { label: t.editor.textPosBottom, value: "bottom" },
  ];
  const colors: { label: string; value: string }[] = [
    { label: t.editor.textColorWhite, value: "#FFFFFF" },
    { label: t.editor.textColorCrimson, value: "#E11D48" },
    { label: t.editor.textColorBlack, value: "#000000" },
  ];
  const filters: { label: string; value: ColorFilterPreset }[] = [
    { label: t.editor.filterNormal, value: "normal" },
    { label: t.editor.filterVivid, value: "vivid" },
    { label: t.editor.filterWarm, value: "warm" },
    { label: t.editor.filterCool, value: "cool" },
    { label: t.editor.filterBlackWhite, value: "black_white" },
    { label: t.editor.filterCinematic, value: "cinematic" },
  ];
  const transitions: { label: string; value: SegmentTransition }[] = [
    { label: t.editor.transitionNone, value: "none" },
    { label: t.editor.transitionFade, value: "fade" },
    { label: t.editor.transitionSlide, value: "slide_left" },
  ];
  return (
    <div className="space-y-2">
      <div className={cardCls}>
        <div className={titleCls}>{t.editor.textEffectTitle}</div>
        <input
          type="text"
          value={textEffect.text}
          maxLength={120}
          placeholder={t.editor.textEffectPlaceholder}
          onChange={(e) => patchText({ text: e.target.value })}
          className={inputCls}
        />
        <div>
          <div className="mb-2 text-[11px] text-zinc-300">
            {t.editor.textEffectPosition}
          </div>
          <div className="flex gap-2">
            {positions.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => patchText({ position: p.value })}
                className={segBtn(textEffect.position === p.value)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <SliderRow
          label={t.editor.textEffectSize}
          value={textEffect.size}
          min={24}
          max={120}
          step={2}
          display={`${textEffect.size}px`}
          onChange={(v) => patchText({ size: v })}
        />
        <div>
          <div className="mb-2 text-[11px] text-zinc-300">
            {t.editor.textEffectColor}
          </div>
          <div className="flex gap-2">
            {colors.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => patchText({ color: c.value })}
                className={segBtn(textEffect.color === c.value)}
              >
                <span
                  className="mr-1 inline-block h-3 w-3 rounded-full ring-1 ring-white/40"
                  style={{ backgroundColor: c.value }}
                />
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-2">
          <label className="flex-1">
            <span className="mb-1 block text-[11px] text-zinc-300">
              {t.editor.textEffectStart}
            </span>
            <input
              type="number"
              min={0}
              step={0.1}
              value={textEffect.startSec}
              placeholder={t.editor.textEffectOptional}
              onChange={(e) => patchText({ startSec: e.target.value })}
              className={inputCls}
            />
          </label>
          <label className="flex-1">
            <span className="mb-1 block text-[11px] text-zinc-300">
              {t.editor.textEffectEnd}
            </span>
            <input
              type="number"
              min={0}
              step={0.1}
              value={textEffect.endSec}
              placeholder={t.editor.textEffectOptional}
              onChange={(e) => patchText({ endSec: e.target.value })}
              className={inputCls}
            />
          </label>
        </div>
      </div>

      <div className={cardCls}>
        <div className={titleCls}>{t.editor.colorFilterTitle}</div>
        <div className="flex flex-wrap gap-2">
          {filters.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => onColorFilterChange(f.value)}
              className={`${segBtn(colorFilter === f.value)} min-w-[30%]`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className={cardCls}>
        <div className={titleCls}>{t.editor.transitionTitle}</div>
        <div className="flex gap-2">
          {transitions.map((tr) => (
            <button
              key={tr.value}
              type="button"
              onClick={() => onTransitionChange(tr.value)}
              className={segBtn(transition === tr.value)}
            >
              {tr.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-snug text-zinc-500">
          {t.editor.transitionHint}
        </p>
      </div>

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
        <p className="text-[11px] leading-snug text-zinc-500">
          {t.editor.fadeHintLabel}
        </p>
      </div>
    </div>
  );
}
