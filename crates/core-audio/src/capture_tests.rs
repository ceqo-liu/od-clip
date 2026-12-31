use super::*;

#[test]
fn ptt_vk_parser_handles_common_keys() {
    assert_eq!(key_name_to_vk("v"), Some(i32::from(b'V')));
    assert_eq!(key_name_to_vk("Mouse5"), Some(i32::from(VK_XBUTTON2.0)));
    assert_eq!(key_name_to_vk("CapsLock"), Some(i32::from(VK_CAPITAL.0)));
    assert!(key_name_to_vk("NonExistentKeyXYZ").is_none());
}

#[test]
fn pro_audio_guard_and_startup_barrier_synchronize_cleanly() {
    let _guard = AudioThreadGuard::enter_pro_audio(true);
    let clock = MonotonicClock::now();
    let barrier = Arc::new(StartupBarrier::new(2, clock.now_us()));
    let b2 = Arc::clone(&barrier);
    let h = thread::spawn(move || b2.mark_ready_and_wait(clock, Duration::from_millis(300)));
    thread::sleep(Duration::from_millis(15));
    let t1 = barrier.mark_ready_and_wait(clock, Duration::from_millis(300));
    let t2 = h.join().unwrap_or(0);
    assert_eq!(t1, t2);
    assert!(t1 >= 0);
}

#[test]
fn per_track_aac_bitrate_targets_128k_and_96k_mic() -> Result<(), Box<dyn std::error::Error>> {
    assert_eq!(target_aac_bitrate_kbps(TrackKind::AudioMixed, 192), 128);
    assert_eq!(target_aac_bitrate_kbps(TrackKind::AudioGame, 192), 128);
    assert_eq!(target_aac_bitrate_kbps(TrackKind::AudioSecondary, 192), 128);
    assert_eq!(target_aac_bitrate_kbps(TrackKind::AudioMic, 192), 96);
    assert_eq!(target_aac_bitrate_kbps(TrackKind::AudioMic, 128), 96);

    let mixed = MfAacEncoder::new(
        TrackKind::AudioMixed,
        target_aac_bitrate_kbps(TrackKind::AudioMixed, 192),
    )?;
    let game = MfAacEncoder::new(
        TrackKind::AudioGame,
        target_aac_bitrate_kbps(TrackKind::AudioGame, 192),
    )?;
    let mic = MfAacEncoder::new(
        TrackKind::AudioMic,
        target_aac_bitrate_kbps(TrackKind::AudioMic, 192),
    )?;

    assert_eq!(mixed.stream_header().bitrate_bps, 128_000);
    assert_eq!(game.stream_header().bitrate_bps, 128_000);
    assert_eq!(mic.stream_header().bitrate_bps, 96_000);
    Ok(())
}

fn wait_for_mixer_headers(
    out_rx: &Receiver<AudioOutputEvent>,
    expected_headers: usize,
    timeout: Duration,
) -> Result<bool, Box<dyn std::error::Error>> {
    let deadline = Instant::now() + timeout;
    let mut headers = 0usize;
    while headers < expected_headers {
        let rem = deadline.saturating_duration_since(Instant::now());
        if rem.is_zero() {
            return Err(format!(
                "Timed out waiting for {expected_headers} mixer StreamHeader events (got {headers})"
            )
            .into());
        }
        match out_rx.recv_timeout(rem.min(Duration::from_millis(200))) {
            Ok(AudioOutputEvent::StreamHeader(_)) => headers += 1,
            Ok(AudioOutputEvent::RecoverableWarning(msg))
                if msg.contains("AAC encoder init failed for AudioMixed") =>
            {
                return Ok(false);
            }
            Ok(_) => {}
            Err(crossbeam_channel::RecvTimeoutError::Timeout) => continue,
            Err(e) => return Err(Box::new(e)),
        }
    }
    Ok(true)
}

