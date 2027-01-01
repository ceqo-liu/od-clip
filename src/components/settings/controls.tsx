import { useState } from "react";
import { ChevronDown, Plus, Sliders, X } from "lucide-react";
import { InfoTooltip } from "../InfoTooltip";
import type { AppSettings } from "../../types";

export type SettingsUpdater = (
  updater: (prev: AppSettings) => AppSettings
) => void;

export const fieldCls =
  "mt-2 w-full rounded-lg bg-black/35 px-3 py-2 text-xs text-white ring-1 ring-white/[0.08] outline-none transition focus:ring-[var(--accent)]";
export const labelTitleCls = "mb-2 text-xs font-medium text-zinc-300";
export const sectionCls =
  "space-y-4 rounded-lg bg-[var(--bg-panel,rgba(255,255,255,0.025))] p-5 ring-1 ring-white/[0.06]";
export const actionChipBtn =
  "inline-flex items-center gap-2 rounded-lg bg-white/[0.06] px-3 py-2 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.12] hover:text-white";

export function ToggleSwitch({
  checked,
  onChange,
  label,
  hint,
  tooltip,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
  tooltip?: string;
}) {
  return (
    <div
      role="switch"
      aria-checked={checked}
      tabIndex={0}
      onClick={() => onChange(!checked)}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onChange(!checked);
        }
      }}
      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg bg-[var(--bg-card,rgba(255,255,255,0.025))] px-4 py-3 text-left ring-1 ring-[var(--border-subtle,rgba(255,255,255,0.06))] transition hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-[var(--accent)]"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary,#e4e4e7)]">
          <span>{label}</span>
          {tooltip && <InfoTooltip text={tooltip} />}
        </div>
        {hint && (
          <div className="mt-0.5 text-[11px] text-[var(--text-secondary,#a1a1aa)]">
            {hint}
          </div>
        )}
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? "bg-[var(--accent)]" : "bg-white/[0.14]"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? "tranzinc-x-5" : "tranzinc-x-1"
          }`}
        />
      </span>
    </div>
  );
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; warn?: boolean; title?: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg bg-black/35 p-1 ring-1 ring-white/[0.06]">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              active
                ? "bg-[var(--accent)] text-white"
                : opt.warn
                  ? "text-amber-300/80 hover:bg-white/[0.06] hover:text-amber-200"
                  : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            {opt.warn && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function AdvancedAccordion({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg bg-white/[0.02] ring-1 ring-white/[0.05]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <Sliders strokeWidth={1.5} className="h-4 w-4 shrink-0 text-zinc-400" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-200">{title}</div>
            {hint && !open && (
              <div className="truncate text-[11px] text-zinc-500">{hint}</div>
            )}
          </div>
        </div>
        <ChevronDown strokeWidth={1.5} className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 ${
            open ? "rotate-180 text-white" : ""
          }`}
        />
      </button>
      {open && (
        <div className="space-y-4 border-t border-white/[0.05] px-4 py-4">
          {children}
        </div>
      )}
    </div>
  );
}

export function keyEventToComboString(e: React.KeyboardEvent): string | null {
  const ignored = ["Control", "Shift", "Alt", "Meta", "OS"];
  if (ignored.includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");

  let keyName = e.key;
  if (keyName === " ") keyName = "Space";
  else if (keyName.length === 1) keyName = keyName.toUpperCase();
  parts.push(keyName);
  return parts.join("+");
}

export function ExeListEditor({
  title,
  hint,
  items,
  placeholder,
  addLabel,
  emptyLabel,
  onChange,
}: {
  title: string;
  hint: string;
  items: string[];
  placeholder: string;
  addLabel: string;
  emptyLabel: string;
  onChange: (next: string[]) => void;
}) {
  const [input, setInput] = useState("");
  const add = () => {
    const clean = input.trim().toLowerCase();
    if (!clean || items.includes(clean)) return;
    onChange([...items, clean]);
    setInput("");
  };
  return (
    <div className="rounded-lg bg-white/[0.025] p-4 ring-1 ring-white/[0.06]">
      <div className="text-xs font-semibold text-white">{title}</div>
      <div className="mt-0.5 text-[11px] text-zinc-400">{hint}</div>
      <div className="mt-3 flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          className="flex-1 rounded-lg bg-black/35 px-3 py-2 text-xs text-white placeholder-zinc-500 ring-1 ring-white/[0.08] outline-none focus:ring-[var(--accent)]"
        />
        <button
          type="button"
          onClick={add}
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
        >
          <Plus strokeWidth={1.5} className="h-4 w-4" />
          {addLabel}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {items.length === 0 ? (
          <span className="text-[11px] text-zinc-500">{emptyLabel}</span>
        ) : (
          items.map((exe) => (
            <span
              key={exe}
              className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-3 py-1 font-mono tabular-nums text-[11px] text-zinc-200 ring-1 ring-white/[0.07]"
            >
              {exe}
              <button
                type="button"
                onClick={() => onChange(items.filter((x) => x !== exe))}
                className="text-zinc-400 hover:text-rose-400"
              >
                <X strokeWidth={1.5} className="h-4 w-4" />
              </button>
            </span>
          ))
        )}
      </div>
    </div>
  );
}
