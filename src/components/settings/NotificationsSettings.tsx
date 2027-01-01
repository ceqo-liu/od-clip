import { FolderOpen, Volume2 } from "lucide-react";
import { api } from "../../api";
import { useI18n } from "../../i18n";
import type {
  AppSettings,
  NotificationSoundEntry,
  SoundNotificationKind,
  VideoOverlayMode,
} from "../../types";
import { AccentSlider } from "../AccentSlider";
import { CustomSelect, type SelectOption } from "../CustomSelect";
import { InfoTooltip } from "../InfoTooltip";
import {
  ToggleSwitch,
  actionChipBtn,
  labelTitleCls,
  sectionCls,
  type SettingsUpdater,
} from "./controls";

interface NotificationsSettingsProps {
  draft: AppSettings;
  updateImmediate: SettingsUpdater;
  updateDebounced: SettingsUpdater;
  updateSoundEntry: (
    key: keyof AppSettings["notifications"]["sounds"],
    updater: (prev: NotificationSoundEntry) => NotificationSoundEntry
  ) => void;
  handleTestSound: (kind: SoundNotificationKind) => Promise<void>;
  soundKindOptions: SelectOption[];
  soundPresetOptionsFor: (kind: SoundNotificationKind) => SelectOption[];
  normalizePresetValueForKind: (
    kind: SoundNotificationKind,
    raw: string
  ) => string;
  defaultPresetForKind: (kind: SoundNotificationKind) => string;
}

