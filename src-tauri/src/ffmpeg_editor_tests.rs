#[cfg(test)]
mod tests {
    use crate::ffmpeg_editor::*;

    fn trim_req(segments: Vec<SegmentRange>) -> TrimRequest {
        TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: PathBuf::from("in.mp4"),
            output_path: PathBuf::from("out.mp4"),
            start_sec: segments.first().map_or(0.0, |s| s.start_sec),
            end_sec: segments.last().map_or(0.0, |s| s.end_sec),
            audio_mode: TrimAudioExportMode::KeepSeparateTracks,
            game_volume: 1.0,
            mic_volume: 1.0,
            track_mix: Vec::new(),
            segments,
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
        }
    }

    #[test]
    fn copy_path_stays_next_to_source_and_does_not_stack_suffixes() -> Result<(), String> {
        let dir = std::env::temp_dir().join(format!("ikoch_copy_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let source = dir.join("Screen_2026-12-22_16-45-12.mp4");
        assert_eq!(
            next_copy_clip_path(&source),
            dir.join("Screen_2026-12-22_16-45-12_copy.mp4")
        );
        fs::write(dir.join("Screen_2026-12-22_16-45-12_copy.mp4"), b"x")
            .map_err(|e| e.to_string())?;
        assert_eq!(
            next_copy_clip_path(&source),
            dir.join("Screen_2026-12-22_16-45-12_copy_2.mp4")
        );
        fs::write(dir.join("Screen_2026-12-22_16-45-12_copy_2.mp4"), b"x")
            .map_err(|e| e.to_string())?;
        // Copying an existing copy reuses the original base name instead of `_copy_copy`.
        assert_eq!(
            next_copy_clip_path(&dir.join("Screen_2026-12-22_16-45-12_copy.mp4")),
            dir.join("Screen_2026-12-22_16-45-12_copy_3.mp4")
        );
        assert_eq!(strip_copy_suffix("clip_copy_3"), "clip");
        assert_eq!(strip_copy_suffix("clip_copycat"), "clip_copycat");
        let _ = fs::remove_dir_all(&dir);
        Ok(())
    }

    #[test]
    fn normalize_trim_segments_sorts_merges_contiguous_and_keeps_gaps() {
        let merged = normalize_trim_segments(&trim_req(vec![
            SegmentRange {
                start_sec: 6.0,
                end_sec: 8.0,
            },
            SegmentRange {
                start_sec: 0.0,
                end_sec: 2.0,
            },
            SegmentRange {
                start_sec: 2.0,
                end_sec: 4.5,
            },
        ]));
        assert_eq!(
            merged,
            vec![
                SegmentRange {
                    start_sec: 0.0,
                    end_sec: 4.5,
                },
                SegmentRange {
                    start_sec: 6.0,
                    end_sec: 8.0,
                },
            ]
        );

        // A split that removed nothing collapses into the single fast path.
        let contiguous = normalize_trim_segments(&trim_req(vec![
            SegmentRange {
                start_sec: 1.0,
                end_sec: 2.0,
            },
            SegmentRange {
                start_sec: 2.0,
                end_sec: 3.0,
            },
        ]));
        assert_eq!(
            contiguous,
            vec![SegmentRange {
                start_sec: 1.0,
                end_sec: 3.0,
            }]
        );
    }

    #[test]
    fn trim_segments_filter_concatenates_video_and_every_audio_track() {
        let probed = ProbedMediaInfo {
            duration_sec: 10.0,
            width: 1920,
            height: 1080,
            video_codec: "h264".to_string(),
            audio_streams: vec![
                ProbedAudioStream {
                    stream_index: 1,
                    ordinal: 0,
                    track_kind: TrackKind::AudioGame,
                    label: "Game Audio".to_string(),
                    codec_name: "aac".to_string(),
                    sample_rate: 48_000,
                    channels: 2,
                },
                ProbedAudioStream {
                    stream_index: 2,
                    ordinal: 1,
                    track_kind: TrackKind::AudioMic,
                    label: "Microphone".to_string(),
                    codec_name: "aac".to_string(),
                    sample_rate: 48_000,
                    channels: 2,
                },
            ],
        };
        let segments = vec![
            SegmentRange {
                start_sec: 1.0,
                end_sec: 3.0,
            },
            SegmentRange {
                start_sec: 6.0,
                end_sec: 7.5,
            },
        ];
        let req = trim_req(segments.clone());
        let (graph, outs) = build_trim_segments_filter(&segments, &req, &probed);

        assert!(graph.contains("[0:v:0]split=2[vs0][vs1]"));
        assert!(graph.contains("[vt0][vt1]concat=n=2:v=1:a=0[vout]"));
        assert!(graph.contains("[0:a:0]asplit=2[as_s0_0][as_s0_1]"));
        assert!(graph.contains("[0:a:1]asplit=2[as_s1_0][as_s1_1]"));
        assert!(graph.contains("concat=n=2:v=0:a=1[aout_s0]"));
        assert!(graph.contains("concat=n=2:v=0:a=1[aout_s1]"));
        assert_eq!(
            outs.iter().map(|o| o.label.as_str()).collect::<Vec<_>>(),
            vec!["[aout_s0]", "[aout_s1]"]
        );
        assert_eq!(outs[0].handler_name, "Game Audio");
        assert_eq!(outs[1].handler_name, "Microphone");
    }

    #[test]
    fn fast_trim_multisegment_keeps_every_fragment_and_audio_track() -> Result<(), String> {
        let Ok(ffmpeg) = resolve_sidecar_binary("ffmpeg") else {
            return Ok(());
        };
        if fs::metadata(&ffmpeg).map_or(0, |m| m.len()) < 100_000 {
            return Ok(());
        }

        let temp_dir = std::env::temp_dir().join(format!("ikoch_multiseg_{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
        let src = temp_dir.join("source.mp4");
        let gen = hidden_cmd(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=6",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=6",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=880:sample_rate=48000:duration=6",
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-map",
                "2:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-metadata:s:a:0",
                "handler_name=Game Audio",
                "-metadata:s:a:1",
                "handler_name=Microphone",
                "-movflags",
                "+faststart",
            ])
            .arg(&src)
            .output()
            .map_err(|e| e.to_string())?;
        assert!(gen.status.success());

        let out = temp_dir.join("two_fragments.mp4");
        run_fast_trim(&TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: src,
            output_path: out.clone(),
            start_sec: 1.0,
            end_sec: 5.5,
            audio_mode: TrimAudioExportMode::KeepSeparateTracks,
            game_volume: 1.0,
            mic_volume: 1.0,
            track_mix: Vec::new(),
            segments: vec![
                SegmentRange {
                    start_sec: 1.0,
                    end_sec: 2.0,
                },
                SegmentRange {
                    start_sec: 4.0,
                    end_sec: 5.5,
                },
            ],
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;

        let probed = probe_media_streams(&out)?;
        assert!(
            (probed.duration_sec - 2.5).abs() <= 0.2,
            "Expected both fragments (2.5s total), got {:.3}s",
            probed.duration_sec
        );
        assert_eq!(
            probed.audio_streams.len(),
            2,
            "Both kept audio tracks must survive a multi-fragment save"
        );

        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }

    #[test]
    fn builds_full_medal_filtergraph_with_multicut_speed_9x16_text_fade_and_mix(
    ) -> Result<(), String> {
        let probed = ProbedMediaInfo {
            duration_sec: 12.0,
            width: 1920,
            height: 1080,
            video_codec: "h264".to_string(),
            audio_streams: vec![
                ProbedAudioStream {
                    stream_index: 1,
                    ordinal: 0,
                    track_kind: TrackKind::AudioMixed,
                    label: "Mixed Audio".to_string(),
                    codec_name: "aac".to_string(),
                    sample_rate: 48_000,
                    channels: 2,
                },
                ProbedAudioStream {
                    stream_index: 2,
                    ordinal: 1,
                    track_kind: TrackKind::AudioGame,
                    label: "Game Audio".to_string(),
                    codec_name: "aac".to_string(),
                    sample_rate: 48_000,
                    channels: 2,
                },
                ProbedAudioStream {
                    stream_index: 3,
                    ordinal: 2,
                    track_kind: TrackKind::AudioMic,
                    label: "Microphone".to_string(),
                    codec_name: "aac".to_string(),
                    sample_rate: 48_000,
                    channels: 2,
                },
            ],
        };

        let req = AdvancedExportRequest {
            clip_id: Uuid::new_v4(),
            source_path: PathBuf::from("in.mp4"),
            output_path: PathBuf::from("out.mp4"),
            segments: vec![
                SegmentRange {
                    start_sec: 1.0,
                    end_sec: 4.0,
                },
                SegmentRange {
                    start_sec: 6.0,
                    end_sec: 9.0,
                },
            ],
            playback_speed: 2.0,
            aspect_ratio: AspectRatioPreset::Vertical9x16Blurred,
            text_overlays: vec![TextOverlaySpec {
                text: "ACE 1v4!".to_string(),
                x_norm: 0.5,
                y_norm: 0.15,
                font_size: 48,
                color_hex: "#FFFFFF".to_string(),
                start_sec: Some(0.2),
                end_sec: Some(2.5),
            }],
            fade_in_sec: 0.5,
            fade_out_sec: 0.5,
            track_mix: vec![
                TrackMixSpec {
                    kind: TrackKind::AudioGame,
                    volume: 1.2,
                    muted: false,
                },
                TrackMixSpec {
                    kind: TrackKind::AudioMic,
                    volume: 0.8,
                    muted: false,
                },
            ],
            discord_preset: None,
            export_gif: false,
            subclip_from_session: false,
            discord_webhook_url: None,
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            color_filter: Default::default(),
            transition: Default::default(),
        };

        let graph = build_advanced_filter_graph(&req, &probed)?;
        assert!(graph.has_audio);
        assert!((graph.output_duration_sec - 3.0).abs() < 1e-4);
        assert!(graph.filter_complex.contains("amix=inputs=2"));
        assert!(graph.filter_complex.contains("concat=n=2:v=1:a=1"));
        assert!(graph.filter_complex.contains("boxblur=25:5"));
        assert!(graph.filter_complex.contains("drawtext="));
        assert!(graph.filter_complex.contains("fade=t=in"));
        assert!(graph.filter_complex.contains("afade=t=out"));
        assert!(graph.filter_complex.contains("atempo=2.0"));
        Ok(())
    }


    #[test]
    fn builds_color_filter_transition_and_text_graph() -> Result<(), String> {
        let probed = ProbedMediaInfo {
            duration_sec: 12.0,
            width: 1920,
            height: 1080,
            video_codec: "h264".to_string(),
            audio_streams: vec![ProbedAudioStream {
                stream_index: 1,
                ordinal: 0,
                track_kind: TrackKind::AudioMixed,
                label: "Mixed Audio".to_string(),
                codec_name: "aac".to_string(),
                sample_rate: 48_000,
                channels: 2,
            }],
        };
        let req = AdvancedExportRequest {
            clip_id: Uuid::new_v4(),
            source_path: PathBuf::from("in.mp4"),
            output_path: PathBuf::from("out.mp4"),
            segments: vec![
                SegmentRange { start_sec: 0.0, end_sec: 3.0 },
                SegmentRange { start_sec: 5.0, end_sec: 8.0 },
                SegmentRange { start_sec: 9.0, end_sec: 12.0 },
            ],
            playback_speed: 1.0,
            aspect_ratio: AspectRatioPreset::Original,
            text_overlays: vec![TextOverlaySpec {
                text: "GG".to_string(),
                x_norm: 0.5,
                y_norm: 0.92,
                font_size: 48,
                color_hex: "#E11D48".to_string(),
                start_sec: Some(1.0),
                end_sec: None,
            }],
            fade_in_sec: 0.0,
            fade_out_sec: 0.0,
            track_mix: Vec::new(),
            discord_preset: None,
            export_gif: false,
            subclip_from_session: false,
            discord_webhook_url: None,
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            color_filter: ColorFilterPreset::Cinematic,
            transition: SegmentTransition::SlideLeft,
        };
        let graph = build_advanced_filter_graph(&req, &probed)?;
        // 9s of segments minus two 0.5s overlaps.
        assert!((graph.output_duration_sec - 8.0).abs() < 1e-4);
        assert!(graph.filter_complex.contains("xfade=transition=slideleft:duration=0.500:offset=2.500"));
        assert!(graph.filter_complex.contains("xfade=transition=slideleft:duration=0.500:offset=5.000"));
        assert_eq!(graph.filter_complex.matches("acrossfade=d=0.500").count(), 2);
        assert!(graph.filter_complex.contains("eq=contrast=1.12"));
        assert!(graph.filter_complex.contains("drawtext="));
        assert!(graph.filter_complex.contains("gte(t\\,1.000)"));
        Ok(())
    }

    #[test]
    fn input_overlay_filters_burn_pressed_keys() {
        let events = vec![
            InputEvent {
                key: "W".to_string(),
                pressed: true,
                timestamp_sec: 1.5,
            },
            InputEvent {
                key: "W".to_string(),
                pressed: false,
                timestamp_sec: 2.5,
            },
            InputEvent {
                key: "MouseLeft".to_string(),
                pressed: true,
                timestamp_sec: 7.0,
            },
        ];
        let segments = vec![
            SegmentRange {
                start_sec: 1.0,
                end_sec: 4.0,
            },
            SegmentRange {
                start_sec: 6.0,
                end_sec: 9.0,
            },
        ];
        let filters = input_overlay_filters(
            &events,
            Some(VideoOverlayMode::KeyboardMouse),
            Default::default(),
            &segments,
            2.0,
            1920,
            1080,
        );
        let joined = filters.join(",");
        assert!(joined.contains("drawbox="));
        assert!(joined.contains("0xE11D48"));
        // W press 1.5..2.5 in segment 1 at 2x speed -> 0.250..0.750.
        assert!(joined.contains("between(t\\,0.250\\,0.750)"));
        // Mouse-only mode has no keyboard labels.
        let mouse_only = input_overlay_filters(
            &events,
            Some(VideoOverlayMode::Mouse),
            Default::default(),
            &segments,
            1.0,
            1920,
            1080,
        )
        .join(",");
        assert!(!mouse_only.contains("text='W'"));
    }

    #[test]
    fn ffmpeg_and_ffprobe_sidecar_process_real_clip_if_present() -> Result<(), String> {
        if std::env::var_os("CI").is_some() {
            return Ok(());
        }
        let ffmpeg = resolve_sidecar_binary("ffmpeg")?;
        let ffprobe = resolve_sidecar_binary("ffprobe")?;
        let ffmpeg_size = fs::metadata(&ffmpeg).map_or(0, |m| m.len());
        let ffprobe_size = fs::metadata(&ffprobe).map_or(0, |m| m.len());
        if ffmpeg_size < 1024 || ffprobe_size < 1024 {
            return Ok(());
        }

        let clip_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("clips")
            .join("selftest_av_clip.mp4");
        if !clip_path.exists() {
            // Ensure binaries still resolve & run `-version` even without a prior clip artifact.
            assert!(hidden_cmd(&ffmpeg).arg("-version").output().is_ok());
            assert!(hidden_cmd(&ffprobe).arg("-version").output().is_ok());
            return Ok(());
        }

        let temp_dir = std::env::temp_dir().join(format!("ikoch_ffmpeg_live_{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;

        let prepared = prepare_editor_media(&clip_path, &temp_dir, 48)?;
        assert!(prepared.thumbnail_path.exists());
        assert!(prepared.probed.duration_sec > 1.0);
        assert!(prepared.waveforms.len() >= 3);
        assert_eq!(prepared.waveforms[0].peaks.len(), 48);

        let png_path = temp_dir.join("frame.png");
        capture_frame_png(&FrameScreenshotRequest {
            clip_id: Uuid::new_v4(),
            source_path: clip_path.clone(),
            output_png_path: png_path.clone(),
            timestamp_sec: 0.5,
        })?;
        assert!(fs::metadata(&png_path).map_or(0, |m| m.len()) > 1024);

        let fast_trim_path = temp_dir.join("fast_trim.mp4");
        run_fast_trim(&TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: clip_path.clone(),
            output_path: fast_trim_path.clone(),
            start_sec: 0.2,
            end_sec: 1.8,
            audio_mode: TrimAudioExportMode::KeepSeparateTracks,
            game_volume: 1.0,
            mic_volume: 1.0,
            track_mix: Vec::new(),

            segments: Vec::new(),
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;
        let trim_probed = probe_media_streams(&fast_trim_path)?;
        assert!(trim_probed.duration_sec > 0.5);
        assert!(!trim_probed.audio_streams.is_empty());

        let discord_path = temp_dir.join("discord_10mb.mp4");
        run_discord_compress(
            &DiscordCompressRequest {
                clip_id: Uuid::new_v4(),
                source_path: clip_path.clone(),
                output_path: discord_path.clone(),
                preset: core_types::DiscordPreset::Mb10,
                start_sec: Some(0.2),
                end_sec: Some(2.0),
                audio_bitrate_kbps: 128,
                mix_audio_tracks: true,
                game_volume: 1.0,
                mic_volume: 1.0,
                track_mix: Vec::new(),
                segments: Vec::new(),
                playback_speed: 1.0,
            },
            prepared.probed.duration_sec,
        )?;
        let discord_size = fs::metadata(&discord_path).map_or(0, |m| m.len());
        assert!(discord_size > 1024 && discord_size < 10 * 1024 * 1024);

        let export_path = temp_dir.join("edited_9x16.mp4");
        run_advanced_export(&AdvancedExportRequest {
            clip_id: Uuid::new_v4(),
            source_path: clip_path.clone(),
            output_path: export_path.clone(),
            segments: vec![SegmentRange {
                start_sec: 0.5,
                end_sec: 2.0,
            }],
            playback_speed: 1.5,
            aspect_ratio: AspectRatioPreset::Vertical9x16Blurred,
            text_overlays: vec![TextOverlaySpec {
                text: "Привет, iKoch! Топ момент".to_string(),
                x_norm: 0.5,
                y_norm: 0.1,
                font_size: 40,
                color_hex: "#FFFFFF".to_string(),
                start_sec: None,
                end_sec: None,
            }],
            fade_in_sec: 0.25,
            fade_out_sec: 0.25,
            track_mix: vec![
                TrackMixSpec {
                    kind: TrackKind::AudioGame,
                    volume: 1.0,
                    muted: false,
                },
                TrackMixSpec {
                    kind: TrackKind::AudioMic,
                    volume: 1.0,
                    muted: false,
                },
            ],
            discord_preset: None,
            export_gif: false,
            subclip_from_session: false,
            discord_webhook_url: None,
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;
        let out_probed = probe_media_streams(&export_path)?;
        assert_eq!(out_probed.width, 1080);
        assert_eq!(out_probed.height, 1920);
        assert!(!out_probed.audio_streams.is_empty());

        let gif_path = temp_dir.join("clip_export.gif");
        run_advanced_export(&AdvancedExportRequest {
            clip_id: Uuid::new_v4(),
            source_path: clip_path,
            output_path: gif_path.clone(),
            segments: vec![SegmentRange {
                start_sec: 0.2,
                end_sec: 1.2,
            }],
            playback_speed: 1.0,
            aspect_ratio: AspectRatioPreset::Original,
            text_overlays: Vec::new(),
            fade_in_sec: 0.0,
            fade_out_sec: 0.0,
            track_mix: Vec::new(),
            discord_preset: None,
            export_gif: true,
            subclip_from_session: false,
            discord_webhook_url: None,
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;
        assert!(fs::metadata(&gif_path).map_or(0, |m| m.len()) > 1024);

        let _ = fs::remove_file(&prepared.thumbnail_path);
        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }

    #[test]
    fn fast_trim_non_zero_start_aligns_video_and_audio_pts() -> Result<(), String> {
        if std::env::var_os("CI").is_some() {
            return Ok(());
        }
        let Ok(ffmpeg) = resolve_sidecar_binary("ffmpeg") else {
            return Ok(());
        };
        let Ok(ffprobe) = resolve_sidecar_binary("ffprobe") else {
            return Ok(());
        };
        if fs::metadata(&ffmpeg).map_or(0, |m| m.len()) < 100_000 {
            return Ok(());
        }

        let temp_dir = std::env::temp_dir().join(format!("ikoch_trim_pts_{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
        let src = temp_dir.join("src_gop5.mp4");

        // Generate a 15s 30fps H.264 clip with 5s GOP (150 frames) + stereo AAC audio.
        let gen = hidden_cmd(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=15",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=15",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-g",
                "150",
                "-keyint_min",
                "150",
                "-sc_threshold",
                "0",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
            ])
            .arg(&src)
            .output()
            .map_err(|e| e.to_string())?;
        assert!(
            gen.status.success(),
            "gen failed: {}",
            String::from_utf8_lossy(&gen.stderr)
        );

        for (name, mode) in [
            ("sep.mp4", TrimAudioExportMode::KeepSeparateTracks),
            ("mix.mp4", TrimAudioExportMode::MixToSingleTrack),
        ] {
            let out = temp_dir.join(name);
            run_fast_trim(&TrimRequest {
                clip_id: Uuid::new_v4(),
                source_path: src.clone(),
                output_path: out.clone(),
                start_sec: 3.5,
                end_sec: 12.0,
                audio_mode: mode,
                game_volume: 1.0,
                mic_volume: 1.0,
                track_mix: Vec::new(),

                segments: Vec::new(),
                input_events: Vec::new(),
                video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
            })?;

            let probe_v = hidden_cmd(&ffprobe)
                .args([
                    "-v",
                    "error",
                    "-select_streams",
                    "v:0",
                    "-show_entries",
                    "frame=key_frame,pts_time",
                    "-read_intervals",
                    "%+#3",
                    "-of",
                    "csv=p=0",
                ])
                .arg(&out)
                .output()
                .map_err(|e| e.to_string())?;
            let probe_a = hidden_cmd(&ffprobe)
                .args([
                    "-v",
                    "error",
                    "-select_streams",
                    "a:0",
                    "-show_entries",
                    "packet=pts_time",
                    "-read_intervals",
                    "%+#3",
                    "-of",
                    "csv=p=0",
                ])
                .arg(&out)
                .output()
                .map_err(|e| e.to_string())?;

            let v_txt = String::from_utf8_lossy(&probe_v.stdout);
            let a_txt = String::from_utf8_lossy(&probe_a.stdout);
            eprintln!("[{name}] video frames:\n{v_txt}audio packets:\n{a_txt}");

            let first_v_line = v_txt.lines().next().unwrap_or("");
            let mut v_parts = first_v_line.split(',');
            let kf = v_parts.next().unwrap_or("0").trim();
            let v_pts: f64 = v_parts
                .next()
                .unwrap_or("999")
                .trim()
                .parse()
                .unwrap_or(999.0);
            let a_pts: f64 = a_txt
                .lines()
                .next()
                .unwrap_or("999")
                .trim()
                .trim_end_matches(',')
                .parse()
                .unwrap_or(999.0);

            assert_eq!(kf, "1", "{name}: first video frame must be key_frame=1");
            assert!(
                v_pts.abs() < 0.25 && (v_pts - a_pts).abs() < 0.15,
                "{name}: PTS mismatch: video={v_pts}, audio={a_pts}"
            );
        }

        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }

    #[test]
    fn double_consecutive_replace_succeeds_and_cleans_old_files() -> Result<(), String> {
        if std::env::var_os("CI").is_some() {
            return Ok(());
        }
        let Ok(ffmpeg) = resolve_sidecar_binary("ffmpeg") else {
            return Ok(());
        };
        if fs::metadata(&ffmpeg).map_or(0, |m| m.len()) < 100_000 {
            return Ok(());
        }

        let temp_dir =
            std::env::temp_dir().join(format!("ikoch_double_replace_{}", Uuid::new_v4()));
        let cache_dir = temp_dir.join("editor_cache");
        fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;
        let src = temp_dir.join("clip.mp4");

        let gen = hidden_cmd(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=10",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=10",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-g",
                "30",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
            ])
            .arg(&src)
            .output()
            .map_err(|e| e.to_string())?;
        assert!(gen.status.success());

        // Replace #1: clip.mp4 -> clip_trim_<ms>.mp4
        let meta1 = replace_clip_with_fast_trim(
            &TrimRequest {
                clip_id: Uuid::new_v4(),
                source_path: src.clone(),
                output_path: src.clone(),
                start_sec: 1.0,
                end_sec: 8.0,
                audio_mode: TrimAudioExportMode::KeepSeparateTracks,
                game_volume: 1.0,
                mic_volume: 1.0,
                track_mix: Vec::new(),

                segments: Vec::new(),
                input_events: Vec::new(),
                video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
            },
            &cache_dir,
        )?;
        assert!(
            !src.exists(),
            "Original clip.mp4 should be removed after replace #1"
        );
        assert!(meta1.file_path.is_file(), "Replaced file #1 must exist");
        assert!(ClipMetadata::sidecar_path_for(&meta1.file_path).is_file());
        assert!(meta1.duration_sec > 5.0);

        // Replace #2: clip_trim_<ms1>.mp4 -> clip_trim_<ms2>.mp4
        let meta2 = replace_clip_with_fast_trim(
            &TrimRequest {
                clip_id: meta1.id,
                source_path: meta1.file_path.clone(),
                output_path: meta1.file_path.clone(),
                start_sec: 0.5,
                end_sec: 4.0,
                audio_mode: TrimAudioExportMode::MixToSingleTrack,
                game_volume: 1.0,
                mic_volume: 1.0,
                track_mix: Vec::new(),

                segments: Vec::new(),
                input_events: Vec::new(),
                video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
                         },
            &cache_dir,
        )?;
        assert!(
            !meta1.file_path.exists(),
            "Intermediate file #1 should be removed after replace #2"
        );
        assert!(meta2.file_path.is_file(), "Replaced file #2 must exist");
        let name2 = meta2
            .file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");
        assert_eq!(
            name2.matches("_trim_").count(),
            1,
            "Replaced filename must not accumulate _trim_ suffixes: {name2}"
        );
        assert!(ClipMetadata::sidecar_path_for(&meta2.file_path).is_file());
        let probed2 = probe_media_streams(&meta2.file_path)?;
        assert!(probed2.duration_sec > 2.5 && probed2.duration_sec < 5.0);

        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }

    #[test]
    fn fast_trim_replace_preserves_track_kinds_and_stems_count_without_extra_mixed(
    ) -> Result<(), String> {
        if std::env::var_os("CI").is_some() {
            return Ok(());
        }
        let Ok(ffmpeg) = resolve_sidecar_binary("ffmpeg") else {
            return Ok(());
        };
        if fs::metadata(&ffmpeg).map_or(0, |m| m.len()) < 100_000 {
            return Ok(());
        }

        let temp_dir =
            std::env::temp_dir().join(format!("ikoch_stems_preserve_{}", Uuid::new_v4()));
        let cache_dir = temp_dir.join("editor_cache");
        fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;
        let src = temp_dir.join("multi_track.mp4");

        // Build a 6s clip with 3 labeled audio tracks: Mixed Audio, Game Audio, Microphone.
        let gen = hidden_cmd(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=6",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=6",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=550:sample_rate=48000:duration=6",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=660:sample_rate=48000:duration=6",
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-map",
                "2:a:0",
                "-map",
                "3:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-g",
                "30",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-metadata:s:a:0",
                "handler_name=Mixed Audio",
                "-metadata:s:a:1",
                "handler_name=Game Audio",
                "-metadata:s:a:2",
                "handler_name=Microphone",
                "-movflags",
                "+faststart",
            ])
            .arg(&src)
            .output()
            .map_err(|e| e.to_string())?;
        assert!(gen.status.success());

        let replaced = replace_clip_with_fast_trim(
            &TrimRequest {
                clip_id: Uuid::new_v4(),
                source_path: src.clone(),
                output_path: src.clone(),
                start_sec: 1.0,
                end_sec: 4.5,
                audio_mode: TrimAudioExportMode::KeepSeparateTracks,
                game_volume: 1.0,
                mic_volume: 1.0,
                track_mix: Vec::new(),

                segments: Vec::new(),
                input_events: Vec::new(),
                video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
            },
            &cache_dir,
        )?;

        let prepared = prepare_editor_media(&replaced.file_path, &cache_dir, 48)?;
        assert_eq!(prepared.waveforms.len(), 3);
        let playable_stems: Vec<_> = prepared
            .waveforms
            .iter()
            .filter(|w| w.kind != TrackKind::AudioMixed)
            .collect();
        assert_eq!(
            playable_stems.len(),
            2,
            "Expected only Game + Mic playable stems (no duplicate Mixed): {:?}",
            prepared
                .waveforms
                .iter()
                .map(|w| (&w.kind, &w.label))
                .collect::<Vec<_>>()
        );
        assert_eq!(playable_stems[0].kind, TrackKind::AudioGame);
        assert_eq!(playable_stems[1].kind, TrackKind::AudioMic);

        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }

    #[test]
    fn fast_trim_frame_accurate_duration_matches_exact_range() -> Result<(), String> {
        if std::env::var_os("CI").is_some() {
            return Ok(());
        }
        let Ok(ffmpeg) = resolve_sidecar_binary("ffmpeg") else {
            return Ok(());
        };
        if fs::metadata(&ffmpeg).map_or(0, |m| m.len()) < 100_000 {
            return Ok(());
        }

        let temp_dir = std::env::temp_dir().join(format!("ikoch_exact_dur_{}", Uuid::new_v4()));
        let cache_dir = temp_dir.join("editor_cache");
        fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;
        let src = temp_dir.join("gop5_multi.mp4");

        // 10s clip with 5s GOP (150 frames @ 30fps) and 3 audio tracks (Mixed, Game, Mic).
        let gen = hidden_cmd(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=10",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=10",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=550:sample_rate=48000:duration=10",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=660:sample_rate=48000:duration=10",
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-map",
                "2:a:0",
                "-map",
                "3:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-g",
                "150",
                "-keyint_min",
                "150",
                "-sc_threshold",
                "0",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-metadata:s:a:0",
                "handler_name=Mixed Audio",
                "-metadata:s:a:1",
                "handler_name=Game Audio",
                "-metadata:s:a:2",
                "handler_name=Microphone",
                "-movflags",
                "+faststart",
            ])
            .arg(&src)
            .output()
            .map_err(|e| e.to_string())?;
        assert!(gen.status.success());

        // Cut 1.3s .. 4.3s (exact 3.0s) in the middle of a 5s GOP.
        let out = temp_dir.join("exact_3s.mp4");
        run_fast_trim(&TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: src,
            output_path: out.clone(),
            start_sec: 1.3,
            end_sec: 4.3,
            audio_mode: TrimAudioExportMode::KeepSeparateTracks,
            game_volume: 1.0,
            mic_volume: 1.0,
            track_mix: Vec::new(),

            segments: Vec::new(),
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;

        let probed = probe_media_streams(&out)?;
        assert!(
            (probed.duration_sec - 3.0).abs() <= 0.15,
            "Expected frame-accurate duration ~3.0s, got {:.3}s",
            probed.duration_sec
        );
        assert_eq!(probed.audio_streams.len(), 3);

        let prepared = prepare_editor_media(&out, &cache_dir, 48)?;
        let playable_stems: Vec<_> = prepared
            .waveforms
            .iter()
            .filter(|w| w.kind != TrackKind::AudioMixed)
            .collect();
        assert_eq!(playable_stems.len(), 2);

        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }

    #[test]
    fn resolve_active_audio_mix_handles_mute_zero_and_single_edited_track_boost() {
        let single_mixed = vec![ProbedAudioStream {
            stream_index: 1,
            ordinal: 0,
            track_kind: TrackKind::AudioMixed,
            label: "Mixed Audio".to_string(),
            codec_name: "aac".to_string(),
            sample_rate: 48_000,
            channels: 2,
        }];

        // Muted -> empty (triggers -an)
        assert!(resolve_active_audio_mix(
            &[TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 1.0,
                muted: true,
            }],
            &single_mixed
        )
        .is_empty());

        // Volume 0 without muted flag -> still empty (triggers -an, never resets to 1.0)
        assert!(resolve_active_audio_mix(
            &[TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 0.0,
                muted: false,
            }],
            &single_mixed
        )
        .is_empty());

        // Boost 5.0 on single edited track (even if spec kind differs) -> preserves 5.0
        assert_eq!(
            resolve_active_audio_mix(
                &[TrackMixSpec {
                    kind: TrackKind::AudioGame,
                    volume: 5.0,
                    muted: false,
                }],
                &single_mixed
            ),
            vec![(0, 5.0)]
        );
    }

    #[test]
    fn build_advanced_filter_graph_strips_audio_when_muted_or_zero_and_boosts_with_limiter(
    ) -> Result<(), String> {
        let probed = ProbedMediaInfo {
            duration_sec: 5.0,
            width: 1920,
            height: 1080,
            video_codec: "h264".to_string(),
            audio_streams: vec![ProbedAudioStream {
                stream_index: 1,
                ordinal: 0,
                track_kind: TrackKind::AudioMixed,
                label: "Mixed Audio".to_string(),
                codec_name: "aac".to_string(),
                sample_rate: 48_000,
                channels: 2,
            }],
        };

        let mut req = AdvancedExportRequest {
            clip_id: Uuid::new_v4(),
            source_path: PathBuf::from("edited.mp4"),
            output_path: PathBuf::from("out.mp4"),
            segments: vec![SegmentRange {
                start_sec: 0.0,
                end_sec: 3.0,
            }],
            playback_speed: 1.0,
            aspect_ratio: AspectRatioPreset::Original,
            text_overlays: Vec::new(),
            fade_in_sec: 0.0,
            fade_out_sec: 0.0,
            track_mix: vec![TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 0.0,
                muted: false,
            }],
            discord_preset: None,
            export_gif: false,
            subclip_from_session: false,
            discord_webhook_url: None,
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            color_filter: Default::default(),
            transition: Default::default(),
        };
        let muted_graph = build_advanced_filter_graph(&req, &probed)?;
        assert!(!muted_graph.has_audio);
        assert!(!muted_graph.filter_complex.contains("[aout]"));

        req.track_mix[0].volume = 4.5;
        let boost_graph = build_advanced_filter_graph(&req, &probed)?;
        assert!(boost_graph.has_audio);
        assert!(boost_graph.filter_complex.contains("volume=4.500"));
        assert!(boost_graph
            .filter_complex
            .contains("alimiter=limit=0.98:attack=1:release=25:level=disabled"));
        Ok(())
    }

    #[test]
    fn fast_trim_strips_audio_when_muted_and_applies_boost_on_edited_clip() -> Result<(), String> {
        if std::env::var_os("CI").is_some() {
            return Ok(());
        }
        let Ok(ffmpeg) = resolve_sidecar_binary("ffmpeg") else {
            return Ok(());
        };
        if fs::metadata(&ffmpeg).map_or(0, |m| m.len()) < 100_000 {
            return Ok(());
        }

        let temp_dir = std::env::temp_dir().join(format!("ikoch_audio_edit_{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
        let src = temp_dir.join("edited_single.mp4");

        let gen = hidden_cmd(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=4",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=4",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-metadata:s:a:0",
                "handler_name=Mixed Audio",
                "-movflags",
                "+faststart",
            ])
            .arg(&src)
            .output()
            .map_err(|e| e.to_string())?;
        assert!(gen.status.success());

        // 1) Mute / volume 0 -> audio stream must be completely removed (-an).
        let muted_out = temp_dir.join("muted.mp4");
        run_fast_trim(&TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: src.clone(),
            output_path: muted_out.clone(),
            start_sec: 0.2,
            end_sec: 2.2,
            audio_mode: TrimAudioExportMode::MixToSingleTrack,
            game_volume: 0.0,
            mic_volume: 0.0,
            track_mix: vec![TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 0.0,
                muted: true,
            }],

            segments: Vec::new(),
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;
        let muted_probed = probe_media_streams(&muted_out)?;
        assert!(
            muted_probed.audio_streams.is_empty(),
            "Muted trim must remove audio stream (-an), got {:?}",
            muted_probed.audio_streams.len()
        );

        // 2) Boost 3.5x on single-track edited clip -> audio stream preserved and audible.
        let boost_out = temp_dir.join("boosted.mp4");
        run_fast_trim(&TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: src,
            output_path: boost_out.clone(),
            start_sec: 0.2,
            end_sec: 2.2,
            audio_mode: TrimAudioExportMode::MixToSingleTrack,
            game_volume: 3.5,
            mic_volume: 0.0,
            track_mix: vec![TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 3.5,
                muted: false,
            }],

            segments: Vec::new(),
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;
        let boost_probed = probe_media_streams(&boost_out)?;
        assert_eq!(boost_probed.audio_streams.len(), 1);
        assert_eq!(
            boost_probed.audio_streams[0].track_kind,
            TrackKind::AudioMixed
        );

        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }

    fn measure_mean_volume_db(ffmpeg: &Path, media_path: &Path) -> Result<f64, String> {
        let out = hidden_cmd(ffmpeg)
            .args(["-hide_banner", "-i"])
            .arg(media_path)
            .args(["-vn", "-af", "volumedetect", "-f", "null", "-"])
            .output()
            .map_err(|e| format!("Failed to run volumedetect: {e}"))?;
        let stderr = String::from_utf8_lossy(&out.stderr);
        for line in stderr.lines() {
            if let Some(rest) = line.split("mean_volume:").nth(1) {
                let db_str = rest.trim().trim_end_matches("dB").trim();
                if let Ok(db) = db_str.parse::<f64>() {
                    return Ok(db);
                }
            }
        }
        Err(format!(
            "mean_volume not found in volumedetect output: {stderr}"
        ))
    }

    #[test]
    fn fast_trim_and_export_500_percent_boosts_mean_volume_by_volumedetect() -> Result<(), String> {
        if std::env::var_os("CI").is_some() {
            return Ok(());
        }
        let Ok(ffmpeg) = resolve_sidecar_binary("ffmpeg") else {
            return Ok(());
        };
        if fs::metadata(&ffmpeg).map_or(0, |m| m.len()) < 100_000 {
            return Ok(());
        }

        let temp_dir = std::env::temp_dir().join(format!("ikoch_boost_db_{}", Uuid::new_v4()));
        fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;
        let src = temp_dir.join("quiet_edited.mp4");

        // Quiet -23 dBFS tone so 5x boost (+14 dB) stays well below clipping and is clearly measurable.
        let gen = hidden_cmd(&ffmpeg)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=size=640x360:rate=30:duration=3",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=48000:duration=3",
                "-af",
                "volume=0.1",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-metadata:s:a:0",
                "handler_name=Mixed Audio",
                "-movflags",
                "+faststart",
            ])
            .arg(&src)
            .output()
            .map_err(|e| e.to_string())?;
        assert!(gen.status.success());

        let trim_1x = temp_dir.join("trim_1x.mp4");
        run_fast_trim(&TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: src.clone(),
            output_path: trim_1x.clone(),
            start_sec: 0.2,
            end_sec: 2.2,
            audio_mode: TrimAudioExportMode::MixToSingleTrack,
            game_volume: 1.0,
            mic_volume: 0.0,
            track_mix: vec![TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 1.0,
                muted: false,
            }],

            segments: Vec::new(),
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;

        let trim_5x = temp_dir.join("trim_5x.mp4");
        run_fast_trim(&TrimRequest {
            clip_id: Uuid::new_v4(),
            source_path: src.clone(),
            output_path: trim_5x.clone(),
            start_sec: 0.2,
            end_sec: 2.2,
            audio_mode: TrimAudioExportMode::MixToSingleTrack,
            game_volume: 5.0,
            mic_volume: 0.0,
            track_mix: vec![TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 5.0,
                muted: false,
            }],

            segments: Vec::new(),
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            text_overlays: Vec::new(),
            color_filter: Default::default(),
            transition: Default::default(),
                                   })?;

        let db_1x = measure_mean_volume_db(&ffmpeg, &trim_1x)?;
        let db_5x = measure_mean_volume_db(&ffmpeg, &trim_5x)?;
        let delta_trim = db_5x - db_1x;
        assert!(
            delta_trim >= 10.0,
            "Expected 500% fast_trim boost >= +10 dB over 100%, got 1x={db_1x:.1} dB, 5x={db_5x:.1} dB (delta={delta_trim:.1} dB)"
        );

        let exp_5x = temp_dir.join("export_5x.mp4");
        run_advanced_export(&AdvancedExportRequest {
            clip_id: Uuid::new_v4(),
            source_path: src,
            output_path: exp_5x.clone(),
            segments: vec![SegmentRange {
                start_sec: 0.2,
                end_sec: 2.2,
            }],
            playback_speed: 1.0,
            aspect_ratio: AspectRatioPreset::Original,
            text_overlays: Vec::new(),
            fade_in_sec: 0.0,
            fade_out_sec: 0.0,
            track_mix: vec![TrackMixSpec {
                kind: TrackKind::AudioMixed,
                volume: 5.0,
                muted: false,
            }],
            discord_preset: None,
            export_gif: false,
            subclip_from_session: false,
            discord_webhook_url: None,
            input_events: Vec::new(),
            video_overlay_mode: None,
            overlay_layout: Default::default(),
            color_filter: Default::default(),
            transition: Default::default(),
        })?;
        let db_exp_5x = measure_mean_volume_db(&ffmpeg, &exp_5x)?;
        let delta_exp = db_exp_5x - db_1x;
        assert!(
            delta_exp >= 10.0,
            "Expected 500% advanced export boost >= +10 dB over 100%, got 1x={db_1x:.1} dB, export5x={db_exp_5x:.1} dB (delta={delta_exp:.1} dB)"
        );

        let _ = fs::remove_dir_all(&temp_dir);
        Ok(())
    }
}

