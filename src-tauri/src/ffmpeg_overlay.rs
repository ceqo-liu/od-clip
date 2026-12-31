//! Keyboard/mouse video overlay and text overlay (drawtext) filter builders
//! for FFmpeg exports.

use core_types::{InputEvent, SegmentRange, TextOverlaySpec, VideoOverlayMode};
use std::path::Path;

/// One overlay key cell: (key id, label, column units, row, width units).
const OVERLAY_KEYS: &[(&str, &str, f64, usize, f64)] = &[
    ("1", "1", 0.0, 0, 1.0),
    ("2", "2", 1.05, 0, 1.0),
    ("3", "3", 2.1, 0, 1.0),
    ("4", "4", 3.15, 0, 1.0),
    ("5", "5", 4.2, 0, 1.0),
    ("Tab", "Tab", 0.0, 1, 1.7),
    ("Q", "Q", 1.75, 1, 1.0),
    ("W", "W", 2.8, 1, 1.0),
    ("E", "E", 3.85, 1, 1.0),
    ("R", "R", 4.9, 1, 1.0),
    ("Shift", "Shift", 0.0, 2, 1.7),
    ("A", "A", 1.75, 2, 1.0),
    ("S", "S", 2.8, 2, 1.0),
    ("D", "D", 3.85, 2, 1.0),
    ("F", "F", 4.9, 2, 1.0),
    ("G", "G", 5.95, 2, 1.0),
    ("Ctrl", "Ctrl", 0.0, 3, 1.7),
    ("Space", "Space", 1.75, 3, 1.7),
    ("Left", "<", 3.5, 3, 1.0),
    ("Down", "v", 4.55, 3, 1.0),
    ("Up", "^", 5.6, 3, 1.0),
    ("Right", ">", 6.65, 3, 1.0),
];

/// Press intervals per key, mapped from source time through kept `segments`
/// and playback `speed` into output time.
pub(crate) fn overlay_press_intervals(
    events: &[InputEvent],
    segments: &[SegmentRange],
    speed: f64,
) -> Vec<(String, f64, f64)> {
    let mut sorted: Vec<&InputEvent> = events.iter().collect();
    sorted.sort_by(|a, b| a.timestamp_sec.total_cmp(&b.timestamp_sec));

    // Raw press -> release spans in source time.
    let mut open: std::collections::HashMap<&str, f64> = std::collections::HashMap::new();
    let mut spans: Vec<(String, f64, f64)> = Vec::new();
    let last_end = segments.iter().map(|s| s.end_sec).fold(0.0_f64, f64::max);
    for e in sorted {
        if e.pressed {
            open.entry(e.key.as_str()).or_insert(e.timestamp_sec);
        } else if let Some(start) = open.remove(e.key.as_str()) {
            if e.timestamp_sec > start {
                spans.push((e.key.clone(), start, e.timestamp_sec));
            }
        }
    }
    for (key, start) in open {
        if last_end > start {
            spans.push((key.to_string(), start, last_end));
        }
    }

    // Map through segments + speed, merging near-touching spans per key.
    let mut mapped: Vec<(String, f64, f64)> = Vec::new();
    let mut offset = 0.0_f64;
    for seg in segments {
        for (key, start, end) in &spans {
            let s = start.max(seg.start_sec);
            let e = end.min(seg.end_sec);
            if e > s {
                mapped.push((
                    key.clone(),
                    (offset + (s - seg.start_sec)) / speed,
                    (offset + (e - seg.start_sec)) / speed,
                ));
            }
        }
        offset += seg.end_sec - seg.start_sec;
    }
    mapped.sort_by(|a, b| a.1.total_cmp(&b.1));
    mapped.truncate(350);
    mapped
}

