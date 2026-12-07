//! Opens project files in the user's desktop editor. Local checkouts run the editor's CLI here;
//! device checkouts open through the editor's own SSH remote link, so nothing runs on the device.

use std::{
    path::PathBuf,
    process::{Command, Stdio},
};

use super::{project_root, relative_path, within_project};

struct Editor {
    id: &'static str,
    label: &'static str,
    /// macOS app bundle names, searched in ~/Applications and /Applications.
    apps: &'static [&'static str],
    /// CLI path inside the bundle.
    bundle_cli: &'static str,
    /// Commands searched on PATH when no bundle is found.
    commands: &'static [&'static str],
    args: &'static [&'static str],
}

const EDITORS: &[Editor] = &[
    // --classic targets the IDE even when Cursor's Agents window is in front.
    Editor { id: "cursor", label: "Cursor", apps: &["Cursor"], bundle_cli: "Contents/Resources/app/bin/cursor", commands: &["cursor"], args: &["--classic"] },
    Editor { id: "vscode", label: "VS Code", apps: &["Visual Studio Code"], bundle_cli: "Contents/Resources/app/bin/code", commands: &["code"], args: &[] },
    // The bundle CLI comes first because OpenZFS also installs a `zed` executable.
    Editor { id: "zed", label: "Zed", apps: &["Zed"], bundle_cli: "Contents/MacOS/cli", commands: &["zed", "zeditor"], args: &[] },
    // Antigravity.app is the agent hub; the editor is the separate Antigravity IDE bundle.
    Editor { id: "antigravity", label: "Antigravity", apps: &["Antigravity IDE"], bundle_cli: "Contents/Resources/app/bin/antigravity-ide", commands: &["antigravity-ide"], args: &[] },
    Editor { id: "idea", label: "IntelliJ IDEA", apps: &["IntelliJ IDEA", "IntelliJ IDEA Ultimate", "IntelliJ IDEA CE"], bundle_cli: "Contents/MacOS/idea", commands: &["idea"], args: &[] },
    Editor { id: "pycharm", label: "PyCharm", apps: &["PyCharm", "PyCharm CE", "PyCharm Professional Edition"], bundle_cli: "Contents/MacOS/pycharm", commands: &["pycharm"], args: &[] },
    Editor { id: "webstorm", label: "WebStorm", apps: &["WebStorm"], bundle_cli: "Contents/MacOS/webstorm", commands: &["webstorm"], args: &[] },
];

const REMOTE_SCHEMES: &[&str] = &["cursor", "vscode", "zed", "jetbrains"];

fn search_dirs() -> Vec<PathBuf> {
    // A Finder-launched app gets a minimal PATH, so also check the usual install folders.
    let mut dirs: Vec<PathBuf> = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).collect();
    dirs.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        dirs.push(home.join("Library/Application Support/JetBrains/Toolbox/scripts"));
    }
    dirs
}

fn locate(editor: &Editor) -> Option<PathBuf> {
    if cfg!(target_os = "macos") {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        let roots = home.map(|home| home.join("Applications")).into_iter().chain([PathBuf::from("/Applications")]);
        for root in roots {
            for app in editor.apps {
                let cli = root.join(format!("{app}.app")).join(editor.bundle_cli);
                if cli.is_file() {
                    return Some(cli);
                }
            }
        }
    }
    let dirs = search_dirs();
    editor.commands.iter().find_map(|command| dirs.iter().map(|dir| dir.join(command)).find(|path| path.is_file()))
}

fn spawn(mut command: Command) -> Result<(), String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| error.to_string())?;
    // JetBrains launchers are the IDE process itself, so reap without blocking the command.
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// Editors installed on this computer, plus Finder on macOS.
#[tauri::command]
pub async fn editor_apps() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut found: Vec<String> = EDITORS.iter().filter(|editor| locate(editor).is_some()).map(|editor| editor.id.into()).collect();
        if cfg!(target_os = "macos") {
            found.push("finder".into());
        }
        found
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn open_in_editor(editor: String, directory: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let target = if path.is_empty() {
            root.clone()
        } else {
            if !root.join(relative_path(&path)?).exists() {
                return Err("This file no longer exists.".into());
            }
            within_project(&root, &path)?
        };
        if editor == "finder" {
            let mut command = Command::new("open");
            command.arg("-R").arg(&target);
            return spawn(command);
        }
        let definition = EDITORS.iter().find(|candidate| candidate.id == editor).ok_or("Choose an available editor.")?;
        let cli = locate(definition).ok_or_else(|| format!("{} isn’t installed on this computer.", definition.label))?;
        let mut command = Command::new(cli);
        command.args(definition.args).current_dir(&root);
        // `<cli> <root> <file>` opens the file in the project's window; JetBrains reads the same order.
        command.arg(&root);
        if target != root {
            command.arg(&target);
        }
        spawn(command)
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Opens a device file through the editor's SSH remote link. Only editor schemes are accepted.
#[tauri::command]
pub fn open_editor_url(url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&url).map_err(|_| "Invalid editor link.")?;
    if !REMOTE_SCHEMES.contains(&parsed.scheme()) {
        return Err("This editor can’t open files on another computer.".into());
    }
    open::that_detached(url).map_err(|error| error.to_string())
}
