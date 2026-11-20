mod browser;
mod project;
mod terminal;

use tauri::Manager;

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
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(terminal::Terminals::default())
        .invoke_handler(tauri::generate_handler![
            browser::browser_control,
            project::project_files,
            project::project_file,
            project::project_search,
            project::project_changes,
            project::project_diff,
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
            }
        });
}
