//! r6replay desktop backend: the app's data files, the replay folders and the round store (replays.rs), 3D levels
//! built from the user's own Siege install (maps.rs), line of sight on them (sight.rs), and r6-dissect's parser
//! program (parser.rs). Nothing is uploaded.

mod maps;
mod parser;
mod replays;
mod sight;
mod store;
mod videos;

use std::path::{Component, Path, PathBuf};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State};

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

/// Writes a file so that a crash or a power cut leaves the old one or the new one, never half of it: written beside it,
/// put on the disk, then renamed over it.
pub(crate) fn replace_file(p: &Path, bytes: &[u8]) -> CmdResult<()> {
    use std::io::Write;
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    let mut tmp = p.as_os_str().to_owned();
    tmp.push(".tmp");
    let mut f = std::fs::File::create(&tmp).map_err(err)?;
    f.write_all(bytes).and_then(|()| f.sync_all()).map_err(err)?;
    drop(f);
    std::fs::rename(&tmp, p).map_err(err)
}

#[tauri::command]
fn read_data_file(state: State<AppState>, name: String) -> CmdResult<Option<String>> {
    // no file is one thing, a file that cannot be read another: the app must not take the second for a fresh start
    match std::fs::read(data_file(&state, &name)?) {
        Ok(b) => Ok(Some(String::from_utf8_lossy(&b).into_owned())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}

#[tauri::command]
fn write_data_file(state: State<AppState>, name: String, contents: String) -> CmdResult<()> {
    let p = data_file(&state, &name)?;
    replace_file(&p, contents.as_bytes())
}

// ------------------------------------------------------------------ app

/** Argument the autostart entry passes: start in the tray, without showing the window. */
const HIDDEN_ARG: &str = "--hidden";

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/** The tray icon: click to open the window; its menu opens it or quits (closing the window only hides it). */
fn tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open R6 Replay", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut b = TrayIconBuilder::with_id("main").tooltip("R6 Replay: watching your replays").menu(&menu).show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.on_menu_event(|app, e| match e.id.as_ref() {
        "open" => show_main(app),
        "quit" => app.exit(0),
        _ => {}
    })
    .on_tray_icon_event(|tray, e| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
            show_main(tray.app_handle());
        }
    })
    .build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // first, as it must be: opening the app again (closing it only hides it) shows the one that runs. Two would both
        // write the library
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !args.iter().any(|a| a == HIDDEN_ARG) {
                show_main(app);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec![HIDDEN_ARG])))
        .setup(|app| {
            tray(app)?;
            if std::env::args().any(|a| a == HIDDEN_ARG) {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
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
            maps::maps_gadgets,
            maps::maps_plans,
            maps::maps_plan_image,
            sight::sight_round,
            sight::sight_version,
            videos::video_list,
            videos::video_open,
            videos::video_read,
            replays::replay_roots,
            replays::replay_add_folder,
            replays::replay_remove_folder,
            replays::replay_scan,
            replays::replay_read,
            replays::store_read,
            replays::store_write,
            replays::store_remove,
            replays::store_info,
            parser::replay_parse,
            parser::parser_version,
            store::store_build,
            store::store_autostart,
            store::store_set_autostart,
        ])
        .run(tauri::generate_context!())
        .expect("error while running r6replay");
}
