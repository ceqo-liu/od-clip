use super::*;

#[test]
fn clean_recording_prefix_and_path_match_expected_format() {
    assert_eq!(
        clean_recording_prefix("Monitor 1 (Primary, 1920x1080)"),
        "Screen"
    );
    assert_eq!(clean_recording_prefix("Desktop"), "Screen");
    assert_eq!(clean_recording_prefix("Экран (Монитор 1)"), "Screen");
    assert_eq!(
        clean_recording_prefix("Counter-Strike 2"),
        "Counter-Strike 2"
    );
    assert_eq!(clean_recording_prefix("cs2.exe"), "cs2");
    assert_eq!(clean_recording_prefix("Valorant (Live)"), "Valorant");

    let mon_name = "Monitor 1 (Primary, 1920x1080)";
    let mon_num: String = mon_name
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit())
        .collect();
    assert_eq!(mon_num, "1");

    let base_tmp = std::env::temp_dir().join(format!("ikoch_path_test_{}", Uuid::new_v4()));
    let p = build_output_mp4_path(&base_tmp, "Экран", "clip");
    assert_eq!(
        p.parent(),
        Some(base_tmp.join("Clips").join("Screen").as_path())
    );
    let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
    assert!(name.starts_with("Screen_"), "unexpected filename: {name}");
    assert!(name.ends_with(".mp4"), "unexpected filename: {name}");
    assert!(!name.contains("Primary"), "filename too verbose: {name}");
    assert!(
        !name.contains("_clip_"),
        "filename should be compact: {name}"
    );

    let gp = build_output_mp4_path(&base_tmp, "Counter-Strike 2", "session");
    assert_eq!(
        gp.parent(),
        Some(base_tmp.join("Sessions").join("Counter-Strike 2").as_path())
    );
    let gname = gp.file_name().and_then(|n| n.to_str()).unwrap_or("");
    assert!(
        gname.starts_with("Counter-Strike 2_"),
        "unexpected filename: {gname}"
    );
    assert!(gname.ends_with(".mp4"), "unexpected filename: {gname}");

    let ep = build_output_mp4_path(&base_tmp, "Counter-Strike 2", "edited");
    assert_eq!(ep.parent(), Some(base_tmp.join("Edited").as_path()));
    let _ = fs::remove_dir_all(&base_tmp);
}

#[test]
fn video_pipeline_needs_restart_detects_encoder_changes() {
    let base = AppSettings::default();

    // UI-only changes must NOT restart capture/encoder.
    let mut ui_only = base.clone();
    ui_only.language = AppLanguage::En;
    ui_only.theme = core_types::AppTheme::OledMidnight;
    ui_only.notifications.overlay_toast_enabled = false;
    assert!(!video_pipeline_needs_restart(&base, &ui_only));

    // Changing bitrate must trigger instant encoder reinit.
    let mut changed_bitrate = base.clone();
    changed_bitrate.video.bitrate_kbps = 2_000;
    assert!(video_pipeline_needs_restart(&base, &changed_bitrate));

    // Changing rate control must trigger instant encoder reinit.
    let mut changed_rc = base.clone();
    changed_rc.video.rate_control = core_types::RateControlMode::Cbr;
    assert!(video_pipeline_needs_restart(&base, &changed_rc));

    // Changing codec, vendor, fps, resolution, gop_seconds, or hdr_mode must trigger reinit.
    let mut changed_codec = base.clone();
    changed_codec.video.codec = core_types::VideoCodec::Hevc;
    assert!(video_pipeline_needs_restart(&base, &changed_codec));

    let mut changed_fps = base.clone();
    changed_fps.video.fps = 120;
    assert!(video_pipeline_needs_restart(&base, &changed_fps));

    let mut changed_res = base.clone();
    changed_res.video.resolution = core_types::ResolutionPreset::P720;
    assert!(video_pipeline_needs_restart(&base, &changed_res));

    let mut changed_hdr = base.clone();
    changed_hdr.capture.hdr_mode = core_types::HdrMode::ForceSdrClamp;
    assert!(video_pipeline_needs_restart(&base, &changed_hdr));
}

