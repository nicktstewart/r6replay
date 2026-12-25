//! Match replays on this computer and the store of parsed rounds.
//!
//! The game writes each round as a `.rec` file in a `MatchReplay/Match-…` folder next to its install (Ubisoft Connect
//! or Steam). The webview watches those folders through `replay_scan`, reads new rounds with `replay_read`, parses
//! them with the viewer's WebAssembly r6-dissect, and keeps the result in the store (`<data dir>/matches`): one
//! gzipped round export per round and a gzipped index per space (`mine`, `tier1`). Reopening a match reads the store,
//! never the `.rec` again. Everything here is read-only towards the game: only the folders' listings and the `.rec`
//! files, never the running game.

use crate::{err, replace_file, safe_relative, AppState, CmdResult};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;

/// Folders the user added besides the default ones (`<data dir>/replay-folders.json`).
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Folders {
    folders: Vec<String>,
}

fn folders_file(state: &AppState) -> PathBuf {
    state.data_dir.join("replay-folders.json")
}

fn load_folders(state: &AppState) -> Folders {
    read_folders(&folders_file(state)).unwrap_or_default()
}

/// The user's folders. An error when the file is there but cannot be read, so that a change never replaces it.
fn read_folders(file: &Path) -> CmdResult<Folders> {
    match std::fs::read_to_string(file) {
        Ok(t) => serde_json::from_str(&t).map_err(|e| format!("{}: {e}", file.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Folders::default()),
        Err(e) => Err(format!("{}: {e}", file.display())),
    }
}

fn change_folders(file: &Path, change: impl FnOnce(&mut Vec<String>)) -> CmdResult<()> {
    let mut f = read_folders(file)?;
    change(&mut f.folders);
    replace_file(file, serde_json::to_string_pretty(&f).map_err(err)?.as_bytes())
}

fn same_path(a: &Path, b: &Path) -> bool {
    let n = |p: &Path| p.to_string_lossy().to_lowercase().replace('/', "\\").trim_end_matches('\\').to_string();
    n(a) == n(b)
}

/// The game's own `MatchReplay` folders: one per install found (Ubisoft Connect, Steam), plus Ubisoft's default
/// install folders even when the game is not installed there any more (its replays stay behind).
fn default_roots() -> Vec<(&'static str, PathBuf)> {
    let mut out: Vec<(&'static str, PathBuf)> = Vec::new();
    let mut push = |source: &'static str, p: PathBuf| {
        if !out.iter().any(|(_, q)| same_path(q, &p)) {
            out.push((source, p));
        }
    };
    for i in r6_maps::install::find() {
        push(i.source, i.path.join("MatchReplay"));
    }
    #[cfg(windows)]
    for pf in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Ok(root) = std::env::var(pf) {
            for name in ["Tom Clancy's Rainbow Six Siege X", "Tom Clancy's Rainbow Six Siege"] {
                let p = PathBuf::from(&root).join("Ubisoft").join("Ubisoft Game Launcher").join("games").join(name).join("MatchReplay");
                if p.is_dir() {
                    push("ubisoft", p);
                }
            }
        }
    }
    for lib in r6_maps::install::steam_libraries() {
        let p = lib.join("steamapps").join("common").join("Tom Clancy's Rainbow Six Siege").join("MatchReplay");
        if p.is_dir() {
            push("steam", p);
        }
    }
    out
}

fn roots(state: &AppState) -> Vec<(String, PathBuf)> {
    let mut out: Vec<(String, PathBuf)> = default_roots().into_iter().map(|(s, p)| (s.to_string(), p)).collect();
    for f in load_folders(state).folders {
        let p = PathBuf::from(&f);
        if !out.iter().any(|(_, q)| same_path(q, &p)) {
            out.push(("added".into(), p));
        }
    }
    out
}

/// The folders watched for replays: `[{source, path, exists}]` (source: ubisoft, steam or added).
#[tauri::command]
pub fn replay_roots(state: State<AppState>) -> Value {
    Value::Array(roots(&state).into_iter().map(|(s, p)| json!({ "source": s, "path": p, "exists": p.is_dir() })).collect())
}

#[tauri::command]
pub fn replay_add_folder(state: State<AppState>, path: String) -> CmdResult<Value> {
    let p = PathBuf::from(&path);
    if !p.is_dir() {
        return Err(format!("{path} is not a folder"));
    }
    change_folders(&folders_file(&state), |all| {
        if !all.iter().any(|q| same_path(Path::new(q), &p)) {
            all.push(path);
        }
    })?;
    Ok(replay_roots(state))
}

#[tauri::command]
pub fn replay_remove_folder(state: State<AppState>, path: String) -> CmdResult<Value> {
    change_folders(&folders_file(&state), |all| all.retain(|q| !same_path(Path::new(q), Path::new(&path))))?;
    Ok(replay_roots(state))
}

fn secs(m: &std::fs::Metadata) -> u64 {
    m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0)
}

fn is_rec(p: &Path) -> bool {
    p.extension().is_some_and(|x| x.eq_ignore_ascii_case("rec"))
}

/// The `.rec` files directly in `dir`: `[{name, path, size, mtime}]`, by name.
fn recs(dir: &Path) -> Vec<Value> {
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut v: Vec<(String, Value)> = rd
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            let m = e.metadata().ok()?;
            (m.is_file() && is_rec(&p)).then(|| {
                let name = e.file_name().to_string_lossy().to_string();
                (name.clone(), json!({ "name": name, "path": p, "size": m.len(), "mtime": secs(&m) }))
            })
        })
        .collect();
    v.sort_by(|a, b| a.0.cmp(&b.0));
    v.into_iter().map(|(_, x)| x).collect()
}

