//! Dynamic (auto-detected) per-app audio slots, split from `capture.rs`
//! to keep files pushable. Child module: may use `capture` privates.

use super::*;

impl AudioPipelineHandle {
    /// Polls idle enabled app slots and spawns capture threads only when a matching process is running.
    pub fn poll_idle_app_slots(&self) {
        if self.stop_flag.load(Ordering::Relaxed) {
            return;
        }
        let mut slots = self.app_slots.lock();
        let mut threads = self.threads.lock();
        for slot in slots.iter_mut() {
            if !slot.config.enabled
                || slot.config.process_names.is_empty()
                || slot.running.load(Ordering::Relaxed)
            {
                continue;
            }
            if let Ok(Some(session)) = find_best_pid_for_processes(&slot.config.process_names) {
                let (cmd_tx, cmd_rx) = bounded(8);
                slot.running.store(true, Ordering::Relaxed);
                slot.cmd_tx = Some(cmd_tx);
                let slot_idx = slot.slot_idx;
                let process_names = slot.config.process_names.clone();
                let label = slot.config.label.clone();
                let tel = Arc::clone(&slot.telemetry);
                let running = Arc::clone(&slot.running);
                let pcm_tx = self.pcm_tx.clone();
                let warn_tx = self.out_tx.clone();
                let clock = self.clock;
                let base_pts = Arc::clone(&self.base_pts_us);
                let stop = Arc::clone(&self.stop_flag);
                let initial_pid = session.pid;
                if let Ok(handle) = thread::Builder::new()
                    .name(format!("rustclip-audio-app-{slot_idx}"))
                    .spawn(move || {
                        run_app_slot_capture_loop(
                            slot_idx,
                            label,
                            process_names,
                            initial_pid,
                            base_pts,
                            clock,
                            cmd_rx,
                            pcm_tx,
                            warn_tx,
                            tel,
                            running,
                            stop,
                        );
                    })
                {
                    threads.push(handle);
                } else {
                    slot.running.store(false, Ordering::Relaxed);
                }
            }
        }
    }

    /// Assigns a preallocated dynamic slot to an auto-detected app and starts
    /// capturing it. Returns the slot index, the existing index if this app is
    /// already assigned, or `None` when no dynamic slot is free.
    pub fn assign_dynamic_app_slot(&self, label: &str, exe_name: &str, pid: u32) -> Option<u8> {
        if self.stop_flag.load(Ordering::Relaxed) {
            return None;
        }
        let mut slots = self.app_slots.lock();
        if let Some(existing) = slots.iter().find(|s| {
            s.config.id.starts_with("auto:")
                && s.config
                    .process_names
                    .iter()
                    .any(|p| p.eq_ignore_ascii_case(exe_name))
        }) {
            return Some(existing.slot_idx);
        }
        let slot = slots
            .iter_mut()
            .find(|s| s.config.id == "auto:empty")?;
        let slot_idx = slot.slot_idx;
        slot.config = AppAudioSlotConfig {
            id: format!("auto:{}", exe_name.to_ascii_lowercase()),
            label: label.to_string(),
            process_names: vec![exe_name.to_string()],
            volume: 1.0,
            muted: false,
            enabled: true,
            // The app is already audible in the game/system loopback mix;
            // the dynamic slot is a clean stem only, never a second copy.
            exclude_from_mix: Some(true),
        };
        let tel = Arc::clone(&slot.telemetry);
        let running = Arc::clone(&slot.running);
        // Activate the mixer stem first so its header precedes any packets.
        let _ = self
            .mixer_cmd_tx
            .send(MixerControl::ActivateAppSlot { slot_idx });
        // The caller already enumerated sessions and knows the pid;
        // re-enumerating here would block the coordinator thread again.
        // The capture loop re-resolves by process name if this pid dies.
        {
            let (cmd_tx, cmd_rx) = bounded(8);
            running.store(true, Ordering::Relaxed);
            slot.cmd_tx = Some(cmd_tx);
            let mut threads = self.threads.lock();
            let spawn = thread::Builder::new()
                .name(format!("rustclip-audio-app-{slot_idx}"))
                .spawn({
                    let label = label.to_string();
                    let process_names = vec![exe_name.to_string()];
                    let pcm_tx = self.pcm_tx.clone();
                    let warn_tx = self.out_tx.clone();
                    let clock = self.clock;
                    let base_pts = Arc::clone(&self.base_pts_us);
                    let stop = Arc::clone(&self.stop_flag);
                    let initial_pid = pid;
                    move || {
                        run_app_slot_capture_loop(
                            slot_idx,
                            label,
                            process_names,
                            initial_pid,
                            base_pts,
                            clock,
                            cmd_rx,
                            pcm_tx,
                            warn_tx,
                            tel,
                            running,
                            stop,
                        );
                    }
                });
            match spawn {
                Ok(handle) => threads.push(handle),
                Err(_) => slot.running.store(false, Ordering::Relaxed),
            }
        }
        Some(slot_idx)
    }

}
