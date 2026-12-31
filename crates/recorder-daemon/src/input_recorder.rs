//! Keyboard/mouse input recording for the video overlay.
//!
//! Polls `GetAsyncKeyState` (Windows only) for a fixed set of gaming keys
//! and mouse buttons. Privacy: only these keys are ever observed — typed
//! text, passwords, and other keys are never recorded. Events live in a
//! bounded in-memory ring (~10 minutes) and are only attached to a clip's
//! metadata when the overlay setting is enabled.

use chrono::{DateTime, Utc};
use core_types::InputEvent;
use parking_lot::Mutex;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// How long input history is kept (covers the 5-minute max replay buffer
/// plus sessions started a little earlier; sessions longer than this keep
/// only their last 10 minutes of overlay events).
#[cfg(windows)]
const RETENTION: Duration = Duration::from_secs(600);
#[cfg(windows)]
const POLL_INTERVAL: Duration = Duration::from_millis(16);
/// Hard cap so a stuck key / macro cannot grow memory without bound.
#[cfg(windows)]
const MAX_EVENTS: usize = 60_000;

/// (virtual-key code, overlay key id). Letters/digits use their ASCII code.
const TRACKED_KEYS: &[(i32, &str)] = &[
    (0x57, "W"),
    (0x41, "A"),
    (0x53, "S"),
    (0x44, "D"),
    (0x51, "Q"),
    (0x45, "E"),
    (0x52, "R"),
    (0x46, "F"),
    (0x47, "G"),
    (0x10, "Shift"),   // VK_SHIFT
    (0x11, "Ctrl"),    // VK_CONTROL
    (0x20, "Space"),   // VK_SPACE
    (0x09, "Tab"),     // VK_TAB
    (0x31, "1"),
    (0x32, "2"),
    (0x33, "3"),
    (0x34, "4"),
    (0x35, "5"),
    (0x26, "Up"),      // VK_UP
    (0x28, "Down"),    // VK_DOWN
    (0x25, "Left"),    // VK_LEFT
    (0x27, "Right"),   // VK_RIGHT
    (0x01, "MouseLeft"),   // VK_LBUTTON
    (0x02, "MouseRight"),  // VK_RBUTTON
    (0x04, "MouseMiddle"), // VK_MBUTTON
    (0x05, "Mouse4"),      // VK_XBUTTON1 (side button, back)
    (0x06, "Mouse5"),      // VK_XBUTTON2 (side button, forward)
];

struct StampedEvent {
    at: DateTime<Utc>,
    key: &'static str,
    pressed: bool,
}

/// Handle used by the daemon runtime. Cheap to clone the `Arc` inside.
pub struct InputRecorder {
    enabled: Arc<AtomicBool>,
    events: Arc<Mutex<VecDeque<StampedEvent>>>,
    _thread: Option<JoinHandle<()>>,
}

impl InputRecorder {
    #[must_use]
    pub fn spawn(enabled: bool) -> Self {
        let enabled_flag = Arc::new(AtomicBool::new(enabled));
        let events: Arc<Mutex<VecDeque<StampedEvent>>> =
            Arc::new(Mutex::new(VecDeque::new()));

        #[cfg(windows)]
        let thread = {
            let enabled_flag = Arc::clone(&enabled_flag);
            let events = Arc::clone(&events);
            thread::Builder::new()
                .name("od-clip-input-recorder".to_string())
                .spawn(move || poll_loop(&enabled_flag, &events))
                .ok()
        };
        #[cfg(not(windows))]
        let thread = None;

        Self {
            enabled: enabled_flag,
            events,
            _thread: thread,
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::SeqCst);
        if !enabled {
            // Drop history immediately so disabling really means "not kept".
            self.events.lock().clear();
        }
    }

    #[must_use]
    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::SeqCst)
    }

    /// Events inside `[start, end]`, rebased so `start` is `t = 0`.
    /// A key already held at `start` gets a synthetic press at `t = 0`.
    #[must_use]
    pub fn events_between(&self, start: DateTime<Utc>, end: DateTime<Utc>) -> Vec<InputEvent> {
        if !self.is_enabled() || end <= start {
            return Vec::new();
        }
        let ring = self.events.lock();
        let mut out: Vec<InputEvent> = Vec::new();

        // Initial held state from the last transition before the window.
        for (_, key) in TRACKED_KEYS {
            let held = ring
                .iter()
                .rev()
                .find(|e| e.key == *key && e.at < start)
                .is_some_and(|e| e.pressed);
            if held {
                out.push(InputEvent {
                    key: (*key).to_string(),
                    pressed: true,
                    timestamp_sec: 0.0,
                });
            }
        }

        for e in ring.iter() {
            if e.at < start {
                continue;
            }
            if e.at > end {
                break;
            }
            out.push(InputEvent {
                key: e.key.to_string(),
                pressed: e.pressed,
                timestamp_sec: (e.at - start).num_milliseconds().max(0) as f64 / 1000.0,
            });
        }
        out
    }
}

#[cfg(windows)]
fn poll_loop(enabled: &AtomicBool, events: &Mutex<VecDeque<StampedEvent>>) {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;

    let mut down = [false; TRACKED_KEYS.len()];
    loop {
        if !enabled.load(Ordering::SeqCst) {
            down = [false; TRACKED_KEYS.len()];
            thread::sleep(Duration::from_millis(250));
            continue;
        }
        let now = Utc::now();
        let mut transitions: Vec<StampedEvent> = Vec::new();
        for (i, (vk, key)) in TRACKED_KEYS.iter().enumerate() {
            let state = unsafe { GetAsyncKeyState(*vk) } as u16;
            let is_down = (state & 0x8000) != 0;
            if is_down != down[i] {
                down[i] = is_down;
                transitions.push(StampedEvent {
                    at: now,
                    key,
                    pressed: is_down,
                });
            }
        }
        if !transitions.is_empty() {
            let mut ring = events.lock();
            ring.extend(transitions);
            let cutoff = now - chrono::Duration::from_std(RETENTION).unwrap_or_default();
            while ring.front().is_some_and(|e| e.at < cutoff) {
                ring.pop_front();
            }
            while ring.len() > MAX_EVENTS {
                ring.pop_front();
            }
        }
        thread::sleep(POLL_INTERVAL);
    }
}