export function NotificationsSettings(props: NotificationsSettingsProps) {
  const { t } = useI18n();
  const {
    draft,
    updateImmediate,
    updateDebounced,
    updateSoundEntry,
    handleTestSound,
    soundKindOptions,
    soundPresetOptionsFor,
    normalizePresetValueForKind,
    defaultPresetForKind,
  } = props;
  return (
            <>
              <section className={sectionCls}>
                <h2 className="text-sm font-semibold text-white">
                  {t.settings.overlayAndSoundTitle}
                </h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <ToggleSwitch
                    checked={draft.notifications.overlay_toast_enabled}
                    onChange={(v) =>
                      updateImmediate((p) => ({
                        ...p,
                        notifications: {
                          ...p.notifications,
                          overlay_toast_enabled: v,
                        },
                      }))
                    }
                    label={t.settings.toastOverlayLabel}
                    hint={t.settings.toastOverlayHint}
                    tooltip={t.settings.tips.toastOverlay}
                  />

                  <ToggleSwitch
                    checked={draft.notifications.sound_enabled}
                    onChange={(v) =>
                      updateImmediate((p) => ({
                        ...p,
                        notifications: {
                          ...p.notifications,
                          sound_enabled: v,
                        },
                      }))
                    }
                    label={t.settings.rodioSoundLabel}
                    hint={t.settings.rodioSoundHint}
                    tooltip={t.settings.tips.soundMaster}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <AccentSlider
                    label={t.settings.masterNotifVolume}
                    valueBadge={`${Math.round(
                      draft.notifications.sound_volume * 100
                    )}%`}
                    min={0}
                    max={1}
                    step={0.05}
                    value={draft.notifications.sound_volume}
                    onChange={(val) =>
                      updateDebounced((p) => ({
                        ...p,
                        notifications: {
                          ...p.notifications,
                          sound_volume: val,
                        },
                      }))
                    }
                  />

                  <AccentSlider
                    label={t.settings.toastDurationLabel}
                    valueBadge={`${(
                      draft.notifications.overlay_duration_ms / 1000
                    ).toFixed(1)} ${t.secWord}`}
                    min={1000}
                    max={8000}
                    step={250}
                    value={draft.notifications.overlay_duration_ms}
                    onChange={(val) =>
                      updateDebounced((p) => ({
                        ...p,
                        notifications: {
                          ...p.notifications,
                          overlay_duration_ms: val,
                        },
                      }))
                    }
                  />
                </div>
              </section>

              <section className={sectionCls}>
                <h2 className="text-sm font-semibold text-white">
                  {t.settings.videoOverlayTitle}
                </h2>
                <ToggleSwitch
                  checked={draft.video_overlay_enabled}
                  onChange={(v) =>
                    updateImmediate((p) => ({
                      ...p,
                      video_overlay_enabled: v,
                    }))
                  }
                  label={t.settings.videoOverlayLabel}
                  hint={t.settings.videoOverlayHint}
                />
                <div>
                  <div className={labelTitleCls}>
                    {t.settings.videoOverlayModeLabel}
                  </div>
                  <CustomSelect
                    value={draft.video_overlay_mode}
                    options={[
                      {
                        value: "keyboard",
                        label: t.settings.videoOverlayKeyboard,
                      },
                      {
                        value: "mouse",
                        label: t.settings.videoOverlayMouse,
                      },
                      {
                        value: "keyboard_mouse",
                        label: t.settings.videoOverlayKeyboardMouse,
                      },
                    ]}
                    onChange={(val) =>
                      updateImmediate((p) => ({
                        ...p,
                        video_overlay_mode: val as VideoOverlayMode,
                      }))
                    }
                    ariaLabel={t.settings.videoOverlayModeLabel}
                    disabled={!draft.video_overlay_enabled}
                  />
                </div>
              </section>

              <section className={sectionCls}>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    {t.settings.eventSoundsTitle}
                  </h2>
                  <InfoTooltip text={t.settings.tips.soundEvents} />
                </div>
                <div className="space-y-3">
                  {(
                    [
                      ["clip_saved", t.settings.evClipSaved],
                      ["recording_started", t.settings.evRecStarted],
                      ["recording_stopped", t.settings.evRecStopped],
                      ["marker_added", t.settings.evMarkerAdded],
                    ] as [SoundNotificationKind, string][]
                  ).map(([kind, label]) => {
                    const entry = draft.notifications.sounds[kind];
                    const presetOpts = soundPresetOptionsFor(kind);
                    const normalizedPreset =
                      entry.source.kind === "preset"
                        ? normalizePresetValueForKind(kind, entry.source.value)
                        : defaultPresetForKind(kind);
                    return (
                      <div
                        key={kind}
                        className="rounded-lg bg-white/[0.025] p-3 ring-1 ring-white/[0.06]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="text-xs font-semibold text-white">
                            {label}
                          </span>
                          <div className="flex flex-wrap items-center gap-3">
                            <CustomSelect
                              value={entry.source.kind}
                              options={soundKindOptions}
                              onChange={(k) =>
                                updateSoundEntry(kind, (prev) => ({
                                  ...prev,
                                  source:
                                    k === "preset"
                                      ? {
                                          kind: "preset",
                                          value: defaultPresetForKind(kind),
                                        }
                                      : k === "custom_file"
                                        ? { kind: "custom_file", value: "" }
                                        : { kind: "silent" },
                                }))
                              }
                              className="w-44"
                              menuMinWidth={175}
                              ariaLabel={label}
                            />

                            {entry.source.kind === "preset" && (
                              <CustomSelect
                                value={normalizedPreset}
                                options={presetOpts}
                                onChange={(val) =>
                                  updateSoundEntry(kind, (prev) => ({
                                    ...prev,
                                    source: { kind: "preset", value: val },
                                  }))
                                }
                                className="w-56"
                                menuMinWidth={220}
                                ariaLabel={label}
                              />
                            )}

                            {entry.source.kind === "custom_file" && (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={entry.source.value}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateSoundEntry(kind, (prev) => ({
                                      ...prev,
                                      source: {
                                        kind: "custom_file",
                                        value: val,
                                      },
                                    }));
                                  }}
                                  placeholder="C:\Sounds\notify.wav"
                                  className="w-44 rounded-lg bg-black/35 px-3 py-2 font-mono tabular-nums text-xs text-white ring-1 ring-white/[0.08] outline-none focus:ring-[var(--accent)]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    void api
                                      .pickAudioFile()
                                      .then((picked) => {
                                        if (picked) {
                                          updateSoundEntry(kind, (prev) => ({
                                            ...prev,
                                            source: {
                                              kind: "custom_file",
                                              value: picked,
                                            },
                                          }));
                                        }
                                      })
                                      .catch(() => {});
                                  }}
                                  className={actionChipBtn}
                                >
                                  <FolderOpen strokeWidth={1.5} className="h-4 w-4" />
                                  {t.settings.browseSoundFileBtn}
                                </button>
                              </div>
                            )}

                            <AccentSlider className="w-32"
                              min={0}
                              max={1}
                              step={0.05}
                              value={entry.volume}
                              valueBadge={`${Math.round(entry.volume * 100)}%`}
                              onChange={(vol) =>
                                updateSoundEntry(kind, (prev) => ({
                                  ...prev,
                                  volume: vol,
                                }))
                              }
                            />

                            <button
                              type="button"
                              onClick={() => void handleTestSound(kind)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[rgb(var(--accent-rgb)/0.16)] px-3 py-2 text-xs font-medium text-[var(--accent-hover)] ring-1 ring-[rgb(var(--accent-rgb)/0.32)] transition-colors hover:bg-[var(--accent)] hover:text-white"
                            >
                              <Volume2 strokeWidth={1.5} className="h-4 w-4" />
                              {t.settings.testSoundBtn}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
  );
}
