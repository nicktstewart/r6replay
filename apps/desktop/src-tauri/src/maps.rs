//! 3D map levels built with r6-maps from the user's own Rainbow Six Siege install (Ubisoft Connect or Steam).
//! The levels are Ubisoft's geometry: they stay in the app's data folder and are never uploaded or shared.

use crate::{AppState, CmdResult};
use r6_maps::{export, gadgets, index, install};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, State};

static BUILDING: AtomicBool = AtomicBool::new(false);

fn levels_dir(state: &AppState) -> PathBuf {
    state.data_dir.join("levels")
}

/// Map names compared loosely: "BorderY10" (replay), "Border" (r6-maps) and "Calypso Casino" all agree.
fn norm(name: &str) -> String {
    // rounds stored before the parser knew this number (src/mapNames.ts has the proof)
    if name == "Map(408127340483)" {
        return "yacht".into();
    }
    let s: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase();
    // a trailing season tag such as "y10"
    match s.rfind('y') {
        Some(i) if i > 0 && i + 1 < s.len() && s[i + 1..].chars().all(|c| c.is_ascii_digit()) => s[..i].to_string(),
        _ => s,
    }
}

/// Each built level: its `<Map>.json` summary and the `.glb` beside it.
fn levels(dir: &Path) -> Vec<(Value, PathBuf)> {
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut out: Vec<(Value, PathBuf)> = rd
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json") && p.file_stem().is_some_and(|s| s != "levels"))
        .filter_map(|p| {
            let v: Value = serde_json::from_str(&std::fs::read_to_string(&p).ok()?).ok()?;
            let glb = p.with_extension("glb");
            glb.is_file().then_some((v, glb))
        })
        .collect();
    out.sort_by(|a, b| a.0["map"].as_str().cmp(&b.0["map"].as_str()));
    out
}

#[tauri::command]
pub fn maps_status(state: State<AppState>) -> Value {
    let dir = levels_dir(&state);
    let built: Vec<Value> = levels(&dir)
        .iter()
        .map(|(v, glb)| {
            let format = v["converter"]["format"].as_u64().unwrap_or(1);
            json!({ "map": v["map"], "bytes": std::fs::metadata(glb).map(|m| m.len()).unwrap_or(0), "breakables": v["breakables"].as_array().map(|a| a.len()),
                    "stale": format < export::FORMAT as u64 })
        })
        .collect();
    let about: Value = std::fs::read_to_string(dir.join("levels.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    json!({
        "installs": install::find(),
        "dir": dir,
        "levels": built,
        "last": about,
        "building": BUILDING.load(Ordering::SeqCst),
    })
}

/// Builds every map of the install (or of `game`), reporting progress as `maps-progress` events.
#[tauri::command]
pub async fn maps_build(app: AppHandle, state: State<'_, AppState>, game: Option<String>) -> CmdResult<Value> {
    if BUILDING.swap(true, Ordering::SeqCst) {
        return Err("3D maps are already being built".into());
    }
    let dir = levels_dir(&state);
    let res = tauri::async_runtime::spawn_blocking(move || build_all(&app, &dir, game)).await;
    BUILDING.store(false, Ordering::SeqCst);
    match res {
        Ok(r) => r,
        Err(e) => Err(format!("the build stopped: {e}")),
    }
}

fn build_all(app: &AppHandle, dir: &Path, game: Option<String>) -> CmdResult<Value> {
    let say = |msg: String, done: usize, total: usize| {
        let _ = app.emit("maps-progress", json!({ "msg": msg, "done": done, "total": total }));
    };
    let (source, game) = match game {
        Some(g) => ("chosen", PathBuf::from(g)),
        None => match install::find().into_iter().next() {
            Some(i) => (i.source, i.path),
            None => return Err("Rainbow Six Siege was not found (Ubisoft Connect or Steam)".into()),
        },
    };
    if !install::is_game(&game) {
        return Err(format!("{} holds no game archives", game.display()));
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let t0 = std::time::Instant::now();
    let paths = index::select(&game).map_err(|e| format!("{e:#}"))?;
    say(format!("Reading {} game archives…", paths.len()), 0, 0);
    let lib = index::Library::build(&paths, &|m| say(m.to_string(), 0, 0)).map_err(|e| format!("{e:#}"))?;
    say("Building the gadgets".into(), 0, 0);
    let gadgets = gadgets::build(&lib, &game, dir).map_err(|e| format!("{e:#}"));
    let mut keys: Vec<String> = lib.maps.keys().cloned().collect();
    keys.sort();
    let (mut built, mut failed, mut empty) = (Vec::new(), Vec::new(), Vec::new());
    for (i, k) in keys.iter().enumerate() {
        say(format!("Building {}", export::map_name(k)), i, keys.len());
        match export::build(&lib, k, dir, true) {
            // a level with no placements means this game build's resource types are unknown (r6-maps README)
            Ok(info) if info["placements"].as_u64().unwrap_or(0) == 0 => empty.push(export::map_name(k)),
            Ok(info) => built.push(info["map"].clone()),
            Err(e) => failed.push(json!({ "map": export::map_name(k), "error": format!("{e:#}") })),
        }
    }
    let about = json!({
        "game": game, "source": source, "built": built, "failed": failed, "empty": empty, "gadgets": gadgets.unwrap_or_else(|e| json!({ "error": e })),
        "seconds": t0.elapsed().as_secs(),
        "time": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0),
    });
    let _ = std::fs::write(dir.join("levels.json"), serde_json::to_string_pretty(&about).unwrap_or_default());
    say(format!("Built {} maps", built.len()), keys.len(), keys.len());
    Ok(about)
}

