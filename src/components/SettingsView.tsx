import { useCallback, useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import {
  Bell,
  Check,
  CheckCircle2,
  Database,
  Download,
  Gamepad2,
  HardDrive,
  Keyboard,
  Mic,
  Monitor,
  Palette,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type {
  ActiveAudioAppInfo,
  AppLanguage,
  AppSettings,
  AppTheme,
  AudioDeviceInfo,
  UpdateInfo,
  CacheCleanupMode,
  CaptureTarget,
  CustomThemeColors,
  EditorCacheStats,
  GpuVendorPreference,
  PlatformInfo,
  MonitorInfo,
  NotificationSoundEntry,
  RateControlMode,
  ResolutionPreset,
  SoundNotificationKind,
  UiCornerRadius,
  UiDensity,
  UiScrollbarWidth,
  UiSettings,
  UiSidebarMode,
  VideoCodec,
  WindowInfo,
} from "../types";
import {
  captureTargetKey,
  formatBytes,
  trackDisplayName,
} from "../utils/format";
import {
  DEFAULT_CUSTOM_THEME,
  DEFAULT_UI_SETTINGS,
  THEME_PRESETS,
  isValidHex,
  normalizeCustomColors,
} from "../utils/theme";
import { AccentSlider } from "./AccentSlider";
import { CustomSelect, type SelectOption } from "./CustomSelect";
import { InfoTooltip } from "./InfoTooltip";
import { MarkdownView } from "./MarkdownView";
import { AudioSettings } from "./settings/AudioSettings";
import { NotificationsSettings } from "./settings/NotificationsSettings";
import {
  AdvancedAccordion,
  ExeListEditor,
  SegmentedControl,
  ToggleSwitch,
  actionChipBtn,
  fieldCls,
  keyEventToComboString,
  labelTitleCls,
  sectionCls,
} from "./settings/controls";

type SettingsTab =
  | "capture"
  | "audio"
  | "notifications"
  | "appearance"
  | "hotkeys_storage"
  | "system";

interface SettingsViewProps {
  settings: AppSettings;
  monitors: MonitorInfo[];
  windows: WindowInfo[];
  onRefreshSources: () => Promise<void>;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onPreviewTheme: (theme: AppTheme | null) => void;
  onPreviewCustomTheme: (colors: CustomThemeColors | null) => void;
  onPreviewUi: (ui: UiSettings | null) => void;
  onChangeLanguageInstant: (lang: AppLanguage) => void;
  onOpenFolder: () => void;
  onNotify: (
    title: string,
    message: string,
    variant?: "success" | "error" | "info"
  ) => void;
}


export function SettingsView({
  settings,
  monitors,
  windows,
  onRefreshSources,
  onSaveSettings,
  onPreviewTheme,
  onPreviewCustomTheme,
  onPreviewUi,
  onChangeLanguageInstant,
  onOpenFolder,
  onNotify,
}: SettingsViewProps) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<SettingsTab>("capture");
  const [draft, setDraft] = useState<AppSettings>(() =>
    structuredClone(settings)
  );
  const [hexInputs, setHexInputs] = useState<CustomThemeColors>(() =>
    normalizeCustomColors(settings.custom_theme)
  );
  const prevSettingsRef = useRef<AppSettings>(settings);
  const latestDraftRef = useRef<AppSettings>(draft);
  const onSaveRef = useRef(onSaveSettings);
  const onNotifyRef = useRef(onNotify);
  const saveErrorTitleRef = useRef(t.settings.saveErrorTitle);
  onSaveRef.current = onSaveSettings;
  onNotifyRef.current = onNotify;
  saveErrorTitleRef.current = t.settings.saveErrorTitle;

  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const savedBadgeTimerRef = useRef<number | null>(null);
  const pendingDebouncedSaveRef = useRef(false);
  const inFlightSaveCountRef = useRef(0);
  const mountedRef = useRef(true);

  const [outDevices, setOutDevices] = useState<AudioDeviceInfo[]>([]);
  const [inDevices, setInDevices] = useState<AudioDeviceInfo[]>([]);
  const [platformInfo, setPlatformInfo] = useState<PlatformInfo | null>(null);
  const isLinux = platformInfo?.os === "linux";
  const [capturingKeyField, setCapturingKeyField] = useState<string | null>(
    null
  );

  useEffect(() => {
    void api
      .getPlatformInfo()
      .then(setPlatformInfo)
      .catch(() => {});
  }, []);

  const [cacheStats, setCacheStats] = useState<EditorCacheStats>({
    temp_bytes: 0,
    temp_file_count: 0,
    metadata_bytes: 0,
    metadata_file_count: 0,
  });
  const [clearingCache, setClearingCache] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);

  // Live microphone level tester state
  const [micTesting, setMicTesting] = useState(false);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);
  const micPollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const prev = prevSettingsRef.current;
    prevSettingsRef.current = settings;
    if (
      inFlightSaveCountRef.current > 0 ||
      pendingDebouncedSaveRef.current ||
      JSON.stringify(prev) === JSON.stringify(settings)
    ) {
      return;
    }

    const cloned = structuredClone(settings);
    latestDraftRef.current = cloned;
    setDraft(cloned);
    setHexInputs(normalizeCustomColors(settings.custom_theme));
  }, [settings]);

  // Restore saved theme if user exits Settings without saving a previewed theme.
  useEffect(() => {
    return () => {
      onPreviewTheme(null);
      onPreviewCustomTheme(null);
      onPreviewUi(null);
    };
  }, [onPreviewCustomTheme, onPreviewTheme, onPreviewUi]);

  const refreshCacheStats = useCallback(async () => {
    try {
      const stats = await api.getEditorCacheStats();
      setCacheStats(stats);
    } catch {
      // Non-critical background readout
    }
  }, []);

  useEffect(() => {
    void refreshCacheStats();
  }, [refreshCacheStats]);

  const [activeAudioApps, setActiveAudioApps] = useState<ActiveAudioAppInfo[]>(
    []
  );
  const [appPickerOpen, setAppPickerOpen] = useState(false);
  const [loadingAudioApps, setLoadingAudioApps] = useState(false);

  const loadActiveAudioApps = useCallback(async () => {
    setLoadingAudioApps(true);
    try {
      const apps = await api.listActiveAudioApps();
      setActiveAudioApps(apps);
      setAppPickerOpen(true);
    } catch {
      setActiveAudioApps([]);
      setAppPickerOpen(true);
    } finally {
      setLoadingAudioApps(false);
    }
  }, []);

  const stopMicTester = () => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micPollTimerRef.current !== null) {
      window.clearInterval(micPollTimerRef.current);
      micPollTimerRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      void micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    setMicTesting(false);
    setMicLevelPct(0);
  };

  useEffect(() => {
    return () => stopMicTester();
  }, []);

  const startLinuxMicPoll = () => {
    setMicTesting(true);
    let busy = false;
    const pollOnce = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const lvl = await api.pollLinuxMicLevel();
        setMicLevelPct(Math.min(100, Math.max(0, Math.round(lvl))));
      } catch {
        // ignore transient poll errors
      } finally {
        busy = false;
      }
    };
    void pollOnce();
    // Each sample spawns `parec`; 300 ms is smooth enough and cuts process churn in half.
    micPollTimerRef.current = window.setInterval(() => {
      void pollOnce();
    }, 300);
  };

  const toggleMicTester = async () => {
    if (micTesting) {
      stopMicTester();
      return;
    }
    if (isLinux) {
      startLinuxMicPoll();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);

      micStreamRef.current = stream;
      micCtxRef.current = ctx;
      setMicTesting(true);

      const buf = new Uint8Array(analyser.frequencyBinCount);
      const update = () => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i += 1) {
          const v = Math.abs(buf[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        setMicLevelPct(Math.min(100, Math.round(peak * 180)));
        micRafRef.current = requestAnimationFrame(update);
      };
      update();
    } catch (err) {
      if (String(err).includes("NotAllowedError")) {
        startLinuxMicPoll();
        return;
      }
      onNotify(t.settings.micTesterUnavailable, String(err), "info");
    }
  };

  const loadAudioDevices = useCallback(async () => {
    try {
      const [outs, ins] = await Promise.all([
        api.listAudioOutputDevices(),
        api.listAudioInputDevices(),
      ]);
      setOutDevices(outs);
      setInDevices(ins);
    } catch (err) {
      onNotify(t.settings.audioDevicesError, String(err), "error");
    }
  }, [onNotify, t.settings.audioDevicesError]);

  useEffect(() => {
    void loadAudioDevices();
  }, [loadAudioDevices]);

  const executeSave = useCallback((next: AppSettings) => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingDebouncedSaveRef.current = false;
    inFlightSaveCountRef.current += 1;
    if (mountedRef.current) {
      setSaving(true);
    }
    void onSaveRef
      .current(next)
      .then(() => {
        if (!mountedRef.current) return;
        setJustSaved(true);
        if (savedBadgeTimerRef.current !== null) {
          window.clearTimeout(savedBadgeTimerRef.current);
        }
        savedBadgeTimerRef.current = window.setTimeout(() => {
          savedBadgeTimerRef.current = null;
          if (mountedRef.current) setJustSaved(false);
        }, 2200);
      })
      .catch((err) => {
        if (mountedRef.current) setJustSaved(false);
        onNotifyRef.current(saveErrorTitleRef.current, String(err), "error");
      })
      .finally(() => {
        inFlightSaveCountRef.current = Math.max(
          0,
          inFlightSaveCountRef.current - 1
        );
        if (mountedRef.current) {
          setSaving(inFlightSaveCountRef.current > 0);
        }
      });
  }, []);

  const updateImmediate = useCallback(
    (updater: (prev: AppSettings) => AppSettings) => {
      const next = updater(latestDraftRef.current);
      latestDraftRef.current = next;
      setDraft(next);
      executeSave(next);
    },
    [executeSave]
  );

  const updateDebounced = useCallback(
    (updater: (prev: AppSettings) => AppSettings) => {
      const next = updater(latestDraftRef.current);
      latestDraftRef.current = next;
      setDraft(next);
      pendingDebouncedSaveRef.current = true;
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
      autoSaveTimerRef.current = window.setTimeout(() => {
        autoSaveTimerRef.current = null;
        executeSave(latestDraftRef.current);
      }, 220);
    },
    [executeSave]
  );

  // Flush any pending debounced slider/input change when leaving Settings.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (savedBadgeTimerRef.current !== null) {
        window.clearTimeout(savedBadgeTimerRef.current);
        savedBadgeTimerRef.current = null;
      }
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (pendingDebouncedSaveRef.current) {
        pendingDebouncedSaveRef.current = false;
        void onSaveRef.current(latestDraftRef.current).catch((err) => {
          onNotifyRef.current(saveErrorTitleRef.current, String(err), "error");
        });
      }
    };
  }, []);

  const handleSelectLanguage = (nextLang: AppLanguage) => {
    updateImmediate((p) => ({ ...p, language: nextLang }));
    onChangeLanguageInstant(nextLang);
  };

  const handleCustomColorInput = (
    field: keyof CustomThemeColors,
    rawValue: string
  ) => {
    setHexInputs((prev) => ({ ...prev, [field]: rawValue }));
    if (isValidHex(rawValue)) {
      const cleanHex = rawValue.trim().toUpperCase();
      setHexInputs((prev) => ({ ...prev, [field]: cleanHex }));
      const nextCustom = normalizeCustomColors({
        ...latestDraftRef.current.custom_theme,
        [field]: cleanHex,
      });
      updateDebounced((p) => ({
        ...p,
        theme: "custom",
        custom_theme: nextCustom,
      }));
      onPreviewTheme("custom");
      onPreviewCustomTheme(nextCustom);
    }
  };

  const handleResetCustomTheme = () => {
    const reset = { ...DEFAULT_CUSTOM_THEME };
    setHexInputs(reset);
    updateImmediate((p) => ({
      ...p,
      theme: "custom",
      custom_theme: reset,
    }));
    onPreviewTheme("custom");
    onPreviewCustomTheme(reset);
  };

  const applyLiveVolumes = (
    gameVol: number,
    micVol: number,
    secVol: number
  ) => {
    void api
      .sendRecorderCommand({
        cmd: "set_audio_volumes",
        game_volume: gameVol,
        mic_volume: micVol,
        secondary_volume: secVol,
      })
      .catch(() => {});
  };

  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [appVersion, setAppVersion] = useState<string>("");
  const [supportedCodecs, setSupportedCodecs] = useState<VideoCodec[]>([
    "h264",
    "hevc",
    "av1",
  ]);

  useEffect(() => {
    getVersion()
      .then((v) => setAppVersion(v))
      .catch(() => {});
    api
      .getSupportedCodecs()
      .then((codecs) => {
        if (Array.isArray(codecs) && codecs.length > 0) {
          setSupportedCodecs(codecs);
        }
      })
      .catch(() => {});
  }, []);

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setUpdateError(null);
    try {
      const info = await api.checkForUpdates();
      setUpdateInfo(info);
      if (info.has_update) {
        onNotify(
          t.settings.updatesTitle,
          `${t.settings.updateAvailable} v${info.latest_version}`,
          "info"
        );
      } else {
        onNotify(
          t.settings.updatesTitle,
          `${t.settings.upToDate} (v${info.latest_version})`,
          "success"
        );
      }
    } catch (err) {
      const message = String(err);
      setUpdateError(message);
      onNotify(t.settings.updatesTitle, message, "error");
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.download_url) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    try {
      await api.downloadAndInstallUpdate(
        updateInfo.download_url,
        updateInfo.installer_name
      );
    } catch (err) {
      const message = String(err);
      setUpdateError(message);
      onNotify(t.settings.updatesTitle, message, "error");
      setInstallingUpdate(false);
    }
  };

  const applyLiveRnnoise = (
    enabled: boolean,
    strength: number,
    gateDb: number | null
  ) => {
    void api
      .sendRecorderCommand({
        cmd: "set_mic_noise_suppression",
        enabled,
        strength,
        noise_gate_db: gateDb,
      })
      .catch(() => {});
  };

  const handleTestSound = async (kind: SoundNotificationKind) => {
    try {
      await onSaveSettings(draft);
      await api.playTestSound(kind);
    } catch (err) {
      onNotify(t.settings.testSoundError, String(err), "error");
    }
  };

  const handleCleanupNow = async () => {
    try {
      await onSaveSettings(draft);
      const [deleted, freed] = await api.runStorageCleanupNow();
      onNotify(
        t.settings.diskCleanedTitle,
        t.settings.diskCleanedMsg(deleted, formatBytes(freed, lang)),
        "info"
      );
    } catch (err) {
      onNotify(t.settings.diskCleanError, String(err), "error");
    }
  };

  const handleEmptyTrashNow = async () => {
    setEmptyingTrash(true);
    try {
      const [deleted, freed] = await api.emptyClipTrashNow();
      onNotify(
        t.settings.trashEmptiedTitle,
        t.settings.trashEmptiedMsg(deleted, formatBytes(freed, lang)),
        deleted > 0 ? "success" : "info"
      );
    } catch (err) {
      onNotify(t.settings.trashEmptyError, String(err), "error");
    } finally {
      setEmptyingTrash(false);
    }
  };

  const handleClearEditorCacheNow = async () => {
    setClearingCache(true);
    try {
      const [deleted, freed] = await api.clearEditorCacheNow();
      await refreshCacheStats();
      onNotify(
        t.settings.cacheClearedTitle,
        t.settings.cacheClearedMsg(deleted, formatBytes(freed, lang)),
        "success"
      );
    } catch (err) {
      onNotify(t.settings.cacheClearError, String(err), "error");
    } finally {
      setClearingCache(false);
    }
  };

  const targetOptions: { key: string; label: string; target: CaptureTarget }[] =
    [
      {
        key: "auto_game",
        label: t.topBar.autoGame,
        target: { kind: "auto_game" },
      },
      ...monitors.map((m) => ({
        key: `monitor:${m.monitor_id}`,
        label: t.topBar.monitorPrefix(
          `${m.name}${
            m.is_primary && !/primary|основной/i.test(m.name)
              ? t.topBar.monitorPrimarySuffix
              : ""
          }`
        ),
        target: {
          kind: "monitor",
          monitor_id: m.monitor_id,
          name: m.name,
        } as CaptureTarget,
      })),
      ...windows.map((w) => ({
        key: `window:${w.hwnd}`,
        label: t.topBar.windowPrefix(w.process_name, w.title),
        target: {
          kind: "specific_window",
          hwnd: w.hwnd,
          process_name: w.process_name,
          title: w.title,
        } as CaptureTarget,
      })),
    ];
  const draftTargetKey = captureTargetKey(draft.capture.target);
  if (!targetOptions.some((o) => o.key === draftTargetKey)) {
    if (draft.capture.target.kind === "monitor") {
      targetOptions.push({
        key: draftTargetKey,
        label: t.topBar.monitorPrefix(draft.capture.target.name),
        target: draft.capture.target,
      });
    } else if (draft.capture.target.kind === "specific_window") {
      targetOptions.push({
        key: draftTargetKey,
        label: t.topBar.windowPrefix(
          draft.capture.target.process_name,
          draft.capture.target.title
        ),
        target: draft.capture.target,
      });
    }
  }

  const updateSoundEntry = (
    key: keyof AppSettings["notifications"]["sounds"],
    updater: (prev: NotificationSoundEntry) => NotificationSoundEntry
  ) => {
    updateImmediate((prev) => ({
      ...prev,
      notifications: {
        ...prev.notifications,
        sounds: {
          ...prev.notifications.sounds,
          [key]: updater(prev.notifications.sounds[key]),
        },
      },
    }));
  };

  const renderHotkeyInput = (
    fieldId: string,
    label: string,
    value: string,
    onChangeVal: (val: string) => void
  ) => {
    const isRecording = capturingKeyField === fieldId;
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.025] px-4 py-3 ring-1 ring-white/[0.06]">
        <span className="text-xs font-medium text-zinc-200">{label}</span>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={isRecording ? t.settings.pressKey : value}
            readOnly={isRecording}
            onKeyDown={(e) => {
              if (!isRecording) return;
              e.preventDefault();
              if (e.key === "Escape") {
                setCapturingKeyField(null);
                return;
              }
              const combo = keyEventToComboString(e);
              if (combo) {
                onChangeVal(combo);
                setCapturingKeyField(null);
              }
            }}
            onChange={(e) => {
              if (!isRecording) onChangeVal(e.target.value);
            }}
            onBlur={() => {
              if (isRecording) setCapturingKeyField(null);
            }}
            className={`w-40 rounded-lg px-3 py-2 text-center font-mono tabular-nums text-xs ring-1 outline-none ${
              isRecording
                ? "bg-[rgb(var(--accent-rgb)/0.2)] text-white ring-[var(--accent)]"
                : "bg-black/35 text-white ring-white/[0.08]"
            }`}
          />
          <button
            type="button"
            onClick={() => setCapturingKeyField(isRecording ? null : fieldId)}
            className="rounded-lg bg-white/[0.06] px-3 py-2 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.12] hover:text-white"
          >
            {isRecording ? t.settings.cancelBtn : t.settings.assignBtn}
          </button>
        </div>
      </div>
    );
  };


  // SelectOption lists
  const captureSourceSelectOptions: SelectOption[] = targetOptions.map((o) => ({
    value: o.key,
    label: o.label,
  }));

  const av1Supported = supportedCodecs.includes("av1");

  const gpuOptions: SelectOption[] = [
    { value: "auto", label: t.settings.gpuAuto },
    { value: "nvidia_nvenc", label: t.settings.gpuNvenc },
    { value: "amd_amf", label: t.settings.gpuAmf },
    { value: "intel_qsv", label: t.settings.gpuQsv },
    { value: "software_fallback", label: t.settings.gpuSoft },
  ];

  const rateControlOptions: SelectOption[] = [
    { value: "vbr", label: t.settings.rcVbr },
    { value: "cbr", label: t.settings.rcCbr },
  ];

  const gameAudioOptions: SelectOption[] = [
    { value: "default_device", label: t.settings.gameAudioDefault },
    { value: "game_process_only", label: t.settings.gameAudioProcess },
    ...outDevices.map((d) => ({
      value: `spec:${d.id}`,
      label: `${d.is_default ? "[Default] " : ""}${d.name}`,
    })),
  ];

  const secondaryAudioOptions: SelectOption[] = [
    { value: "", label: t.settings.disabledOption },
    ...outDevices.map((d) => ({
      value: d.id,
      label: d.name,
    })),
  ];

  const micDeviceOptions: SelectOption[] = [
    { value: "none", label: t.settings.micNone },
    { value: "default", label: t.settings.micDefault },
    ...inDevices.map((d) => ({
      value: `spec:${d.id}`,
      label: `${d.is_default ? "[Default] " : ""}${d.name}`,
    })),
  ];

  const micModeOptions: SelectOption[] = [
    { value: "always_on", label: t.settings.micAlwaysOn },
    { value: "push_to_talk", label: t.settings.micPtt },
    { value: "push_to_mute", label: t.settings.micPtm },
  ];

  const soundKindOptions: SelectOption[] = [
    { value: "preset", label: t.settings.soundPresetOpt },
    { value: "custom_file", label: t.settings.soundCustomOpt },
    { value: "silent", label: t.settings.soundSilentOpt },
  ];

  const defaultPresetForKind = (kind: SoundNotificationKind): string => {
    switch (kind) {
      case "clip_saved":
        return "clip_crystal";
      case "recording_started":
        return "start_double";
      case "recording_stopped":
        return "stop_double";
      case "marker_added":
        return "marker_tick";
    }
  };

  const normalizePresetValueForKind = (
    kind: SoundNotificationKind,
    raw: string
  ): string => {
    const low = raw.trim().toLowerCase();
    if (kind === "clip_saved" && low === "chime") return "clip_crystal";
    if (kind === "recording_started" && low === "start") return "start_double";
    if (kind === "recording_stopped" && low === "stop") return "stop_double";
    if (kind === "marker_added" && low === "tick") return "marker_tick";
    return raw;
  };

  const soundPresetOptionsFor = (kind: SoundNotificationKind): SelectOption[] => {
    switch (kind) {
      case "clip_saved":
        return [
          { value: "clip_crystal", label: t.settings.presetClipCrystal },
          { value: "clip_medal", label: t.settings.presetClipMedal },
          { value: "clip_bell", label: t.settings.presetClipBell },
          { value: "clip_studio", label: t.settings.presetClipStudio },
        ];
      case "recording_started":
        return [
          { value: "start_double", label: t.settings.presetStartDouble },
          { value: "start_synth", label: t.settings.presetStartSynth },
          { value: "start_click", label: t.settings.presetStartClick },
        ];
      case "recording_stopped":
        return [
          { value: "stop_double", label: t.settings.presetStopDouble },
          { value: "stop_synth", label: t.settings.presetStopSynth },
          { value: "stop_click", label: t.settings.presetStopClick },
        ];
      case "marker_added":
        return [
          { value: "marker_tick", label: t.settings.presetMarkerTick },
          { value: "marker_wood", label: t.settings.presetMarkerWood },
          { value: "marker_pulse", label: t.settings.presetMarkerPulse },
        ];
    }
  };

  const msUnit = "ms";
  const minShortUnit = "m";
  const customPreviewColors = normalizeCustomColors(draft.custom_theme);
  const currentUi: UiSettings = draft.ui ?? DEFAULT_UI_SETTINGS;

  const updateUiSetting = (patch: Partial<UiSettings>) => {
    const nextUi: UiSettings = { ...currentUi, ...patch };
    updateImmediate((p) => ({ ...p, ui: nextUi }));
    onPreviewUi(nextUi);
  };

  const customColorFields: {
    key: keyof CustomThemeColors;
    label: string;
  }[] = [
    { key: "bg_app", label: t.settings.colorBgApp },
    { key: "bg_sidebar", label: t.settings.colorBgSidebar },
    { key: "bg_panel", label: t.settings.colorBgPanel },
    { key: "border_color", label: t.settings.colorBorder },
    { key: "accent", label: t.settings.colorAccent },
    { key: "text_primary", label: t.settings.colorTextPrimary },
    { key: "text_secondary", label: t.settings.colorTextSecondary },
  ];

  const collapsedTrackOptions = [
    { key: "audio_game", label: trackDisplayName("audio_game", "", lang) },
    { key: "audio_mic", label: trackDisplayName("audio_mic", "", lang) },
    {
      key: "audio_secondary",
      label: trackDisplayName("audio_secondary", "", lang),
    },
    ...(draft.audio.app_audio_slots ?? []).map((slot, idx) => ({
      key: `audio_app_${idx}`,
      label:
        slot.label.trim() ||
        trackDisplayName({ audio_app: idx }, `App ${idx + 1}`, lang),
    })),
  ];

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-app)]">
      {/* Header with Quick Language Toggle & Quiet Auto-Save Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] bg-[var(--bg-panel)] px-6 py-4">
        <div>
          <h1 className="text-lg font-semibold text-white">
            {t.settings.title}
          </h1>
          <p className="text-xs text-zinc-400">
            {platformInfo
              ? t.settings.subtitleWithPath(platformInfo.settings_path)
              : t.settings.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Compact RU / EN pill */}
          <div className="inline-flex items-center rounded-lg bg-white/[0.04] p-0.5 ring-1 ring-white/[0.07]">
            {(["id", "en"] as AppLanguage[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => handleSelectLanguage(code)}
                className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                  lang === code
                    ? "bg-[var(--accent)] text-white"
                    : "text-zinc-400 hover:text-white"
                }`}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-1 text-[11px] font-medium tabular-nums ring-1 transition-colors ${
              saving
                ? "bg-white/[0.06] text-zinc-300 ring-white/[0.1]"
                : "bg-emerald-500/10 text-emerald-300/90 ring-emerald-500/20"
            }`}
          >
            <CheckCircle2 strokeWidth={1.5} className="h-4 w-4" />
            {saving
              ? t.settings.saving
              : justSaved
                ? t.settings.savedPill
                : t.settings.applied}
          </span>
        </div>
      </div>

      {/* Category tabs in exact required order */}
      <div className="flex flex-wrap gap-2 border-b border-white/[0.06] bg-[var(--bg-panel)] px-6 py-3">
        {(
          [
            ["capture", t.settings.tabCapture, Monitor],
            ["audio", t.settings.tabAudio, Mic],
            ["notifications", t.settings.tabNotifications, Bell],
            ["appearance", t.settings.tabAppearance, Palette],
            ["hotkeys_storage", t.settings.tabHotkeysStorage, HardDrive],
            ["system", t.settings.tabSystem, Download],
          ] as [SettingsTab, string, typeof Monitor][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition duration-150 active:scale-[0.98] ${
              tab === id
                ? "bg-[rgb(var(--accent-rgb)/0.18)] text-[var(--accent-hover)] ring-1 ring-[rgb(var(--accent-rgb)/0.4)]"
                : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
            }`}
          >
            <Icon strokeWidth={1.5} className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Settings Content */}
      <div className="flex-1 overflow-y-auto p-6">
        <div key={tab} className="ikoch-tab-panel mx-auto max-w-4xl space-y-6">
          {tab === "capture" && (() => {
            const resChoice =
              draft.video.resolution.preset === "p720"
                ? "p720"
                : draft.video.resolution.preset === "p1080"
                  ? "p1080"
                  : draft.video.resolution.preset === "custom" &&
                      draft.video.resolution.width === 2560 &&
                      draft.video.resolution.height === 1440
                    ? "p1440"
                    : "native";
            const qualityPreset =
              draft.video.bitrate_kbps === 3000
                ? "discord"
                : draft.video.bitrate_kbps === 12000
                  ? "optimal"
                  : draft.video.bitrate_kbps === 25000
                    ? "high"
                    : "custom";
            const fpsValue =
              draft.video.fps === 30 ||
              draft.video.fps === 60 ||
              draft.video.fps === 120
                ? String(draft.video.fps)
                : String(draft.video.fps);
            const fpsPillValues = Array.from(
              new Set([30, 60, 120, ...(fpsValue !== "30" && fpsValue !== "60" && fpsValue !== "120" ? [draft.video.fps] : [])])
            ).sort((a, b) => a - b);

            return (
            <>
              <section className={sectionCls}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-300 ring-1 ring-white/[0.06]">
                      <Monitor strokeWidth={1.5} className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold text-white">
                        {t.settings.videoSourceTitle}
                      </h2>
                      <p className="text-[11px] text-zinc-400">
                        {t.settings.videoSourceDesc}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRefreshSources()}
                    className={actionChipBtn}
                  >
                    <RefreshCw strokeWidth={1.5} className="h-4 w-4" />
                    {t.settings.refreshSources}
                  </button>
                </div>

                {/* Capture Source */}
                <div>
                  <div className={`${labelTitleCls} flex items-center gap-2`}>
                    <span>{t.settings.defaultCaptureSource}</span>
                    <InfoTooltip text={t.settings.tips.captureSource} />
                  </div>
                  <CustomSelect
                    value={draftTargetKey}
                    options={captureSourceSelectOptions}
                    onChange={(val) => {
                      const found = targetOptions.find((o) => o.key === val);
                      if (found) {
                        updateImmediate((p) => ({
                          ...p,
                          capture: { ...p.capture, target: found.target },
                        }));
                      }
                    }}
                    ariaLabel={t.settings.defaultCaptureSource}
                  />
                  {isLinux && (
                    <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
                      {t.settings.gsrKmsHintLinux}
                    </p>
                  )}
                </div>

                {/* Resolution & FPS Segmented Pills */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <div className={`${labelTitleCls} flex items-center gap-2`}>
                      <span>{t.settings.resolution}</span>
                      <InfoTooltip text={t.settings.tips.resolution} />
                    </div>
                    <SegmentedControl
                      value={resChoice}
                      options={[
                        { value: "p720", label: "720p" },
                        { value: "p1080", label: "1080p" },
                        { value: "p1440", label: "1440p" },
                        { value: "native", label: t.settings.resNativeShort },
                      ]}
                      onChange={(choice) => {
                        const nextRes: ResolutionPreset =
                          choice === "p720"
                            ? { preset: "p720" }
                            : choice === "p1080"
                              ? { preset: "p1080" }
                              : choice === "p1440"
                                ? { preset: "custom", width: 2560, height: 1440 }
                                : { preset: "native" };
                        updateImmediate((p) => ({
                          ...p,
                          video: { ...p.video, resolution: nextRes },
                        }));
                      }}
                    />
                  </div>

                  <div>
                    <div className={`${labelTitleCls} flex items-center gap-2`}>
                      <span>{t.settings.fps}</span>
                      <InfoTooltip text={t.settings.tips.fps} />
                    </div>
                    <SegmentedControl
                      value={fpsValue}
                      options={fpsPillValues.map((f) => ({
                        value: String(f),
                        label: `${f} FPS`,
                      }))}
                      onChange={(val) =>
                        updateImmediate((p) => ({
                          ...p,
                          video: { ...p.video, fps: Number(val) },
                        }))
                      }
                    />
                  </div>
                </div>

                {/* Video Codec & Clip Quality Presets */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <div className={`${labelTitleCls} flex items-center gap-2`}>
                      <span>{t.settings.videoCodec}</span>
                      <InfoTooltip text={t.settings.tips.videoCodec} />
                    </div>
                    <SegmentedControl
                      value={draft.video.codec}
                      options={[
                        { value: "h264", label: "H.264" },
                        { value: "hevc", label: "HEVC" },
                        {
                          value: "av1",
                          label: "AV1",
                          warn: !av1Supported,
                          title: av1Supported
                            ? t.settings.codecAv1
                            : t.settings.codecAv1Unsupported,
                        },
                      ]}
                      onChange={(val) =>
                        updateImmediate((p) => ({
                          ...p,
                          video: {
                            ...p.video,
                            codec: val as VideoCodec,
                          },
                        }))
                      }
                    />
                    {draft.video.codec === "av1" && !av1Supported && (
                      <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-300">
                        {t.settings.codecAv1UnavailableWarning}
                      </p>
                    )}
                  </div>

                  <div>
                    <div className={`${labelTitleCls} flex items-center gap-2`}>
                      <span>{t.settings.qualityPresetLabel}</span>
                      <InfoTooltip text={t.settings.tips.bitrate} />
                    </div>
                    <SegmentedControl
                      value={qualityPreset}
                      options={[
                        { value: "discord", label: t.settings.qualityDiscord },
                        { value: "optimal", label: t.settings.qualityOptimal },
                        { value: "high", label: t.settings.qualityHigh },
                        { value: "custom", label: t.settings.qualityCustom },
                      ]}
                      onChange={(preset) => {
                        const kbps =
                          preset === "discord"
                            ? 3000
                            : preset === "optimal"
                              ? 12000
                              : preset === "high"
                                ? 25000
                                : draft.video.bitrate_kbps === 3000 ||
                                    draft.video.bitrate_kbps === 12000 ||
                                    draft.video.bitrate_kbps === 25000
                                  ? 18000
                                  : draft.video.bitrate_kbps;
                        updateImmediate((p) => ({
                          ...p,
                          video: { ...p.video, bitrate_kbps: kbps },
                        }));
                      }}
                    />
                  </div>
                </div>

                {/* Fine Bitrate Slider */}
                <AccentSlider
                  label={t.settings.bitrate}
                  valueBadge={`${(draft.video.bitrate_kbps / 1000).toFixed(
                    draft.video.bitrate_kbps % 1000 === 0 ? 0 : 1
                  )} ${t.mbpsWord}`}
                  min={1000}
                  max={80000}
                  step={500}
                  value={draft.video.bitrate_kbps}
                  onChange={(val) =>
                    updateDebounced((p) => ({
                      ...p,
                      video: { ...p.video, bitrate_kbps: val },
                    }))
                  }
                />

                <AdvancedAccordion
                  title={t.settings.advancedSettings}
                  hint={
                    isLinux
                      ? t.settings.advancedCaptureHintLinux
                      : t.settings.advancedCaptureHint
                  }
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {!isLinux && (
                      <div>
                        <div className={`${labelTitleCls} flex items-center gap-2`}>
                          <span>{t.settings.gpuEncoder}</span>
                          <InfoTooltip text={t.settings.tips.gpuEncoder} />
                        </div>
                        <CustomSelect
                          value={draft.video.gpu_vendor}
                          options={gpuOptions}
                          onChange={(val) =>
                            updateImmediate((p) => ({
                              ...p,
                              video: {
                                ...p.video,
                                gpu_vendor: val as GpuVendorPreference,
                              },
                            }))
                          }
                          ariaLabel={t.settings.gpuEncoder}
                        />
                      </div>
                    )}

                    <div>
                      <div className={`${labelTitleCls} flex items-center gap-2`}>
                        <span>{t.settings.rateControl}</span>
                        <InfoTooltip text={t.settings.tips.rateControl} />
                      </div>
                      <CustomSelect
                        value={draft.video.rate_control}
                        options={rateControlOptions}
                        onChange={(val) =>
                          updateImmediate((p) => ({
                            ...p,
                            video: {
                              ...p.video,
                              rate_control: val as RateControlMode,
                            },
                          }))
                        }
                        ariaLabel={t.settings.rateControl}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <ToggleSwitch
                      checked={draft.capture.capture_cursor}
                      onChange={(v) =>
                        updateImmediate((p) => ({
                          ...p,
                          capture: { ...p.capture, capture_cursor: v },
                        }))
                      }
                      label={t.settings.captureCursor}
                      tooltip={t.settings.tips.captureCursor}
                    />
                    {!isLinux && (
                      <ToggleSwitch
                        checked={draft.capture.capture_border}
                        onChange={(v) =>
                          updateImmediate((p) => ({
                            ...p,
                            capture: { ...p.capture, capture_border: v },
                          }))
                        }
                        label={t.settings.captureBorder}
                        tooltip={t.settings.tips.captureBorder}
                      />
                    )}
                  </div>
                </AdvancedAccordion>
              </section>

              <section className={sectionCls}>
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-300 ring-1 ring-white/[0.06]">
                    <RefreshCw strokeWidth={1.5} className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-white">
                        {t.settings.replayBufferTitle}
                      </h2>
                      <InfoTooltip text={t.settings.tips.replayDuration} />
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      {t.settings.replayBufferDesc}
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <SegmentedControl
                    value={String(draft.replay_buffer.duration_secs)}
                    options={[
                      { value: "15", label: `15${t.secShort}` },
                      { value: "30", label: `30${t.secShort}` },
                      { value: "60", label: `60${t.secShort}` },
                      { value: "120", label: `2${minShortUnit}` },
                      { value: "300", label: `5${minShortUnit}` },
                    ]}
                    onChange={(val) =>
                      updateImmediate((p) => ({
                        ...p,
                        replay_buffer: {
                          ...p.replay_buffer,
                          duration_secs: Number(val),
                        },
                      }))
                    }
                  />
                  <AccentSlider
                    label={t.settings.bufferDurationLabel}
                    valueBadge={`${draft.replay_buffer.duration_secs} ${t.secWord}`}
                    min={15}
                    max={300}
                    step={5}
                    value={draft.replay_buffer.duration_secs}
                    onChange={(val) =>
                      updateDebounced((p) => ({
                        ...p,
                        replay_buffer: {
                          ...p.replay_buffer,
                          duration_secs: val,
                        },
                      }))
                    }
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <ToggleSwitch
                    checked={draft.replay_buffer.enabled}
                    onChange={(v) =>
                      updateImmediate((p) => ({
                        ...p,
                        replay_buffer: { ...p.replay_buffer, enabled: v },
                      }))
                    }
                    label={t.settings.enableBufferingStartup}
                    tooltip={t.settings.tips.replayEnabled}
                  />
                  <ToggleSwitch
                    checked={draft.replay_buffer.reset_buffer_on_clip}
                    onChange={(v) =>
                      updateImmediate((p) => ({
                        ...p,
                        replay_buffer: {
                          ...p.replay_buffer,
                          reset_buffer_on_clip: v,
                        },
                      }))
                    }
                    label={t.settings.resetBufferOnClipLabel}
                    hint={t.settings.resetBufferOnClipHint}
                    tooltip={t.settings.tips.resetBufferOnClip}
                  />
                </div>

                <AdvancedAccordion
                  title={t.settings.advancedSettings}
                  hint={t.settings.bufferRamLabel}
                >
                  <AccentSlider
                    label={t.settings.bufferRamLabel}
                    valueBadge={`${draft.replay_buffer.max_ram_mb} ${t.mbWord}`}
                    min={128}
                    max={2048}
                    step={64}
                    value={draft.replay_buffer.max_ram_mb}
                    onChange={(val) =>
                      updateDebounced((p) => ({
                        ...p,
                        replay_buffer: {
                          ...p.replay_buffer,
                          max_ram_mb: val,
                        },
                      }))
                    }
                  />
                </AdvancedAccordion>
              </section>

              <section className={sectionCls}>
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-zinc-300 ring-1 ring-white/[0.06]">
                    <Gamepad2 strokeWidth={1.5} className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      {t.settings.gameDetectionTitle}
                    </h2>
                    <p className="text-[11px] text-zinc-400">
                      {t.settings.gameDetectionDesc}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <ToggleSwitch
                    checked={draft.capture.games.auto_start}
                    onChange={(v) =>
                      updateImmediate((p) => ({
                        ...p,
                        capture: {
                          ...p.capture,
                          games: { ...p.capture.games, auto_start: v },
                        },
                      }))
                    }
                    label={t.settings.autoStartGames}
                    tooltip={t.settings.tips.autoGame}
                  />
                  <ToggleSwitch
                    checked={draft.capture.games.use_builtin_game_list}
                    onChange={(v) =>
                      updateImmediate((p) => ({
                        ...p,
                        capture: {
                          ...p.capture,
                          games: {
                            ...p.capture.games,
                            use_builtin_game_list: v,
                          },
                        },
                      }))
                    }
                    label={t.settings.builtinGameList}
                    tooltip={t.settings.tips.builtinGames}
                  />
                </div>

                <AdvancedAccordion
                  title={t.settings.advancedSettings}
                  hint={`${t.settings.altTabDelay}, ${t.settings.whitelistTitle}`}
                >
                  <div className="max-w-sm">
                    <AccentSlider
                      label={t.settings.altTabDelay}
                      valueBadge={`${draft.capture.games.auto_pause_delay_secs} ${t.secWord}`}
                      min={0}
                      max={60}
                      step={1}
                      value={draft.capture.games.auto_pause_delay_secs}
                      onChange={(val) =>
                        updateDebounced((p) => ({
                          ...p,
                          capture: {
                            ...p.capture,
                            games: {
                              ...p.capture.games,
                              auto_pause_delay_secs: val,
                            },
                          },
                        }))
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <ExeListEditor
                      title={
                        isLinux
                          ? t.settings.whitelistTitleLinux
                          : t.settings.whitelistTitle
                      }
                      hint={t.settings.whitelistHint}
                      placeholder={
                        isLinux ? "cs2" : "valorant-win64-shipping.exe"
                      }
                      addLabel={t.settings.exeAddBtn}
                      emptyLabel={t.settings.exeListEmpty}
                      items={draft.capture.games.custom_whitelist_exes}
                      onChange={(next) =>
                        updateImmediate((p) => ({
                          ...p,
                          capture: {
                            ...p.capture,
                            games: {
                              ...p.capture.games,
                              custom_whitelist_exes: next,
                            },
                          },
                        }))
                      }
                    />
                    <ExeListEditor
                      title={
                        isLinux
                          ? t.settings.blacklistTitleLinux
                          : t.settings.blacklistTitle
                      }
                      hint={t.settings.blacklistHint}
                      placeholder={isLinux ? "discord" : "discord.exe"}
                      addLabel={t.settings.exeAddBtn}
                      emptyLabel={t.settings.exeListEmpty}
                      items={draft.capture.games.blacklist_exes}
                      onChange={(next) =>
                        updateImmediate((p) => ({
                          ...p,
                          capture: {
                            ...p.capture,
                            games: { ...p.capture.games, blacklist_exes: next },
                          },
                        }))
                      }
                    />
                  </div>
                </AdvancedAccordion>
              </section>
            </>
            );
          })()}

          {tab === "audio" && (
            <AudioSettings
              draft={draft}
              updateImmediate={updateImmediate}
              updateDebounced={updateDebounced}
              loadAudioDevices={loadAudioDevices}
              gameAudioOptions={gameAudioOptions}
              secondaryAudioOptions={secondaryAudioOptions}
              micDeviceOptions={micDeviceOptions}
              micModeOptions={micModeOptions}
              activeAudioApps={activeAudioApps}
              micTesting={micTesting}
              micLevelPct={micLevelPct}
              toggleMicTester={toggleMicTester}
              applyLiveVolumes={applyLiveVolumes}
              applyLiveRnnoise={applyLiveRnnoise}
              loadActiveAudioApps={loadActiveAudioApps}
              loadingAudioApps={loadingAudioApps}
              appPickerOpen={appPickerOpen}
              setAppPickerOpen={setAppPickerOpen}
              collapsedTrackOptions={collapsedTrackOptions}
              msUnit={msUnit}
            />
          )}

          {tab === "notifications" && (
            <NotificationsSettings
              draft={draft}
              updateImmediate={updateImmediate}
              updateDebounced={updateDebounced}
              updateSoundEntry={updateSoundEntry}
              handleTestSound={handleTestSound}
              soundKindOptions={soundKindOptions}
              soundPresetOptionsFor={soundPresetOptionsFor}
              normalizePresetValueForKind={normalizePresetValueForKind}
              defaultPresetForKind={defaultPresetForKind}
            />
          )}

          {tab === "appearance" && (
            <>
              {/* 8 Theme Presets + Custom Theme Gallery & Builder */}
              <section className={sectionCls}>
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    {t.settings.themeTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {t.settings.themeSubtitle}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {THEME_PRESETS.map((preset) => {
                    const selected = draft.theme === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          updateImmediate((p) => ({ ...p, theme: preset.id }));
                          onPreviewCustomTheme(null);
                          onPreviewTheme(preset.id);
                        }}
                        className={`group flex flex-col gap-3 rounded-lg p-3 text-left transition ${
                          selected
                            ? "bg-[rgb(var(--accent-rgb)/0.14)] ring-2 ring-[var(--accent)]"
                            : "bg-white/[0.025] ring-1 ring-white/[0.07] hover:bg-white/[0.05]"
                        }`}
                      >
                        <div
                          className="relative flex h-16 w-full overflow-hidden rounded-lg ring-1 ring-white/10"
                          style={{ backgroundColor: preset.bgApp }}
                        >
                          <div
                            className="flex w-12 flex-col gap-1 border-r border-white/10 p-2"
                            style={{ backgroundColor: preset.bgPanel }}
                          >
                            <div
                              className="h-2 w-full rounded"
                              style={{ backgroundColor: preset.accent }}
                            />
                            <div className="h-1.5 w-4/5 rounded bg-white/15" />
                            <div className="h-1.5 w-3/5 rounded bg-white/10" />
                          </div>
                          <div className="flex flex-1 flex-col gap-2 p-2">
                            <div className="flex items-center justify-between">
                              <div className="h-1.5 w-14 rounded bg-white/25" />
                              <div
                                className="h-2.5 w-6 rounded-full"
                                style={{ backgroundColor: preset.accent }}
                              />
                            </div>
                            <div className="grid flex-1 grid-cols-2 gap-2">
                              <div
                                className="rounded-lg ring-1 ring-white/10"
                                style={{ backgroundColor: preset.bgCard }}
                              />
                              <div
                                className="rounded-lg ring-1 ring-white/10"
                                style={{ backgroundColor: preset.bgCard }}
                              />
                            </div>
                          </div>
                          {selected && (
                            <span
                              className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full text-white"
                              style={{ backgroundColor: preset.accent }}
                            >
                              <Check strokeWidth={1.5} className="h-4 w-4" />
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-white">
                              {preset.name}
                            </div>
                            <div className="truncate text-[11px] text-zinc-400">
                              {preset.descEn}
                            </div>
                          </div>
                          <span
                            className="h-4 w-4 shrink-0 rounded-full ring-2 ring-white/20"
                            style={{ backgroundColor: preset.accent }}
                          />
                        </div>
                      </button>
                    );
                  })}

                  {/* 9th Card: Custom Theme */}
                  {(() => {
                    const selected = draft.theme === "custom";
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const nextCustom = normalizeCustomColors(
                            draft.custom_theme
                          );
                          updateImmediate((p) => ({
                            ...p,
                            theme: "custom",
                            custom_theme: nextCustom,
                          }));
                          onPreviewTheme("custom");
                          onPreviewCustomTheme(nextCustom);
                        }}
                        className={`group flex flex-col gap-3 rounded-lg p-3 text-left transition ${
                          selected
                            ? "bg-[rgb(var(--accent-rgb)/0.14)] ring-2 ring-[var(--accent)]"
                            : "bg-white/[0.025] ring-1 ring-white/[0.07] hover:bg-white/[0.05]"
                        }`}
                      >
                        <div
                          className="relative flex h-16 w-full overflow-hidden rounded-lg ring-1 ring-white/10"
                          style={{ backgroundColor: customPreviewColors.bg_app }}
                        >
                          <div
                            className="flex w-12 flex-col gap-1 border-r border-white/10 p-2"
                            style={{
                              backgroundColor: customPreviewColors.bg_panel,
                            }}
                          >
                            <div
                              className="h-2 w-full rounded"
                              style={{
                                backgroundColor: customPreviewColors.accent,
                              }}
                            />
                            <div className="h-1.5 w-4/5 rounded bg-white/15" />
                            <div className="h-1.5 w-3/5 rounded bg-white/10" />
                          </div>
                          <div className="flex flex-1 flex-col gap-2 p-2">
                            <div className="flex items-center justify-between">
                              <div
                                className="h-1.5 w-14 rounded opacity-70"
                                style={{
                                  backgroundColor:
                                    customPreviewColors.text_primary,
                                }}
                              />
                              <div
                                className="h-2.5 w-6 rounded-full"
                                style={{
                                  backgroundColor: customPreviewColors.accent,
                                }}
                              />
                            </div>
                            <div className="grid flex-1 grid-cols-2 gap-2">
                              <div
                                className="rounded-lg ring-1 ring-white/10"
                                style={{
                                  backgroundColor: customPreviewColors.bg_panel,
                                }}
                              />
                              <div
                                className="rounded-lg ring-1 ring-white/10"
                                style={{
                                  backgroundColor: customPreviewColors.bg_panel,
                                }}
                              />
                            </div>
                          </div>
                          {selected && (
                            <span
                              className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full text-white"
                              style={{
                                backgroundColor: customPreviewColors.accent,
                              }}
                            >
                              <Check strokeWidth={1.5} className="h-4 w-4" />
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-white">
                              {t.settings.customThemeTitle}
                            </div>
                            <div className="truncate text-[11px] text-zinc-400">
                              {t.settings.customThemeDesc}
                            </div>
                          </div>
                          <span
                            className="h-4 w-4 shrink-0 rounded-full ring-2 ring-white/20"
                            style={{
                              backgroundColor: customPreviewColors.accent,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })()}
                </div>

                {/* Live Custom Theme Builder */}
                <div className="rounded-lg bg-black/25 p-4 ring-1 ring-white/[0.06]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-white">
                        {t.settings.customThemeTitle}
                      </h3>
                      <p className="text-[11px] text-zinc-400">
                        {t.settings.customThemeDesc}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetCustomTheme}
                      className={actionChipBtn}
                    >
                      <RotateCcw strokeWidth={1.5} className="h-4 w-4" />
                      {t.settings.customThemeReset}
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {customColorFields.map(({ key, label }) => {
                      const pickerVal = customPreviewColors[key];
                      const textVal = hexInputs[key];
                      const valid = isValidHex(textVal);
                      return (
                        <div
                          key={key}
                          className="rounded-lg bg-white/[0.03] p-3 ring-1 ring-white/[0.07]"
                        >
                          <div className="mb-2 text-[11px] font-medium text-zinc-300">
                            {label}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={pickerVal}
                              onChange={(e) =>
                                handleCustomColorInput(key, e.target.value)
                              }
                              aria-label={label}
                              className="h-8 w-10 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0"
                            />
                            <input
                              type="text"
                              maxLength={7}
                              value={textVal}
                              onChange={(e) =>
                                handleCustomColorInput(key, e.target.value)
                              }
                              onBlur={() =>
                                setHexInputs(
                                  normalizeCustomColors(draft.custom_theme)
                                )
                              }
                              className={`min-w-0 flex-1 rounded-lg bg-black/40 px-3 py-2 font-mono tabular-nums text-xs text-white ring-1 outline-none ${
                                valid
                                  ? "ring-white/[0.1] focus:ring-[var(--accent)]"
                                  : "ring-rose-500/70"
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </section>

              <section className={sectionCls}>
                <h2 className="text-sm font-semibold text-white">
                  {t.settings.uiCustomTitle}
                </h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <div className={labelTitleCls}>
                      {t.settings.cornerRadiusLabel}
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-white/[0.04] p-1">
                      {(
                        [
                          ["sharp", t.settings.radiusSharp],
                          ["medium", t.settings.radiusMedium],
                          ["soft", t.settings.radiusSoft],
                        ] as [UiCornerRadius, string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => updateUiSetting({ corner_radius: val })}
                          className={`rounded-lg py-2 text-xs font-semibold transition ${
                            currentUi.corner_radius === val
                              ? "bg-[var(--accent)] text-white"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className={labelTitleCls}>
                      {t.settings.densityLabel}
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-white/[0.04] p-1">
                      {(
                        [
                          ["compact", t.settings.densityCompact],
                          ["normal", t.settings.densityNormal],
                        ] as [UiDensity, string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => updateUiSetting({ density: val })}
                          className={`rounded-lg py-2 text-xs font-semibold transition ${
                            currentUi.density === val
                              ? "bg-[var(--accent)] text-white"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className={labelTitleCls}>
                      {t.settings.sidebarModeLabel}
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-white/[0.04] p-1">
                      {(
                        [
                          ["expanded", t.settings.sidebarModeExpanded],
                          ["compact", t.settings.sidebarModeCompact],
                        ] as [UiSidebarMode, string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => updateUiSetting({ sidebar_mode: val })}
                          className={`rounded-lg py-2 text-xs font-semibold transition ${
                            currentUi.sidebar_mode === val
                              ? "bg-[var(--accent)] text-white"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] leading-snug text-zinc-500">
                      {t.settings.sidebarModeHint}
                    </p>
                  </div>

                  <div>
                    <div className={labelTitleCls}>
                      {t.settings.scrollbarWidthLabel}
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-white/[0.04] p-1">
                      {(
                        [
                          ["thin", t.settings.scrollbarThin],
                          ["normal", t.settings.scrollbarNormal],
                          ["wide", t.settings.scrollbarWide],
                        ] as [UiScrollbarWidth, string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            updateUiSetting({ scrollbar_width: val })
                          }
                          className={`rounded-lg py-2 text-xs font-semibold transition ${
                            currentUi.scrollbar_width === val
                              ? "bg-[var(--accent)] text-white"
                              : "text-zinc-400 hover:text-white"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] leading-snug text-zinc-500">
                      {t.settings.scrollbarHint}
                    </p>
                  </div>

                  <ToggleSwitch
                    checked={currentUi.glass_panels}
                    onChange={(v) => updateUiSetting({ glass_panels: v })}
                    label={t.settings.glassPanelsLabel}
                    hint={t.settings.glassPanelsHint}
                  />

                  <ToggleSwitch
                    checked={currentUi.show_card_specs}
                    onChange={(v) => updateUiSetting({ show_card_specs: v })}
                    label={t.settings.showCardSpecsLabel}
                    hint={t.settings.showCardSpecsHint}
                  />
                </div>
              </section>

            </>
          )}

          {tab === "hotkeys_storage" && (
            <>
              <section className={sectionCls}>
                <div className="flex items-center gap-2">
                  <Keyboard strokeWidth={1.5} className="h-4 w-4 text-zinc-300" />
                  <h2 className="text-sm font-semibold text-white">
                    {t.settings.hotkeysTitle}
                  </h2>
                  <InfoTooltip text={t.settings.tips.hotkeys} />
                </div>
                <div className="space-y-2">
                  {renderHotkeyInput(
                    "save_clip",
                    t.settings.hkSaveClip,
                    draft.hotkeys.save_clip,
                    (val) =>
                      updateImmediate((p) => ({
                        ...p,
                        hotkeys: { ...p.hotkeys, save_clip: val },
                      }))
                  )}
                  {renderHotkeyInput(
                    "toggle_session",
                    t.settings.hkToggleSession,
                    draft.hotkeys.toggle_session,
                    (val) =>
                      updateImmediate((p) => ({
                        ...p,
                        hotkeys: { ...p.hotkeys, toggle_session: val },
                      }))
                  )}
                  {renderHotkeyInput(
                    "add_bookmark",
                    t.settings.hkAddBookmark,
                    draft.hotkeys.add_bookmark,
                    (val) =>
                      updateImmediate((p) => ({
                        ...p,
                        hotkeys: { ...p.hotkeys, add_bookmark: val },
                      }))
                  )}
                  {renderHotkeyInput(
                    "screenshot",
                    t.settings.hkScreenshot,
                    draft.hotkeys.screenshot,
                    (val) =>
                      updateImmediate((p) => ({
                        ...p,
                        hotkeys: { ...p.hotkeys, screenshot: val },
                      }))
                  )}
                  {renderHotkeyInput(
                    "toggle_mic_mute",
                    t.settings.hkMicMute,
                    draft.hotkeys.toggle_mic_mute,
                    (val) =>
                      updateImmediate((p) => ({
                        ...p,
                        hotkeys: { ...p.hotkeys, toggle_mic_mute: val },
                      }))
                  )}
                  {renderHotkeyInput(
                    "toggle_privacy_mode",
                    t.settings.hkPrivacy,
                    draft.hotkeys.toggle_privacy_mode,
                    (val) =>
                      updateImmediate((p) => ({
                        ...p,
                        hotkeys: { ...p.hotkeys, toggle_privacy_mode: val },
                      }))
                  )}
                </div>
                {isLinux && (
                  <div className="rounded-lg bg-white/[0.03] p-3 text-[11px] leading-relaxed text-zinc-400 ring-1 ring-white/[0.06]">
                    <div className="mb-1 font-semibold text-zinc-300">
                      {t.settings.hotkeysLinuxTitle}
                    </div>
                    <p>{t.settings.hotkeysLinuxHint}</p>
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-black/40 p-2 font-mono tabular-nums text-[11px] text-zinc-300">{`niri: Mod+Shift+S { spawn "ikoch" "--save-clip"; }
Hyprland: bind = SUPER SHIFT, S, exec, ikoch --save-clip
Sway: bindsym $mod+Shift+s exec ikoch --save-clip`}</pre>
                  </div>
                )}
              </section>

              {/* Editor Heavy Cache Control Section */}
              <section className={sectionCls}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Database strokeWidth={1.5} className="h-4 w-4 text-zinc-300" />
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold text-white">
                          {t.settings.editorCacheTitle}
                        </h2>
                        <InfoTooltip text={t.settings.tips.editorCache} />
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {t.settings.editorCacheSubtitle}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshCacheStats()}
                    className={actionChipBtn}
                  >
                    <RefreshCw strokeWidth={1.5} className="h-4 w-4" />
                    {t.settings.recalculateBtn}
                  </button>
                </div>

                {/* Live Cache Size Breakdown */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-black/25 p-4 ring-1 ring-white/[0.06]">
                    <div className="text-[11px] font-medium text-zinc-400">
                      {t.settings.tempCacheCardLabel}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="font-mono tabular-nums text-base font-semibold text-white">
                        {formatBytes(cacheStats.temp_bytes, lang)}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {t.filesCount(cacheStats.temp_file_count)}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg bg-black/25 p-4 ring-1 ring-white/[0.06]">
                    <div className="text-[11px] font-medium text-zinc-400">
                      {t.settings.metadataCardLabel}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="font-mono tabular-nums text-base font-semibold text-white">
                        {formatBytes(cacheStats.metadata_bytes, lang)}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {t.filesCount(cacheStats.metadata_file_count)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Cleanup Mode Radio Cards */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {(
                    [
                      [
                        "on_close",
                        t.settings.cacheModeOnClose,
                        t.settings.cacheModeOnCloseDesc,
                      ],
                      [
                        "timer_and_limit",
                        t.settings.cacheModeTimer,
                        t.settings.cacheModeTimerDesc,
                      ],
                      [
                        "manual",
                        t.settings.cacheModeManual,
                        t.settings.cacheModeManualDesc,
                      ],
                    ] as [CacheCleanupMode, string, string][]
                  ).map(([modeId, title, desc]) => {
                    const active = draft.storage.editor_cache.mode === modeId;
                    return (
                      <button
                        key={modeId}
                        type="button"
                        onClick={() =>
                          updateImmediate((p) => ({
                            ...p,
                            storage: {
                              ...p.storage,
                              editor_cache: {
                                ...p.storage.editor_cache,
                                mode: modeId,
                              },
                            },
                          }))
                        }
                        className={`rounded-lg p-3 text-left transition ${
                          active
                            ? "bg-[rgb(var(--accent-rgb)/0.16)] ring-2 ring-[var(--accent)]"
                            : "bg-white/[0.025] ring-1 ring-white/[0.06] hover:bg-white/[0.05]"
                        }`}
                      >
                        <div className="text-xs font-semibold text-white">
                          {title}
                        </div>
                        <div className="mt-1 text-[11px] leading-snug text-zinc-400">
                          {desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {draft.storage.editor_cache.mode === "timer_and_limit" && (
                  <div className="grid grid-cols-1 gap-4 rounded-lg bg-black/25 p-4 ring-1 ring-white/[0.06] md:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between text-xs text-zinc-300">
                        <span>{t.settings.checkIntervalLabel}</span>
                        <span className="rounded-lg bg-white/[0.06] px-2 py-0.5 font-mono tabular-nums text-[11px] font-medium text-zinc-200 ring-1 ring-white/[0.08]">
                          {draft.storage.editor_cache.interval_minutes}{" "}
                          {t.minWord}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        {[15, 30, 60].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() =>
                              updateImmediate((p) => ({
                                ...p,
                                storage: {
                                  ...p.storage,
                                  editor_cache: {
                                    ...p.storage.editor_cache,
                                    interval_minutes: mins,
                                  },
                                },
                              }))
                            }
                            className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                              draft.storage.editor_cache.interval_minutes ===
                              mins
                                ? "bg-[var(--accent)] text-white"
                                : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]"
                            }`}
                          >
                            {mins}
                            {minShortUnit}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={5}
                          max={1440}
                          value={draft.storage.editor_cache.interval_minutes}
                          onChange={(e) => {
                            const val = Math.max(
                              5,
                              Math.min(1440, Number(e.target.value) || 30)
                            );
                            updateDebounced((p) => ({
                              ...p,
                              storage: {
                                ...p.storage,
                                editor_cache: {
                                  ...p.storage.editor_cache,
                                  interval_minutes: val,
                                },
                              },
                            }));
                          }}
                          className="ml-auto w-20 rounded-lg bg-black/40 px-3 py-1 text-xs text-white ring-1 ring-white/[0.08] outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <AccentSlider
                        label={t.settings.cacheLimitLabel}
                        valueBadge={`${draft.storage.editor_cache.max_size_mb} ${t.mbWord}`}
                        min={50}
                        max={2048}
                        step={50}
                        value={draft.storage.editor_cache.max_size_mb}
                        onChange={(val) =>
                          updateDebounced((p) => ({
                            ...p,
                            storage: {
                              ...p.storage,
                              editor_cache: {
                                ...p.storage.editor_cache,
                                max_size_mb: val,
                              },
                            },
                          }))
                        }
                      />
                      <div className="flex items-center gap-2">
                        {[100, 250, 500].map((mb) => (
                          <button
                            key={mb}
                            type="button"
                            onClick={() =>
                              updateImmediate((p) => ({
                                ...p,
                                storage: {
                                  ...p.storage,
                                  editor_cache: {
                                    ...p.storage.editor_cache,
                                    max_size_mb: mb,
                                  },
                                },
                              }))
                            }
                            className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                              draft.storage.editor_cache.max_size_mb === mb
                                ? "bg-[var(--accent)] text-white"
                                : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]"
                            }`}
                          >
                            {mb} {t.mbWord}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                  <span className="truncate font-mono tabular-nums text-[11px] text-zinc-400">
                    {draft.storage.temp_dir}
                  </span>
                  <button
                    type="button"
                    disabled={clearingCache}
                    onClick={() => void handleClearEditorCacheNow()}
                    className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-rgb)/0.16)] px-4 py-2 text-xs font-medium text-[var(--accent-hover)] ring-1 ring-[rgb(var(--accent-rgb)/0.32)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                  >
                    <Trash2 strokeWidth={1.5} className="h-4 w-4" />
                    {clearingCache
                      ? t.settings.clearingCache
                      : t.settings.clearCacheNowBtn}
                  </button>
                </div>
              </section>

              <section className={sectionCls}>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-white">
                    {t.settings.diskAndQuotaTitle}
                  </h2>
                  <InfoTooltip text={t.settings.tips.storagePaths} />
                </div>

                <div>
                  <label className="block text-xs text-zinc-300">
                    {t.settings.outputDirLabel}
                    <div className="mt-2 flex gap-2">
                      <input
                        type="text"
                        value={draft.storage.output_dir}
                        onChange={(e) =>
                          updateDebounced((p) => ({
                            ...p,
                            storage: {
                              ...p.storage,
                              output_dir: e.target.value,
                            },
                          }))
                        }
                        className="flex-1 rounded-lg bg-black/35 px-3 py-2 font-mono tabular-nums text-xs text-white ring-1 ring-white/[0.08] outline-none focus:ring-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={onOpenFolder}
                        className="rounded-lg bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.12] hover:text-white"
                      >
                        {t.settings.openBtn}
                      </button>
                    </div>
                  </label>
                </div>

                <AdvancedAccordion
                  title={t.settings.advancedSettings}
                  hint={t.settings.advancedStorageHint}
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <label className="block text-xs text-zinc-300">
                      {t.settings.tempDirLabel}
                      <input
                        type="text"
                        value={draft.storage.temp_dir}
                        onChange={(e) =>
                          updateDebounced((p) => ({
                            ...p,
                            storage: { ...p.storage, temp_dir: e.target.value },
                          }))
                        }
                        className={`${fieldCls} font-mono`}
                      />
                    </label>

                    <label className="block text-xs text-zinc-300">
                      {t.settings.maxStorageLabel}
                      <input
                        type="number"
                        min={1}
                        placeholder={t.settings.noLimitPlaceholder}
                        value={draft.storage.max_storage_gb ?? ""}
                        onChange={(e) => {
                          const val = e.target.value
                            ? Math.max(1, Number(e.target.value))
                            : null;
                          updateDebounced((p) => ({
                            ...p,
                            storage: { ...p.storage, max_storage_gb: val },
                          }));
                        }}
                        className={fieldCls}
                      />
                    </label>

                    <label className="block text-xs text-zinc-300">
                      {t.settings.maxAgeLabel}
                      <input
                        type="number"
                        min={1}
                        placeholder={t.settings.noAgeLimitPlaceholder}
                        value={draft.storage.max_age_days ?? ""}
                        onChange={(e) => {
                          const val = e.target.value
                            ? Math.max(1, Number(e.target.value))
                            : null;
                          updateDebounced((p) => ({
                            ...p,
                            storage: { ...p.storage, max_age_days: val },
                          }));
                        }}
                        className={fieldCls}
                      />
                    </label>

                    <label className="block text-xs text-zinc-300">
                      {t.settings.trashRetentionLabel}
                      <input
                        type="number"
                        min={1}
                        placeholder={t.settings.noTrashRetentionPlaceholder}
                        value={draft.storage.trash_retention_days ?? ""}
                        onChange={(e) => {
                          const val = e.target.value
                            ? Math.max(1, Number(e.target.value))
                            : null;
                          updateDebounced((p) => ({
                            ...p,
                            storage: { ...p.storage, trash_retention_days: val },
                          }));
                        }}
                        className={fieldCls}
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-3">
                    <div className="min-w-[260px] flex-1">
                      <ToggleSwitch
                        checked={draft.storage.auto_remux_fmp4}
                        onChange={(v) =>
                          updateImmediate((p) => ({
                            ...p,
                            storage: { ...p.storage, auto_remux_fmp4: v },
                          }))
                        }
                        label={t.settings.autoRemuxLabel}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={emptyingTrash}
                        onClick={() => void handleEmptyTrashNow()}
                        className="inline-flex items-center gap-2 rounded-lg bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/35 transition hover:bg-rose-500 hover:text-white disabled:opacity-50"
                      >
                        <Trash2 strokeWidth={1.5} className="h-4 w-4" />
                        {t.settings.emptyTrashBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCleanupNow()}
                        className="inline-flex items-center gap-2 rounded-lg bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-200 ring-1 ring-white/[0.1] transition-colors hover:bg-white/[0.12] hover:text-white"
                      >
                        <Trash2 strokeWidth={1.5} className="h-4 w-4" />
                        {t.settings.cleanupDiskBtn}
                      </button>
                    </div>
                  </div>
                </AdvancedAccordion>
              </section>
            </>
          )}

          {tab === "system" && (
            <>
              <section className={sectionCls}>
                <h2 className="text-sm font-semibold text-white">
                  {t.settings.systemTitle}
                </h2>
                <ToggleSwitch
                  checked={draft.launch_at_startup}
                  onChange={(v) =>
                    updateImmediate((p) => ({
                      ...p,
                      launch_at_startup: v,
                    }))
                  }
                  label={
                    isLinux
                      ? t.settings.autostartLabelLinux
                      : t.settings.autostartLabel
                  }
                  hint={
                    platformInfo
                      ? t.settings.autostartHintWithTarget(
                          platformInfo.autostart_description
                        )
                      : t.settings.autostartHint
                  }
                  tooltip={t.settings.tips.autostart}
                />
              </section>

              <section className={sectionCls}>
                <ToggleSwitch
                  checked={draft.discord_activity_enabled}
                  onChange={(v) =>
                    updateImmediate((p) => ({
                      ...p,
                      discord_activity_enabled: v,
                    }))
                  }
                  label={t.settings.discordActivityLabel}
                  hint={t.settings.discordActivityHint}
                />
              </section>

              <section className={sectionCls}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Download strokeWidth={1.5} className="h-4 w-4 text-zinc-300" />
                    <h2 className="text-sm font-semibold text-white">
                      {t.settings.updatesTitle}
                    </h2>
                    <InfoTooltip text={t.settings.tips.updates} />
                  </div>
                  <span className="rounded-lg bg-white/[0.06] px-2 py-0.5 font-mono tabular-nums text-[11px] font-medium text-zinc-300 ring-1 ring-white/[0.08]">
                    {t.settings.currentVersionLabel}: v
                    {updateInfo?.current_version || appVersion || "0.2.3"}
                  </span>
                </div>

                <ToggleSwitch
                  checked={draft.check_updates_on_startup}
                  onChange={(v) =>
                    updateImmediate((p) => ({
                      ...p,
                      check_updates_on_startup: v,
                    }))
                  }
                  label={t.settings.autoCheckUpdates}
                />

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={checkingUpdates}
                    onClick={() => void handleCheckUpdates()}
                    className="inline-flex items-center gap-2 rounded-lg bg-white/[0.06] px-3 py-2 text-xs font-semibold text-zinc-200 ring-1 ring-white/[0.1] hover:bg-white/[0.1] disabled:opacity-50"
                  >
                    <RefreshCw strokeWidth={1.5} className={`h-4 w-4 ${checkingUpdates ? "animate-spin" : ""}`}
                    />
                    {checkingUpdates
                      ? t.settings.checkingUpdates
                      : t.settings.checkUpdatesBtn}
                  </button>

                </div>

                {updateError && (
                  <div className="rounded-lg bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-200 ring-1 ring-rose-500/30">
                    {updateError}
                  </div>
                )}

                {checkingUpdates && !updateError && (
                  <div className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-4 py-3 text-xs text-zinc-300 ring-1 ring-white/[0.06]">
                    <RefreshCw strokeWidth={1.5} className="h-4 w-4 animate-spin text-[var(--accent-hover)]" />
                    {t.settings.checkingUpdates}
                  </div>
                )}

                {updateInfo &&
                  !updateInfo.has_update &&
                  !checkingUpdates &&
                  !updateError && (
                    <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-300/90 ring-1 ring-emerald-500/20">
                      <CheckCircle2 strokeWidth={1.5} className="h-4 w-4 shrink-0" />
                      <span>
                        {t.settings.upToDate} (v{updateInfo.latest_version})
                      </span>
                    </div>
                  )}

                {updateInfo?.has_update && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[rgb(var(--accent-rgb)/0.12)] px-4 py-3 ring-1 ring-[rgb(var(--accent-rgb)/0.35)]">
                    <div className="text-xs font-semibold text-white">
                      {t.settings.updateAvailable}{" "}
                      <span className="font-mono tabular-nums text-white">
                        v{updateInfo.latest_version}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={installingUpdate || !updateInfo.download_url}
                      onClick={() => void handleInstallUpdate()}
                      className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                    >
                      <Download strokeWidth={1.5} className="h-4 w-4" />
                      {installingUpdate
                        ? t.settings.installingUpdate
                        : `${t.settings.downloadInstallBtn} (v${updateInfo.latest_version})`}
                    </button>
                  </div>
                )}

                {updateInfo?.release_notes && (
                  <div className="rounded-lg bg-black/20 p-4 ring-1 ring-white/[0.06]">
                    <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                      <div className="text-xs font-semibold text-zinc-200">
                        {t.settings.releaseNotesLabel}
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                        v{updateInfo.latest_version}
                      </span>
                    </div>
                    <MarkdownView
                      source={updateInfo.release_notes}
                      language={draft.language}
                    />
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