/// Builds drawbox/drawtext filters burning the keyboard/mouse overlay into
/// the bottom-left of the frame. Empty when there is nothing to show.
pub(crate) fn input_overlay_filters(
    events: &[InputEvent],
    mode: Option<VideoOverlayMode>,
    segments: &[SegmentRange],
    speed: f64,
    width: u32,
    height: u32,
) -> Vec<String> {
    let Some(mode) = mode else {
        return Vec::new();
    };
    if events.is_empty() || width < 320 || height < 240 {
        return Vec::new();
    }
    let show_keyboard = mode != VideoOverlayMode::Mouse;
    let show_mouse = mode != VideoOverlayMode::Keyboard;

    let unit = (f64::from(height) / 22.0).clamp(20.0, 56.0);
    let gap = unit * 0.08;
    let margin = 24.0;
    let rows_h = 4.0 * unit + 3.0 * gap;
    let y0 = f64::from(height) - margin - rows_h;
    let kb_w = 7.65 * unit;
    let font = (unit * 0.38).round().max(10.0);
    let fontfile = resolve_windows_font_escaped();

    let mut filters: Vec<String> = Vec::new();
    let cell = |filters: &mut Vec<String>, x: f64, y: f64, w: f64, h: f64, label: &str| {
        filters.push(format!(
            "drawbox=x={x:.0}:y={y:.0}:w={w:.0}:h={h:.0}:color=black@0.55:t=fill"
        ));
        if !label.is_empty() {
            filters.push(format!(
                "drawtext=fontfile='{fontfile}':text='{}':fontsize={font:.0}:fontcolor=white:x={:.0}+({w:.0}-text_w)/2:y={y:.0}+({h:.0}-text_h)/2",
                escape_drawtext(label),
                x
            ));
        }
    };

    // key id -> (x, y, w, h, label) for pressed highlights.
    let mut cells: std::collections::HashMap<&str, (f64, f64, f64, f64, &str)> =
        std::collections::HashMap::new();
    if show_keyboard {
        for (key, label, col, row, w_units) in OVERLAY_KEYS {
            let x = margin + col * (unit + gap);
            let y = y0 + (*row as f64) * (unit + gap);
            let w = w_units * unit + (w_units - 1.0) * gap;
            cell(&mut filters, x, y, w, unit, label);
            cells.insert(key, (x, y, w, unit, label));
        }
    }
    if show_mouse {
        let mx = if show_keyboard {
            margin + kb_w + gap * 2.0
        } else {
            margin
        };
        let mw = 1.9 * unit;
        let btn_h = rows_h * 0.45;
        cell(&mut filters, mx, y0, mw, rows_h, "");
        cells.insert("MouseLeft", (mx, y0, mw / 2.0 - 1.0, btn_h, ""));
        cells.insert(
            "MouseRight",
            (mx + mw / 2.0 + 1.0, y0, mw / 2.0 - 1.0, btn_h, ""),
        );
        cells.insert(
            "MouseMiddle",
            (mx + mw / 2.0 - unit * 0.09, y0 + unit * 0.15, unit * 0.18, unit * 0.5, ""),
        );
        // Button separators / wheel base.
        filters.push(format!(
            "drawbox=x={:.0}:y={y0:.0}:w=2:h={btn_h:.0}:color=white@0.35:t=fill",
            mx + mw / 2.0 - 1.0
        ));
        filters.push(format!(
            "drawbox=x={:.0}:y={:.0}:w={:.0}:h={:.0}:color=white@0.45:t=fill",
            mx + mw / 2.0 - unit * 0.09,
            y0 + unit * 0.15,
            unit * 0.18,
            unit * 0.5
        ));
    }

    for (key, start, end) in overlay_press_intervals(events, segments, speed) {
        let Some((x, y, w, h, label)) = cells.get(key.as_str()) else {
            continue;
        };
        let end = end.max(start + 0.05);
        filters.push(format!(
            "drawbox=x={x:.0}:y={y:.0}:w={w:.0}:h={h:.0}:color=0xE11D48@0.95:t=fill:enable='between(t\\,{start:.3}\\,{end:.3})'"
        ));
        if !label.is_empty() {
            filters.push(format!(
                "drawtext=fontfile='{fontfile}':text='{}':fontsize={font:.0}:fontcolor=white:x={x:.0}+({w:.0}-text_w)/2:y={y:.0}+({h:.0}-text_h)/2:enable='between(t\\,{start:.3}\\,{end:.3})'",
                escape_drawtext(label)
            ));
        }
    }
    filters
}

/// Builds a Split & Cut `filter_complex` that concatenates every kept segment
/// for video and each exported audio track. Used when the timeline has more
/// than one non-contiguous fragment.

pub(crate) fn resolve_windows_font_escaped() -> &'static str {
    const CANDIDATES: [(&str, &str); 3] = [
        (
            "C:/Windows/Fonts/segoeui.ttf",
            "C\\:/Windows/Fonts/segoeui.ttf",
        ),
        ("C:/Windows/Fonts/arial.ttf", "C\\:/Windows/Fonts/arial.ttf"),
        (
            "C:/Windows/Fonts/tahoma.ttf",
            "C\\:/Windows/Fonts/tahoma.ttf",
        ),
    ];
    for (fs_path, escaped) in CANDIDATES {
        if Path::new(fs_path).is_file() {
            return escaped;
        }
    }
    "C\\:/Windows/Fonts/segoeui.ttf"
}

pub(crate) fn escape_drawtext(input: &str) -> String {
    input
        .replace('\\', "\\\\")
        .replace(':', "\\:")
        .replace('\'', "\\'")
        .replace('%', "\\%")
        .replace(',', "\\,")
        .replace(';', "\\;")
}

pub(crate) fn format_drawtext_filter(spec: &TextOverlaySpec) -> String {
    let escaped = escape_drawtext(&spec.text);
    let fontfile = resolve_windows_font_escaped();
    let x_frac = spec.x_norm.clamp(0.0, 1.0);
    let y_frac = spec.y_norm.clamp(0.0, 1.0);
    let font_size = spec.font_size.clamp(12, 160);
    let color = if spec.color_hex.trim().is_empty() {
        "#FFFFFF"
    } else {
        spec.color_hex.trim()
    };

    let mut filter = format!(
        "drawtext=fontfile='{fontfile}':text='{escaped}':fontsize={font_size}:fontcolor={color}:borderw=2:bordercolor=black@0.85:x=(w-text_w)*{x_frac:.3}:y=(h-text_h)*{y_frac:.3}"
    );
    if let (Some(s), Some(e)) = (spec.start_sec, spec.end_sec) {
        if e > s {
            filter.push_str(&format!(
                ":enable='between(t\\,{:.3}\\,{:.3})'",
                s.max(0.0),
                e
            ));
        }
    }
    filter
}

/// Encodes the filtered MP4, preferring GPU NVENC and falling back to CPU `libx264`.