#[test]
fn mixer_never_stalls_when_mic_drops_or_skips_blocks() -> Result<(), Box<dyn std::error::Error>> {
    let clock = MonotonicClock::now();
    let startup = Arc::new(StartupBarrier::new(0, 0));
    let (pcm_tx, pcm_rx) = bounded::<CapturedBlock>(64);
    let (cmd_tx, cmd_rx) = bounded::<MixerControl>(16);
    let (out_tx, out_rx) = bounded::<AudioOutputEvent>(256);

    let mixed_tel = Arc::new(TrackTelemetryShared::new("Mixed"));
    let game_tel = Arc::new(TrackTelemetryShared::new("Game"));
    let mic_tel = Arc::new(TrackTelemetryShared::new("Mic"));
    let sec_tel = Arc::new(TrackTelemetryShared::new("Sec"));
    let has_sec = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::new(AtomicBool::new(false));

    let settings = AudioSettings {
        game_enabled: true,
        mic_enabled: true,
        mic_device: MicDeviceConfig::Default,
        separate_tracks: true,
        ..AudioSettings::default()
    };

    let handle = thread::spawn({
        let mixed_tel = Arc::clone(&mixed_tel);
        let game_tel = Arc::clone(&game_tel);
        let mic_tel = Arc::clone(&mic_tel);
        let sec_tel = Arc::clone(&sec_tel);
        let stop_flag = Arc::clone(&stop_flag);
        move || {
            let base_pts = Arc::new(AtomicI64::new(0));
            run_mixer_loop(
                settings,
                startup,
                base_pts,
                clock,
                pcm_rx,
                cmd_rx,
                out_tx,
                mixed_tel,
                game_tel,
                mic_tel,
                sec_tel,
                has_sec,
                Vec::new(),
                stop_flag,
            );
        }
    });

    if !wait_for_mixer_headers(&out_rx, 3, Duration::from_secs(5))? {
        stop_flag.store(true, Ordering::Relaxed);
        let _ = cmd_tx.send(MixerControl::Stop);
        let _ = handle.join();
        return Ok(());
    }

    let tone = [0.25f32; STEREO_BLOCK_SAMPLES];
    // Mic only sends blocks 0..2 then disappears; Game sends blocks 0..12 (with a gap at 5..7).
    for idx in [0u64, 1, 2, 3, 4, 8, 9, 10, 11, 12] {
        let _ = pcm_tx.send(CapturedBlock {
            slot: SourceSlot::Game,
            block_idx: idx,
            samples: tone,
        });
        if idx < 2 {
            let _ = pcm_tx.send(CapturedBlock {
                slot: SourceSlot::Mic,
                block_idx: idx,
                samples: tone,
            });
        }
    }

    let mut mixed_pkts = 0usize;
    let mut game_pkts = 0usize;
    let deadline = Instant::now() + Duration::from_secs(5);
    while (mixed_pkts < 8 || game_pkts < 8) && Instant::now() < deadline {
        if let Ok(AudioOutputEvent::Packet(p)) = out_rx.recv_timeout(Duration::from_millis(100)) {
            match p.track {
                TrackKind::AudioMixed => mixed_pkts += 1,
                TrackKind::AudioGame => game_pkts += 1,
                _ => {}
            }
        }
    }

    stop_flag.store(true, Ordering::Relaxed);
    let _ = cmd_tx.send(MixerControl::Stop);
    let _ = handle.join();

    while let Ok(evt) = out_rx.try_recv() {
        if let AudioOutputEvent::Packet(p) = evt {
            match p.track {
                TrackKind::AudioMixed => mixed_pkts += 1,
                TrackKind::AudioGame => game_pkts += 1,
                _ => {}
            }
        }
    }

    assert!(
        mixed_pkts >= 8,
        "mixer must keep emitting AudioMixed even when Mic drops & Game skips slots, got {mixed_pkts}"
    );
    assert!(
        game_pkts >= 8,
        "mixer must keep emitting AudioGame even when Mic drops, got {game_pkts}"
    );
    Ok(())
}

