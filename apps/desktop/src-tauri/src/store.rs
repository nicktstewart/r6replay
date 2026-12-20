//! The Microsoft Store build: the same app, packaged as MSIX. Windows updates it through the Store (so the
//! built-in updater stays off) and starts it with Windows through the package's startup task, because the
//! registry entry the autostart plugin writes is private to the package there.

/** The startup task's id in packaging/msix/Package.appxmanifest. */
#[cfg(windows)]
const TASK: &str = "R6ReplayStartup";

/** True when the app runs from its MSIX package (installed from the Store). */
#[tauri::command]
pub fn store_build() -> bool {
    #[cfg(windows)]
    {
        windows::ApplicationModel::Package::Current().is_ok()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

#[cfg(windows)]
fn task() -> Result<windows::ApplicationModel::StartupTask, String> {
    windows::ApplicationModel::StartupTask::GetAsync(&TASK.into()).and_then(|op| op.join()).map_err(|e| e.to_string())
}

/** Whether the Store build starts with Windows. */
#[tauri::command]
pub fn store_autostart() -> Result<bool, String> {
    #[cfg(windows)]
    {
        use windows::ApplicationModel::StartupTaskState as S;
        let s = task()?.State().map_err(|e| e.to_string())?;
        Ok(s == S::Enabled || s == S::EnabledByPolicy)
    }
    #[cfg(not(windows))]
    {
        Ok(false)
    }
}

/** Turns starting with Windows on or off; returns the resulting state (Windows can refuse when the user turned it off in Settings). */
#[tauri::command]
pub fn store_set_autostart(on: bool) -> Result<bool, String> {
    #[cfg(windows)]
    {
        use windows::ApplicationModel::StartupTaskState as S;
        let t = task()?;
        if on {
            let s = t.RequestEnableAsync().and_then(|op| op.join()).map_err(|e| e.to_string())?;
            Ok(s == S::Enabled || s == S::EnabledByPolicy)
        } else {
            t.Disable().map_err(|e| e.to_string())?;
            Ok(false)
        }
    }
    #[cfg(not(windows))]
    {
        let _ = on;
        Ok(false)
    }
}
