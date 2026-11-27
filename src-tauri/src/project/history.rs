use super::{git_output, project_root};
use std::ffi::OsStr;

pub(super) fn commit_ref(hash: &str) -> Result<String, String> {
    if matches!(hash.len(), 40 | 64) && hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(format!("{hash}^{{commit}}"))
    } else {
        Err("Invalid commit ID.".into())
    }
}

#[tauri::command]
pub async fn project_history(directory: String, commit: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_root(&directory)?;
        let revision = commit.as_deref().map(commit_ref).transpose()?;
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
            vec!["log", "-50", "--format=%H%x09%s", "--", "."]
        };
        let args: Vec<_> = args.into_iter().map(OsStr::new).collect();
        git_output(&root, &args).map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
    })
    .await
    .map_err(|error| error.to_string())?
}
