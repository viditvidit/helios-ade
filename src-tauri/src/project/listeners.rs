//! Local dev servers for the browser's address suggestions: loopback or wildcard TCP listeners
//! whose process runs inside a registered project folder. lsof only reports the working folder of
//! processes this user can inspect, so other users' servers never match.

use std::{
    collections::{BTreeSet, HashMap},
    path::{Path, PathBuf},
    process::Command,
};

use serde::Serialize;

#[derive(Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub struct ProjectListener {
    directory: String,
    port: u16,
}

fn lsof(args: &[&str]) -> Option<String> {
    let output = Command::new("lsof").args(args).output().ok()?;
    // lsof exits 1 when some requested items match nothing; its output is still usable.
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Parses `lsof -F pn` output into (pid, name) pairs.
fn fields(output: &str) -> Vec<(u32, String)> {
    let mut pid = 0;
    output.lines().filter_map(|line| {
        let (tag, value) = line.split_at(line.len().min(1));
        match tag {
            "p" => { pid = value.parse().unwrap_or(0); None }
            "n" if pid > 0 => Some((pid, value.to_string())),
            _ => None,
        }
    }).collect()
}

fn local_port(name: &str) -> Option<u16> {
    let (host, port) = name.rsplit_once(':')?;
    matches!(host, "*" | "127.0.0.1" | "localhost" | "[::1]" | "[::]").then(|| port.parse().ok()).flatten()
}

#[tauri::command]
pub async fn project_listeners(directories: Vec<String>) -> Result<Vec<ProjectListener>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let roots: Vec<(String, PathBuf)> = directories.into_iter()
            .filter_map(|directory| Path::new(&directory).canonicalize().ok().map(|path| (directory, path)))
            .collect();
        if roots.is_empty() { return Vec::new() }
        let Some(sockets) = lsof(&["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn"]) else { return Vec::new() };
        let mut ports: HashMap<u32, BTreeSet<u16>> = HashMap::new();
        for (pid, name) in fields(&sockets) {
            if let Some(port) = local_port(&name) { ports.entry(pid).or_default().insert(port); }
        }
        if ports.is_empty() { return Vec::new() }
        let pids = ports.keys().map(u32::to_string).collect::<Vec<_>>().join(",");
        let Some(cwds) = lsof(&["-a", "-p", &pids, "-d", "cwd", "-F", "pn"]) else { return Vec::new() };
        let mut found = BTreeSet::new();
        for (pid, cwd) in fields(&cwds) {
            let cwd = Path::new(&cwd);
            // The deepest matching folder wins when projects nest.
            let Some((directory, _)) = roots.iter().filter(|(_, root)| cwd.starts_with(root))
                .max_by_key(|(_, root)| root.as_os_str().len()) else { continue };
            for port in ports.get(&pid).into_iter().flatten() {
                found.insert(ProjectListener { directory: directory.clone(), port: *port });
            }
        }
        found.into_iter().collect()
    }).await.map_err(|error| error.to_string())
}
