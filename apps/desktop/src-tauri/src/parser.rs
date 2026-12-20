//! r6-dissect's own parser program (MIT, github.com/nicktstewart/r6-dissect), bundled next to the app as a sidecar
//! (`binaries/r6-dissect`, built by `scripts/build-parser.mjs`). It parses a round about six times faster than the
//! WebAssembly build the web app uses, and several rounds run at once: one per spare processor core. The round's
//! bytes go in on stdin and its JSON export (with movement) comes back on stdout, so no file is written.

use crate::{err, CmdResult};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::OnceLock;
use tauri::ipc::{InvokeBody, Request, Response};
use tokio::io::AsyncWriteExt;
use tokio::sync::Semaphore;

fn exe() -> Option<PathBuf> {
    let name = if cfg!(windows) { "r6-dissect.exe" } else { "r6-dissect" };
    let p = std::env::current_exe().ok()?.parent()?.join(name);
    p.is_file().then_some(p)
}

/// How many rounds parse at once: every core but one, so the app stays responsive.
fn slots() -> &'static Semaphore {
    static S: OnceLock<Semaphore> = OnceLock::new();
    S.get_or_init(|| Semaphore::new(std::thread::available_parallelism().map(|n| n.get().saturating_sub(1)).unwrap_or(2).max(1)))
}

/// The parser's version: "n" and the first 12 hex digits of an FNV-1a hash of the program, so rounds parsed by an
/// older build are parsed again. Empty when the program is missing (the app then uses the WebAssembly build).
#[tauri::command]
pub async fn parser_version() -> CmdResult<String> {
    let Some(p) = exe() else { return Ok(String::new()) };
    let bytes = tokio::fs::read(&p).await.map_err(err)?;
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    Ok(format!("n{:012x}", h >> 16))
}

/// Parses one round: the request body is the .rec's bytes; the response is its JSON export as UTF-8 bytes.
#[tauri::command]
pub async fn replay_parse(request: Request<'_>) -> CmdResult<Response> {
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw bytes".into()) };
    let data = data.clone();
    let exe = exe().ok_or("the parser program is missing")?;
    let _slot = slots().acquire().await.map_err(err)?;
    let mut cmd = tokio::process::Command::new(exe);
    cmd.arg("-m").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console window flashes up
    let mut child = cmd.spawn().map_err(err)?;
    let mut stdin = child.stdin.take().ok_or("no stdin")?;
    let feed = tokio::spawn(async move {
        let r = stdin.write_all(&data).await;
        drop(stdin);
        r
    });
    let out = child.wait_with_output().await.map_err(err)?;
    feed.await.map_err(err)?.map_err(err)?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err(clean(&String::from_utf8_lossy(&out.stderr)));
    }
    Ok(Response::new(out.stdout))
}

/// The parser's last log line without its colour codes.
fn clean(log: &str) -> String {
    let line = log.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("the parser failed");
    let mut out = String::new();
    let mut esc = false;
    for c in line.chars() {
        if c == '\u{1b}' {
            esc = true;
        } else if esc {
            esc = c != 'm';
        } else {
            out.push(c);
        }
    }
    out.trim().to_string()
}