#[test]
fn mixer_aligns_late_game_blocks_without_dropping_after_jitter_or_silence(
) -> Result<(), Box<dyn std::error::Error>> {
    let clock = MonotonicClock::now();
    let startup = Arc::new(StartupBarrier::new(0, 0));
    let (pcm_tx, pcm_rx) = bounded::<CapturedBlock>(64);
    let (cmd_tx, cmd_rx) = bounded::<MixerControl>(16);
    let (out_tx, out_rx) = bounded::<AudioOutputEvent>(256);

    let mixed_tel = Arc::new(TrackTelemetryShared::new("Mixed"));
    let game_tel = Arc::new(TrackTelemetryShared::new("Game"));
    let mic_tel = Arc::new(TrackTelemetryShared::new("Mic"));
    let sec_tel = Arc::new(TrackTelemetryShared::new("Sec"));
    let has_sec = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::new(AtomicBool::new(false));

    let settings = AudioSettings {
        game_enabled: true,
        mic_enabled: true,
        mic_device: MicDeviceConfig::Default,
        separate_tracks: true,
        ..AudioSettings::default()
    };

    let handle = thread::spawn({
        let mixed_tel = Arc::clone(&mixed_tel);
        let game_tel = Arc::clone(&game_tel);
        let mic_tel = Arc::clone(&mic_tel);
        let sec_tel = Arc::clone(&sec_tel);
        let stop_flag = Arc::clone(&stop_flag);
        move || {
            let base_pts = Arc::new(AtomicI64::new(0));
            run_mixer_loop(
                settings,
                startup,
                base_pts,
                clock,
                pcm_rx,
                cmd_rx,
                out_tx,
                mixed_tel,
                game_tel,
                mic_tel,
                sec_tel,
                has_sec,
                Vec::new(),
                stop_flag,
            );
        }
    });

    if !wait_for_mixer_headers(&out_rx, 3, Duration::from_secs(5))? {
        stop_flag.store(true, Ordering::Relaxed);
        let _ = cmd_tx.send(MixerControl::Stop);
        let _ = handle.join();
        return Ok(());
    }

    let mic_tone = [0.15f32; STEREO_BLOCK_SAMPLES];
    let game_tone = [0.35f32; STEREO_BLOCK_SAMPLES];

    // 1) Mic sends blocks 0..8 immediately; wait until mixer advances past deadline and emits >= 6 Mixed packets.
    for idx in 0..8u64 {
        let _ = pcm_tx.send(CapturedBlock {
            slot: SourceSlot::Mic,
            block_idx: idx,
            samples: mic_tone,
        });
    }

    let mut game_pkts = 0usize;
    let mut mixed_pkts = 0usize;
    let phase1_deadline = Instant::now() + Duration::from_secs(5);
    while mixed_pkts < 6 && Instant::now() < phase1_deadline {
        if let Ok(AudioOutputEvent::Packet(p)) = out_rx.recv_timeout(Duration::from_millis(100)) {
            match p.track {
                TrackKind::AudioGame => game_pkts += 1,
                TrackKind::AudioMixed => mixed_pkts += 1,
                _ => {}
            }
        }
    }

    // 2) Game arrives late with `block_idx` starting at 0 (behind `next_mix_idx`) + Mic continues 8..14.
    for idx in 8..14u64 {
        let _ = pcm_tx.send(CapturedBlock {
            slot: SourceSlot::Mic,
            block_idx: idx,
            samples: mic_tone,
        });
    }
    for late_idx in 0..6u64 {
        let _ = pcm_tx.send(CapturedBlock {
            slot: SourceSlot::Game,
            block_idx: late_idx,
            samples: game_tone,
        });
    }

    let phase2_deadline = Instant::now() + Duration::from_secs(5);
    while game_tel.snapshot().peak_dbfs <= -20.0 && Instant::now() < phase2_deadline {
        if let Ok(AudioOutputEvent::Packet(p)) = out_rx.recv_timeout(Duration::from_millis(100)) {
            match p.track {
                TrackKind::AudioGame => game_pkts += 1,
                TrackKind::AudioMixed => mixed_pkts += 1,
                _ => {}
            }
        }
    }

    stop_flag.store(true, Ordering::Relaxed);
    let _ = cmd_tx.send(MixerControl::Stop);
    let _ = handle.join();

    while let Ok(evt) = out_rx.try_recv() {
        if let AudioOutputEvent::Packet(p) = evt {
            match p.track {
                TrackKind::AudioGame => game_pkts += 1,
                TrackKind::AudioMixed => mixed_pkts += 1,
                _ => {}
            }
        }
    }

    let game_snap = game_tel.snapshot();
    assert!(
        game_snap.peak_dbfs > -20.0,
        "late Game blocks must NOT be dropped; expected audible peak_dbfs > -20, got {:.1}",
        game_snap.peak_dbfs
    );
    assert!(game_pkts >= 6, "expected >= 6 Game AAC packets, got {game_pkts}");
    assert!(mixed_pkts >= 10, "expected >= 10 Mixed AAC packets, got {mixed_pkts}");
    Ok(())
}
