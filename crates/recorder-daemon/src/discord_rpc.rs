//! Discord Rich Presence ("Playing <game> — with OD Clip") over the local
//! Discord IPC pipe. No bot token: the desktop Discord client exposes
//! `\\.\pipe\discord-ipc-{0..9}` on Windows for exactly this.

use std::sync::mpsc::{Receiver, Sender};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Discord Application ID for OD Clip (public identifier, not a secret).
/// Create the application at https://discord.com/developers/applications
/// and upload the dice icon as a Rich Presence asset named `odclip`.
pub const DISCORD_CLIENT_ID: &str = "1587843447740694671";

const DOWNLOAD_URL: &str = "https://github.com/ceqo-liu/od-clip/releases";

enum RpcCommand {
    SetGame(Option<String>),
    SetEnabled(bool),
}

/// Handle used by the daemon runtime to publish the detected game.
pub struct DiscordActivity {
    tx: Option<Sender<RpcCommand>>,
}

impl DiscordActivity {
    #[must_use]
    pub fn spawn(enabled: bool) -> Self {
        if DISCORD_CLIENT_ID.is_empty() {
            return Self { tx: None };
        }
        let (tx, rx) = std::sync::mpsc::channel::<RpcCommand>();
        let _ = thread::Builder::new()
            .name("od-clip-discord-rpc".to_string())
            .spawn(move || run(rx, enabled));
        Self { tx: Some(tx) }
    }

    pub fn set_game(&self, game: Option<String>) {
        if let Some(tx) = &self.tx {
            let _ = tx.send(RpcCommand::SetGame(game));
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        if let Some(tx) = &self.tx {
            let _ = tx.send(RpcCommand::SetEnabled(enabled));
        }
    }
}

fn run(rx: Receiver<RpcCommand>, mut enabled: bool) {
    let mut game: Option<String> = None;
    let mut started_at: u64 = 0;
    let mut conn: Option<Pipe> = None;

    loop {
        // Block briefly for commands; also retry the pipe while a game is
        // active so starting Discord after the game still shows presence.
        match rx.recv_timeout(Duration::from_secs(5)) {
            Ok(RpcCommand::SetGame(next)) => {
                if next != game {
                    started_at = unix_now();
                    game = next;
                    publish(&mut conn, enabled, game.as_deref(), started_at);
                }
            }
            Ok(RpcCommand::SetEnabled(next)) => {
                enabled = next;
                publish(&mut conn, enabled, game.as_deref(), started_at);
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                if enabled && game.is_some() && conn.is_none() {
                    publish(&mut conn, enabled, game.as_deref(), started_at);
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                publish(&mut conn, false, None, 0);
                return;
            }
        }
    }
}

fn publish(conn: &mut Option<Pipe>, enabled: bool, game: Option<&str>, started_at: u64) {
    let activity = if enabled {
        game.map(|name| {
            serde_json::json!({
                "type": 0,
                "details": name,
                "state": "with OD Clip",
                "timestamps": { "start": started_at },
                "assets": {
                    "large_image": "odclip",
                    "large_text": "OD Clip"
                },
                "buttons": [
                    { "label": "Download OD Clip", "url": DOWNLOAD_URL }
                ]
            })
        })
    } else {
        None
    };

    for attempt in 0..2 {
        if conn.is_none() {
            *conn = Pipe::connect();
        }
        let Some(pipe) = conn.as_mut() else {
            return; // Discord not running; retry on the next tick.
        };
        let payload = serde_json::json!({
            "cmd": "SET_ACTIVITY",
            "args": { "pid": std::process::id(), "activity": activity },
            "nonce": format!("od-clip-{}", unix_now())
        });
        if pipe.send_frame(1, &payload.to_string()).is_ok() {
            let _ = pipe.read_frame();
            return;
        }
        *conn = None;
        if attempt == 1 {
            return;
        }
    }
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(windows)]
struct Pipe {
    file: std::fs::File,
}

#[cfg(windows)]
impl Pipe {
    fn connect() -> Option<Self> {
        use std::io::{Read, Write};
        for index in 0..10 {
            let path = format!(r"\\.\pipe\discord-ipc-{index}");
            if let Ok(mut file) = std::fs::OpenOptions::new()
                .read(true)
                .write(true)
                .open(&path)
            {
                let handshake = serde_json::json!({
                    "v": 1,
                    "client_id": DISCORD_CLIENT_ID
                })
                .to_string();
                let mut frame = Vec::with_capacity(8 + handshake.len());
                frame.extend_from_slice(&0u32.to_le_bytes());
                frame.extend_from_slice(&(handshake.len() as u32).to_le_bytes());
                frame.extend_from_slice(handshake.as_bytes());
                if file.write_all(&frame).is_err() {
                    continue;
                }
                // Read the READY dispatch frame header + payload.
                let mut header = [0u8; 8];
                if file.read_exact(&mut header).is_err() {
                    continue;
                }
                let len = u32::from_le_bytes(header[4..8].try_into().ok()?) as usize;
                let mut body = vec![0u8; len.min(64 * 1024)];
                if file.read_exact(&mut body).is_err() {
                    continue;
                }
                return Some(Self { file });
            }
        }
        None
    }

    fn send_frame(&mut self, opcode: u32, payload: &str) -> std::io::Result<()> {
        use std::io::Write;
        let mut frame = Vec::with_capacity(8 + payload.len());
        frame.extend_from_slice(&opcode.to_le_bytes());
        frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        frame.extend_from_slice(payload.as_bytes());
        self.file.write_all(&frame)
    }

    fn read_frame(&mut self) -> std::io::Result<()> {
        use std::io::Read;
        let mut header = [0u8; 8];
        self.file.read_exact(&mut header)?;
        let len = u32::from_le_bytes(header[4..8].try_into().unwrap_or([0; 4])) as usize;
        let mut body = vec![0u8; len.min(64 * 1024)];
        self.file.read_exact(&mut body)
    }
}

#[cfg(not(windows))]
struct Pipe;

#[cfg(not(windows))]
impl Pipe {
    fn connect() -> Option<Self> {
        None
    }
    fn send_frame(&mut self, _opcode: u32, _payload: &str) -> std::io::Result<()> {
        Err(std::io::Error::new(
            std::io::ErrorKind::Unsupported,
            "Discord IPC is Windows-only in OD Clip",
        ))
    }
    fn read_frame(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
