import {
  Film,
  PanelLeftClose,
  PanelLeftOpen,
  Scissors,
  Settings,
} from "lucide-react";
import { useI18n } from "../i18n";
import type { ClipMetadata, DaemonStateSnapshot } from "../types";
import { formatBytes } from "../utils/format";

export type AppTab = "library" | "editor" | "settings";

interface SidebarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  compact: boolean;
  onToggleCompact: () => void;
  daemon: DaemonStateSnapshot;
  selectedClip: ClipMetadata | null;
  clipCount: number;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  compact,
  onToggleCompact,
  daemon,
  selectedClip,
  clipCount,
}: SidebarProps) {
  const { lang, t } = useI18n();

  const fillPct =
    daemon.buffer_capacity_sec > 0
      ? Math.min(
          100,
          Math.max(
            0,
            (daemon.buffer_fill_sec / daemon.buffer_capacity_sec) * 100
          )
        )
      : 0;

  const statusColor = daemon.privacy_mode
    ? "bg-amber-500"
    : daemon.tray_state === "recording"
      ? "bg-[var(--accent)]"
      : daemon.tray_state === "buffering"
        ? "bg-[var(--accent)]"
        : "bg-slate-500";

  const bufferTitle = `${t.sidebar.replayBuffer}: ${daemon.buffer_fill_sec.toFixed(
    0
  )}${t.secShort} / ${daemon.buffer_capacity_sec}${
    t.secShort
  } · ${t.sidebar.bufferRam} ${formatBytes(daemon.buffer_bytes, lang)}`;

  const navItems: {
    id: AppTab;
    label: string;
    icon: typeof Film;
    badge?: string;
  }[] = [
    {
      id: "library",
      label: t.sidebar.library,
      icon: Film,
      badge: clipCount > 0 ? String(clipCount) : undefined,
    },
    {
      id: "editor",
      label: t.sidebar.editor,
      icon: Scissors,
      badge: selectedClip ? t.sidebar.editorActive : undefined,
    },
    {
      id: "settings",
      label: t.sidebar.settings,
      icon: Settings,
    },
  ];

  return (
    <aside
      className={`flex shrink-0 flex-col justify-between border-r border-[var(--border-subtle,rgba(255,255,255,0.06))] bg-[var(--bg-sidebar,var(--bg-panel))] transition-[width,padding] duration-200 ${
        compact ? "w-[4.5rem] px-2 py-3" : "w-56 p-3"
      }`}
    >
      <div className="min-w-0">
        {/* Collapse / expand control */}
        <div
          className={`flex items-center pb-2 ${
            compact ? "justify-center" : "justify-between pl-1"
          }`}
        >
          {!compact && (
            <span className="text-xs font-medium text-slate-500">
              {t.sidebar.menuLabel}
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCompact}
            title={compact ? t.sidebar.expand : t.sidebar.collapse}
            aria-label={compact ? t.sidebar.expand : t.sidebar.collapse}
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            {compact ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Navigation links */}
        <nav className={compact ? "space-y-2" : "space-y-1"}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={compact ? item.label : undefined}
                aria-label={item.label}
                className={`group relative flex h-9 w-full items-center rounded-lg text-sm font-medium transition-colors duration-150 ${
                  compact
                    ? "justify-center px-0"
                    : "justify-between px-3 text-left"
                } ${
                  isActive
                    ? "bg-white/[0.07] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-[var(--accent)]"
                  />
                )}
                <span
                  className={`flex items-center ${compact ? "" : "gap-2"}`}
                >
                  <Icon
                    strokeWidth={1.5}
                      className={`h-4 w-4 ${
                      isActive
                        ? "text-[var(--accent-hover)]"
                        : "text-slate-400"
                    }`}
                  />
                  {!compact && item.label}
                </span>
                {!compact && item.badge && (
                  <span
className="font-mono text-[11px] tabular-nums text-slate-500"
                  >
                    {item.badge}
                  </span>
                )}
                {compact && item.badge && (
                  <span
                    className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                      isActive ? "bg-white" : "bg-[var(--accent)]"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {compact ? (
        /* Compact telemetry: vertical replay-buffer fill + state dot */
        <div
          className="flex flex-col items-center gap-2 pb-1"
          title={bufferTitle}
          aria-label={bufferTitle}
        >
          <div className="relative h-24 w-2 overflow-hidden rounded-full border border-black/35 bg-black/30 ring-1 ring-white/20">
            <div
              className={`absolute inset-0 origin-bottom rounded-full transition-transform duration-300 ${statusColor}`}
              style={{ transform: `scaleY(${fillPct / 100})` }}
            />
          </div>
          <span className={`h-2 w-2 rounded-full ${statusColor}`} />
        </div>
      ) : (
        /* Live Replay Buffer Telemetry Card */
        <div className="rounded-xl bg-white/[0.03] p-4 ring-1 ring-white/[0.08]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-200">
            <span className="flex items-center gap-2"><span className={`h-1.5 w-1.5 rounded-full ${statusColor}`} />{t.sidebar.replayBuffer}</span>
            <span className="font-mono tabular-nums text-slate-400">
              {daemon.buffer_fill_sec.toFixed(0)}
              {t.secShort} / {daemon.buffer_capacity_sec}
              {t.secShort}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${statusColor}`}
              style={{ transform: `scaleX(${fillPct / 100})` }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>{t.sidebar.bufferRam}</span>
            <span className="font-mono text-slate-200">
              {formatBytes(daemon.buffer_bytes, lang)}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
            <span>{t.sidebar.noiseSuppression}</span>
            <span
              className={
                daemon.mic_noise_suppression
                  ? "text-slate-200"
                  : "text-slate-500"
              }
            >
              {daemon.mic_noise_suppression
                ? t.sidebar.rnnoiseOn
                : t.sidebar.rnnoiseOff}
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}
