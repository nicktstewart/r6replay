//! r6replay desktop backend: the app's data files, the replay folders and the round store (replays.rs), 3D levels
//! built from the user's own Siege install (maps.rs), and line of sight on them (sight.rs). Nothing is uploaded.

mod maps;
mod replays;
mod sight;

use std::path::{Component, Path, PathBuf};
use tauri::{Manager, State};

pub struct AppState {
    data_dir: PathBuf,
}

type CmdResult<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn safe_relative(p: &str) -> Option<PathBuf> {
    if p.is_empty() || p.contains('\\') || p.contains(':') {
        return None;
    }
    let mut out = PathBuf::new();
    for c in Path::new(p).components() {
        match c {
            Component::Normal(x) => out.push(x),
            _ => return None,
        }
    }
    Some(out)
}

// ------------------------------------------------------------------ app data files (profiles and the like)

fn data_file(state: &AppState, name: &str) -> CmdResult<PathBuf> {
    let ok = name.ends_with(".json")
        && !name.contains("..")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if !ok {
        return Err("invalid data file name".into());
    }
    Ok(state.data_dir.join(name))
}

#[tauri::command]
fn read_data_file(state: State<AppState>, name: String) -> CmdResult<Option<String>> {
    Ok(std::fs::read_to_string(data_file(&state, &name)?).ok())
}

#[tauri::command]
fn write_data_file(state: State<AppState>, name: String, contents: String) -> CmdResult<()> {
    let p = data_file(&state, &name)?;
    std::fs::create_dir_all(&state.data_dir).map_err(err)?;
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, contents).map_err(err)?;
    std::fs::rename(&tmp, &p).map_err(err)
}

// ------------------------------------------------------------------ app

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // R6REPLAY_DATA_DIR keeps development data out of the real app data folder
            let data_dir = match std::env::var("R6REPLAY_DATA_DIR") {
                Ok(d) if !d.is_empty() => PathBuf::from(d),
                _ => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&data_dir)?;
            app.manage(AppState { data_dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_data_file,
            write_data_file,
            maps::maps_status,
            maps::maps_build,
            maps::maps_level,
            sight::sight_round,
            sight::sight_version,
            replays::replay_roots,
            replays::replay_add_folder,
            replays::replay_remove_folder,
            replays::replay_scan,
            replays::replay_read,
            replays::store_read,
            replays::store_write,
            replays::store_remove,
            replays::store_info,
        ])
        .run(tauri::generate_context!())
        .expect("error while running r6replay");
}
