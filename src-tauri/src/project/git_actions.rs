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

#[derive(Serialize)]
pub struct Branches {
    local: Vec<String>,
    remote: Vec<String>,
    protected_branches: BTreeSet<String>,
    has_remote: bool,
}

#[tauri::command]
pub async fn project_branch_prs(directory: String, path: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let mut command = std::process::Command::new("gh");
        #[cfg(target_os = "macos")]
        {
            let mut paths: Vec<_> = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).collect();
            paths.extend(["/opt/homebrew/bin".into(), "/usr/local/bin".into()]);
            if let Ok(path) = std::env::join_paths(paths) { command.env("PATH", path); }
        }
        command.current_dir(&root).env("GH_PROMPT_DISABLED", "1");
        let fields = "headRefName,state,isDraft,isCrossRepository,url";
        let row = r#"[.headRefName, (if .state == "OPEN" and .isDraft then "draft" else (.state | ascii_downcase) end), .url] | @tsv"#;
        if let Some(url) = path.as_deref().filter(|p| p.starts_with("https://github.com/")) {
            command.args(["pr", "view", url, "--json", fields, "--jq", row]);
        } else {
            let origin = git_text(&root, &["remote", "get-url", "origin"])?;
            let Some(repo) = ["https://github.com/", "git@github.com:", "ssh://git@github.com/"]
                .iter().find_map(|prefix| origin.trim().strip_prefix(prefix)) else {
                return Ok(String::new());
            };
            let repo = repo.trim_end_matches('/').trim_end_matches(".git");
            command.args(["pr", "list", "--repo", &format!("github.com/{repo}"), "--state", "all", "--limit", "500"]);
            if let Some(branch) = path.filter(|name| !name.is_empty()) { command.arg("--head").arg(branch); }
            command.args(["--json", fields, "--jq", &format!(".[] | select(.isCrossRepository == false) | {row}")]);
        }
        let result = command
            .output().map_err(|e| e.to_string())?;
        if !result.status.success() { return Err("Pull request status unavailable".into()); }
        String::from_utf8(result.stdout).map_err(|e| e.to_string())
    }).await.map_err(|error| error.to_string())?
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

fn push_branch(root: &Path) -> Result<(), String> {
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
    Ok(())
}

#[tauri::command]
pub async fn project_git_action(directory: String, action: GitAction) -> Result<(), String> {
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
            GitAction::Push => push_branch(&root)?,
        }
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}
