import { Activity, Mic, Plus, RefreshCw, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { useI18n } from "../../i18n";
import type {
  ActiveAudioAppInfo,
  AppAudioSlotConfig,
  AppSettings,
} from "../../types";
import { AccentSlider } from "../AccentSlider";
import { CustomSelect, type SelectOption } from "../CustomSelect";
import { InfoTooltip } from "../InfoTooltip";
import {
  AdvancedAccordion,
  ToggleSwitch,
  actionChipBtn,
  fieldCls,
  keyEventToComboString,
  labelTitleCls,
  sectionCls,
  type SettingsUpdater,
} from "./controls";

interface AudioSettingsProps {
  draft: AppSettings;
  updateImmediate: SettingsUpdater;
  updateDebounced: SettingsUpdater;
  loadAudioDevices: () => Promise<void>;
  gameAudioOptions: SelectOption[];
  secondaryAudioOptions: SelectOption[];
  micDeviceOptions: SelectOption[];
  micModeOptions: SelectOption[];
  activeAudioApps: ActiveAudioAppInfo[];
  micTesting: boolean;
  micLevelPct: number;
  toggleMicTester: () => Promise<void>;
  applyLiveVolumes: (game: number, mic: number, secondary: number) => void;
  applyLiveRnnoise: (
    enabled: boolean,
    strength: number,
    gateDb: number | null
  ) => void;
  loadActiveAudioApps: () => Promise<void>;
  loadingAudioApps: boolean;
  appPickerOpen: boolean;
  setAppPickerOpen: (open: boolean) => void;
  collapsedTrackOptions: { key: string; label: string }[];
  msUnit: string;
}

export function AudioSettings(props: AudioSettingsProps) {
  const { t } = useI18n();
  const {
    draft,
    updateImmediate,
    updateDebounced,
    loadAudioDevices,
    gameAudioOptions,
    secondaryAudioOptions,
    micDeviceOptions,
    micModeOptions,
    activeAudioApps,
    micTesting,
    micLevelPct,
    toggleMicTester,
    applyLiveVolumes,
    applyLiveRnnoise,
    loadActiveAudioApps,
    loadingAudioApps,
    appPickerOpen,
    setAppPickerOpen,
    collapsedTrackOptions,
    msUnit,
  } = props;
  return (
            <>
              <section className={sectionCls}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">
                    {t.settings.audioDevicesTitle}
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadAudioDevices()}
                    className={actionChipBtn}
                  >
                    <RefreshCw strokeWidth={1.5} className="h-4 w-4" />
                    {t.settings.refreshDevices}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <div className={`${labelTitleCls} flex items-center gap-2`}>
                      <span>{t.settings.gameAudioLabel}</span>
                      <InfoTooltip text={t.settings.tips.gameAudio} />
                    </div>
                    <CustomSelect
                      value={
                        draft.audio.audio_output_mode.mode === "specific_device"
                          ? `spec:${draft.audio.audio_output_mode.device_id}`
                          : draft.audio.audio_output_mode.mode
                      }
                      options={gameAudioOptions}
                      onChange={(val) => {
                        const nextMode =
                          val === "default_device"
                            ? ({ mode: "default_device" } as const)
                            : val === "game_process_only"
                              ? ({ mode: "game_process_only" } as const)
                              : ({
                                  mode: "specific_device",
                                  device_id: val.slice(5),
                                } as const);
                        updateImmediate((p) => ({
                          ...p,
                          audio: { ...p.audio, audio_output_mode: nextMode },
                        }));
                      }}
                      ariaLabel={t.settings.gameAudioLabel}
                    />
                  </div>

                  <div>
                    <div className={`${labelTitleCls} flex items-center gap-2`}>
                      <span>{t.settings.secondaryAudioLabel}</span>
                      <InfoTooltip text={t.settings.tips.secondaryAudio} />
                    </div>
                    <CustomSelect
                      value={draft.audio.secondary_output_device ?? ""}
                      options={secondaryAudioOptions}
                      onChange={(val) => {
                        const v = val || null;
                        updateImmediate((p) => ({
                          ...p,
                          audio: { ...p.audio, secondary_output_device: v },
                        }));
                      }}
                      ariaLabel={t.settings.secondaryAudioLabel}
                    />
                  </div>

                  <div>
                    <div className={`${labelTitleCls} flex items-center gap-2`}>
                      <span>{t.settings.micLabel}</span>
                      <InfoTooltip text={t.settings.tips.micDevice} />
                    </div>
                    <CustomSelect
                      value={
                        draft.audio.mic_device.mode === "specific_device"
                          ? `spec:${draft.audio.mic_device.device_id}`
                          : draft.audio.mic_device.mode
                      }
                      options={micDeviceOptions}
                      onChange={(val) => {
                        const nextMic =
                          val === "none"
                            ? ({ mode: "none" } as const)
                            : val === "default"
                              ? ({ mode: "default" } as const)
                              : ({
                                  mode: "specific_device",
                                  device_id: val.slice(5),
                                } as const);
                        updateImmediate((p) => ({
                          ...p,
                          audio: {
                            ...p.audio,
                            mic_device: nextMic,
                            mic_enabled: nextMic.mode !== "none",
                          },
                        }));
                      }}
                      ariaLabel={t.settings.micLabel}
                    />
                  </div>
                </div>

                {/* Live Microphone Test & Level Meter */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-white/[0.025] p-4 ring-1 ring-white/[0.06]">
                  <div className="flex items-center gap-3">
                    <Activity strokeWidth={1.5} className={`h-4 w-4 ${
                        micTesting ? "text-[var(--accent-hover)]" : "text-zinc-400"
                      }`}
                    />
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {t.settings.micTesterTitle}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {t.settings.micTesterDesc}
                      </div>
                    </div>
                  </div>
                  <div className="flex max-w-xs flex-1 items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-75"
                        style={{ width: `${micLevelPct}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleMicTester()}
                      className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                        micTesting
                          ? "bg-rose-600 text-white hover:bg-rose-500"
                          : "bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]"
                      }`}
                    >
                      {micTesting
                        ? t.settings.micTestStop
                        : t.settings.micTestStart}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 border-t border-white/[0.06] pt-4 md:grid-cols-3">
                  <AccentSlider
                    label={t.settings.gameVolume}
                    valueBadge={`${Math.round(draft.audio.game_volume * 100)}%`}
                    min={0}
                    max={5}
                    step={0.05}
                    value={draft.audio.game_volume}
                    onChange={(v) => {
                      updateDebounced((p) => ({
                        ...p,
                        audio: { ...p.audio, game_volume: v },
                      }));
                      applyLiveVolumes(
                        v,
                        draft.audio.mic_volume,
                        draft.audio.secondary_volume
                      );
                    }}
                  />

                  <AccentSlider
                    label={t.settings.micVolume}
                    valueBadge={`${Math.round(draft.audio.mic_volume * 100)}%`}
                    min={0}
                    max={5}
                    step={0.05}
                    value={draft.audio.mic_volume}
                    onChange={(v) => {
                      updateDebounced((p) => ({
                        ...p,
                        audio: { ...p.audio, mic_volume: v },
                      }));
                      applyLiveVolumes(
                        draft.audio.game_volume,
                        v,
                        draft.audio.secondary_volume
                      );
                    }}
                  />

                  <AccentSlider
                    label={t.settings.secondaryVolume}
                    valueBadge={`${Math.round(
                      draft.audio.secondary_volume * 100
                    )}%`}
                    min={0}
                    max={5}
                    step={0.05}
                    value={draft.audio.secondary_volume}
                    onChange={(v) => {
                      updateDebounced((p) => ({
                        ...p,
                        audio: { ...p.audio, secondary_volume: v },
                      }));
                      applyLiveVolumes(
                        draft.audio.game_volume,
                        draft.audio.mic_volume,
                        v
                      );
                    }}
                  />
                </div>

              </section>

              <section className={sectionCls}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-white">
                      {t.settings.appAudioTitle}
                    </h2>
                    <InfoTooltip text={t.settings.tips.appAudio} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadActiveAudioApps()}
                      disabled={loadingAudioApps}
                      className={actionChipBtn}
                    >
                      <RefreshCw strokeWidth={1.5} className={`h-4 w-4 ${loadingAudioApps ? "animate-spin" : ""}`}
                      />
                      {t.settings.appAudioPickRunning}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextSlot: AppAudioSlotConfig = {
                          id: `app-${Date.now()}`,
                          label: "",
                          process_names: [],
                          volume: 1.0,
                          muted: false,
                          enabled: true,
                        };
                        updateImmediate((p) => ({
                          ...p,
                          audio: {
                            ...p.audio,
                            app_audio_slots: [
                              ...(p.audio.app_audio_slots ?? []),
                              nextSlot,
                            ],
                          },
                        }));
                      }}
                      className={actionChipBtn}
                    >
                      <Plus strokeWidth={1.5} className="h-4 w-4" />
                      {t.settings.appAudioAddChannel}
                    </button>
                  </div>
                </div>

                <ToggleSwitch
                  checked={draft.audio.auto_app_audio_tracks ?? true}
                  onChange={(v) =>
                    updateImmediate((p) => ({
                      ...p,
                      audio: { ...p.audio, auto_app_audio_tracks: v },
                    }))
                  }
                  label={t.settings.autoAppAudioLabel}
                  hint={t.settings.autoAppAudioHint}
                />

                {appPickerOpen && (
                  <div className="rounded-lg bg-white/[0.03] p-3 ring-1 ring-white/[0.08]">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-300">
                        {t.settings.appAudioPickRunning}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAppPickerOpen(false)}
                        className="rounded-lg p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                      >
                        <X strokeWidth={1.5} className="h-4 w-4" />
                      </button>
                    </div>
                    {activeAudioApps.length === 0 ? (
                      <div className="text-xs text-zinc-400">
                        {t.settings.appAudioNoRunning}
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {activeAudioApps.map((app) => (
                          <button
                            key={`${app.pid}-${app.exe_name}`}
                            type="button"
                            onClick={() => {
                              const cleanLabel = app.exe_name.replace(
                                /\.exe$/i,
                                ""
                              );
                              const nextSlot: AppAudioSlotConfig = {
                                id: `app-${Date.now()}-${app.pid}`,
                                label: cleanLabel,
                                process_names: [app.exe_name],
                                volume: 1.0,
                                muted: false,
                                enabled: true,
                              };
                              updateImmediate((p) => ({
                                ...p,
                                audio: {
                                  ...p.audio,
                                  app_audio_slots: [
                                    ...(p.audio.app_audio_slots ?? []),
                                    nextSlot,
                                  ],
                                },
                              }));
                              setAppPickerOpen(false);
                            }}
                            className="flex items-center gap-2 rounded-lg bg-white/[0.05] px-3 py-2 text-xs text-zinc-200 ring-1 ring-white/[0.08] transition hover:bg-white/[0.1]"
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                app.peak > 0.0001
                                  ? "bg-[var(--accent)]"
                                  : "bg-zinc-400"
                              }`}
                            />
                            <span>{app.exe_name}</span>
                            <span className="text-[11px] text-zinc-400">
                              PID {app.pid}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {(draft.audio.app_audio_slots ?? []).length === 0 ? (
                  <div className="rounded-lg bg-white/[0.02] p-4 text-xs text-zinc-400 ring-1 ring-white/[0.05]">
                    {t.settings.appAudioEmpty}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(draft.audio.app_audio_slots ?? []).map((slot, idx) => (
                      <div
                        key={slot.id || idx}
                        className="rounded-lg bg-white/[0.025] p-4 ring-1 ring-white/[0.06]"
                      >
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-center">
                          <div className="md:col-span-3">
                            <input
                              type="text"
                              value={slot.label}
                              placeholder={t.settings.appAudioSlotNamePlaceholder}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateDebounced((p) => ({
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    app_audio_slots: (
                                      p.audio.app_audio_slots ?? []
                                    ).map((s, i) =>
                                      i === idx ? { ...s, label: val } : s
                                    ),
                                  },
                                }));
                              }}
                              className="w-full rounded-lg bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 ring-1 ring-white/[0.08] outline-none focus:ring-[var(--accent)]"
                            />
                          </div>
                          <div className="md:col-span-4">
                            <input
                              type="text"
                              value={slot.process_names.join(", ")}
                              placeholder={
                                t.settings.appAudioProcessesPlaceholder
                              }
                              onChange={(e) => {
                                const procs = e.target.value
                                  .split(",")
                                  .map((s) => s.trim())
                                  .filter(Boolean);
                                updateDebounced((p) => ({
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    app_audio_slots: (
                                      p.audio.app_audio_slots ?? []
                                    ).map((s, i) =>
                                      i === idx
                                        ? { ...s, process_names: procs }
                                        : s
                                    ),
                                  },
                                }));
                              }}
                              className="w-full rounded-lg bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 ring-1 ring-white/[0.08] outline-none focus:ring-[var(--accent)]"
                            />
                          </div>
                          <div className="md:col-span-3">
                            <AccentSlider
                              label=""
                              valueBadge={`${Math.round(slot.volume * 100)}%`}
                              min={0}
                              max={5}
                              step={0.05}
                              value={slot.volume}
                              onChange={(v) => {
                                updateDebounced((p) => ({
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    app_audio_slots: (
                                      p.audio.app_audio_slots ?? []
                                    ).map((s, i) =>
                                      i === idx ? { ...s, volume: v } : s
                                    ),
                                  },
                                }));
                              }}
                            />
                          </div>
                          <div className="flex items-center justify-end gap-2 md:col-span-2">
                            <button
                              type="button"
                              onClick={() => {
                                updateImmediate((p) => ({
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    app_audio_slots: (
                                      p.audio.app_audio_slots ?? []
                                    ).map((s, i) =>
                                      i === idx ? { ...s, muted: !s.muted } : s
                                    ),
                                  },
                                }));
                              }}
                              className={`rounded-lg p-2 transition ${
                                slot.muted
                                  ? "bg-rose-500/20 text-rose-400"
                                  : "bg-white/[0.05] text-zinc-300 hover:text-white"
                              }`}
                            >
                              {slot.muted ? (
                                <VolumeX strokeWidth={1.5} className="h-4 w-4" />
                              ) : (
                                <Volume2 strokeWidth={1.5} className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                updateImmediate((p) => ({
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    app_audio_slots: (
                                      p.audio.app_audio_slots ?? []
                                    ).map((s, i) =>
                                      i === idx
                                        ? { ...s, enabled: !s.enabled }
                                        : s
                                    ),
                                  },
                                }));
                              }}
                              className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                                slot.enabled
                                  ? "bg-[rgb(var(--accent-rgb)/0.18)] text-[var(--accent-hover)]"
                                  : "bg-white/[0.05] text-zinc-400"
                              }`}
                            >
                              {slot.enabled ? "ON" : "OFF"}
                            </button>
                            <button
                              type="button"
                              title={t.settings.appAudioRemove}
                              onClick={() => {
                                updateImmediate((p) => ({
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    app_audio_slots: (
                                      p.audio.app_audio_slots ?? []
                                    ).filter((_, i) => i !== idx),
                                  },
                                }));
                              }}
                              className="rounded-lg p-2 text-zinc-400 transition hover:bg-rose-500/20 hover:text-rose-400"
                            >
                              <Trash2 strokeWidth={1.5} className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-3">
                          <ToggleSwitch
                            checked={slot.exclude_from_mix === true}
                            onChange={(next) => {
                              updateImmediate((p) => ({
                                ...p,
                                audio: {
                                  ...p.audio,
                                  app_audio_slots: (
                                    p.audio.app_audio_slots ?? []
                                  ).map((s, i) =>
                                    i === idx
                                      ? { ...s, exclude_from_mix: next }
                                      : s
                                  ),
                                },
                              }));
                            }}
                            label={t.settings.appAudioExcludeFromMix}
                            hint={t.settings.appAudioExcludeFromMixHint}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className={sectionCls}>
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    {t.settings.collapsedTracksTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {t.settings.collapsedTracksDesc}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {collapsedTrackOptions.map((opt) => {
                    const active = (
                      draft.audio.collapsed_timeline_tracks ?? []
                    ).includes(opt.key);
                    return (
                      <ToggleSwitch
                        key={opt.key}
                        checked={active}
                        onChange={(next) =>
                          updateImmediate((p) => {
                            const current =
                              p.audio.collapsed_timeline_tracks ?? [];
                            const nextKeys = next
                              ? Array.from(new Set([...current, opt.key]))
                              : current.filter((k) => k !== opt.key);
                            return {
                              ...p,
                              audio: {
                                ...p.audio,
                                collapsed_timeline_tracks: nextKeys,
                              },
                            };
                          })
                        }
                        label={opt.label}
                      />
                    );
                  })}
                </div>
              </section>

              <section className={sectionCls}>
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-300 ring-1 ring-white/[0.06]">
                    <Mic strokeWidth={1.5} className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      {t.settings.micProcessingTitle}
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      {t.settings.micProcessingDesc}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <ToggleSwitch
                    checked={draft.audio.mic_noise_suppression}
                    onChange={(en) => {
                      updateImmediate((p) => ({
                        ...p,
                        audio: { ...p.audio, mic_noise_suppression: en },
                      }));
                      applyLiveRnnoise(
                        en,
                        draft.audio.mic_noise_suppression_strength,
                        draft.audio.mic_noise_gate_db
                      );
                    }}
                    label={t.settings.rnnoiseLabel}
                    hint={t.settings.rnnoiseHint}
                    tooltip={t.settings.tips.rnnoise}
                  />

                  <div className="flex flex-col justify-center">
                    <AccentSlider
                      label={t.settings.rnnoiseStrength}
                      valueBadge={`${Math.round(
                        draft.audio.mic_noise_suppression_strength * 100
                      )}%`}
                      min={0}
                      max={1}
                      step={0.05}
                      disabled={!draft.audio.mic_noise_suppression}
                      value={draft.audio.mic_noise_suppression_strength}
                      onChange={(val) => {
                        updateDebounced((p) => ({
                          ...p,
                          audio: {
                            ...p.audio,
                            mic_noise_suppression_strength: val,
                          },
                        }));
                        applyLiveRnnoise(
                          draft.audio.mic_noise_suppression,
                          val,
                          draft.audio.mic_noise_gate_db
                        );
                      }}
                    />
                  </div>
                </div>

                <div className="border-t border-white/[0.06] pt-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div>
                      <div className={`${labelTitleCls} flex items-center gap-2`}>
                        <span>{t.settings.micActivationMode}</span>
                        <InfoTooltip text={t.settings.tips.micActivation} />
                      </div>
                      <CustomSelect
                        value={draft.audio.mic_activation_mode.mode}
                        options={micModeOptions}
                        onChange={(mode) => {
                          const prevKey =
                            draft.audio.mic_activation_mode.mode === "always_on"
                              ? "V"
                              : draft.audio.mic_activation_mode.key;
                          const prevDelay =
                            draft.audio.mic_activation_mode.mode === "always_on"
                              ? 150
                              : draft.audio.mic_activation_mode.release_delay_ms;
                          updateImmediate((p) => ({
                            ...p,
                            audio: {
                              ...p.audio,
                              mic_activation_mode:
                                mode === "always_on"
                                  ? { mode: "always_on" }
                                  : mode === "push_to_talk"
                                    ? {
                                        mode: "push_to_talk",
                                        key: prevKey,
                                        release_delay_ms: prevDelay,
                                      }
                                    : {
                                        mode: "push_to_mute",
                                        key: prevKey,
                                        release_delay_ms: prevDelay,
                                      },
                            },
                          }));
                        }}
                        ariaLabel={t.settings.micActivationMode}
                      />
                    </div>

                    {draft.audio.mic_activation_mode.mode !== "always_on" && (
                      <>
                        <label className="block text-xs text-zinc-300">
                          {t.settings.pttKeyLabel}
                          <input
                            type="text"
                            value={draft.audio.mic_activation_mode.key}
                            onKeyDown={(e) => {
                              const combo = keyEventToComboString(e);
                              if (!combo) return;
                              e.preventDefault();
                              updateImmediate((p) => {
                                if (
                                  p.audio.mic_activation_mode.mode ===
                                  "always_on"
                                )
                                  return p;
                                return {
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    mic_activation_mode: {
                                      ...p.audio.mic_activation_mode,
                                      key: combo,
                                    },
                                  },
                                };
                              });
                            }}
                            onChange={(e) => {
                              const v = e.target.value;
                              updateDebounced((p) => {
                                if (
                                  p.audio.mic_activation_mode.mode ===
                                  "always_on"
                                )
                                  return p;
                                return {
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    mic_activation_mode: {
                                      ...p.audio.mic_activation_mode,
                                      key: v,
                                    },
                                  },
                                };
                              });
                            }}
                            className={`${fieldCls} font-mono`}
                          />
                        </label>

                        <div className="flex flex-col justify-center">
                          <AccentSlider
                            label={t.settings.releaseDelayLabel}
                            valueBadge={`${draft.audio.mic_activation_mode.release_delay_ms} ${msUnit}`}
                            min={0}
                            max={1000}
                            step={25}
                            value={
                              draft.audio.mic_activation_mode.release_delay_ms
                            }
                            onChange={(ms) => {
                              updateDebounced((p) => {
                                if (
                                  p.audio.mic_activation_mode.mode ===
                                  "always_on"
                                )
                                  return p;
                                return {
                                  ...p,
                                  audio: {
                                    ...p.audio,
                                    mic_activation_mode: {
                                      ...p.audio.mic_activation_mode,
                                      release_delay_ms: ms,
                                    },
                                  },
                                };
                              });
                            }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <AdvancedAccordion
                  title={t.settings.advancedSettings}
                  hint={t.settings.advancedAudioHint}
                >
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <ToggleSwitch
                      checked={draft.audio.separate_tracks}
                      onChange={(v) =>
                        updateImmediate((p) => ({
                          ...p,
                          audio: { ...p.audio, separate_tracks: v },
                        }))
                      }
                      label={t.settings.separateTracks}
                      tooltip={t.settings.tips.separateTracks}
                    />
                    <ToggleSwitch
                      checked={draft.audio.apply_volumes_to_editor ?? true}
                      onChange={(v) =>
                        updateImmediate((p) => ({
                          ...p,
                          audio: { ...p.audio, apply_volumes_to_editor: v },
                        }))
                      }
                      label={t.settings.applyVolumesToEditor}
                      tooltip={t.settings.tips.applyVolumesToEditor}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <ToggleSwitch
                      checked={draft.audio.mic_soft_limiter}
                      onChange={(v) =>
                        updateImmediate((p) => ({
                          ...p,
                          audio: { ...p.audio, mic_soft_limiter: v },
                        }))
                      }
                      label={t.settings.softLimiterLabel}
                      hint={t.settings.softLimiterHint}
                    />

                    <div className="space-y-3">
                      <ToggleSwitch
                        checked={draft.audio.mic_noise_gate_db !== null}
                        onChange={(en) => {
                          const gate = en ? -50 : null;
                          updateImmediate((p) => ({
                            ...p,
                            audio: { ...p.audio, mic_noise_gate_db: gate },
                          }));
                          applyLiveRnnoise(
                            draft.audio.mic_noise_suppression,
                            draft.audio.mic_noise_suppression_strength,
                            gate
                          );
                        }}
                        label={t.settings.noiseGateTitle(
                          draft.audio.mic_noise_gate_db !== null
                            ? `${draft.audio.mic_noise_gate_db} dBFS`
                            : t.settings.disabledOption
                        )}
                        tooltip={t.settings.tips.noiseGate}
                      />
                      {draft.audio.mic_noise_gate_db !== null && (
                        <AccentSlider
                          valueBadge={`${draft.audio.mic_noise_gate_db} dBFS`}
                          min={-80}
                          max={-20}
                          step={1}
                          value={draft.audio.mic_noise_gate_db}
                          onChange={(g) => {
                            updateDebounced((p) => ({
                              ...p,
                              audio: { ...p.audio, mic_noise_gate_db: g },
                            }));
                            applyLiveRnnoise(
                              draft.audio.mic_noise_suppression,
                              draft.audio.mic_noise_suppression_strength,
                              g
                            );
                          }}
                        />
                      )}
                    </div>
                  </div>
                </AdvancedAccordion>
              </section>
            </>
  );
}
