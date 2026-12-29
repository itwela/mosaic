mod setup;
mod voice;
mod activity;
mod agents;
mod engine;
mod hub;
mod fieldnotes;
mod pty;
mod screenshots;

use pty::PtyManager;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_autostart::MacosLauncher;

const SCREENSHOT_SHORTCUT: &str = "CmdOrCtrl+Shift+S";

pub struct AppState {
    pub pty_manager: Arc<PtyManager>,
}

#[tauri::command]
async fn pty_create(
    id: String,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.pty_manager.create(id, cols, rows, cwd, app)
}

#[tauri::command]
async fn pty_write(
    id: String,
    data: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.pty_manager.write(&id, &data)
}

#[tauri::command]
async fn pty_resize(
    id: String,
    cols: u16,
    rows: u16,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.pty_manager.resize(&id, cols, rows)
}

#[tauri::command]
async fn pty_kill(id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.pty_manager.kill(&id);
    Ok(())
}

#[tauri::command]
fn pty_statuses(state: State<'_, AppState>) -> Vec<pty::SessionStatus> {
    state.pty_manager.statuses()
}

#[tauri::command]
async fn get_file_preview(path: String) -> Result<Option<String>, String> {
    use base64::Engine;
    let enc = base64::engine::general_purpose::STANDARD;

    let p = std::path::Path::new(&path);
    let ext = p.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    // Direct image — read and encode
    if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp") {
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        let mime = match ext.as_str() {
            "jpg" | "jpeg" => "image/jpeg",
            "gif"          => "image/gif",
            "webp"         => "image/webp",
            _              => "image/png",
        };
        return Ok(Some(format!("data:{};base64,{}", mime, enc.encode(&bytes))));
    }

    // Plain text files — return a snippet
    if matches!(ext.as_str(), "md" | "txt" | "markdown") {
        if let Ok(content) = std::fs::read_to_string(&path) {
            let snippet: String = content.chars().take(250).collect();
            return Ok(Some(format!("text:{}", snippet)));
        }
    }

    // App bundle — extract icon via sips
    if path.ends_with(".app") {
        let resources = format!("{}/Contents/Resources", path);
        eprintln!("[preview] scanning resources: {}", resources);

        match std::fs::read_dir(&resources) {
            Err(e) => eprintln!("[preview] read_dir failed: {}", e),
            Ok(entries) => {
                for entry in entries.flatten() {
                    let fname = entry.file_name().to_string_lossy().to_string();
                    if fname.ends_with(".icns") {
                        let icns = entry.path().to_string_lossy().to_string();
                        eprintln!("[preview] found icns: {}", icns);

                        let slug: String = path.chars()
                            .filter(|c| c.is_alphanumeric())
                            .take(40)
                            .collect();
                        let out = format!("/tmp/mosaic_icon_{}.png", slug);

                        let result = std::process::Command::new("sips")
                            .args(["-s", "format", "png", &icns,
                                   "--out", &out,
                                   "--resampleHeightWidth", "128", "128"])
                            .output();

                        match result {
                            Err(e) => eprintln!("[preview] sips spawn failed: {}", e),
                            Ok(o) => {
                                eprintln!("[preview] sips exit={} stderr={}", o.status,
                                    String::from_utf8_lossy(&o.stderr));
                                if o.status.success() {
                                    match std::fs::read(&out) {
                                        Err(e) => eprintln!("[preview] read png failed: {}", e),
                                        Ok(bytes) => {
                                            return Ok(Some(format!(
                                                "data:image/png;base64,{}",
                                                enc.encode(&bytes)
                                            )));
                                        }
                                    }
                                }
                            }
                        }
                        break;
                    }
                }
                eprintln!("[preview] no .icns found in resources");
            }
        }
    }

    Ok(None)
}

#[derive(serde::Serialize)]
struct ExportedFile {
    name: String,
    data: String,
}

