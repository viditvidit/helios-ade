mod browser;
mod browser_profiles;
mod chat_media;
mod chat_windows;
mod background_hub;
mod managed_hub;
#[cfg(target_os = "macos")]
mod navigation_swipe;
mod preview_pick;
mod project;
mod terminal;
#[cfg(target_os = "macos")]
mod spelling;
#[cfg(target_os = "macos")]
mod workspace_menu;

use tauri::Manager;

#[cfg(target_os = "macos")]
#[tauri::command]
async fn set_high_refresh_rate(webview: tauri::Webview, enabled: bool) -> Result<(), String> {
    extern "C" {
        fn helios_set_high_refresh_rate(view: *mut std::ffi::c_void, enabled: bool) -> bool;
    }
    // Apply only to the calling workspace webview, never its website previews.
    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    webview.with_webview(move |platform| {
        let applied = unsafe { helios_set_high_refresh_rate(platform.inner(), enabled) };
        let _ = sender.try_send(applied);
    }).map_err(|error| error.to_string())?;
    match receiver.recv().await {
        Some(true) => Ok(()),
        _ => Err("This version of WebKit cannot change the refresh rate.".into()),
    }
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn set_keep_awake(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    hold_awake(enabled)?;
    // The background hub follows the same preference after the desktop quits.
    match background_hub::Bundle::new(&app) {
        Ok(bundle) => bundle.save_keep_awake(enabled).map_err(|error| error.to_string()),
        Err(_) => Ok(()),
    }
}

#[cfg(target_os = "macos")]
fn hold_awake(enabled: bool) -> Result<(), &'static str> {
    extern "C" {
        fn helios_set_keep_awake(enabled: bool) -> bool;
    }
    if unsafe { helios_set_keep_awake(enabled) } {
        Ok(())
    } else {
        Err("macOS could not apply the sleep preference.")
    }
}

#[tauri::command]
fn dev_hub_token(app: tauri::AppHandle) -> Result<String, String> {
    if !tauri::is_dev() {
        return Err("Automatic hub connection requires Tauri dev.".into());
    }
    let home = app.path().home_dir().map_err(|error| error.to_string())?;
    std::fs::read_to_string(home.join(".helios/hub-dev/.env.helios-dev"))
        .map_err(|_| "Could not read the local hub token. Restart Tauri dev.".into())
}

fn session_key(id: &str) -> Result<&str, String> {
    if id.is_empty()
        || id.len() > 80
        || !id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("Invalid workspace session ID.".into());
    }
    Ok(id)
}

pub fn run() {
    #[cfg(unix)]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--terminal-worker")) {
        terminal::worker::serve();
        return;
    }
    // A desktop that was force-quit cannot end its shells, so the next launch does.
    #[cfg(unix)]
    terminal::worker::close_all();
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .plugin(navigation_swipe::plugin())
        .menu(workspace_menu::menu)
        .on_menu_event(workspace_menu::on_event);
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(terminal::Terminals::default())
        .manage(managed_hub::ManagedHub::default())
        .manage(chat_windows::ChatWindows::default())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            if !tauri::is_dev() {
                app.state::<managed_hub::ManagedHub>()
                    .prestart(app.handle().clone());
            }
            Ok(())
        })
        .on_window_event(chat_windows::on_window_event)
        .invoke_handler(tauri::generate_handler![
            #[cfg(target_os = "macos")]
            set_high_refresh_rate,
            #[cfg(target_os = "macos")]
            set_keep_awake,
            #[cfg(target_os = "macos")]
            workspace_menu::set_workspace_shortcuts,
            #[cfg(target_os = "macos")]
            spelling::composer_spelling,
            browser::browser_control,
            chat_windows::open_chat_window,
            chat_windows::chat_window_handoff,
            chat_windows::chat_windows,
            chat_windows::focus_chat_window,
            chat_windows::sync_window_chats,
            chat_windows::return_chat_window,
            preview_pick::browser_pick,
            browser::open_external_url,
            browser::browser_external_preference,
            browser::browser_reveal_download,
            browser::browser_theme,
            browser_profiles::browser_permission_decide,
            browser_profiles::browser_permissions,
            browser_profiles::browser_permission_forget,
            browser_profiles::browser_profiles_supported,
            browser_profiles::browser_profile_clear,
            browser_profiles::browser_profile_delete,
            browser_profiles::browser_search_suggestions,
            dev_hub_token,
            background_hub::managed_hub_token,
            background_hub::background_hub,
            project::project_files,
            project::listeners::project_listeners,
            project::project_file,
            project::project_pdf,
            project::project_office,
            project::project_model,
            project::chat_image,
            chat_media::save_chat_media,
            project::project_search,
            project::project_changes,
            project::project_diff,
            project::editor::editor_apps,
            project::editor::open_in_editor,
            project::editor::open_editor_url,
            project::history::project_history,
            project::git_actions::project_branch_prs,
            project::git_actions::project_branches,
            project::git_actions::project_git_action,
            terminal::terminal_attach,
            terminal::terminal_control,
            terminal::terminal_status,
            terminal::terminal_discard,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Helios")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                #[cfg(target_os = "macos")]
                let _ = hold_awake(false);
                app.state::<terminal::Terminals>().shutdown();
                // Ends only a hub this desktop started. A background hub keeps running.
                app.state::<managed_hub::ManagedHub>().stop();
            }
        });
}