/// The built level's .glb for a replay's map name.
pub(crate) fn level_file(state: &AppState, map: &str) -> Option<PathBuf> {
    let want = norm(map);
    // by file name first: reading every level's summary takes a tenth of a second
    let by_name = std::fs::read_dir(levels_dir(state)).ok()?.flatten().map(|e| e.path()).find(|p| {
        p.extension().is_some_and(|x| x == "glb") && p.file_stem().and_then(|s| s.to_str()).is_some_and(|s| norm(s) == want) && p.with_extension("json").is_file()
    });
    if by_name.is_some() { return by_name; }
    levels(&levels_dir(state)).into_iter().find(|(v, _)| v["map"].as_str().map(norm).as_deref() == Some(want.as_str())).map(|x| x.1)
}

/// The built level for a replay's map name, as raw bytes (empty when there is none).
#[tauri::command]
pub async fn maps_level(state: State<'_, AppState>, map: String) -> CmdResult<tauri::ipc::Response> {
    match level_file(&state, &map) {
        // off the main thread: 40 to 60 MB, and the window must keep moving
        Some(glb) => tauri::async_runtime::spawn_blocking(move || std::fs::read(&glb)).await.map_err(|e| e.to_string())?.map(tauri::ipc::Response::new).map_err(|e| e.to_string()),
        None => Ok(tauri::ipc::Response::new(Vec::new())),
    }
}

/// The game's models of gadgets, built with the levels, as raw bytes (empty when there are none).
#[tauri::command]
pub async fn maps_gadgets(state: State<'_, AppState>) -> CmdResult<tauri::ipc::Response> {
    let file = levels_dir(&state).join(gadgets::FILE);
    tauri::async_runtime::spawn_blocking(move || tauri::ipc::Response::new(std::fs::read(&file).unwrap_or_default())).await.map_err(|e| e.to_string())
}

/// A floor the viewer asks for: its name and replay z range (from r6-dissect's calibration), so the plans split the
/// floors as the viewer does.
#[derive(serde::Deserialize, Clone)]
pub struct Floor {
    name: String,
    z: [Option<f32>; 2],
}

/// Floor plans drawn from the built level (r6_sight::plan): our drawing, kept in `<data>/plans/<Map>/` and drawn
/// again when the level, the floors asked for or the drawing change. Null when no level is built for the map.
#[tauri::command]
pub async fn maps_plans(state: State<'_, AppState>, map: String, floors: Option<Vec<Floor>>) -> CmdResult<Value> {
    let Some(glb) = level_file(&state, &map) else { return Ok(Value::Null) };
    let stem = glb.file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
    let dir = state.data_dir.join("plans").join(&stem);
    let key = json!({ "version": r6_sight::plan::VERSION, "level": std::fs::metadata(&glb).and_then(|m| m.modified()).ok().map(|t| format!("{t:?}")),
        "floors": floors.as_ref().map(|f| f.iter().map(|x| json!([x.name, x.z])).collect::<Vec<_>>()) });
    let index = dir.join("plans.json");
    if let Some(v) = std::fs::read_to_string(&index).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
        if v["key"] == key { return Ok(v); }
    }
    tauri::async_runtime::spawn_blocking(move || -> CmdResult<Value> {
        // trees left out: their canopies would cover the ground and the floors under them
        let level = r6_sight::level::load_without_trees(&glb)?;
        let storeys: Option<Vec<r6_sight::plan::Storey>> = floors.map(|f| f.into_iter().map(|x| r6_sight::plan::Storey { name: x.name, lo: x.z[0], hi: x.z[1] }).collect());
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for (n, p) in r6_sight::plan::draw_all(&level, storeys).iter().enumerate() {
            let file = format!("{stem}/{n}.png");
            std::fs::write(dir.join(format!("{n}.png")), p.png()).map_err(|e| e.to_string())?;
            out.push(r6_sight::plan::entry(p, &file));
        }
        let v = json!({ "key": key, "floors": out });
        std::fs::write(&index, v.to_string()).map_err(|e| e.to_string())?;
        Ok(v)
    }).await.map_err(|e| e.to_string())?
}

/// One plan image (`<map>/<n>.png` as `maps_plans` names it).
#[tauri::command]
pub fn maps_plan_image(state: State<AppState>, file: String) -> CmdResult<tauri::ipc::Response> {
    let ok = file.split('/').count() == 2 && file.ends_with(".png") && !file.contains("..") && !file.contains('\\');
    if !ok { return Err("bad plan file".into()); }
    std::fs::read(state.data_dir.join("plans").join(&file)).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::norm;
    #[test]
    fn names_match() {
        assert_eq!(norm("BorderY10"), norm("Border"));
        assert_eq!(norm("ClubHouseY10"), norm("Clubhouse"));
        assert_eq!(norm("CalypsoCasino"), norm("Calypso Casino"));
        assert_eq!(norm("KafeDostoyevskyY10"), norm("Kafe Dostoyevsky"));
        assert_eq!(norm("Emerald Plains"), "emeraldplains");
        assert_eq!(norm("Map(408127340483)"), norm("Yacht"));
    }
}
