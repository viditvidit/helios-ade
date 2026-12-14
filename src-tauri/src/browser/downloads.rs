use super::{notice_window, profile_views};
use crate::browser_profiles::PRIVATE;
use serde::Serialize;
use std::{collections::VecDeque, sync::Mutex};
use tauri::{webview::DownloadEvent, AppHandle, Emitter, Webview};

// App-session only. Private views never share a download list with other tabs.
static RECENT: Mutex<VecDeque<(String, DownloadNotice)>> = Mutex::new(VecDeque::new());

fn scope(label: &str) -> Option<String> {
    let profile = profile_views().lock().ok()?.get(label)?.clone();
    Some(if profile == PRIVATE {
        label.to_owned()
    } else {
        profile
    })
}

pub(super) fn recent(label: &str) -> Vec<DownloadNotice> {
    let Some(owner) = scope(label) else {
        return Vec::new();
    };
    RECENT
        .lock()
        .map(|items| {
            items
                .iter()
                .filter(|(id, _)| id == &owner)
                .map(|(_, item)| item.clone())
                .collect()
        })
        .unwrap_or_default()
}

pub(super) fn forget(owner: &str) {
    if let Ok(mut items) = RECENT.lock() {
        items.retain(|(id, _)| id != owner);
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadNotice {
    id: String,
    name: String,
    path: Option<String>,
    state: &'static str,
}

/// Downloads save to the Downloads folder under WebKit's suggested, de-duplicated name.
pub(super) fn download_handler(
    app: &AppHandle,
    label: String,
) -> impl Fn(Webview, DownloadEvent<'_>) -> bool + Send + Sync + 'static {
    let app = app.clone();
    // WebKit reports completions by URL only; repeated downloads of one URL finish in order.
    let started = Mutex::new(std::collections::HashMap::<
        String,
        VecDeque<(String, std::path::PathBuf)>,
    >::new());
    move |_view, event| {
        let notice = match event {
            DownloadEvent::Requested { url, destination } => {
                let id = uuid::Uuid::new_v4().to_string();
                if let Ok(mut started) = started.lock() {
                    started
                        .entry(url.to_string())
                        .or_default()
                        .push_back((id.clone(), destination.clone()));
                }
                DownloadNotice {
                    id,
                    name: file_name(destination),
                    path: None,
                    state: "started",
                }
            }
            DownloadEvent::Finished { url, path, success } => {
                // macOS reports no path on completion, so use the one chosen when it started.
                let pending = started.lock().ok().and_then(|mut started| {
                    let queue = started.get_mut(url.as_str())?;
                    let item = queue.pop_front();
                    if queue.is_empty() {
                        started.remove(url.as_str());
                    }
                    item
                });
                let (id, original) = pending.unzip();
                let path = path
                    .filter(|path| !path.as_os_str().is_empty())
                    .or(original);
                DownloadNotice {
                    id: id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
                    name: path
                        .as_deref()
                        .map(file_name)
                        .unwrap_or_else(|| "File".into()),
                    path: path
                        .filter(|_| success)
                        .map(|path| path.to_string_lossy().into_owned()),
                    state: if success { "finished" } else { "failed" },
                }
            }
            _ => return true,
        };
        if let Some(window) = notice_window(&app, &label) {
            if let Some(scope) = scope(&label) {
                if let Ok(mut items) = RECENT.lock() {
                    items.retain(|(_, item)| item.id != notice.id);
                    items.push_front((scope, notice.clone()));
                    items.truncate(100);
                }
            }
            let _ = app.emit_to(window.as_str(), "browser-download", (&label, notice));
        }
        true
    }
}

fn file_name(path: &std::path::Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "File".into())
}
