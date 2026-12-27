use std::{
    collections::{BTreeSet, HashSet},
    ffi::OsStr,
    path::Path,
};

use serde::{Deserialize, Serialize};

use super::{git_output, project_root, relative_path};

fn run_git(directory: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let args: Vec<_> = args.iter().copied().map(OsStr::new).collect();
    git_output(directory, &args)
}

pub(super) fn git_text(directory: &Path, args: &[&str]) -> Result<String, String> {
    let bytes = run_git(directory, args)?;
    String::from_utf8(bytes).map_err(|_| "Git returned text that could not be read.".into())
}

fn branch_refs(root: &Path) -> Result<String, String> {
    git_text(
        root,
        &[
            "for-each-ref",
            "--format=%(refname)%00%(symref)",
            "refs/heads",
            "refs/remotes",
        ],
    )
}

fn protected_branch_names(refs: &str) -> BTreeSet<String> {
    let defaults = refs.lines().filter_map(|line| {
        let (reference, target) = line.split_once('\0')?;
        let remote = reference
            .strip_prefix("refs/remotes/")?
            .strip_suffix("/HEAD")?;
        target
            .strip_prefix("refs/remotes/")?
            .strip_prefix(remote)?
            .strip_prefix('/')
    });
    ["main", "master"]
        .into_iter()
        .chain(defaults)
        .map(str::to_owned)
        .collect()
}

fn gh_command(root: &Path) -> std::process::Command {
    let mut command = std::process::Command::new("gh");
    #[cfg(target_os = "macos")]
    {
        let mut paths: Vec<_> = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).collect();
        paths.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
        if let Ok(path) = std::env::join_paths(paths) { command.env("PATH", path); }
    }
    command.current_dir(root).env("GH_PROMPT_DISABLED", "1");
    command
}

#[derive(Serialize)]
pub struct Branches {
    local: Vec<String>,
    remote: Vec<String>,
    protected_branches: BTreeSet<String>,
    has_remote: bool,
    /// Local branches with the newest commits first, at most five.
    recent: Vec<String>,
}

#[tauri::command]
pub async fn project_branch_prs(directory: String, path: Option<String>, merge_status: Option<bool>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let mut command = gh_command(&root);
        let fields = "headRefName,state,isDraft,isCrossRepository,url,headRefOid,mergedAt";
        let row = r#"[.headRefName, (if .state == "OPEN" and .isDraft then "draft" else (.state | ascii_downcase) end), .url, .headRefOid, .mergedAt] | @tsv"#;
        let mut branch_status = String::new();
        if let Some(url) = path.as_deref().filter(|p| p.starts_with("https://github.com/")) {
            command.args(["pr", "view", url, "--json", fields, "--jq", row]);
        } else {
            if let Some(branch) = path.as_deref().filter(|name| !name.is_empty() && merge_status == Some(true)) {
                branch_status = branch_merge_status(&root, branch);
            }
            let origin = match git_text(&root, &["remote", "get-url", "origin"]) {
                Ok(origin) => origin,
                Err(_) if !branch_status.is_empty() => return Ok(branch_status),
                Err(error) => return Err(error),
            };
            let Some(repo) = ["https://github.com/", "git@github.com:", "ssh://git@github.com/"]
                .iter().find_map(|prefix| origin.trim().strip_prefix(prefix)) else {
                return Ok(branch_status);
            };
            let repo = repo.trim_end_matches('/').trim_end_matches(".git");
            command.args(["pr", "list", "--repo", &format!("github.com/{repo}"), "--state", "all", "--limit", "500"]);
            if let Some(branch) = path.filter(|name| !name.is_empty()) { command.arg(format!("--head={branch}")); }
            command.args(["--json", fields, "--jq", &format!(".[] | select(.isCrossRepository == false) | {row}")]);
        }
        match command.output() {
            Ok(result) if result.status.success() => String::from_utf8(result.stdout)
                .map(|rows| branch_status + &rows).map_err(|e| e.to_string()),
            _ if !branch_status.is_empty() => Ok(branch_status),
            _ => Err("Pull request status unavailable".into()),
        }
    }).await.map_err(|error| error.to_string())?
}

fn valid_branch_name(branch: &str) -> bool {
    if branch.is_empty()
        || branch.starts_with('/')
        || branch.ends_with('/')
        || branch.ends_with('.')
        || branch.contains("..")
        || branch.contains("@{")
        || branch.bytes().any(|b| b < 0x20 || b == 0x7f || matches!(b, b' ' | b'~' | b'^' | b':' | b'?' | b'*' | b'[' | b'\\'))
    {
        return false;
    }
    branch
        .split('/')
        .all(|part| !part.is_empty() && !part.starts_with('.') && !part.ends_with(".lock"))
}

