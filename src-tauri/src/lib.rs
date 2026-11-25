mod browser;
mod html_output;
mod managed_hub;
mod project;
mod terminal;
#[cfg(target_os = "macos")]
mod workspace_menu;

use tauri::Manager;

#[tauri::command]
fn dev_hub_token(app: tauri::AppHandle) -> Result<String, String> {
    if !tauri::is_dev() {
        return Err("Automatic hub connection requires Tauri dev.".into());
    }
    let home = app.path().home_dir().map_err(|error| error.to_string())?;
    std::fs::read_to_string(home.join(".helios/hub/.env.helios-dev"))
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
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(workspace_menu::menu)
        .on_menu_event(workspace_menu::on_event)
        .on_page_load(|view, payload| {
            if view.label() == "main" && matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                let _ = view.with_webview(|_| html_output::reset());
            }
        });
    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(terminal::Terminals::default())
        .manage(managed_hub::ManagedHub::default())
        .invoke_handler(tauri::generate_handler![
            browser::browser_control,
            html_output::html_output_control,
            browser::open_codex_thread,
            browser::open_external_url,
            dev_hub_token,
            managed_hub::managed_hub_token,
            project::project_files,
            project::project_file,
            project::chat_image,
            project::project_search,
            project::project_changes,
            project::project_diff,
            project::git_actions::project_branch_prs,
            project::git_actions::project_branches,
            project::git_actions::project_git_action,
            terminal::terminal_attach,
            terminal::terminal_control,
            terminal::terminal_discard,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Helios")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<terminal::Terminals>().shutdown();
                app.state::<managed_hub::ManagedHub>().stop();
            }
        });
}