#[cfg(windows)]
#[test]
fn hw_encode_2mbps_vbr_dynamic_motion_respects_bitrate_budget(
) -> Result<(), Box<dyn std::error::Error>> {
    if std::env::var_os("CI").is_some() {
        return Ok(());
    }
    use core_audio::{target_aac_bitrate_kbps, MfAacEncoder, AAC_FRAME_SAMPLES};
    use core_capture::{D3d11SharedContext, GpuVideoProcessor};
    use core_mux::write_faststart_mp4;
    use core_types::{GpuVendorPreference, RateControlMode, StreamHeaders, VideoCodec};
    use std::process::Command;
    use windows::Win32::Graphics::Direct3D11::{
        ID3D11Texture2D, D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE,
        D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT,
    };
    use windows::Win32::Graphics::Dxgi::Common::{
        DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC,
    };

    let _ = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::INFO)
        .with_test_writer()
        .try_init();

    let width = 1920u32;
    let height = 1080u32;
    let fps = 60u32;
    let frame_count = 300usize; // 5.0 seconds @ 60 fps

    let shared = D3d11SharedContext::new()?;
    let mut processor = GpuVideoProcessor::new(&shared)?;
    let mut video_enc = MfHardwareEncoder::new(
        &shared.device,
        MfVideoEncoderConfig {
            codec: VideoCodec::H264,
            vendor: GpuVendorPreference::Auto,
            rate_control: RateControlMode::Vbr,
            width,
            height,
            fps,
            bitrate_kbps: 2_000,
            gop_seconds: 2,
        },
    )?;

    let tex_desc = D3D11_TEXTURE2D_DESC {
        Width: width,
        Height: height,
        MipLevels: 1,
        ArraySize: 1,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC {
            Count: 1,
            Quality: 0,
        },
        Usage: D3D11_USAGE_DEFAULT,
        BindFlags: (D3D11_BIND_SHADER_RESOURCE.0 | D3D11_BIND_RENDER_TARGET.0) as u32,
        CPUAccessFlags: 0,
        MiscFlags: 0,
    };
    let mut tex_opt: Option<ID3D11Texture2D> = None;
    unsafe {
        shared
            .device
            .CreateTexture2D(&tex_desc, None, Some(&mut tex_opt))?;
    }
    let bgra_tex = tex_opt.ok_or("CreateTexture2D(BGRA) returned null")?;

    let mut pixel_words = vec![0u32; (width * height) as usize];
    let mut video_header: Option<VideoStreamHeader> = None;
    let mut packets: Vec<MediaPacket> = Vec::new();
    let mut video_bytes: u64 = 0;
    let mut video_keyframes: usize = 0;

    let mut rng_state: u32 = 0x1357_9BDF;
    for frame_idx in 0..frame_count {
        let i = frame_idx as u32;
        let shift_x = (i * 17) % width;
        let shift_y = (i * 9) % height;
        let scene_phase = (i / 60) % 5;

        // Four fast-moving high-contrast game-like sprites moving across the frame.
        let box1_x = (i * 17) % (width - 280);
        let box1_y = (i * 9) % (height - 180);
        let box2_x = width - 260 - ((i * 23) % (width - 260));
        let box2_y = (120 + i * 13) % (height - 200);
        let box3_x = (400 + i * 31) % (width - 140);
        let box3_y = height - 180 - ((i * 19) % (height - 180));
        let box4_x = ((i * 13) + 700) % (width - 200);
        let box4_y = ((i * 21) + 200) % (height - 160);
        let hud_bar_w = ((i * 29) % 520) + 120;

        // Realistic high-motion game scene: scrolling textured grid, sprites, HUD, light film grain.
        for y_block in (0..height).step_by(4) {
            rng_state ^= rng_state << 13;
            rng_state ^= rng_state >> 17;
            rng_state ^= rng_state << 5;
            let row_noise = rng_state;

            let in_hud = y_block >= height - 64 && y_block < height - 24;
            for x_block in (0..width).step_by(4) {
                let in_box1 = x_block >= box1_x
                    && x_block < box1_x + 280
                    && y_block >= box1_y
                    && y_block < box1_y + 180;
                let in_box2 = x_block >= box2_x
                    && x_block < box2_x + 240
                    && y_block >= box2_y
                    && y_block < box2_y + 160;
                let in_box3 = x_block >= box3_x
                    && x_block < box3_x + 140
                    && y_block >= box3_y
                    && y_block < box3_y + 140;
                let in_box4 = x_block >= box4_x
                    && x_block < box4_x + 180
                    && y_block >= box4_y
                    && y_block < box4_y + 120;

                let grain = row_noise
                    .wrapping_mul(x_block.wrapping_add(1))
                    .rotate_left(y_block & 15)
                    & 0x07;

                let (r, g, b) = if in_hud && x_block >= 40 && x_block < 40 + hud_bar_w {
                    (30 + grain, 210 + grain, 140 + grain)
                } else if in_hud && (40..680).contains(&x_block) {
                    (24, 28, 36)
                } else if in_box1 {
                    let edge = x_block == box1_x || y_block == box1_y;
                    if edge {
                        (250, 250, 250)
                    } else {
                        (215 + grain, 75 + ((i * 5) & 0x3F), 50 + grain)
                    }
                } else if in_box2 {
                    (55 + grain, 155 + grain, 235 + (grain / 2))
                } else if in_box3 {
                    (235 + grain, 195 + grain, 40 + grain)
                } else if in_box4 {
                    (180 + grain, 70 + grain, 220 + grain)
                } else {
                    // Fast-scrolling diagonal textured landscape with sharp tile borders.
                    let sx = x_block.wrapping_add(shift_x);
                    let sy = y_block.wrapping_add(shift_y);
                    let tile = ((sx / 96) ^ (sy / 96)) & 1;
                    let border = (sx % 96) < 4 || (sy % 96) < 4;
                    let grad_x = (sx % 256) / 4;
                    let grad_y = (sy % 256) / 4;
                    let tint = scene_phase * 22;
                    if border {
                        (45 + tint, 55, 70)
                    } else if tile != 0 {
                        (
                            35 + grad_x + tint + grain,
                            55 + grad_y + grain,
                            90 + (grad_x / 2),
                        )
                    } else {
                        (
                            20 + (grad_y / 2) + tint + grain,
                            40 + grad_x + grain,
                            65 + grad_y,
                        )
                    }
                };
                let px = 0xFF00_0000 | ((r & 0xFF) << 16) | ((g & 0xFF) << 8) | (b & 0xFF);

                for dy in 0..4u32 {
                    let row_off = ((y_block + dy) * width + x_block) as usize;
                    for dx in 0..4usize {
                        pixel_words[row_off + dx] = px;
                    }
                }
            }
        }

        unsafe {
            shared.context.UpdateSubresource(
                &bgra_tex,
                0,
                None,
                pixel_words.as_ptr().cast(),
                width * 4,
                0,
            );
        }

        let pts_us = (frame_idx as i64) * 1_000_000 / i64::from(fps);
        let nv12 = processor.convert_to_nv12(
            &bgra_tex,
            width,
            height,
            fps,
            pts_us,
            (frame_idx + 1) as u64,
            1,
        )?;

        for out in video_enc.encode_gpu_frame(&nv12)? {
            match out {
                EncoderOutput::StreamHeader(h) => video_header = Some(h),
                EncoderOutput::Packet(p) => {
                    if p.is_keyframe {
                        video_keyframes += 1;
                    }
                    video_bytes += p.size_bytes() as u64;
                    packets.push(p);
                }
            }
        }
    }

    for out in video_enc.flush()? {
        match out {
            EncoderOutput::StreamHeader(h) => video_header = Some(h),
            EncoderOutput::Packet(p) => {
                if p.is_keyframe {
                    video_keyframes += 1;
                }
                video_bytes += p.size_bytes() as u64;
                packets.push(p);
            }
        }
    }

    // Encode 5.0 seconds of synthetic stereo audio across Mixed (128k), Game (128k), Mic (96k).
    let mixed_kbps = target_aac_bitrate_kbps(TrackKind::AudioMixed, 128);
    let game_kbps = target_aac_bitrate_kbps(TrackKind::AudioGame, 128);
    let mic_kbps = target_aac_bitrate_kbps(TrackKind::AudioMic, 128);
    let mut aac_mixed = MfAacEncoder::new(TrackKind::AudioMixed, mixed_kbps)?;
    let mut aac_game = MfAacEncoder::new(TrackKind::AudioGame, game_kbps)?;
    let mut aac_mic = MfAacEncoder::new(TrackKind::AudioMic, mic_kbps)?;
    let hdr_mixed = aac_mixed.stream_header().clone();
    let hdr_game = aac_game.stream_header().clone();
    let hdr_mic = aac_mic.stream_header().clone();
    assert_eq!(hdr_mixed.bitrate_bps, 128_000);
    assert_eq!(hdr_game.bitrate_bps, 128_000);
    assert_eq!(hdr_mic.bitrate_bps, 96_000);

    let mut pcm_block = vec![0i16; AAC_FRAME_SAMPLES * 2];
    for blk_idx in 0..235i64 {
        let pts_us = (blk_idx * 1_024 * 1_000_000) / 48_000;
        for s in 0..AAC_FRAME_SAMPLES {
            let sample = (((blk_idx as usize * AAC_FRAME_SAMPLES + s) % 120) as i16) * 80;
            pcm_block[s * 2] = sample;
            pcm_block[s * 2 + 1] = -sample;
        }
        packets.extend(aac_mixed.encode_pcm_block(&pcm_block, pts_us)?);
        packets.extend(aac_game.encode_pcm_block(&pcm_block, pts_us)?);
        packets.extend(aac_mic.encode_pcm_block(&pcm_block, pts_us)?);
    }
    packets.extend(aac_mixed.flush(5_000_000)?);
    packets.extend(aac_game.flush(5_000_000)?);
    packets.extend(aac_mic.flush(5_000_000)?);

    let headers = StreamHeaders {
        video: video_header.ok_or("Encoder did not emit VideoStreamHeader")?,
        audio_mixed: Some(hdr_mixed),
        audio_game: Some(hdr_game),
        audio_mic: Some(hdr_mic),
        audio_secondary: None,
        app_audio: Vec::new(),
    };

    let tmp_mp4 = std::env::temp_dir().join(format!("ikoch_2mbps_test_{}.mp4", Uuid::new_v4()));
    let file_size_bytes = write_faststart_mp4(&tmp_mp4, &headers, &packets)?;

    let duration_sec = f64::from(frame_count as u32) / f64::from(fps);
    let video_bitrate_mbps = (video_bytes as f64 * 8.0) / duration_sec / 1_000_000.0;
    let total_bitrate_mbps = (file_size_bytes as f64 * 8.0) / duration_sec / 1_000_000.0;
    let projected_30s_mb = (file_size_bytes as f64 / duration_sec) * 30.0 / (1024.0 * 1024.0);

    println!(
        "=== 2 Mbps VBR Dynamic Motion Verification ===\n\
         Encoder: {}\n\
         Duration: {:.2}s ({} frames @ {} fps, GOP=2s, keyframes={})\n\
         Video Elementary Bytes: {} B -> {:.3} Mbps\n\
         Muxed MP4 (Video + 3x AAC) Size: {} B -> Total {:.3} Mbps\n\
         Projected 30s Clip Size: {:.2} MiB",
        video_enc.friendly_name(),
        duration_sec,
        frame_count,
        fps,
        video_keyframes,
        video_bytes,
        video_bitrate_mbps,
        file_size_bytes,
        total_bitrate_mbps,
        projected_30s_mb,
    );

    let ffprobe_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../src-tauri/binaries/ffprobe-x86_64-pc-windows-msvc.exe");
    if ffprobe_path.exists() {
        let probe_out = Command::new(&ffprobe_path)
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration,size,bit_rate",
                "-show_entries",
                "stream=index,codec_type,codec_name,profile,bit_rate",
                "-of",
                "default=noprint_wrappers=1",
            ])
            .arg(&tmp_mp4)
            .output()?;
        println!(
            "--- ffprobe output ---\n{}",
            String::from_utf8_lossy(&probe_out.stdout)
        );
        assert!(
            probe_out.status.success(),
            "ffprobe failed: {}",
            String::from_utf8_lossy(&probe_out.stderr)
        );
    }

    let _ = fs::remove_file(&tmp_mp4);

    assert!(
        video_keyframes <= 5,
        "expected GOP=2s (~3 keyframes in 5s), got {video_keyframes}"
    );
    assert!(
        (1.0..=2.8).contains(&video_bitrate_mbps),
        "video bitrate {video_bitrate_mbps:.3} Mbps outside expected [1.0, 2.8] Mbps range"
    );
    assert!(
        projected_30s_mb <= 11.5,
        "projected 30s size {projected_30s_mb:.2} MiB exceeds 11.5 MiB budget"
    );

    Ok(())
}