/// Every folder holding `.rec` files under `root`, down to `depth` levels (the root itself included).
fn walk(root: &Path, depth: u32, out: &mut Vec<Value>) {
    let r = recs(root);
    if !r.is_empty() {
        let name = root.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let newest = r.iter().filter_map(|x| x["mtime"].as_u64()).max().unwrap_or(0);
        out.push(json!({ "path": root, "name": name, "recs": r, "newest": newest }));
    }
    if depth == 0 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(root) else { return };
    let mut dirs: Vec<PathBuf> = rd.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.path()).collect();
    dirs.sort();
    for d in dirs {
        walk(&d, depth - 1, out);
    }
}

/// Lists the match folders of every watched root (or of `paths`): `[{root, source, path, name, newest, recs}]`.
/// Only listings: no file is opened.
#[tauri::command]
pub async fn replay_scan(state: State<'_, AppState>, paths: Option<Vec<String>>) -> CmdResult<Value> {
    let list: Vec<(String, PathBuf)> = match paths {
        Some(p) => p.into_iter().map(|x| ("chosen".to_string(), PathBuf::from(x))).collect(),
        None => roots(&state),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::new();
        for (source, root) in list {
            let mut found = Vec::new();
            walk(&root, 3, &mut found);
            for mut f in found {
                f["root"] = json!(root);
                f["source"] = json!(source);
                out.push(f);
            }
        }
        Value::Array(out)
    })
    .await
    .map_err(err)
}

/// The bytes of one `.rec` file (any path the scan listed or the user chose; only `.rec` files).
#[tauri::command]
pub async fn replay_read(path: String) -> CmdResult<Response> {
    let p = PathBuf::from(&path);
    if !is_rec(&p) {
        return Err("only .rec files can be read".into());
    }
    let m = std::fs::metadata(&p).map_err(|e| format!("{path}: {e}"))?;
    if m.len() > 512 * 1024 * 1024 {
        return Err(format!("{path} is too large for a round replay"));
    }
    tauri::async_runtime::spawn_blocking(move || std::fs::read(&p).map(Response::new).map_err(|e| format!("{path}: {e}")))
        .await
        .map_err(err)?
}

// ------------------------------------------------------------------ the store of parsed rounds

fn store_root(state: &AppState) -> PathBuf {
    state.data_dir.join("matches")
}

fn store_path(state: &AppState, rel: &str) -> CmdResult<PathBuf> {
    let ok = rel.len() < 300 && rel.chars().all(|c| c.is_ascii_alphanumeric() || "-_./".contains(c));
    let r = safe_relative(rel).filter(|_| ok).ok_or_else(|| format!("invalid store path {rel}"))?;
    Ok(store_root(state).join(r))
}

/// A file of the store as bytes; empty when it does not exist.
#[tauri::command]
pub async fn store_read(state: State<'_, AppState>, path: String) -> CmdResult<Response> {
    let p = store_path(&state, &path)?;
    tauri::async_runtime::spawn_blocking(move || match std::fs::read(&p) {
        Ok(b) => Ok(Response::new(b)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Response::new(Vec::new())),
        Err(e) => Err(e.to_string()),
    })
    .await
    .map_err(err)?
}

/// Writes a file of the store from the raw request body; its path is the `path` header. Written to a temporary
/// file first, so a crash never leaves half an index.
#[tauri::command]
pub async fn store_write(state: State<'_, AppState>, request: Request<'_>) -> CmdResult<()> {
    let rel = request.headers().get("path").and_then(|v| v.to_str().ok()).ok_or("no path header")?.to_string();
    let p = store_path(&state, &rel)?;
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw bytes".into()) };
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || replace_file(&p, &data))
    .await
    .map_err(err)?
}

/// Removes a file or a folder of the store.
#[tauri::command]
pub fn store_remove(state: State<AppState>, path: String) -> CmdResult<()> {
    let p = store_path(&state, &path)?;
    if p.is_dir() {
        std::fs::remove_dir_all(&p).map_err(err)
    } else if p.is_file() {
        std::fs::remove_file(&p).map_err(err)
    } else {
        Ok(())
    }
}

fn size_of(p: &Path) -> u64 {
    let Ok(rd) = std::fs::read_dir(p) else { return 0 };
    rd.flatten()
        .map(|e| match e.file_type() {
            Ok(t) if t.is_dir() => size_of(&e.path()),
            _ => e.metadata().map(|m| m.len()).unwrap_or(0),
        })
        .sum()
}

/// Where the store is and how much each space takes on disk.
#[tauri::command]
pub async fn store_info(state: State<'_, AppState>) -> CmdResult<Value> {
    let root = store_root(&state);
    tauri::async_runtime::spawn_blocking(move || {
        let spaces: Vec<Value> = ["mine", "tier1"].iter().map(|s| json!({ "space": s, "bytes": size_of(&root.join(s)) })).collect();
        json!({ "dir": root, "spaces": spaces })
    })
    .await
    .map_err(err)
}

#[cfg(test)]
mod tests {
    use super::{change_folders, read_folders};

    #[test]
    fn a_damaged_folder_list_is_never_replaced() {
        let dir = std::env::temp_dir().join(format!("r6replay-folders-{}", std::process::id()));
        let file = dir.join("replay-folders.json");
        change_folders(&file, |all| all.push("D:\\Replays".into())).unwrap();
        assert_eq!(read_folders(&file).unwrap().folders, ["D:\\Replays"]);
        std::fs::write(&file, "{\"folders\": [").unwrap();
        assert!(change_folders(&file, |all| all.clear()).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "{\"folders\": [");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
