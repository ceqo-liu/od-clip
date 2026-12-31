import { useMemo } from "react";
import type { InputEvent, VideoOverlayMode } from "../types";

// Keyboard layout shown on the overlay (rows of key ids).
const KEY_ROWS: { key: string; label: string; wide?: boolean }[][] = [
  [
    { key: "1", label: "1" },
    { key: "2", label: "2" },
    { key: "3", label: "3" },
    { key: "4", label: "4" },
    { key: "5", label: "5" },
  ],
  [
    { key: "Tab", label: "Tab", wide: true },
    { key: "Q", label: "Q" },
    { key: "W", label: "W" },
    { key: "E", label: "E" },
    { key: "R", label: "R" },
  ],
  [
    { key: "Shift", label: "Shift", wide: true },
    { key: "A", label: "A" },
    { key: "S", label: "S" },
    { key: "D", label: "D" },
    { key: "F", label: "F" },
    { key: "G", label: "G" },
  ],
  [
    { key: "Ctrl", label: "Ctrl", wide: true },
    { key: "Space", label: "Space", wide: true },
    { key: "Left", label: "←" },
    { key: "Down", label: "↓" },
    { key: "Up", label: "↑" },
    { key: "Right", label: "→" },
  ],
];

export function pressedKeysAt(
  events: InputEvent[],
  timeSec: number
): Set<string> {
  const down = new Set<string>();
  for (const e of events) {
    if (e.timestamp_sec > timeSec) break;
    if (e.pressed) down.add(e.key);
    else down.delete(e.key);
  }
  return down;
}

interface InputOverlayProps {
  events: InputEvent[];
  mode: VideoOverlayMode;
  currentTime: number;
}

/** Medal-style keyboard/mouse overlay synced to editor playback time. */
export function InputOverlay({ events, mode, currentTime }: InputOverlayProps) {
  const sorted = useMemo(
    () => [...events].sort((a, b) => a.timestamp_sec - b.timestamp_sec),
    [events]
  );
  const down = pressedKeysAt(sorted, currentTime);
  const showKeyboard = mode !== "mouse";
  const showMouse = mode !== "keyboard";

  const keyCls = (key: string, wide?: boolean) =>
    `flex h-7 items-center justify-center rounded-md text-[10px] font-semibold ring-1 transition-colors ${
      wide ? "min-w-12 px-1.5" : "w-7"
    } ${
      down.has(key)
        ? "bg-[#E11D48] text-white ring-[#E11D48]"
        : "bg-black/55 text-slate-200 ring-white/25"
    }`;

  const mouseBtnCls = (key: string) =>
    `flex-1 transition-colors ${
      down.has(key) ? "bg-[#E11D48]" : "bg-black/55"
    }`;

  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-end gap-2">
      {showKeyboard && (
        <div className="flex flex-col gap-1">
          {KEY_ROWS.map((row, i) => (
            <div key={i} className="flex gap-1">
              {row.map((k) => (
                <div key={k.key} className={keyCls(k.key, k.wide)}>
                  {k.label}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {showMouse && (
        <div className="flex h-[7.75rem] w-14 flex-col overflow-hidden rounded-t-[1.75rem] rounded-b-2xl ring-1 ring-white/25">
          <div className="flex h-14 gap-px bg-white/25">
            <div className={mouseBtnCls("MouseLeft")} />
            <div className="flex w-2.5 flex-col bg-black/55">
              <div
                className={`mx-auto mt-1.5 h-4 w-1.5 rounded-full ${
                  down.has("MouseMiddle") ? "bg-[#E11D48]" : "bg-slate-400"
                }`}
              />
            </div>
            <div className={mouseBtnCls("MouseRight")} />
          </div>
          <div className="flex-1 bg-black/55" />
        </div>
      )}
    </div>
  );
}
