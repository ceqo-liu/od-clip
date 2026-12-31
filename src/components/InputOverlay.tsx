import { useEffect, useMemo, useRef, useState } from "react";
import type { InputEvent, OverlayLayout, VideoOverlayMode } from "../types";

// Keyboard layout shown on the overlay (rows of key ids, width in units).
const KEY_ROWS: { key: string; label: string; units?: number }[][] = [
  [
    { key: "1", label: "1" },
    { key: "2", label: "2" },
    { key: "3", label: "3" },
    { key: "4", label: "4" },
    { key: "5", label: "5" },
  ],
  [
    { key: "Tab", label: "Tab", units: 1.7 },
    { key: "Q", label: "Q" },
    { key: "W", label: "W" },
    { key: "E", label: "E" },
    { key: "R", label: "R" },
  ],
  [
    { key: "Shift", label: "Shift", units: 1.7 },
    { key: "A", label: "A" },
    { key: "S", label: "S" },
    { key: "D", label: "D" },
    { key: "F", label: "F" },
    { key: "G", label: "G" },
  ],
  [
    { key: "Ctrl", label: "Ctrl", units: 1.7 },
    { key: "Space", label: "Space", units: 1.7 },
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
  layout?: OverlayLayout;
  /** Clip width/height, so overlay anchors to the actual video rect. */
  aspectRatio?: number;
}

const CRIMSON = "#E11D48";
const KEY_BG = "rgba(10,10,14,0.62)";

/**
 * Medal-style keyboard/mouse overlay synced to editor playback time.
 * Mouse is an SVG silhouette (~0.62 width:height, split buttons + wheel),
 * same height as the keyboard block. Layout anchors the same fraction of
 * the overlay box at that fraction of the frame, matching export burn-in.
 */
export function InputOverlay({
  events,
  mode,
  currentTime,
  layout,
  aspectRatio,
}: InputOverlayProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setBox({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const sorted = useMemo(
    () => [...events].sort((a, b) => a.timestamp_sec - b.timestamp_sec),
    [events]
  );
  const down = pressedKeysAt(sorted, currentTime);
  const showKeyboard = mode !== "mouse";
  const showMouse = mode !== "keyboard";
  const scale = Math.min(2, Math.max(0.4, layout?.scale ?? 1));
  const x = Math.min(100, Math.max(0, layout?.x_percent ?? 2));
  const y = Math.min(100, Math.max(0, layout?.y_percent ?? 98));
  const opacity = Math.min(1, Math.max(0.1, layout?.opacity ?? 1));

  // Match ffmpeg burn-in: unit = frameHeight / 22 * scale, measured on the
  // displayed video rect so relative size is identical at any preview size.
  const ar = aspectRatio && aspectRatio > 0 ? aspectRatio : 16 / 9;
  const rectW = Math.min(box.w, box.h * ar);
  const rectH = rectW / ar;
  const rectX = (box.w - rectW) / 2;
  const rectY = (box.h - rectH) / 2;
  const unit = (rectH / 22) * scale;
  const gap = unit * 0.1;
  const blockH = 4 * unit + 3 * gap;
  const mouseW = blockH * 0.62;
  const mouseFill = (key: string) => (down.has(key) ? CRIMSON : KEY_BG);
  const shell =
    "M31 1.5 C47 1.5 58 13 59.5 30 C60.8 45 60.5 68 57 83 C54.5 94 45 99 31 99 C17 99 7.5 94 5 83 C1.5 68 1.2 45 2.5 30 C4 13 15 1.5 31 1.5 Z";

  return (
    <div
      ref={boxRef}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {rectH > 0 && (
      <div
        className="absolute flex items-end"
        style={{
          left: rectX + (rectW * x) / 100,
          top: rectY + (rectH * y) / 100,
          gap: gap * 2,
          opacity,
          transform: `translate(-${x}%, -${y}%)`,
        }}
      >
        {showKeyboard && (
          <div className="flex flex-col" style={{ gap }}>
            {KEY_ROWS.map((row, i) => (
              <div key={i} className="flex" style={{ gap }}>
                {row.map((k) => {
                  const units = k.units ?? 1;
                  const active = down.has(k.key);
                  return (
                    <div
                      key={k.key}
                      className="flex items-center justify-center font-semibold text-slate-100 transition-colors duration-75"
                      style={{
                        width: units * unit + (units - 1) * gap,
                        height: unit,
                        fontSize: unit * 0.36,
                        borderRadius: unit * 0.22,
                        background: active ? CRIMSON : KEY_BG,
                        boxShadow: `inset 0 0 0 1px ${
                          active ? CRIMSON : "rgba(255,255,255,0.28)"
                        }`,
                      }}
                    >
                      {k.label}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        {showMouse && (
          <svg
            width={mouseW * (68 / 62)}
            height={blockH}
            viewBox="-6 0 68 100"
            aria-hidden="true"
            style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.45))" }}
          >
            <defs>
              <clipPath id="od-mouse-shell">
                <path d={shell} />
              </clipPath>
            </defs>
            <g clipPath="url(#od-mouse-shell)">
              <rect x="0" y="0" width="62" height="100" fill={KEY_BG} />
              <rect
                x="0"
                y="0"
                width="30"
                height="42"
                fill={mouseFill("MouseLeft")}
                style={{ transition: "fill 75ms" }}
              />
              <rect
                x="32"
                y="0"
                width="30"
                height="42"
                fill={mouseFill("MouseRight")}
                style={{ transition: "fill 75ms" }}
              />
              <rect x="30.4" y="0" width="1.2" height="42" fill="rgba(255,255,255,0.35)" />
              <rect
                x="-5"
                y="51"
                width="6"
                height="14"
                rx="3"
                fill={mouseFill("Mouse5")}
                stroke="rgba(255,255,255,0.35)"
                strokeWidth="1"
                style={{ transition: "fill 75ms" }}
              />
              <rect x="4" y="41.4" width="54" height="1.2" fill="rgba(255,255,255,0.25)" />
              <rect
                x="27.8"
                y="9"
                width="6.4"
                height="20"
                rx="3.2"
                fill={down.has("MouseMiddle") ? CRIMSON : "rgba(226,232,240,0.85)"}
                stroke="rgba(0,0,0,0.45)"
                strokeWidth="1"
                style={{ transition: "fill 75ms" }}
              />
            </g>
            {/* Side buttons (Mouse4 back / Mouse5 forward) on left edge */}
            <rect
              x="-5"
              y="34"
              width="6"
              height="14"
              rx="3"
              fill={mouseFill("Mouse4")}
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="1"
              style={{ transition: "fill 75ms" }}
            />
            <path
              d={shell}
              fill="none"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="1.4"
            />
          </svg>
        )}
      </div>
      )}
    </div>
  );
}