#[cfg(windows)]
#[test]
#[ignore = "Requires hardware AV1 GPU encoder (RTX 40xx / RX 7000 / Arc)"]
fn live_rtx_av1_hardware_encode_and_mux_mp4() -> Result<(), Box<dyn std::error::Error>> {
    use core_capture::{D3d11SharedContext, GpuVideoProcessor};
    use core_mux::write_faststart_mp4;
    use core_types::{GpuVendorPreference, RateControlMode, StreamHeaders, VideoCodec};
    use std::process::Command;
    use windows::Win32::Graphics::Direct3D11::{
        ID3D11Texture2D, D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE,
        D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT,
    };
    use windows::Win32::Graphics::Dxgi::Common::{
        DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC,
    };

    let supported = core_encode::detect_available_hardware_codecs();
    println!("Detected hardware codecs: {supported:?}");
    assert!(
        supported.contains(&VideoCodec::Av1),
        "Hardware AV1 encoder not detected on this GPU: {supported:?}"
    );

    let width = 1280u32;
    let height = 720u32;
    let fps = 60u32;
    let frame_count = 90usize; // 1.5s @ 60fps

    let shared = D3d11SharedContext::new()?;
    let mut processor = GpuVideoProcessor::new(&shared)?;
    let mut video_enc = MfHardwareEncoder::new(
        &shared.device,
        MfVideoEncoderConfig {
            codec: VideoCodec::Av1,
            vendor: GpuVendorPreference::Auto,
            rate_control: RateControlMode::Vbr,
            width,
            height,
            fps,
            bitrate_kbps: 6_000,
            gop_seconds: 2,
        },
    )?;
    println!("Activated AV1 encoder: {}", video_enc.friendly_name());

    let tex_desc = D3D11_TEXTURE2D_DESC {
        Width: width,
        Height: height,
        MipLevels: 1,
        ArraySize: 1,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC {
            Count: 1,
            Quality: 0,
        },
        Usage: D3D11_USAGE_DEFAULT,
        BindFlags: (D3D11_BIND_SHADER_RESOURCE.0 | D3D11_BIND_RENDER_TARGET.0) as u32,
        CPUAccessFlags: 0,
        MiscFlags: 0,
    };
    let mut tex_opt: Option<ID3D11Texture2D> = None;
    unsafe {
        shared
            .device
            .CreateTexture2D(&tex_desc, None, Some(&mut tex_opt))?;
    }
    let bgra_tex = tex_opt.ok_or("CreateTexture2D(BGRA) returned null")?;
    let mut pixel_words = vec![0xFF20_4080u32; (width * height) as usize];

    let mut video_header: Option<VideoStreamHeader> = None;
    let mut packets: Vec<MediaPacket> = Vec::new();
    for frame_idx in 0..frame_count {
        let color = 0xFF00_0000
            | (((frame_idx as u32 * 7) & 0xFF) << 16)
            | (((frame_idx as u32 * 3) & 0xFF) << 8)
            | 0x80;
        pixel_words[..width as usize * 8].fill(color);
        unsafe {
            shared.context.UpdateSubresource(
                &bgra_tex,
                0,
                None,
                pixel_words.as_ptr().cast(),
                width * 4,
                0,
            );
        }
        let pts_us = (frame_idx as i64) * 1_000_000 / i64::from(fps);
        let nv12 = processor.convert_to_nv12(
            &bgra_tex,
            width,
            height,
            fps,
            pts_us,
            (frame_idx + 1) as u64,
            1,
        )?;
        for out in video_enc.encode_gpu_frame(&nv12)? {
            match out {
                EncoderOutput::StreamHeader(h) => video_header = Some(h),
                EncoderOutput::Packet(p) => packets.push(p),
            }
        }
    }
    for out in video_enc.flush()? {
        match out {
            EncoderOutput::StreamHeader(h) => video_header = Some(h),
            EncoderOutput::Packet(p) => packets.push(p),
        }
    }

    let header = video_header.ok_or("AV1 encoder did not emit VideoStreamHeader")?;
    assert_eq!(header.codec, VideoCodec::Av1);
    assert!(!header.avcc_or_hvcc.is_empty(), "av1C must be populated");
    assert!(!packets.is_empty(), "AV1 encoder emitted 0 packets");

    let headers = StreamHeaders {
        video: header,
        audio_mixed: None,
        audio_game: None,
        audio_mic: None,
        audio_secondary: None,
        app_audio: Vec::new(),
    };
    let tmp_mp4 = std::env::temp_dir().join(format!("ikoch_av1_live_{}.mp4", Uuid::new_v4()));
    let file_size = write_faststart_mp4(&tmp_mp4, &headers, &packets)?;
    println!(
        "Muxed AV1 MP4: {} ({} bytes, {} packets)",
        tmp_mp4.display(),
        file_size,
        packets.len()
    );

    let ffprobe_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../src-tauri/binaries/ffprobe-x86_64-pc-windows-msvc.exe");
    let probe_out = Command::new(&ffprobe_path)
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration,size",
            "-show_entries",
            "stream=codec_name,width,height,nb_frames",
            "-of",
            "default=noprint_wrappers=1",
        ])
        .arg(&tmp_mp4)
        .output()?;
    let stdout = String::from_utf8_lossy(&probe_out.stdout);
    println!("--- AV1 ffprobe output ---\n{stdout}");
    let _ = fs::remove_file(&tmp_mp4);

    assert!(
        probe_out.status.success(),
        "ffprobe failed: {}",
        String::from_utf8_lossy(&probe_out.stderr)
    );
    assert!(
        stdout.contains("codec_name=av1"),
        "Expected codec_name=av1, got:\n{stdout}"
    );
    Ok(())
}
