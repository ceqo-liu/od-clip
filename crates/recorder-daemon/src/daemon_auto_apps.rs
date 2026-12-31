//! Auto-detected per-app audio tracks, split from `daemon.rs` to keep
//! files pushable. Child module: may use `daemon` privates.
//!
//! WASAPI session enumeration can block for a long time on some systems,
//! so it runs on a dedicated thread (`AutoAppPoller`), never on the
//! coordinator thread that also drives game detection and capture start.
//! The coordinator only publishes a cheap config snapshot and drains
//! ready-made candidates from a channel.

use super::*;

/// One app that is actually producing sound, ready for slot assignment.
pub(crate) struct AutoAppCandidate {
    label: String,
    exe_name: String,
    pid: u32,
}

/// Snapshot the coordinator publishes for the poller thread.
#[derive(Default, Clone)]
struct AutoAppPollConfig {
    enabled: bool,
    manual_exes: Vec<String>,
    game_exe: Option<String>,
    game_pid: Option<u32>,
}

/// Background thread enumerating audio sessions every 2 s.
pub(crate) struct AutoAppPoller {
    config: Arc<RwLock<AutoAppPollConfig>>,
    candidates_rx: Receiver<Vec<AutoAppCandidate>>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl AutoAppPoller {
    pub(crate) fn spawn() -> Self {
        let config = Arc::new(RwLock::new(AutoAppPollConfig::default()));
        let (candidates_tx, candidates_rx) = bounded::<Vec<AutoAppCandidate>>(4);
        let stop = Arc::new(AtomicBool::new(false));
        let thread = {
            let config = Arc::clone(&config);
            let stop = Arc::clone(&stop);
            thread::Builder::new()
                .name("odclip-auto-app-poll".to_string())
                .spawn(move || {
                    while !stop.load(Ordering::Relaxed) {
                        // Clone the snapshot and drop the lock before
                        // enumerating, so a slow enumeration can never
                        // block the coordinator publishing a new config.
                        let cfg = config.read().clone();
                        let candidates = if cfg.enabled {
                            collect_candidates(&cfg)
                        } else {
                            Vec::new()
                        };
                        if !candidates.is_empty() {
                            let _ = candidates_tx.try_send(candidates);
                        }
                        // Interruptible 2 s wait so shutdown never stalls.
                        for _ in 0..20 {
                            if stop.load(Ordering::Relaxed) {
                                return;
                            }
                            thread::sleep(Duration::from_millis(100));
                        }
                    }
                })
                .ok()
        };
        Self {
            config,
            candidates_rx,
            stop,
            thread,
        }
    }

    fn publish_config(&self, cfg: AutoAppPollConfig) {
        *self.config.write() = cfg;
    }

    pub(crate) fn stop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        // Deliberately no join: if session enumeration is wedged inside
        // WASAPI, shutdown must not wedge with it. The thread is detached
        // and exits on its next stop check (or with the process).
        let _ = self.thread.take();
    }
}

/// Enumerates WASAPI sessions and filters to assignable candidates.
/// Runs only on the poller thread.
fn collect_candidates(cfg: &AutoAppPollConfig) -> Vec<AutoAppCandidate> {
    let Ok(apps) = list_active_audio_apps() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for app in apps {
        if !app.is_active || app.peak <= 0.0001 {
            continue;
        }
        let exe_l = app.exe_name.to_ascii_lowercase();
        if Some(app.pid) == cfg.game_pid
            || cfg.game_exe.as_deref() == Some(exe_l.as_str())
            || is_system_audio_process(&exe_l)
            || cfg
                .manual_exes
                .iter()
                .any(|p| p.eq_ignore_ascii_case(&app.exe_name))
        {
            continue;
        }
        out.push(AutoAppCandidate {
            label: pretty_app_label(&app.exe_name),
            exe_name: app.exe_name,
            pid: app.pid,
        });
    }
    out
}

