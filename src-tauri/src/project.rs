use std::{
    collections::HashMap,
    ffi::OsStr,
    fs::{self, File},
    io::Read,
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
};

use serde::Serialize;

const LIST_LIMIT: usize = 500;
const PREVIEW_LIMIT: u64 = 128 * 1024;

fn project_root(directory: &str) -> Result<PathBuf, String> {
    let path = Path::new(directory);
    if !path.is_absolute() || !path.is_dir() {
        return Err("The project folder is unavailable.".into());
    }
    path.canonicalize().map_err(|error| error.to_string())
}

fn relative_path(path: &str) -> Result<&Path, String> {
    let path = Path::new(path);
    if path
        .components()
        .all(|part| matches!(part, Component::Normal(name) if name != OsStr::new(".git")))
    {
        Ok(path)
    } else {
        Err("Choose a path inside the project.".into())
    }
}

fn within_project(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = root.join(relative_path(path)?);
    let resolved = target.canonicalize().map_err(|error| error.to_string())?;
    if !resolved.starts_with(root) || resolved != target {
        return Err("The path must be inside the project and cannot be a symbolic link.".into());
    }
    Ok(resolved)
}

#[derive(Serialize)]
pub struct FileEntry {
    name: String,
    directory: bool,
}

#[derive(Serialize)]
pub struct FileList {
    entries: Vec<FileEntry>,
    truncated: bool,
}

#[derive(Serialize)]
pub struct TextPreview {
    text: Option<String>,
    truncated: bool,
}

fn read_preview(path: &Path) -> Result<TextPreview, String> {
    if !path.is_file() {
        return Err("Choose a regular file to preview.".into());
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(PREVIEW_LIMIT + 1).read_to_end(&mut bytes))
        .map_err(|error| error.to_string())?;
    let truncated = bytes.len() as u64 > PREVIEW_LIMIT;
    bytes.truncate(PREVIEW_LIMIT as usize);
    let text = if bytes.contains(&0) {
        None
    } else {
        match String::from_utf8(bytes) {
            Ok(text) => Some(text),
            Err(error) if truncated && error.utf8_error().error_len().is_none() => {
                let end = error.utf8_error().valid_up_to();
                String::from_utf8(error.as_bytes()[..end].to_vec()).ok()
            }
            Err(_) => None,
        }
    };
    Ok(TextPreview { text, truncated })
}

#[tauri::command]
pub async fn project_files(directory: String, path: String) -> Result<FileList, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let directory = within_project(&root, &path)?;
        let mut entries = Vec::new();
        for entry in fs::read_dir(directory).map_err(|error| error.to_string())? {
            let Ok(entry) = entry else { continue };
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name == ".git" || !(kind.is_dir() || kind.is_file()) {
                continue;
            }
            entries.push(FileEntry {
                name,
                directory: kind.is_dir(),
            });
            if entries.len() > LIST_LIMIT {
                break;
            }
        }
        entries.sort_unstable_by(|a, b| {
            b.directory
                .cmp(&a.directory)
                .then_with(|| a.name.cmp(&b.name))
        });
        let truncated = entries.len() > LIST_LIMIT;
        entries.truncate(LIST_LIMIT);
        Ok(FileList { entries, truncated })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn project_file(directory: String, path: String) -> Result<TextPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_preview(&within_project(&project_root(&directory)?, &path)?)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn git(directory: &Path) -> Command {
    let mut command = Command::new("git");
    command
        .current_dir(directory)
        .args([
            "--no-optional-locks",
            "--literal-pathspecs",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.quotePath=false",
        ])
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .stdin(Stdio::null());
    command
}

fn git_output(directory: &Path, args: &[&OsStr]) -> Result<Vec<u8>, String> {
    let output = git(directory)
        .args(args)
        .output()
        .map_err(|error| format!("Couldn’t run Git: {error}"))?;
    if output.status.success() {
        Ok(output.stdout)
    } else {
        Err(git_error(&output.stderr))
    }
}

fn git_error(stderr: &[u8]) -> String {
    let message = String::from_utf8_lossy(stderr);
    let message = message.trim();
    if message.is_empty() {
        "Git could not read the project.".into()
    } else {
        message.into()
    }
}

#[derive(Serialize)]
pub struct GitChange {
    path: String,
    index: char,
    worktree: char,
    additions: Option<u64>,
    deletions: Option<u64>,
}

#[derive(Serialize)]
pub struct GitChanges {
    repository: bool,
    branch: Option<String>,
    entries: Vec<GitChange>,
    truncated: bool,
    totals: Option<LineTotals>,
}

