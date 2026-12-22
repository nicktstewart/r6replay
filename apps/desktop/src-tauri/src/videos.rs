//! The user's own screen recordings (OBS, ShadowPlay and the like), shown beside a round in step with it
//! (src/viewer/recording). Only listed and read, from the folder or file the user chose; nothing is copied or sent.

use crate::{err, CmdResult};
use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

const KINDS: [&str; 5] = ["mp4", "mov", "m4v", "mkv", "webm"];

#[derive(Serialize)]
pub struct Video {
    path: String,
    size: u64,
    /// last written, milliseconds since 1970: when the recording ended
    modified: u64,
}

fn video(p: &Path) -> Option<Video> {
    let kind = p.extension()?.to_str()?.to_ascii_lowercase();
    let m = p.metadata().ok()?;
    if !KINDS.contains(&kind.as_str()) || !m.is_file() || m.len() == 0 {
        return None;
    }
    let modified = m.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
    Some(Video { path: p.to_string_lossy().into_owned(), size: m.len(), modified })
}

/// The videos in a folder and in the folders right inside it (ShadowPlay makes one per game).
#[tauri::command]
pub async fn video_list(dir: String) -> CmdResult<Vec<Video>> {
    let mut out = Vec::new();
    for e in std::fs::read_dir(&dir).map_err(err)?.flatten() {
        let p = e.path();
        if p.is_dir() {
            out.extend(std::fs::read_dir(&p).into_iter().flatten().flatten().filter_map(|x| video(&x.path())));
        } else {
            out.extend(video(&p));
        }
    }
    Ok(out)
}

/// Lets the window play this one file (Tauri's asset protocol opens nothing by default).
#[tauri::command]
pub async fn video_open(app: AppHandle, path: String) -> CmdResult<Video> {
    let p = PathBuf::from(&path);
    let v = video(&p).ok_or("not a video, or it is gone")?;
    app.asset_protocol_scope().allow_file(&p).map_err(err)?;
    Ok(v)
}

/// Byte ranges of a video, joined: its index and the sound of one round.
#[tauri::command]
pub async fn video_read(path: String, ranges: Vec<(u64, u64)>) -> CmdResult<tauri::ipc::Response> {
    let p = PathBuf::from(&path);
    video(&p).ok_or("not a video, or it is gone")?;
    if ranges.iter().map(|r| r.1).fold(0u64, u64::saturating_add) > 256_000_000 {
        return Err("too much at once".into());
    }
    let mut f = std::io::BufReader::with_capacity(1 << 16, std::fs::File::open(&p).map_err(err)?);
    let mut out = Vec::new();
    let mut at = 0u64;
    for (from, len) in ranges {
        // stays inside the buffer when the next range is close
        if from >= at { f.seek_relative((from - at) as i64).map_err(err)?; } else { f.seek(SeekFrom::Start(from)).map_err(err)?; }
        let got = (&mut f).take(len).read_to_end(&mut out).map_err(err)?;
        at = from + got as u64;
    }
    Ok(tauri::ipc::Response::new(out))
}
