//! Sight facts for a round (r6-sight, `apps/desktop/sight`): line of sight and walkable space from the 3D level of
//! its map, which r6-maps built from the user's own install (`maps.rs`). Only the numbers leave this module; the
//! level stays in the app's data folder.

use crate::{err, maps, AppState, CmdResult};
use r6_sight::{level::Level, nav::Nav};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::ipc::{InvokeBody, Request};
use tauri::State;

/// The last level used, with its walkable grid: rounds come a match at a time, so one is enough.
static CACHE: Mutex<Option<(PathBuf, Arc<Level>, Arc<Nav>)>> = Mutex::new(None);

fn level(path: PathBuf) -> Result<(Arc<Level>, Arc<Nav>), String> {
    if let Some((p, l, n)) = CACHE.lock().unwrap().as_ref() {
        if *p == path { return Ok((l.clone(), n.clone())); }
    }
    let l = Arc::new(r6_sight::level::load(&path)?);
    let n = Arc::new(Nav::build(&l));
    *CACHE.lock().unwrap() = Some((path, l.clone(), n.clone()));
    Ok((l, n))
}

/// The version of the sight facts (`r6_sight::VERSION`), so the webview knows which rounds to redo.
#[tauri::command]
pub fn sight_version() -> u32 {
    r6_sight::VERSION
}

/// Sight facts for one round: the request body is the round's export (JSON bytes). Null when its map has no level.
#[tauri::command]
pub async fn sight_round(state: State<'_, AppState>, request: Request<'_>) -> CmdResult<Value> {
    let InvokeBody::Raw(data) = request.body() else { return Err("expected raw bytes".into()) };
    let d: Value = serde_json::from_slice(data).map_err(err)?;
    let map = d["map"]["name"].as_str().unwrap_or("").to_string();
    let Some(path) = maps::level_file(&state, &map) else { return Ok(Value::Null) };
    tauri::async_runtime::spawn_blocking(move || {
        let (l, n) = level(path)?;
        Ok(r6_sight::facts(&l, &n, &d))
    })
    .await
    .map_err(err)?
}