#[derive(Default, Serialize)]
struct LineTotals {
    additions: u64,
    deletions: u64,
}

fn change_counts(directory: &Path) -> Result<HashMap<String, (u64, u64)>, String> {
    let args = [
        "diff",
        "--numstat",
        "-z",
        "--relative",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
        "HEAD",
        "--",
        ".",
    ]
    .map(OsStr::new);
    let output = git_output(directory, &args)?;
    Ok(output
        .split(|byte| *byte == 0)
        .filter_map(|row| {
            let mut fields = std::str::from_utf8(row).ok()?.splitn(3, '\t');
            let additions = fields.next()?.parse().ok()?;
            let deletions = fields.next()?.parse().ok()?;
            Some((fields.next()?.to_owned(), (additions, deletions)))
        })
        .collect())
}

#[tauri::command]
pub async fn project_changes(directory: String) -> Result<GitChanges, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let location = git(&root)
            .args(["rev-parse", "--show-prefix"])
            .output()
            .map_err(|error| format!("Couldn’t run Git: {error}"))?;
        if !location.status.success() {
            let error = String::from_utf8_lossy(&location.stderr);
            if error.contains("not a git repository") {
                return Ok(GitChanges {
                    repository: false,
                    branch: None,
                    entries: Vec::new(),
                    truncated: false,
                    totals: None,
                });
            }
            return Err(git_error(&location.stderr));
        }
        let prefix = location
            .stdout
            .strip_suffix(b"\n")
            .unwrap_or(&location.stdout);
        let args = [
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--untracked-files=all",
            "--",
            ".",
        ]
        .map(OsStr::new);
        let changes = git_output(&root, &args)?;
        let counts = change_counts(&root).ok();
        let totals = counts.as_ref().map(|counts| {
            counts
                .values()
                .fold(LineTotals::default(), |mut totals, &(additions, deletions)| {
                    totals.additions += additions;
                    totals.deletions += deletions;
                    totals
                })
        });
        let mut counts = counts.unwrap_or_default();
        let mut entries: Vec<_> = changes
            .split(|byte| *byte == 0)
            .filter_map(|row| {
                let path = std::str::from_utf8(row.get(3..)?.strip_prefix(prefix)?).ok()?;
                let counts = counts.remove(path);
                Some(GitChange {
                    path: path.into(),
                    index: row[0].into(),
                    worktree: row[1].into(),
                    additions: counts.map(|(additions, _)| additions),
                    deletions: counts.map(|(_, deletions)| deletions),
                })
            })
            .take(LIST_LIMIT + 1)
            .collect();
        let truncated = entries.len() > LIST_LIMIT;
        entries.truncate(LIST_LIMIT);
        let branch = git_output(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"].map(OsStr::new))
            .or_else(|_| git_output(&root, &["rev-parse", "--short", "HEAD"].map(OsStr::new)))
            .ok()
            .and_then(|output| String::from_utf8(output).ok())
            .map(|branch| branch.trim_end().to_owned());
        Ok(GitChanges {
            repository: true,
            branch,
            entries,
            truncated,
            totals,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
pub struct GitDiff {
    staged: String,
    unstaged: String,
    preview: Option<TextPreview>,
    truncated: bool,
}

#[tauri::command]
pub async fn project_diff(
    directory: String,
    path: String,
    untracked: bool,
) -> Result<GitDiff, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let relative = relative_path(&path)?.as_os_str();
        let diff = |staged: bool| {
            let mut args = vec![
                OsStr::new("diff"),
                OsStr::new("--no-ext-diff"),
                OsStr::new("--no-textconv"),
                OsStr::new("--no-color"),
                OsStr::new("--relative"),
            ];
            if staged {
                args.push(OsStr::new("--cached"));
            }
            args.extend([OsStr::new("--"), relative]);
            git_output(&root, &args).map(|bytes| {
                let length = bytes.len().min(PREVIEW_LIMIT as usize);
                (
                    String::from_utf8_lossy(&bytes[..length]).into_owned(),
                    length < bytes.len(),
                )
            })
        };
        if untracked {
            Ok(GitDiff {
                staged: String::new(),
                unstaged: String::new(),
                preview: Some(read_preview(&within_project(&root, &path)?)?),
                truncated: false,
            })
        } else {
            let (staged, staged_truncated) = diff(true)?;
            let (unstaged, unstaged_truncated) = diff(false)?;
            Ok(GitDiff {
                staged,
                unstaged,
                preview: None,
                truncated: staged_truncated || unstaged_truncated,
            })
        }
    })
    .await
    .map_err(|error| error.to_string())?
}