/// The sidebar consumes this optional metadata row alongside the existing PR rows.
fn branch_merge_status(root: &Path, branch: &str) -> String {
    let read = |args: &[&str]| git_text(root, args).unwrap_or_default().trim().to_owned();
    let ancestor = |older: &str, newer: &str| {
        !older.is_empty()
            && !newer.is_empty()
            && (older == newer || git_text(root, &["merge-base", "--is-ancestor", older, newer]).is_ok())
    };
    let metadata = |head: &str, state: &str| format!("@branch\t{head}\t{state}\n");
    if !valid_branch_name(branch) {
        return metadata("", "unknown");
    }
    let reference = format!("refs/heads/{branch}");
    let head_info = match git_text(root, &["rev-parse", "--is-inside-work-tree", "--symbolic-full-name", "HEAD"]) {
        Ok(output) => output,
        Err(_) => return metadata("", "unknown"),
    };
    let mut head_lines = head_info.lines();
    if head_lines.next().map(str::trim) != Some("true") {
        return metadata("", "unknown");
    }
    let current_head = head_lines.next().map(str::trim).unwrap_or("");
    let remotes = read(&["remote"]);
    let remote = if remotes.lines().any(|name| name == "origin") { "origin" }
        else if remotes.lines().count() == 1 { remotes.as_str() } else { "" };
    let refs_raw = read(&[
        "for-each-ref",
        "--format=%(refname)%00%(symref)%00%(objectname)%00%(objecttype)",
        "refs/heads",
        "refs/remotes",
    ]);
    let mut commits = std::collections::HashMap::new();
    let mut symrefs = std::collections::HashMap::new();
    for line in refs_raw.lines() {
        let mut parts = line.split('\0');
        let (Some(name), Some(symref), Some(oid), Some(kind)) =
            (parts.next(), parts.next(), parts.next(), parts.next()) else { continue };
        if !symref.is_empty() { symrefs.insert(name, symref); }
        if kind == "commit" { commits.insert(name, oid); }
    }
    let commit = |name: &str| commits.get(name).copied().unwrap_or("");
    let remote_prefix = format!("refs/remotes/{remote}/");
    let remote_head = if remote.is_empty() { "" }
        else { symrefs.get(format!("{remote_prefix}HEAD").as_str()).copied().unwrap_or("") };
    let mut head = commit(&reference);
    let remote_tip = if remote.is_empty() { "" } else { commit(&format!("{remote_prefix}{branch}")) };
    if head.is_empty() || ancestor(head, remote_tip) { head = remote_tip; }
    else if !remote_tip.is_empty() && !ancestor(remote_tip, head) { return metadata("", "unknown"); }
    if head.is_empty() { return metadata("", "missing"); }
    if current_head == reference {
        match git_text(root, &["status", "--porcelain"]) {
            Ok(status) if status.is_empty() => {}
            Ok(_) => return metadata(head, "dirty"),
            Err(_) => return metadata("", "unknown"),
        }
    }
    let base = if let Some(name) = remote_head.strip_prefix(&remote_prefix) { name }
        else {
            let prefix = if remote.is_empty() { "refs/heads/" } else { &remote_prefix };
            match ["main", "master"].into_iter().filter(|name| !commit(&format!("{prefix}{name}")).is_empty()).collect::<Vec<_>>().as_slice() {
                [name] if remotes.is_empty() || !remote.is_empty() => *name,
                _ => return metadata(head, "unknown"),
            }
        };
    if branch == base { return metadata(head, "default"); }
    let local_base = commit(&format!("refs/heads/{base}"));
    let remote_base = if remote.is_empty() { "" } else { commit(&format!("{remote_prefix}{base}")) };
    let base = if remote_base.is_empty() || ancestor(remote_base, local_base) { local_base } else { remote_base };
    if base.is_empty() { return metadata(head, "unknown"); }
    if !ancestor(head, base) { return metadata(head, "open"); }
    if head != base {
        let range = format!("{head}..{base}");
        let merged = read(&["log", "--first-parent", "--ancestry-path", "--merges", "--format=%P", &range])
            .lines().any(|parents| parents.split_ascii_whitespace().skip(1).any(|parent| parent == head));
        if merged { return metadata(head, "merged"); }
    }
    // A fast-forward has no merge commit. Use the branch's earlier tip to distinguish it from a branch just created at the base.
    let reflog = read(&["reflog", "show", "--format=%H", &reference]);
    let advanced = reflog.lines().last().is_some_and(|start| start != head && ancestor(start, head));
    metadata(head, if advanced { "merged" } else { "unknown" })
}

