use super::{git_actions::git_text, git_output, project_root};
use std::ffi::OsStr;

pub(super) fn commit_ref(hash: &str) -> Result<String, String> {
    if matches!(hash.len(), 40 | 64) && hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(format!("{hash}^{{commit}}"))
    } else {
        Err("Invalid commit ID.".into())
    }
}

#[tauri::command]
pub async fn project_history(
    directory: String,
    commit: Option<String>,
    branch: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let revision = commit.as_deref().map(commit_ref).transpose()?;
        let branch_ref;
        let exclude;
        let args = if let Some(hash) = revision.as_deref() {
            vec![
                "show",
                "--format=",
                "--diff-merges=first-parent",
                "--no-renames",
                "--no-ext-diff",
                "--no-textconv",
                "--numstat",
                "-z",
                "--relative",
                hash,
                "--",
                ".",
            ]
        } else {
            let name = match branch {
                Some(branch) => branch,
                None => git_text(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"])?
                    .trim_end()
                    .to_owned(),
            };
            branch_ref = format!("refs/heads/{name}");
            git_text(&root, &["check-ref-format", &branch_ref])?;
            let default = git_text(
                &root,
                &["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"],
            )
            .ok();
            let mut log = vec![
                "log",
                "--first-parent",
                "-50",
                "--format=%H%x09%s",
                &branch_ref,
            ];
            let base = default
                .as_deref()
                .map(str::trim_end)
                .and_then(|reference| {
                    reference
                        .strip_prefix("refs/remotes/origin/")
                        .map(|name| (name, reference))
                })
                .or_else(|| {
                    [("main", "refs/heads/main"), ("master", "refs/heads/master")]
                        .into_iter()
                        .find(|(_, reference)| {
                            git_text(&root, &["show-ref", "--verify", "--quiet", reference]).is_ok()
                        })
                });
            if let Some((base_name, reference)) = base {
                if base_name != name {
                    exclude = format!("^{reference}");
                    log.push(&exclude);
                }
            }
            log.extend(["--", "."]);
            log
        };
        let args: Vec<_> = args.into_iter().map(OsStr::new).collect();
        git_output(&root, &args).map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
    })
    .await
    .map_err(|error| error.to_string())?
}
