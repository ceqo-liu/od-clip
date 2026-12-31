//! One-shot screenshot capture (F7 by default).
//!
//! Windows: GDI `BitBlt` from the screen DC — the detected game window's rect
//! when a game is active, otherwise the full primary monitor. Works in both
//! Monitor and AutoGame modes and while the replay buffer is idle. Borderless
//! and windowed games capture correctly; exclusive-fullscreen titles may
//! produce a black frame (same limitation as any desktop-DC grab).
//!
//! PNG is encoded locally with stored (uncompressed) DEFLATE blocks so no
//! image crate dependency is needed; files are larger than compressed PNGs
//! but universally readable.

use std::fs;
use std::path::{Path, PathBuf};

/// Captures a screenshot and writes it as PNG into `dir`, returning the path.
/// `hwnd` is the detected game window (0 = none / full primary monitor).
pub fn capture_screenshot_png(
    dir: &Path,
    base_name: &str,
    hwnd: i64,
) -> Result<PathBuf, String> {
    let (width, height, bgra_bottom_up) = capture_bgra(hwnd)?;
    let png = encode_png_bgra_bottom_up(width, height, &bgra_bottom_up);
    fs::create_dir_all(dir).map_err(|e| format!("Create screenshot folder failed: {e}"))?;
    let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
    let safe: String = base_name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let mut path = dir.join(format!("{safe}_{stamp}.png"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{safe}_{stamp}_{n}.png"));
        n += 1;
    }
    fs::write(&path, png).map_err(|e| format!("Write screenshot failed: {e}"))?;
    Ok(path)
}

#[cfg(windows)]
fn capture_bgra(hwnd: i64) -> Result<(u32, u32, Vec<u8>), String> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER,
        BI_RGB, DIB_RGB_COLORS, SRCCOPY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, GetWindowRect, SM_CXSCREEN, SM_CYSCREEN};

    unsafe {
        let screen_dc = GetDC(None);
        if screen_dc.is_invalid() {
            return Err("GetDC failed".to_string());
        }
        let result = (|| {
            // Region: game window rect when available and sane, else primary monitor.
            let (mut x, mut y, mut w, mut h) = (
                0i32,
                0i32,
                GetSystemMetrics(SM_CXSCREEN),
                GetSystemMetrics(SM_CYSCREEN),
            );
            if hwnd != 0 {
                let mut rc = RECT::default();
                if GetWindowRect(HWND(hwnd as *mut core::ffi::c_void), &mut rc).is_ok() {
                    let (ww, hh) = (rc.right - rc.left, rc.bottom - rc.top);
                    if ww >= 64 && hh >= 64 {
                        x = rc.left;
                        y = rc.top;
                        w = ww;
                        h = hh;
                    }
                }
            }
            if w <= 0 || h <= 0 {
                return Err("Invalid capture size".to_string());
            }
            let mem_dc = CreateCompatibleDC(Some(screen_dc));
            if mem_dc.is_invalid() {
                return Err("CreateCompatibleDC failed".to_string());
            }
            let bitmap = CreateCompatibleBitmap(screen_dc, w, h);
            if bitmap.is_invalid() {
                let _ = DeleteDC(mem_dc);
                return Err("CreateCompatibleBitmap failed".to_string());
            }
            let old = SelectObject(mem_dc, bitmap.into());
            let blit = BitBlt(mem_dc, 0, 0, w, h, Some(screen_dc), x, y, SRCCOPY);
            let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: h, // positive = bottom-up rows
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let lines = if blit.is_ok() {
                GetDIBits(
                    mem_dc,
                    bitmap,
                    0,
                    h as u32,
                    Some(pixels.as_mut_ptr().cast()),
                    &mut info,
                    DIB_RGB_COLORS,
                )
            } else {
                0
            };
            SelectObject(mem_dc, old);
            let _ = DeleteObject(bitmap.into());
            let _ = DeleteDC(mem_dc);
            if lines == 0 {
                return Err("Screen capture failed".to_string());
            }
            Ok((w as u32, h as u32, pixels))
        })();
        ReleaseDC(None, screen_dc);
        result
    }
}

#[cfg(not(windows))]
fn capture_bgra(_hwnd: i64) -> Result<(u32, u32, Vec<u8>), String> {
    Err("Screenshot hotkey is only supported on Windows".to_string())
}

/// Minimal PNG encoder: 8-bit RGB, filter None, stored DEFLATE blocks.
fn encode_png_bgra_bottom_up(width: u32, height: u32, bgra: &[u8]) -> Vec<u8> {
    let row_bytes = width as usize * 3;
    let mut raw = Vec::with_capacity((row_bytes + 1) * height as usize);
    for row in (0..height as usize).rev() {
        raw.push(0u8); // filter: None
        let src = &bgra[row * width as usize * 4..(row + 1) * width as usize * 4];
        for px in src.chunks_exact(4) {
            raw.extend_from_slice(&[px[2], px[1], px[0]]); // BGRA -> RGB
        }
    }
    let mut idat = Vec::with_capacity(raw.len() + raw.len() / 65_535 * 5 + 6);
    idat.extend_from_slice(&[0x78, 0x01]); // zlib header, stored blocks
    for (i, chunk) in raw.chunks(65_535).enumerate() {
        let last = (i + 1) * 65_535 >= raw.len();
        idat.push(u8::from(last));
        let len = chunk.len() as u16;
        idat.extend_from_slice(&len.to_le_bytes());
        idat.extend_from_slice(&(!len).to_le_bytes());
        idat.extend_from_slice(chunk);
    }
    idat.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut png = Vec::with_capacity(idat.len() + 64);
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]); // 8-bit RGB
    write_chunk(&mut png, b"IHDR", &ihdr);
    write_chunk(&mut png, b"IDAT", &idat);
    write_chunk(&mut png, b"IEND", &[]);
    png
}

fn write_chunk(png: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    png.extend_from_slice(&(data.len() as u32).to_be_bytes());
    png.extend_from_slice(kind);
    png.extend_from_slice(data);
    let mut crc_data = Vec::with_capacity(4 + data.len());
    crc_data.extend_from_slice(kind);
    crc_data.extend_from_slice(data);
    png.extend_from_slice(&crc32(&crc_data).to_be_bytes());
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in data {
        a = (a + u32::from(byte)) % 65_521;
        b = (b + a) % 65_521;
    }
    (b << 16) | a
}