#[tauri::command]
fn read_file_for_export(path: String) -> Result<Option<ExportedFile>, String> {
    use base64::Engine;
    let metadata = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() > 25 * 1024 * 1024 {
        return Ok(None);
    }
    let name = std::path::Path::new(&path)
        .file_name().and_then(|n| n.to_str()).unwrap_or("file")
        .to_string();
    let data = base64::engine::general_purpose::STANDARD.encode(std::fs::read(&path).map_err(|e| e.to_string())?);
    Ok(Some(ExportedFile { name, data }))
}

#[tauri::command]
fn restore_exported_file(workspace_name: String, name: String, data: String) -> Result<String, String> {
    use base64::Engine;
    let safe_workspace = workspace_name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect::<String>();
    let safe_name = std::path::Path::new(&name).file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let root = dirs::home_dir().ok_or("Could not locate the home directory")?.join("Mosaic Workspaces").join(safe_workspace);
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let path = root.join(safe_name);
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
async fn open_path(path: String) -> Result<(), String> {
    let target = if path.starts_with('~') { engine::expand(&path).to_string_lossy().into_owned() } else { path };
    std::process::Command::new("open")
        .arg(&target)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Opens macOS Privacy settings so the user can grant Desktop / Full Disk Access once.
/// Agents often work under ~/Desktop (e.g. Desktop/Code); macOS gates that folder and
/// re-prompts when Mosaic is ad-hoc signed or running from a renamed bundle like mosaic.app.old.
#[tauri::command]
fn open_privacy_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        // Prefer the Files and Folders pane; fall back to Full Disk Access, then Security.
        let urls = [
            "x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_FilesAndFolders",
            "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
            "x-apple.systempreferences:com.apple.preference.security",
        ];
        for url in urls {
            if std::process::Command::new("open").arg(url).status().map(|s| s.success()).unwrap_or(false) {
                return Ok(());
            }
        }
        Err("Could not open System Settings".into())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("Privacy settings are only needed on macOS".into())
    }
}

