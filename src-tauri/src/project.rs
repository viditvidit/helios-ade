use std::{
    collections::{HashMap, HashSet},
    ffi::{OsStr, OsString},
    fs::{self, File},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
};

use serde::Serialize;

pub mod editor;
pub mod git_actions;
pub mod history;
pub mod listeners;

const LIST_LIMIT: usize = 500;
const PREVIEW_LIMIT: u64 = 128 * 1024;
// Notebooks embed their outputs, so a notebook preview reads the whole file up to this size.
const NOTEBOOK_LIMIT: u64 = 16 * 1024 * 1024;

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

// Reads a regular, non-linked project file with one of the given extensions, up to `limit` bytes.
fn project_bytes(directory: &str, path: &str, extensions: &[&str], limit: u64, kind: &str) -> Result<Vec<u8>, String> {
    let path = within_project(&project_root(directory)?, path)?;
    let regular = format!("Choose a regular {kind} file.");
    if !path.extension().and_then(OsStr::to_str).is_some_and(|ext| extensions.iter().any(|allowed| ext.eq_ignore_ascii_case(allowed)))
        || !path.is_file()
    {
        return Err(regular);
    }
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path).map_err(|error| error.to_string())?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err(regular);
    }
    let too_large = || format!("The {kind} exceeds the {} MB preview limit.", limit / 1024 / 1024);
    if metadata.len() > limit {
        return Err(too_large());
    }
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(limit + 1).read_to_end(&mut bytes).map_err(|error| error.to_string())?;
    if bytes.len() as u64 > limit {
        return Err(too_large());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn project_pdf(directory: String, path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = project_bytes(&directory, &path, &["pdf"], 16 * 1024 * 1024, "PDF")?;
        if !bytes[..bytes.len().min(1024)].windows(5).any(|header| header == b"%PDF-") {
            return Err("This file does not contain a PDF document.".into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn project_office(directory: String, path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        project_bytes(&directory, &path, &["xlsx", "pptx"], 16 * 1024 * 1024, "Office document")
            .map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn project_model(directory: String, path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        project_bytes(&directory, &path, &["stl", "3mf", "obj", "glb"], 64 * 1024 * 1024, "model")
            .map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn chat_image(
    directory: String,
    path: String,
    clipboard: bool,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        const IMAGE_LIMIT: u64 = 16 * 1024 * 1024;
        let path = Path::new(&path);
        let root = project_root(&directory)?;
        let resolved = if let Ok(local) = path
            .strip_prefix(&directory)
            .or_else(|_| path.strip_prefix(&root))
        {
            within_project(&root, local.to_str().ok_or("Invalid image path.")?)?
        } else if !path.is_absolute() {
            within_project(&root, path.to_str().ok_or("Invalid image path.")?)?
        } else if clipboard {
            let temp = std::env::temp_dir()
                .canonicalize()
                .map_err(|error| error.to_string())?;
            let resolved = path
                .canonicalize()
                .map_err(|_| "The attachment is no longer available.")?;
            if !resolved.starts_with(temp)
                || path.file_name() != resolved.file_name()
                || !resolved
                    .file_name()
                    .and_then(OsStr::to_str)
                    .is_some_and(|name| name.starts_with("codex-clipboard-"))
            {
                return Err("The image is outside the project or Codex clipboard folder.".into());
            }
            resolved
        } else {
            return Err("The image is outside the project.".into());
        };
        if !resolved.is_file() {
            return Err("Choose a regular image file.".into());
        }
        let mut bytes = Vec::new();
        File::open(resolved)
            .and_then(|file| file.take(IMAGE_LIMIT + 1).read_to_end(&mut bytes))
            .map_err(|error| error.to_string())?;
        if bytes.len() as u64 > IMAGE_LIMIT {
            return Err("The image exceeds the 16 MB preview limit.".into());
        }
        let raster = bytes.starts_with(b"\x89PNG\r\n\x1a\n")
            || bytes.starts_with(&[0xff, 0xd8, 0xff])
            || bytes.starts_with(b"GIF87a")
            || bytes.starts_with(b"GIF89a")
            || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"));
        if !raster {
            return Err("This image format is unavailable for preview.".into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
pub struct FileEntry {
    name: String,
    directory: bool,
    ignored: bool,
}

#[derive(Serialize)]
pub struct FileList {
    #[serde(skip_serializing_if = "Option::is_none")]
    exact_match: Option<FileEntry>,
    entries: Vec<FileEntry>,
    truncated: bool,
}

#[derive(Serialize)]
pub struct TextPreview {
    text: Option<String>,
    truncated: bool,
}

fn read_preview(path: &Path, limit: u64) -> Result<TextPreview, String> {
    if !path.is_file() {
        return Err("Choose a regular file to preview.".into());
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(limit + 1).read_to_end(&mut bytes))
        .map_err(|error| error.to_string())?;
    Ok(text_preview(bytes, limit))
}

fn text_preview(mut bytes: Vec<u8>, limit: u64) -> TextPreview {
    let truncated = bytes.len() as u64 > limit;
    bytes.truncate(limit as usize);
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
    TextPreview { text, truncated }
}

fn ignored_paths<'a>(
    directory: &Path,
    paths: impl IntoIterator<Item = (&'a str, bool)>,
) -> HashSet<String> {
    let input: Vec<_> = paths
        .into_iter()
        .flat_map(|(path, directory)| {
            b"./"
                .iter()
                .copied()
                .chain(path.bytes())
                .chain(directory.then_some(b'/'))
                .chain([0])
        })
        .collect();
    if input.is_empty() {
        return HashSet::new();
    }
    let Ok(mut child) = git(directory)
        .args(["check-ignore", "-z", "--stdin"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return HashSet::new();
    };
    let mut stdin = child.stdin.take().unwrap();
    let writer = std::thread::spawn(move || stdin.write_all(&input));
    let output = child.wait_with_output();
    let _ = writer.join();
    let Ok(output) = output else {
        return HashSet::new();
    };
    String::from_utf8_lossy(&output.stdout)
        .split_terminator('\0')
        .filter_map(|name| name.strip_prefix("./"))
        .map(|name| name.trim_end_matches('/').to_owned())
        .collect()
}

#[tauri::command]
pub async fn project_files(
    directory: String,
    path: String,
    visible: Option<bool>,
    exact: Option<bool>,
) -> Result<FileList, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let directory = within_project(&root, &path)?;
        if exact == Some(true) {
            let metadata = fs::metadata(&directory).map_err(|error| error.to_string())?;
            let exact_match = directory.file_name().and_then(OsStr::to_str)
                .filter(|_| !path.is_empty() && (metadata.is_file() || metadata.is_dir()))
                .map(|name| FileEntry { name: name.into(), directory: metadata.is_dir(), ignored: false });
            return Ok(FileList { exact_match, entries: Vec::new(), truncated: false });
        }
        let mut entries = Vec::new();
        for entry in fs::read_dir(&directory).map_err(|error| error.to_string())? {
            let Ok(entry) = entry else { continue };
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name == ".git"
                || (visible == Some(true) && !visible_for_mentions(&name))
                || !(kind.is_dir() || kind.is_file())
            {
                continue;
            }
            entries.push(FileEntry {
                name,
                directory: kind.is_dir(),
                ignored: false,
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
        let ignored = ignored_paths(
            &directory,
            entries
                .iter()
                .map(|entry| (entry.name.as_str(), entry.directory)),
        );
        for entry in &mut entries {
            entry.ignored = ignored.contains(&entry.name);
        }
        Ok(FileList { exact_match: None, entries, truncated })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn project_file(
    directory: String,
    path: String,
    staged: Option<bool>,
    notebook: Option<bool>,
) -> Result<TextPreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        if staged != Some(true) {
            let limit = if notebook == Some(true) { NOTEBOOK_LIMIT } else { PREVIEW_LIMIT };
            return read_preview(&within_project(&root, &path)?, limit);
        }
        let mut object = OsString::from(":./");
        object.push(relative_path(&path)?);
        let mut child = git(&root)
            .args([
                OsStr::new("cat-file"),
                OsStr::new("blob"),
                object.as_os_str(),
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| error.to_string())?;
        let mut bytes = Vec::new();
        let read = child
            .stdout
            .take()
            .unwrap()
            .take(PREVIEW_LIMIT + 1)
            .read_to_end(&mut bytes);
        let truncated = bytes.len() as u64 > PREVIEW_LIMIT;
        if truncated || read.is_err() {
            let _ = child.kill();
        }
        let status = child.wait().map_err(|error| error.to_string())?;
        read.map_err(|error| error.to_string())?;
        if !status.success() && !truncated {
            return Err("Git could not read the staged file.".into());
        }
        Ok(text_preview(bytes, PREVIEW_LIMIT))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
struct SearchHit {
    path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    directory: Option<bool>,
    line: Option<usize>,
    excerpt: Option<String>,
}

#[derive(Serialize)]
pub struct ProjectSearch {
    entries: Vec<SearchHit>,
    limited: bool,
}

fn search_paths(root: &Path, limit: usize) -> Result<(Vec<String>, bool), String> {
    if let Ok(paths) = git_output(
        root,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
            "--",
            ".",
        ]
        .map(OsStr::new),
    ) {
        let mut unique = HashSet::new();
        let mut paths: Vec<_> = paths
            .split(|byte| *byte == 0)
            .filter_map(|path| std::str::from_utf8(path).ok())
            .filter(|path| !path.is_empty() && unique.insert(*path))
            .take(limit + 1)
            .map(str::to_owned)
            .collect();
        let limited = paths.len() > limit;
        paths.truncate(limit);
        return Ok((paths, limited));
    }
    walk_search_paths(root, limit, false)
}

fn walk_search_paths(root: &Path, limit: usize, skip_generated: bool) -> Result<(Vec<String>, bool), String> {
    let mut folders = vec![root.to_owned()];
    let mut paths = Vec::new();
    let mut visited = 0;
    while let Some(folder) = folders.pop() {
        let children = match fs::read_dir(&folder) {
            Ok(children) => children,
            Err(error) if folder == root => return Err(error.to_string()),
            Err(_) => continue,
        };
        for child in children.flatten() {
            visited += 1;
            if visited > limit {
                return Ok((paths, true));
            }
            let name = child.file_name();
            if name == ".git" || (skip_generated && matches!(name.to_str(), Some("node_modules" | "dist" | "target" | ".venv"))) {
                continue;
            }
            let Ok(kind) = child.file_type() else {
                continue;
            };
            let path = child.path();
            if kind.is_dir() {
                folders.push(path);
            } else if kind.is_file() {
                if let Some(path) = path.strip_prefix(root).ok().and_then(Path::to_str) {
                    paths.push(path.replace(std::path::MAIN_SEPARATOR, "/"));
                }
            }
        }
    }
    Ok((paths, false))
}

fn visible_for_mentions(name: &str) -> bool {
    !name.starts_with('.') && !matches!(name, "node_modules" | "target" | "dist")
}

fn mention_search(root: &Path, query: &str, typed: bool) -> Result<ProjectSearch, String> {
    const WALK_LIMIT: usize = 16_000;
    let mut folders = vec![String::new()];
    let mut entries = Vec::new();
    let mut visited = 0;
    // Batch each level through Git before descending into ignored folders.
    while !folders.is_empty() && visited < WALK_LIMIT {
        let mut candidates = Vec::new();
        'level: for folder in folders.drain(..) {
            let children = match fs::read_dir(root.join(&folder)) {
                Ok(children) => children,
                Err(error) if folder.is_empty() => return Err(error.to_string()),
                Err(_) => continue,
            };
            for child in children.flatten() {
                let Ok(name) = child.file_name().into_string() else {
                    continue;
                };
                let browseable = if typed {
                    !matches!(name.as_str(), ".git" | ".venv" | "node_modules" | "target" | "dist")
                        && !(folder == ".claude" && name == "worktrees")
                } else {
                    visible_for_mentions(&name)
                };
                if !browseable {
                    continue;
                }
                let Ok(kind) = child.file_type() else {
                    continue;
                };
                if kind.is_dir() || kind.is_file() {
                    let path = if folder.is_empty() {
                        name
                    } else {
                        format!("{folder}/{name}")
                    };
                    candidates.push((path, kind.is_dir()));
                    if candidates.len() + visited == WALK_LIMIT {
                        break 'level;
                    }
                }
            }
        }
        visited += candidates.len();
        let ignored = if typed { HashSet::new() } else {
            ignored_paths(root, candidates.iter().map(|(path, dir)| (path.as_str(), *dir)))
        };
        for (path, directory) in candidates {
            if ignored.contains(&path) {
                continue;
            }
            let matches = if typed {
                let candidate = if query.contains('/') { path.as_str() } else { path.rsplit('/').next().unwrap_or("") };
                candidate.to_lowercase().starts_with(query)
            } else {
                path.to_lowercase().contains(query)
            };
            if matches {
                entries.push(SearchHit {
                    path: path.clone(),
                    directory: directory.then_some(true),
                    line: None,
                    excerpt: None,
                });
            }
            if directory {
                folders.push(path);
            }
        }
    }
    let rank = |entry: &SearchHit| {
        let name = entry.path.rsplit('/').next().unwrap_or("").to_lowercase();
        (
            entry.directory.is_none(),
            name != query,
            !name.starts_with(query),
        )
    };
    entries.sort_unstable_by(|a, b| rank(a).cmp(&rank(b)).then_with(|| a.path.cmp(&b.path)));
    let mut counts = [0, 0];
    entries.retain(|entry| {
        let count = &mut counts[usize::from(entry.directory.is_none())];
        *count += 1;
        *count <= 100
    });
    Ok(ProjectSearch {
        entries,
        limited: visited == WALK_LIMIT || counts.iter().any(|count| *count > 100),
    })
}

#[tauri::command]
pub async fn project_search(
    directory: String,
    query: String,
    contents: bool,
    paths: Option<Vec<String>>,
    directories: Option<bool>,
    typed: Option<bool>,
    names: Option<Vec<String>>,
) -> Result<ProjectSearch, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let query = query.trim().to_lowercase();
        if query.is_empty() && names.is_none() {
            return Ok(ProjectSearch {
                entries: Vec::new(),
                limited: false,
            });
        }
        let scoped = paths.is_some();
        let include_directories = directories.unwrap_or(false) && !contents;
        if include_directories && !scoped {
            return mention_search(&root, &query, typed == Some(true));
        }
        // ponytail: bound local search by file count and reuse the text preview limit.
        let (mut paths, mut limited) = match paths {
            Some(mut paths) => {
                let limited = paths.len() > LIST_LIMIT;
                paths.truncate(LIST_LIMIT);
                (paths, limited)
            }
            None if names.is_some() => walk_search_paths(&root, 16_000, true)?,
            None => search_paths(&root, if contents { 2_000 } else { 16_000 })?,
        };
        paths.sort_unstable();
        let mut entries = Vec::new();
        for path in paths {
            let mut directory = None;
            let (line, excerpt) = if contents {
                let Ok(preview) = within_project(&root, &path).and_then(|path| read_preview(&path, PREVIEW_LIMIT))
                else {
                    continue;
                };
                limited |= preview.truncated;
                let Some(text) = preview.text else { continue };
                let Some((index, line)) = text
                    .lines()
                    .enumerate()
                    .find(|(_, line)| line.to_lowercase().contains(&query))
                else {
                    continue;
                };
                (
                    Some(index + 1),
                    Some(line.trim().chars().take(160).collect()),
                )
            } else if names.as_ref().map_or_else(|| path.to_lowercase().contains(&query), |names| {
                path.rsplit('/').next().is_some_and(|name| names.iter().any(|item| item == name))
            }) {
                let Ok(target) = within_project(&root, &path) else {
                    continue;
                };
                if include_directories && target.is_dir() {
                    directory = Some(true);
                } else if !target.is_file() {
                    continue;
                }
                (None, None)
            } else {
                continue;
            };
            if !scoped && entries.len() == 100 {
                limited = true;
                break;
            }
            entries.push(SearchHit {
                path,
                directory,
                line,
                excerpt,
            });
        }
        Ok(ProjectSearch { entries, limited })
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
        .arg("--literal-pathspecs")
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
        "The Git command failed.".into()
    } else {
        message.into()
    }
}

#[derive(Serialize)]
pub struct GitChange {
    path: String,
    previous_path: Option<String>,
    index: char,
    worktree: char,
    deleted: bool,
    staged_counts: Option<LineTotals>,
    unstaged_counts: Option<LineTotals>,
    #[serde(skip_serializing_if = "Option::is_none")]
    worktree_stamp: Option<String>,
}

#[derive(Serialize)]
pub struct GitChanges {
    repository: bool,
    branch: Option<String>,
    detached: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    upstream: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    ahead: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    behind: Option<u64>,
    has_staged: bool,
    entries: Vec<GitChange>,
    total_files: usize,
    truncated: bool,
    totals: Option<LineTotals>,
}

#[derive(Default, Serialize)]
struct LineTotals {
    additions: u64,
    deletions: u64,
}

fn change_counts(
    directory: &Path,
    base: Option<&str>,
) -> Result<HashMap<String, LineTotals>, String> {
    let mut args = vec![
        "diff",
        "--numstat",
        "-z",
        "--relative",
        "--find-renames",
        "--no-ext-diff",
        "--no-textconv",
    ];
    args.extend(base);
    args.extend(["--", "."]);
    let args: Vec<_> = args.into_iter().map(OsStr::new).collect();
    let output = git_output(directory, &args)?;
    let mut counts = HashMap::new();
    let mut rows = output.split(|byte| *byte == 0);
    while let Some(row) = rows.next() {
        let mut fields = row.splitn(3, |byte| *byte == b'\t');
        let (Some(additions), Some(deletions), Some(mut path)) =
            (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        if path.is_empty() {
            rows.next();
            let Some(destination) = rows.next() else {
                break;
            };
            path = destination;
        }
        if let (Some(additions), Some(deletions), Ok(path)) = (
            std::str::from_utf8(additions)
                .ok()
                .and_then(|n| n.parse().ok()),
            std::str::from_utf8(deletions)
                .ok()
                .and_then(|n| n.parse().ok()),
            std::str::from_utf8(path),
        ) {
            counts.insert(
                path.to_owned(),
                LineTotals {
                    additions,
                    deletions,
                },
            );
        }
    }
    Ok(counts)
}

fn untracked_line_counts(root: &Path, path: &str) -> Option<LineTotals> {
    let path = within_project(root, path).ok()?;
    let metadata = path.metadata().ok()?;
    if !metadata.is_file() || metadata.len() > PREVIEW_LIMIT {
        return None;
    }
    let preview = read_preview(&path, PREVIEW_LIMIT).ok()?;
    let text = preview.text?;
    (!preview.truncated).then(|| LineTotals {
        additions: text.lines().count() as u64,
        deletions: 0,
    })
}

fn parse_status_branch(header: &str) -> (Option<String>, bool, bool) {
    if header == "HEAD (no branch)" {
        return (None, true, false);
    }
    if let Some(rest) = header
        .strip_prefix("No commits yet on ")
        .or_else(|| header.strip_prefix("Initial commit on "))
    {
        let name = rest.split("...").next().unwrap_or(rest);
        return (Some(name.to_owned()), false, true);
    }
    let name = header.split("...").next().unwrap_or(header);
    (Some(name.to_owned()), false, false)
}

fn parse_upstream_status(spec: &str, unborn: bool) -> (Option<String>, Option<u64>, Option<u64>) {
    let Some((_, rest)) = spec.split_once("...") else {
        return (None, None, None);
    };
    let (upstream, counts) = match rest.split_once(" [") {
        Some((upstream, bracket)) => (upstream, bracket.strip_suffix(']')),
        None => (rest, None),
    };
    if upstream.is_empty() {
        return (None, None, None);
    }
    let upstream = Some(upstream.to_owned());
    if unborn {
        return (upstream, None, None);
    }
    let Some(counts) = counts else {
        return (upstream, Some(0), Some(0));
    };
    if counts.split(", ").any(|part| part == "gone") {
        return (upstream, None, None);
    }
    let mut ahead = 0;
    let mut behind = 0;
    for part in counts.split(", ") {
        if let Some(value) = part.strip_prefix("ahead ") {
            ahead = value.parse().unwrap_or(0);
        } else if let Some(value) = part.strip_prefix("behind ") {
            behind = value.parse().unwrap_or(0);
        }
    }
    (upstream, Some(ahead), Some(behind))
}

#[tauri::command]
pub async fn project_changes(
    directory: String,
    include_stamp: Option<bool>,
    include_upstream: Option<bool>,
) -> Result<GitChanges, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let with_upstream = include_upstream == Some(true);
        let mut command = git(&root);
        command
            .arg("--literal-pathspecs")
            .args(["status", "--porcelain=v1", "--branch"]);
        if !with_upstream {
            command.arg("--no-ahead-behind");
        }
        let status = command
            .args(["-z", "--renames", "--untracked-files=all", "--", "."])
            .output()
            .map_err(|error| format!("Couldn’t run Git: {error}"))?;
        if !status.status.success() {
            let error = String::from_utf8_lossy(&status.stderr);
            if error.contains("not a git repository") {
                return Ok(GitChanges {
                    repository: false,
                    branch: None,
                    detached: false,
                    upstream: None,
                    ahead: None,
                    behind: None,
                    has_staged: false,
                    entries: Vec::new(),
                    total_files: 0,
                    truncated: false,
                    totals: None,
                });
            }
            return Err(git_error(&status.stderr));
        }
        let mut rows = status.stdout.split(|byte| *byte == 0).peekable();
        let header = rows
            .next()
            .and_then(|row| row.strip_prefix(b"## "))
            .and_then(|row| std::str::from_utf8(row).ok());
        let (status_branch, detached, unborn) = header
            .map(parse_status_branch)
            .unwrap_or((None, true, false));
        let (upstream, ahead, behind) = if with_upstream && !detached {
            header
                .map(|header| parse_upstream_status(header, unborn))
                .unwrap_or((None, None, None))
        } else {
            (None, None, None)
        };
        let branch = if detached {
            git_output(&root, &["rev-parse", "--short", "HEAD"].map(OsStr::new))
                .ok()
                .and_then(|output| String::from_utf8(output).ok())
                .map(|branch| branch.trim_end().to_owned())
        } else {
            status_branch
        };
        if !rows.peek().is_some_and(|row| !row.is_empty()) {
            return Ok(GitChanges {
                repository: true,
                branch,
                detached,
                upstream,
                ahead,
                behind,
                has_staged: false,
                entries: Vec::new(),
                total_files: 0,
                truncated: false,
                totals: (!unborn).then(LineTotals::default),
            });
        }
        let location = git_output(&root, &["rev-parse", "--show-prefix"].map(OsStr::new))?;
        let prefix = location.strip_suffix(b"\n").unwrap_or(&location);
        let counts = change_counts(&root, Some("HEAD")).ok();
        let totals = counts.as_ref().map(|counts| {
            counts
                .values()
                .fold(LineTotals::default(), |mut totals, count| {
                    totals.additions += count.additions;
                    totals.deletions += count.deletions;
                    totals
                })
        });
        let mut staged = change_counts(&root, Some("--cached")).unwrap_or_default();
        let mut unstaged = change_counts(&root, None).unwrap_or_default();
        let mut entries = Vec::new();
        let mut total_files = 0;
        let mut has_staged = false;
        while let Some(row) = rows.next() {
            let Some(path) = row.get(3..) else { continue };
            let previous_path = if row[..2].iter().any(|code| matches!(code, b'R' | b'C')) {
                rows.next()
                    .and_then(|path| path.strip_prefix(prefix))
                    .and_then(|path| std::str::from_utf8(path).ok())
                    .map(str::to_owned)
            } else {
                None
            };
            let Some(path) = path
                .strip_prefix(prefix)
                .and_then(|path| std::str::from_utf8(path).ok())
            else {
                continue;
            };
            total_files += 1;
            has_staged |= matches!(row[0], b'M' | b'A' | b'D' | b'R' | b'C' | b'T')
                && !matches!(&row[..2], b"DD" | b"AU" | b"UD" | b"UA" | b"DU" | b"AA" | b"UU");
            if entries.len() == LIST_LIMIT {
                continue;
            }
            let metadata = (include_stamp == Some(true) || row[..2].contains(&b'D'))
                .then(|| fs::symlink_metadata(root.join(path)));
            let deleted = row[..2].contains(&b'D') && metadata.as_ref().is_some_and(|result|
                result.as_ref().is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound));
            let worktree_stamp = metadata.and_then(Result::ok).and_then(|metadata| {
                let modified = metadata.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
                Some(format!("{}:{}", modified.as_nanos(), metadata.len()))
            });
            entries.push(GitChange {
                path: path.into(),
                previous_path,
                index: row[0].into(),
                worktree: row[1].into(),
                deleted,
                worktree_stamp,
                staged_counts: if row[0] == b'?' {
                    None
                } else {
                    staged.remove(path)
                },
                unstaged_counts: if row[0] == b'?' {
                    untracked_line_counts(&root, path)
                } else {
                    unstaged.remove(path)
                },
            });
        }
        let truncated = total_files > LIST_LIMIT;
        Ok(GitChanges {
            repository: true,
            branch,
            detached,
            upstream,
            ahead,
            behind,
            has_staged,
            entries,
            total_files,
            truncated,
            totals,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Serialize)]
pub struct GitDiff {
    patch: String,
    preview: Option<TextPreview>,
    truncated: bool,
}

#[tauri::command]
pub async fn project_diff(
    directory: String,
    path: String,
    untracked: bool,
    previous_path: Option<String>,
    staged: Option<bool>,
    full_context: Option<bool>,
    commit: Option<String>,
) -> Result<GitDiff, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let relative = relative_path(&path)?.as_os_str();
        let previous = previous_path.as_deref().map(relative_path).transpose()?;
        let revision = commit.as_deref().map(history::commit_ref).transpose()?;
        if untracked && revision.is_none() {
            return Ok(GitDiff {
                patch: String::new(),
                preview: Some(read_preview(&within_project(&root, &path)?, PREVIEW_LIMIT)?),
                truncated: false,
            });
        }
        let mut args = vec![
            OsStr::new("diff"),
            OsStr::new("--no-ext-diff"),
            OsStr::new("--no-textconv"),
            OsStr::new("--no-color"),
            OsStr::new("--relative"),
            OsStr::new("--find-renames"),
        ];
        if let Some(hash) = revision.as_deref() {
            args[0] = OsStr::new("show");
            args.extend(["--format=", "--diff-merges=first-parent", "--no-renames", hash].map(OsStr::new));
        } else if staged == Some(true) {
            args.push(OsStr::new("--cached"));
        }
        if full_context == Some(true) {
            args.push(OsStr::new("--unified=131072"));
        }
        args.extend([OsStr::new("--"), relative]);
        if let Some(previous) = previous {
            args.push(previous.as_os_str());
        }
        let mut child = git(&root)
            .arg("--literal-pathspecs")
            .args(&args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| error.to_string())?;
        let stderr_reader = child.stderr.take().map(|err| {
            std::thread::spawn(move || {
                let mut err = err;
                let mut buf = Vec::new();
                let _ = err.by_ref().take(4096).read_to_end(&mut buf);
                let _ = std::io::copy(&mut err, &mut std::io::sink());
                String::from_utf8_lossy(&buf).into_owned()
            })
        });
        let mut bytes = Vec::new();
        let read = child
            .stdout
            .take()
            .unwrap()
            .take(PREVIEW_LIMIT + 1)
            .read_to_end(&mut bytes);
        let truncated = bytes.len() as u64 > PREVIEW_LIMIT;
        if truncated || read.is_err() {
            let _ = child.kill();
        }
        let stderr = stderr_reader
            .and_then(|handle| handle.join().ok())
            .unwrap_or_default();
        let status = child.wait().map_err(|error| error.to_string())?;
        read.map_err(|error| error.to_string())?;
        if !status.success() && !truncated {
            let message = stderr.trim();
            return Err(if message.is_empty() {
                "Git command failed.".into()
            } else {
                message.to_owned()
            });
        }
        bytes.truncate(PREVIEW_LIMIT as usize);
        let mut end = bytes.len();
        if truncated {
            // Trim only a trailing incomplete UTF-8 sequence split at the 128 KiB cutoff.
            let tail_start = end.saturating_sub(3);
            for i in (tail_start..end).rev() {
                if bytes[i] & 0b1100_0000 != 0b1000_0000 {
                    if let Err(error) = std::str::from_utf8(&bytes[i..end]) {
                        if error.error_len().is_none() {
                            end = i;
                        }
                    }
                    break;
                }
            }
        }
        Ok(GitDiff {
            patch: String::from_utf8_lossy(&bytes[..end]).into_owned(),
            preview: None,
            truncated,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}