#[tauri::command]
pub async fn project_branches(directory: String) -> Result<Branches, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let refs = branch_refs(&root)?;
        let mut local = Vec::new();
        let mut remote = Vec::new();
        for (reference, _) in refs
            .lines()
            .filter_map(|line| line.split_once('\0'))
            .filter(|(_, target)| target.is_empty())
        {
            if let Some(name) = reference.strip_prefix("refs/heads/") {
                local.push(name.to_owned());
            } else if let Some(name) = reference.strip_prefix("refs/remotes/") {
                remote.push(name.to_owned());
            }
        }
        let remotes = git_text(&root, &["remote"])?;
        let has_remote = !remotes.trim().is_empty();
        let recent = git_text(
            &root,
            &["for-each-ref", "--sort=-committerdate", "--count=5", "--format=%(refname)", "refs/heads"],
        )?
        .lines()
        .filter_map(|reference| reference.strip_prefix("refs/heads/"))
        .map(str::to_owned)
        .collect();
        let local_names: HashSet<_> = local.iter().map(String::as_str).collect();
        remote.retain(|name| {
            remotes
                .lines()
                .filter_map(|remote| name.strip_prefix(remote)?.strip_prefix('/'))
                .min_by_key(|name| name.len())
                .is_some_and(|name| !local_names.contains(name))
        });
        Ok(Branches {
            local,
            remote,
            protected_branches: protected_branch_names(&refs),
            has_remote,
            recent,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitAction {
    SwitchBranch {
        name: String,
        remote: bool,
    },
    CreateBranch {
        name: String,
    },
    RenameBranch {
        name: String,
        new_name: String,
    },
    DeleteBranch {
        name: String,
    },
    Stage {
        path: String,
        previous_path: Option<String>,
    },
    Unstage {
        path: String,
        previous_path: Option<String>,
    },
    CommitChanges {
        message: String,
        expected_branch: String,
        new_branch: Option<String>,
        push: bool,
    },
    Commit {
        message: String,
    },
    Fetch,
    Pull,
    Push,
}

fn branch_ref(root: &Path, namespace: &str, name: &str) -> Result<String, String> {
    let reference = format!("refs/{namespace}/{name}");
    if name.starts_with('-') || git_text(root, &["check-ref-format", &reference]).is_err() {
        return Err("Enter a valid Git branch name.".into());
    }
    Ok(reference)
}

fn create_branch(root: &Path, name: &str) -> Result<(), String> {
    branch_ref(root, "heads", name)?;
    run_git(
        root,
        &[
            "switch",
            "--no-overwrite-ignore",
            "--no-recurse-submodules",
            "-c",
            name,
        ],
    )?;
    Ok(())
}

fn check_editable_branch(root: &Path, name: &str) -> Result<(), String> {
    branch_ref(root, "heads", name)?;
    if protected_branch_names(&branch_refs(root)?)
        .iter()
        .any(|protected| protected.eq_ignore_ascii_case(name))
    {
        return Err("Protected branches can’t be renamed or deleted.".into());
    }
    Ok(())
}

fn stage_file(
    root: &Path,
    path: &str,
    previous_path: Option<&str>,
    stage: bool,
) -> Result<(), String> {
    let files = [Some(path), previous_path]
        .into_iter()
        .flatten()
        .map(|path| {
            if path.is_empty() {
                return Err("Choose a file to stage or unstage.".into());
            }
            relative_path(path).map(Path::as_os_str)
        })
        .collect::<Result<Vec<_>, String>>()?;
    let args: &[&str] = if stage {
        &["add", "-A", "--"]
    } else if git_text(root, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_ok() {
        &["restore", "--staged", "--"]
    } else {
        &["rm", "--cached", "-f", "--"]
    };
    let args: Vec<_> = args.iter().copied().map(OsStr::new).chain(files).collect();
    git_output(root, &args)?;
    Ok(())
}

/// Pushes the current branch and returns the remote branch name it was pushed to.
fn push_branch(root: &Path) -> Result<String, String> {
    let branch = git_text(root, &["symbolic-ref", "--quiet", "HEAD"])
        .map_err(|_| "Switch to a branch before pushing.".to_owned())?;
    let branch = branch.trim_end();
    let name = branch
        .strip_prefix("refs/heads/")
        .ok_or("Switch to a branch before pushing.")?;
    let remotes = git_text(root, &["remote"])?;
    let remotes: Vec<_> = remotes.lines().collect();
    let upstream = git_text(root, &["config", "--get", &format!("branch.{name}.remote")]).ok();
    let remote = if let Some(remote) = upstream
        .as_deref()
        .map(str::trim_end)
        .filter(|r| remotes.contains(r))
    {
        remote
    } else if remotes.contains(&"origin") {
        "origin"
    } else if let [remote] = remotes.as_slice() {
        remote
    } else {
        return Err("Configure a Git remote or an upstream branch before pushing.".into());
    };
    let merge = git_text(root, &["config", "--get", &format!("branch.{name}.merge")]).ok();
    let destination = merge
        .as_deref()
        .map(str::trim_end)
        .filter(|target| {
            upstream.as_deref().map(str::trim_end) == Some(remote)
                && target.starts_with("refs/heads/")
        })
        .unwrap_or(branch);
    git_text(root, &["check-ref-format", destination])?;
    let refspec = format!("{branch}:{destination}");
    run_git(
        root,
        &[
            "-c",
            &format!("remote.{remote}.mirror=false"),
            "push",
            "--no-force",
            "--no-follow-tags",
            "--no-recurse-submodules",
            "--set-upstream",
            "--",
            remote,
            &refspec,
        ],
    )?;
    Ok(destination.strip_prefix("refs/heads/").unwrap_or(destination).to_owned())
}

#[tauri::command]
pub async fn project_git_action(directory: String, action: GitAction) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        match action {
            GitAction::SwitchBranch { name, remote } => {
                let reference = branch_ref(&root, if remote { "remotes" } else { "heads" }, &name)?;
                git_text(&root, &["show-ref", "--verify", "--", &reference])?;
                let (mode, target) = if remote {
                    ("--track", reference.as_str())
                } else {
                    ("--no-guess", name.as_str())
                };
                run_git(
                    &root,
                    &[
                        "switch",
                        "--no-overwrite-ignore",
                        "--no-recurse-submodules",
                        mode,
                        target,
                    ],
                )?;
            }
            GitAction::CreateBranch { name } => {
                create_branch(&root, &name)?;
            }
            GitAction::RenameBranch { name, new_name } => {
                check_editable_branch(&root, &name)?;
                branch_ref(&root, "heads", &new_name)?;
                run_git(&root, &["branch", "--move", "--", &name, &new_name])?;
            }
            GitAction::DeleteBranch { name } => {
                check_editable_branch(&root, &name)?;
                run_git(&root, &["branch", "--delete", "--", &name])?;
            }
            GitAction::Stage {
                path,
                previous_path,
            } => stage_file(&root, &path, previous_path.as_deref(), true)?,
            GitAction::Unstage {
                path,
                previous_path,
            } => stage_file(&root, &path, previous_path.as_deref(), false)?,
            GitAction::CommitChanges {
                message,
                expected_branch,
                new_branch,
                push,
            } => {
                if message.trim().is_empty() {
                    return Err("Enter a commit message.".into());
                }
                let current = git_text(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
                    .or_else(|_| git_text(&root, &["rev-parse", "--short", "HEAD"]))?;
                if current.trim_end() != expected_branch {
                    return Err("The checkout branch changed. Reopen the action.".into());
                }
                if let Some(name) = &new_branch {
                    create_branch(&root, name)?;
                }
                run_git(&root, &["commit", "-m", message.trim()]).map_err(
                    |err| match new_branch {
                        Some(name) => format!("Created {name}. Commit failed: {err}"),
                        None => err,
                    },
                )?;
                if push {
                    push_branch(&root).map_err(|err| format!("Committed locally. {err}"))?;
                }
            }
            GitAction::Commit { message } => {
                let message = message.trim();
                if message.is_empty() {
                    return Err("Enter a commit message.".into());
                }
                run_git(&root, &["commit", "-m", message])?;
            }
            GitAction::Fetch => {
                run_git(&root, &["fetch", "--all"])?;
            }
            GitAction::Pull => {
                run_git(
                    &root,
                    &[
                        "pull",
                        "--ff-only",
                        "--no-rebase",
                        "--no-autostash",
                        "--no-recurse-submodules",
                    ],
                )?;
            }
            GitAction::Push => {
                push_branch(&root)?;
            }
        }
        Ok(None)
    })
    .await
    .map_err(|error| error.to_string())?
}