#[tauri::command]
fn set_window_tucked(window: tauri::WebviewWindow, tucked: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::sync::Mutex;
        static SAVED_FRAME: Mutex<Option<(f64, f64, f64, f64)>> = Mutex::new(None);

        window.with_webview(move |webview| {
            unsafe {
                use objc2::msg_send;
                use objc2::runtime::{AnyObject, Bool};
                use objc2_foundation::{NSPoint, NSRect, NSSize};

                let ns_window = webview.ns_window() as *mut AnyObject;
                if ns_window.is_null() {
                    return;
                }

                // Hide traffic light buttons (Close=0, Miniaturize=1, Zoom=2) while tucked so they don't overlap the pill
                let hidden = Bool::new(tucked);
                for btn_type in [0usize, 1usize, 2usize] {
                    let btn: *mut AnyObject = msg_send![ns_window, standardWindowButton: btn_type];
                    if !btn.is_null() {
                        let _: () = msg_send![btn, setHidden: hidden];
                    }
                }

                if tucked {
                    let cur: NSRect = msg_send![ns_window, frame];
                    *SAVED_FRAME.lock().unwrap() = Some((cur.origin.x, cur.origin.y, cur.size.width, cur.size.height));

                    let screen: *mut AnyObject = msg_send![ns_window, screen];
                    let vframe: NSRect = if !screen.is_null() {
                        msg_send![screen, visibleFrame]
                    } else {
                        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(1440.0, 900.0))
                    };

                    let w = 304.0;
                    let h = 64.0;
                    let x = vframe.origin.x + vframe.size.width - w - 16.0;
                    let y = vframe.origin.y + 16.0;

                    let min_size = NSSize::new(w, h);
                    let _: () = msg_send![ns_window, setMinSize: min_size];

                    let target = NSRect::new(NSPoint::new(x, y), NSSize::new(w, h));
                    let _: () = msg_send![ns_window, setFrame: target, display: Bool::YES, animate: Bool::NO];
                    let _: () = msg_send![ns_window, setLevel: 3isize]; // NSFloatingWindowLevel
                } else {
                    let _: () = msg_send![ns_window, setLevel: 0isize]; // NSNormalWindowLevel
                    if let Some((x, y, w, h)) = SAVED_FRAME.lock().unwrap().take() {
                        let target = NSRect::new(NSPoint::new(x, y), NSSize::new(w, h));
                        let _: () = msg_send![ns_window, setFrame: target, display: Bool::YES, animate: Bool::NO];
                    }
                    let min_size = NSSize::new(390.0, 500.0);
                    let _: () = msg_send![ns_window, setMinSize: min_size];
                }
            }
        }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct AppEntry {
    name: String,
    path: String,
}

#[tauri::command]
fn list_applications() -> Vec<AppEntry> {
    let mut apps = Vec::new();
    for dir in &["/Applications", "/System/Applications"] {
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                let fname = entry.file_name().to_string_lossy().to_string();
                if fname.ends_with(".app") {
                    apps.push(AppEntry {
                        name: fname.trim_end_matches(".app").to_string(),
                        path: entry.path().to_string_lossy().to_string(),
                    });
                }
            }
        }
    }
    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let pty_manager = Arc::new(PtyManager::new());

    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![])))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        let _ = app.emit("toggle-screenshot-mode", ());
                    }
                })
                .build(),
        )
        .manage(AppState { pty_manager })
        .manage(engine::Engine::default())
        .setup(|app| {
            use tauri_plugin_global_shortcut::GlobalShortcutExt;
            #[cfg(desktop)]
            {
                match app.global_shortcut().register(SCREENSHOT_SHORTCUT) {
                    Ok(()) => eprintln!("[mosaic] registered global shortcut: {}", SCREENSHOT_SHORTCUT),
                    Err(e) => eprintln!("[mosaic] failed to register global shortcut {}: {}", SCREENSHOT_SHORTCUT, e),
                }
            }
            activity::start(&voice::data_dir());
            voice::start(app.handle());
            // Ask the login shell for PATH now, so the first message doesn't wait for it.
            std::thread::spawn(|| { engine::user_path(); });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine::engine_detect,
            engine::chrome_state, engine::engine_start, engine::engine_send, engine::engine_stop, hub::chats_list, hub::chat_load, hub::chat_save, hub::chat_delete, hub::past_sessions, hub::past_read, hub::team, hub::project_photo, hub::photo_data, hub::file_info, hub::reveal_path, hub::attach_data, hub::keep_file, hub::library_list, hub::library_trash, hub::fal_ready, hub::fal_start, hub::fal_check, hub::fal_download, hub::zen_status, hub::zen_start, activity::activity_tokens, activity::activity_words, voice::voice_meetings, voice::voice_meeting, voice::voice_delete_meeting, voice::voice_notes, voice::voice_look, voice::voice_clients, voice::voice_set_meeting_client, voice::voice_supported, voice::voice_permission, setup::setup_identity, setup::setup_folders, setup::setup_disk_access, setup::setup_open_disk_settings, setup::setup_codex_enabled, setup::setup_enable_codex, pty_create, pty_write, pty_resize, pty_kill, list_applications, open_path, open_privacy_settings, set_window_tucked, get_file_preview, read_file_for_export, restore_exported_file, pty_statuses, screenshots::list_screenshots, screenshots::screenshot_thumbnail, agents::agent_hooks_installed, agents::install_agent_hooks, agents::provider_usage, agents::set_provider_key, agents::antigravity_login, agents::claude_web_login, agents::claude_resets, fieldnotes::fieldnotes_load_client_source, fieldnotes::fieldnotes_load_clients, fieldnotes::fieldnotes_load_state, fieldnotes::fieldnotes_save_state, fieldnotes::fieldnotes_import_screenshot, fieldnotes::fieldnotes_save_screenshot_data, fieldnotes::fieldnotes_read_screenshot, fieldnotes::fieldnotes_remove_screenshot, fieldnotes::fieldnotes_write_export, fieldnotes::fieldnotes_write_pdf])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // llama.cpp's Metal backend aborts in its static destructors if the model is still
            // loaded when the process exits, which macOS reports as "quit unexpectedly".
            // Everything we need is saved by now, so leave without running C++ destructors.
            if let tauri::RunEvent::Exit = event {
                engine::stop_all(app);
                hub::zen_stop();
                unsafe extern "C" { fn _exit(code: i32) -> !; }
                unsafe { _exit(0) }
            }
        });
}