impl DaemonRuntime {
    /// Publishes the poller config and assigns slots for candidates the
    /// poller thread found. Cheap: no enumeration on this thread.
    /// Manual slots take precedence; the detected game and system
    /// processes are excluded by the poller. Assigned slots stay for the
    /// pipeline's lifetime.
    pub(crate) fn poll_auto_app_tracks(&mut self) {
        let enabled = self.settings.audio.auto_app_audio_tracks
            && self.settings.audio.separate_tracks
            && !self.privacy_mode
            && self.audio.is_some();
        self.auto_app_poller.publish_config(AutoAppPollConfig {
            enabled,
            manual_exes: self
                .settings
                .audio
                .app_audio_slots
                .iter()
                .flat_map(|s| s.process_names.iter().cloned())
                .collect(),
            game_exe: self
                .active_game
                .as_ref()
                .map(|g| g.executable_name.to_ascii_lowercase()),
            game_pid: self.active_game.as_ref().map(|g| g.process_id),
        });
        if !enabled {
            // Drop anything queued while the feature was on.
            while self.auto_app_poller.candidates_rx.try_recv().is_ok() {}
            return;
        }
        while let Ok(candidates) = self.auto_app_poller.candidates_rx.try_recv() {
            for cand in candidates {
                let Some(audio) = &self.audio else { return };
                if let Some(idx) =
                    audio.assign_dynamic_app_slot(&cand.label, &cand.exe_name, cand.pid)
                {
                    if !self.dynamic_app_labels.iter().any(|(i, _)| *i == idx) {
                        info!(
                            "Auto app audio track: {} ({}) -> slot {idx}",
                            cand.label, cand.exe_name
                        );
                        self.dynamic_app_labels.push((idx, cand.label));
                        self.dynamic_app_labels.sort_by_key(|(i, _)| *i);
                        let mut labels: Vec<(u8, String)> = self
                            .settings
                            .audio
                            .app_audio_slots
                            .iter()
                            .take(16)
                            .enumerate()
                            .filter(|(_, s)| s.enabled)
                            .map(|(i, s)| (i as u8, s.label.clone()))
                            .collect();
                        labels.extend(self.dynamic_app_labels.iter().cloned());
                        self.router.set_app_audio_labels(labels);
                    }
                }
            }
        }
    }
}

fn is_system_audio_process(exe_l: &str) -> bool {
    matches!(
        exe_l,
        "audiodg.exe"
            | "svchost.exe"
            | "system"
            | "systemsettings.exe"
            | "shellexperiencehost.exe"
            | "startmenuexperiencehost.exe"
            | "searchhost.exe"
            | "textinputhost.exe"
            | "dwm.exe"
            | "csrss.exe"
            | "smss.exe"
            | "wininit.exe"
            | "services.exe"
            | "lsass.exe"
            | "fontdrvhost.exe"
            | "conhost.exe"
            | "runtimebroker.exe"
            | "applicationframehost.exe"
            | "od-clip.exe"
            | "ikoch.exe"
            | "recorder-daemon.exe"
    )
}

/// Human label for an auto-detected app track.
fn pretty_app_label(exe_name: &str) -> String {
    let exe_l = exe_name.to_ascii_lowercase();
    let known: &[(&str, &str)] = &[
        ("discord", "Discord"),
        ("whatsapp", "WhatsApp"),
        ("telegram", "Telegram"),
        ("spotify", "Spotify"),
        ("brave", "Brave"),
        ("chrome", "Chrome"),
        ("msedge", "Edge"),
        ("firefox", "Firefox"),
        ("opera", "Opera"),
        ("vivaldi", "Vivaldi"),
        ("arc", "Arc"),
        ("slack", "Slack"),
        ("teams", "Teams"),
        ("zoom", "Zoom"),
        ("obs64", "OBS"),
        ("vlc", "VLC"),
        ("mpv", "mpv"),
        ("itunes", "iTunes"),
        ("applemusic", "Apple Music"),
        ("tidal", "TIDAL"),
        ("deezer", "Deezer"),
        ("soundcloud", "SoundCloud"),
        ("youtube", "YouTube"),
        ("steam", "Steam"),
        ("epicgameslauncher", "Epic Games"),
        ("robloxplayerbeta", "Roblox"),
    ];
    for (needle, label) in known {
        if exe_l.contains(needle) {
            return (*label).to_string();
        }
    }
    let base = exe_name
        .strip_suffix(".exe")
        .or_else(|| exe_name.strip_suffix(".EXE"))
        .unwrap_or(exe_name);
    let mut chars = base.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => "App".to_string(),
    }
}

