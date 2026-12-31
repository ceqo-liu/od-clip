//! Auto-detected per-app audio tracks, split from `daemon.rs` to keep
//! files pushable. Child module: may use `daemon` privates.

use super::*;

impl DaemonRuntime {
    /// Every 2 s, give apps that actually produce sound their own track.
    /// Manual slots take precedence; the detected game and system processes
    /// are excluded. Assigned slots stay for the pipeline's lifetime.
    pub(crate) fn poll_auto_app_tracks(&mut self) {
        if !self.settings.audio.auto_app_audio_tracks
            || !self.settings.audio.separate_tracks
            || self.privacy_mode
            || self.audio.is_none()
        {
            return;
        }
        if self
            .last_auto_app_poll
            .is_some_and(|t| t.elapsed() < Duration::from_secs(2))
        {
            return;
        }
        self.last_auto_app_poll = Some(Instant::now());
        let Ok(apps) = list_active_audio_apps() else {
            return;
        };
        let game_exe = self
            .active_game
            .as_ref()
            .map(|g| g.executable_name.to_ascii_lowercase());
        let game_pid = self.active_game.as_ref().map(|g| g.process_id);
        for app in apps {
            if !app.is_active || app.peak <= 0.0001 {
                continue;
            }
            let exe_l = app.exe_name.to_ascii_lowercase();
            if Some(app.pid) == game_pid
                || game_exe.as_deref() == Some(exe_l.as_str())
                || is_system_audio_process(&exe_l)
                || self.settings.audio.app_audio_slots.iter().any(|s| {
                    s.process_names
                        .iter()
                        .any(|p| p.eq_ignore_ascii_case(&app.exe_name))
                })
            {
                continue;
            }
            let label = pretty_app_label(&app.exe_name);
            let Some(audio) = &self.audio else { return };
            if let Some(idx) = audio.assign_dynamic_app_slot(&label, &app.exe_name) {
                if !self.dynamic_app_labels.iter().any(|(i, _)| *i == idx) {
                    info!("Auto app audio track: {label} ({}) -> slot {idx}", app.exe_name);
                    self.dynamic_app_labels.push((idx, label));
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

